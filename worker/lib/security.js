import {json,body,now} from "./http.js";
export async function refreshThreatDomains(env){
 const latest=await env.DB.prepare("SELECT MAX(added_at) AS fetched FROM threat_domains WHERE source='URLhaus'").first();
 if(latest?.fetched&&latest.fetched>now()-21600)return 0;
 const response=await fetch("https://urlhaus.abuse.ch/downloads/hostfile/",{headers:{accept:"text/plain"},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error("URLhaus threat feed returned HTTP "+response.status);
 const lines=(await response.text()).split(/\r?\n/),domains=new Set();
 for(const line of lines){const value=line.trim().split(/\s+/).pop()?.toLowerCase().replace(/^\.+|\.+$/g,"");if(value&&/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(value))domains.add(value);if(domains.size>=2500)break;}
 const t=now(),statements=[...domains].map(domain=>env.DB.prepare("INSERT OR REPLACE INTO threat_domains(domain,threat_type,source,added_at,expires_at) VALUES(?,?,?,?,?)").bind(domain,"malware","URLhaus",t,t+604800));
 for(let i=0;i<statements.length;i+=100)await env.DB.batch(statements.slice(i,i+100));
 await env.DB.prepare("DELETE FROM threat_domains WHERE expires_at IS NOT NULL AND expires_at<?").bind(t).run();
 return domains.size;
}
export async function securityRoutes(request,env,path,user){
 if(path==="/api/v1/security/check-url"&&request.method==="POST"){const b=await body(request);let u;try{u=new URL(b.url)}catch{return json({error:"Invalid URL"},400);}if(!["http:","https:"].includes(u.protocol))return json({url:b.url,safe:false,reason:"unsupported_protocol"});const host=u.hostname.toLowerCase(),threat=await env.DB.prepare("SELECT threat_type,source,expires_at FROM threat_domains WHERE domain=? OR ? LIKE '%.'||domain ORDER BY domain LIMIT 1").bind(host,host).first();if(threat&&(!threat.expires_at||threat.expires_at>now()))return json({url:b.url,safe:false,reason:threat.threat_type,source:threat.source});return json({url:b.url,safe:true,reason:"not_in_local_threat_list",warning:"A clean result is not a guarantee that a website is safe."});}
 if(path==="/api/v1/security/threat-domains"&&request.method==="POST"){if(!env.ADMIN_TOKEN||env.ADMIN_TOKEN!==request.headers.get("x-aeges-admin-token"))return json({error:"Forbidden"},403);const b=await body(request),domain=String(b.domain||"").toLowerCase().replace(/^\.+|\.+$/g,"");if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(domain))return json({error:"Invalid domain"},400);await env.DB.prepare("INSERT OR REPLACE INTO threat_domains(domain,threat_type,source,added_at,expires_at) VALUES(?,?,?,?,?)").bind(domain,String(b.type||"malware"),String(b.source||"admin"),now(),Number(b.expiresAt)||null).run();return json({status:"added",domain});}
 if(path==="/api/v1/privacy/incognito"&&request.method==="POST"){const b=await body(request),device=String(b.clientId||user.device_id||"default");await env.DB.prepare("INSERT INTO privacy_state(user_id,device_id,incognito,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,device_id) DO UPDATE SET incognito=excluded.incognito,updated_at=excluded.updated_at").bind(user.user_id,device,b.enabled===false?0:1,now()).run();return json({status:"set",incognito:b.enabled!==false});}
 if(path==="/api/v1/privacy/clear-data"&&request.method==="POST"){const b=await body(request),device=String(b.clientId||user.device_id||"default");await env.DB.batch([env.DB.prepare("DELETE FROM browser_events WHERE user_id=? AND device_id=? AND event_type IN ('history','search')").bind(user.user_id,device),env.DB.prepare("DELETE FROM browser_sessions WHERE user_id=? AND device_id=?").bind(user.user_id,device),env.DB.prepare("DELETE FROM privacy_state WHERE user_id=? AND device_id=?").bind(user.user_id,device)]);return json({status:"cleared"});}
 return null;
}
