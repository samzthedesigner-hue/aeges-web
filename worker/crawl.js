import { requireSession } from "./auth.js";
import { search } from "./search.js";

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const clean=(value,max=500)=>String(value||"").replace(/<script\b[\s\S]*?<\/script>/gi," ").replace(/<style\b[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g," ").trim().slice(0,max);
function safeSeed(raw){
  try{
    const u=new URL(raw);
    if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return null;
    const host=u.hostname.toLowerCase();
    if(host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal")||host==="metadata.google.internal")return null;
    if(/^\d{1,3}(\.\d{1,3}){3}$/.test(host)||host.startsWith("[")||host.includes(":"))return null;
    u.hash="";
    return u;
  }catch{return null;}
}
async function readLimited(response,maxBytes=750000){
  const reader=response.body?.getReader();if(!reader)return "";
  const chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw new Error("Page exceeded crawl size limit.");}chunks.push(value);}
  const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
  return new TextDecoder().decode(all);
}
function robotsRules(text){
  const disallow=[],allow=[];let applies=false;
  for(const line of text.split(/\r?\n/)){
    const raw=line.split("#",1)[0].trim(),i=raw.indexOf(":");if(i<0)continue;
    const key=raw.slice(0,i).trim().toLowerCase(),value=raw.slice(i+1).trim();
    if(key==="user-agent")applies=value==="*"||value.toLowerCase().includes("aeges");
    else if(applies&&key==="disallow"&&value)disallow.push(value);
    else if(applies&&key==="allow"&&value)allow.push(value);
  }
  return path=>{let d=0,a=0;for(const x of disallow)if(path.startsWith(x))d=Math.max(d,x.length);for(const x of allow)if(path.startsWith(x))a=Math.max(a,x.length);return d===0||a>=d;};
}
function extract(html){
  const title=clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||"",300);
  const text=clean(html.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<noscript\b[\s\S]*?<\/noscript>/gi," "),30000);
  const links=[...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>/gi)].map(x=>x[1]).slice(0,250);
  return {title,text,links};
}
async function fetchSameOrigin(url,origin){
  let current=new URL(url);
  for(let redirects=0;redirects<=3;redirects++){
    if(current.origin!==origin)throw new Error("Cross-origin redirect blocked.");
    const response=await fetch(current,{redirect:"manual",headers:{"user-agent":"AegesCrawler/1.0 (+https://github.com/samzthedesigner-hue/aeges-web)","accept":"text/html,application/xhtml+xml"},signal:AbortSignal.timeout(3000)});
    if(response.status>=300&&response.status<400){
      const location=response.headers.get("location");if(!location)throw new Error("Invalid redirect.");
      current=new URL(location,current);continue;
    }
    if(!response.ok)throw new Error("Page returned HTTP "+response.status+".");
    const type=response.headers.get("content-type")||"";
    if(!type.toLowerCase().includes("text/html"))throw new Error("Page is not HTML.");
    return {response,url:current};
  }
  throw new Error("Too many redirects.");
}
export async function handleCrawl(request,env,path){
  if(!env.DB)return json({error:"Backend database is not configured."},503);
  const session=await requireSession(request,env);if(!session)return json({error:"Unauthenticated."},401);
  if(path==="/api/v1/crawl/topic"&&request.method==="POST"){
    const body=await request.json().catch(()=>null),topic=typeof body?.topic==="string"?body.topic.trim():"";
    if(!topic||topic.length>200)return json({error:"Provide a topic of up to 200 characters."},400);
    const maxPages=Math.max(1,Math.min(2,Number.isInteger(body?.max_pages)?body.max_pages:2));
    const results=await search(topic,"all",maxPages*3);
    const seeds=[],seen=new Set();
    for(const result of results){const seed=safeSeed(result.url);if(seed&&!seen.has(seed.href)){seen.add(seed.href);seeds.push(seed.href);}if(seeds.length>=maxPages)break;}
    const jobs=[];let pagesCrawled=0;
    for(const seedUrl of seeds){
      const internalUrl=new URL(request.url);internalUrl.pathname="/api/v1/crawl";
      const internalRequest=new Request(internalUrl,{method:"POST",headers:{"content-type":"application/json","authorization":request.headers.get("authorization")||""},body:JSON.stringify({url:seedUrl,max_pages:1})});
      const response=await handleCrawl(internalRequest,env,"/api/v1/crawl");
      const result=await response.json().catch(()=>({}));
      if(response.ok){jobs.push(result);pagesCrawled+=result.pages_crawled||0;}
    }
    return json({topic,jobs,pages_crawled:pagesCrawled},201);
  }
  if(path==="/api/v1/crawl"&&request.method==="POST"){
    const body=await request.json().catch(()=>null),seed=safeSeed(body?.url);
    if(!seed)return json({error:"Provide a public HTTP or HTTPS page URL."},400);
    const maxPages=Math.max(1,Math.min(5,Number.isInteger(body?.max_pages)?body.max_pages:5));
    const id=crypto.randomUUID(),now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT INTO crawl_jobs(id,user_id,seed_url,status,pages_crawled,created_at) VALUES(?,?,?,'running',0,?)").bind(id,session.user_id,seed.href,now).run();
    let rules=()=>true;
    try{
      const robots=await fetch(new URL("/robots.txt",seed.origin),{headers:{"user-agent":"AegesCrawler/1.0"},signal:AbortSignal.timeout(1500)});
      if(robots.ok)rules=robotsRules(await robots.text());
    }catch{}
    const queue=[{url:seed.href,depth:0}],seen=new Set(),origin=seed.origin;
    let pages=0;
    while(queue.length&&pages<maxPages){
      const next=queue.shift(),url=new URL(next.url);
      if(url.origin!==origin||seen.has(url.href)||!rules(url.pathname))continue;
      seen.add(url.href);
      try{
        const fetched=await fetchSameOrigin(url.href,origin),html=await readLimited(fetched.response),parsed=extract(html);
        const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(parsed.text));
        const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
        await env.DB.prepare("INSERT INTO crawl_index(id,job_id,user_id,url,title,text_content,content_hash,crawled_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(job_id,url) DO UPDATE SET title=excluded.title,text_content=excluded.text_content,content_hash=excluded.content_hash,crawled_at=excluded.crawled_at")
          .bind(crypto.randomUUID(),id,session.user_id,fetched.url.href,parsed.title,parsed.text,hash,Math.floor(Date.now()/1000)).run();
        pages++;
        if(next.depth<1)for(const link of parsed.links){try{const target=new URL(link,fetched.url);target.hash="";if(target.origin===origin&&!seen.has(target.href)&&queue.length<20)queue.push({url:target.href,depth:next.depth+1});}catch{}}
      }catch{}
    }
    const finished=Math.floor(Date.now()/1000);
    await env.DB.prepare("UPDATE crawl_jobs SET status=?,pages_crawled=?,finished_at=? WHERE id=? AND user_id=?").bind(pages?"completed":"failed",pages,finished,id,session.user_id).run();
    return json({id,status:pages?"completed":"failed",pages_crawled:pages,seed_url:seed.href},201);
  }
  const match=path.match(/^\/api\/v1\/crawl\/([a-f0-9-]{36})$/);
  if(match&&request.method==="GET"){
    const job=await env.DB.prepare("SELECT id,seed_url,status,pages_crawled,created_at,finished_at FROM crawl_jobs WHERE id=? AND user_id=?").bind(match[1],session.user_id).first();
    if(!job)return json({error:"Crawl job not found."},404);
    const rows=await env.DB.prepare("SELECT url,title,text_content,crawled_at FROM crawl_index WHERE job_id=? AND user_id=? ORDER BY crawled_at DESC LIMIT 25").bind(job.id,session.user_id).all();
    return json({job,pages:rows.results||[]});
  }
  return json({error:"Crawl route not found."},404);
}
