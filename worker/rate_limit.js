const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
async function digest(value){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");}
export async function enforceApiRateLimit(request,env,path){
  if(!env.DB)return null;
  if(path==="/api/v1/health")return null;
  const ip=request.headers.get("CF-Connecting-IP")||request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
  const limit=path.includes("/search")?40:path.includes("/autocomplete")?90:path.includes("/crawl")?8:120;
  const now=Math.floor(Date.now()/1000),cutoff=now-60,ipHash=await digest((env.RATE_LIMIT_SALT||"aeges-api-v1")+":"+ip);
  if(now%3600===0)await env.DB.prepare("DELETE FROM api_rate_limits WHERE window_started_at<?").bind(now-86400).run();
  const row=await env.DB.prepare("INSERT INTO api_rate_limits(ip_hash,window_started_at,request_count) VALUES(?,?,1) ON CONFLICT(ip_hash) DO UPDATE SET request_count=CASE WHEN api_rate_limits.window_started_at<=? THEN 1 ELSE api_rate_limits.request_count+1 END,window_started_at=CASE WHEN api_rate_limits.window_started_at<=? THEN excluded.window_started_at ELSE api_rate_limits.window_started_at END RETURNING request_count,window_started_at")
    .bind(ipHash,now,cutoff,cutoff).first();
  if(row&&row.request_count>limit){
    const retry=Math.max(1,60-(now-row.window_started_at));
    return json({error:"Rate limit exceeded. Try again shortly."},429,{"retry-after":String(retry)});
  }
  return null;
}
