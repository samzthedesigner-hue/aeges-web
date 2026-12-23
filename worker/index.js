import {json,rateLimit,authenticated} from "./lib/http.js";
import {authRoutes} from "./lib/auth.js";
import {searchRoutes,searchSourceCatalog} from "./lib/search.js";
import {mediaSearchRoutes} from "./lib/media-search.js";
import {crawlerRoutes,processCrawlStep,resumeCrawlJobs} from "./lib/crawler.js";
import {downloadRoutes,processDownload} from "./lib/downloads.js";
import {newsRoutes,refreshNews} from "./lib/news.js";
import {addonsRoutes} from "./lib/addons.js";
import {clientRoutes,browserDataRoutes} from "./lib/relay.js";
import {securityRoutes,refreshThreatDomains} from "./lib/security.js";
import {healthRoutes} from "./lib/health.js";
const legacy={"/api/health":"/api/v1/health","/api/register":"/api/v1/register","/api/heartbeat":"/api/v1/heartbeat","/api/disconnect":"/api/v1/disconnect","/api/search":"/api/v1/search","/api/autocomplete":"/api/v1/autocomplete","/api/crawl":"/api/v1/crawl","/api/crawl/topic":"/api/v1/crawl/topic","/api/news":"/api/v1/news","/api/news/trending":"/api/v1/news/trending","/api/addons/list":"/api/v1/addons/list","/api/addons/repository":"/api/v1/addons/repository","/api/addons/install":"/api/v1/addons/install","/api/addons/uninstall":"/api/v1/addons/uninstall","/api/addons/toggle":"/api/v1/addons/toggle","/api/addons/execute":"/api/v1/addons/execute","/api/relay/sync":"/api/v1/relay/sync","/api/relay/status":"/api/v1/relay/status","/api/relay/pending":"/api/v1/relay/pending","/api/relay/clear":"/api/v1/relay/clear","/api/cache/clear":"/api/v1/cache/clear","/api/cache/stats":"/api/v1/cache/stats","/api/privacy/incognito":"/api/v1/privacy/incognito","/api/privacy/clear-data":"/api/v1/privacy/clear-data","/api/security/check-url":"/api/v1/security/check-url"};
function normalizePath(path,url){if(path==="/api/search/images")return"/api/v1/search/images";if(path==="/api/search/videos")return"/api/v1/search/videos";if(path==="/api/search/news"){url.searchParams.set("type","news");return"/api/v1/search";}if(path==="/api/search/academic"){url.searchParams.set("type","academic");return"/api/v1/search";}if(path==="/api/download")return"/api/v1/downloads";const old=path.match(/^\/api\/download\/([^/]+)(?:\/(file|pause|resume|cancel))?$/);if(old)return"/api/v1/downloads/"+old[1]+(old[2]?"/"+old[2]:"");return legacy[path]||path;}
function knownPath(p){return p==="/api/v1/health"||p.startsWith("/api/v1/auth/")||p.startsWith("/api/v1/search")||p==="/api/v1/autocomplete"||p.startsWith("/api/v1/crawl")||p.startsWith("/api/v1/downloads")||p.startsWith("/api/v1/news")||p.startsWith("/api/v1/addons")||p.startsWith("/api/v1/relay")||p.startsWith("/api/v1/sync")||p.startsWith("/api/v1/preferences")||p.startsWith("/api/v1/sessions")||p.startsWith("/api/v1/privacy")||p.startsWith("/api/v1/security")||p.startsWith("/api/v1/cache")||["/api/v1/bookmarks","/api/v1/history","/api/v1/reading-list"].includes(p)||p==="/api/v1/reading-list/read"||["/api/v1/register","/api/v1/heartbeat","/api/v1/disconnect"].includes(p);}
function sameOrigin(request,url){const origin=request.headers.get("Origin");return !origin||origin===url.origin;}
function publicPath(path,method){return path==="/api/v1/health"||path.startsWith("/api/v1/auth/")||path.startsWith("/api/v1/search")||path==="/api/v1/autocomplete"||(path==="/api/v1/security/check-url"&&method==="POST")||(path==="/api/v1/news"&&method==="GET")||(path==="/api/v1/news/trending"&&method==="GET")||(path==="/api/v1/addons/repository"&&method==="GET");}
async function dispatch(request,env,ctx,path,user){
 if(path==="/api/v1/search/sources"&&request.method==="GET")return json(searchSourceCatalog());
 const auth=await authRoutes(request,env,path);if(auth)return auth;
 const media=await mediaSearchRoutes(request,path);if(media)return media;
 if(path==="/api/v1/security/check-url"){const checked=await securityRoutes(request,env,path,user);if(checked)return checked;}
 for(const handler of [searchRoutes,newsRoutes,healthRoutes]){const r=await handler(request,env,path,user);if(r)return r;}
 if(path==="/api/v1/security/refresh-threats"&&request.method==="POST"){if(!env.ADMIN_TOKEN||request.headers.get("x-aeges-admin-token")!==env.ADMIN_TOKEN)return json({error:"Forbidden"},403);const count=await refreshThreatDomains(env);return json({status:"refreshed",domains:count});}
 if(path==="/api/v1/news/refresh"&&request.method==="POST"){if(!env.ADMIN_TOKEN||request.headers.get("x-aeges-admin-token")!==env.ADMIN_TOKEN)return json({error:"Forbidden"},403);const n=await refreshNews(env,new URL(request.url).searchParams.get("category")||"all");return json({status:"refreshed",updated:n});}
 if(path==="/api/v1/cache/clear"&&request.method==="POST"){if(!env.ADMIN_TOKEN||request.headers.get("x-aeges-admin-token")!==env.ADMIN_TOKEN)return json({error:"Forbidden"},403);await env.DB.prepare("DELETE FROM search_cache").run();return json({status:"cleared"});}
 if(!user)return json({error:"Authentication required"},401);
 for(const handler of [clientRoutes,browserDataRoutes,(...a)=>crawlerRoutes(...a,ctx),(...a)=>downloadRoutes(...a,ctx),addonsRoutes,securityRoutes]){const r=await handler(request,env,path,user);if(r)return r;}
 return json({error:"API route not found"},404);
}
export default {
 async fetch(request,env,ctx){
  const url=new URL(request.url),raw=url.pathname;if(!raw.startsWith("/api/"))return env.ASSETS.fetch(request);
  if(!sameOrigin(request,url))return json({error:"Cross-origin API requests are not allowed."},403);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-methods":"GET,POST,PUT,DELETE,OPTIONS","access-control-allow-headers":"authorization,content-type,x-aeges-admin-token","access-control-max-age":"86400","vary":"Origin"}});
  const path=normalizePath(raw,url);if(!knownPath(path))return json({error:"API route not found"},404);
  if(!env.DB)return json({error:"Backend D1 database is not configured."},503);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  try{
   const sensitive=path.includes("/auth/")||path==="/api/v1/register";
   if(!await rateLimit(env.DB,ip,sensitive?20:120,60))return json({error:"Rate limit exceeded"},429,{"retry-after":"60"});
   await env.DB.prepare("UPDATE backend_activity SET last_activity_at=?,total_requests=total_requests+1 WHERE singleton_id=1").bind(Math.floor(Date.now()/1000)).run();
   let user=null;if(!publicPath(path,request.method)){user=await authenticated(request,env);if(!user)return json({error:"Authentication required"},401);}
   return await dispatch(request,env,ctx,path,user);
  }catch(error){console.error("Aeges API error",path,error);return json({error:"Internal server error",requestId:crypto.randomUUID()},500);}
 },
 async scheduled(controller,env,ctx){const t=Math.floor(Date.now()/1000);const cleanup=env.DB.batch([env.DB.prepare("DELETE FROM search_cache WHERE expires_at<?").bind(t),env.DB.prepare("DELETE FROM request_limits WHERE window_start<?").bind(t-3600),env.DB.prepare("DELETE FROM auth_tokens WHERE expires_at<? AND consumed_at IS NOT NULL").bind(t-86400),env.DB.prepare("DELETE FROM relay_operations WHERE acknowledged_at IS NOT NULL AND acknowledged_at<?").bind(t-2592000),env.DB.prepare("DELETE FROM news_items WHERE fetched_at<?").bind(t-2592000)]);ctx.waitUntil(Promise.allSettled([refreshNews(env,"all"),refreshThreatDomains(env),resumeCrawlJobs(env),cleanup]).then(results=>{for(const r of results)if(r.status==="rejected")console.error("Scheduled Aeges backend task failed",r.reason);}));},
 async queue(batch,env,ctx){for(const message of batch.messages){const job=message.body||{};try{if(batch.queue==="aeges-downloads")await processDownload(env,job.downloadId,job.ownerId);else if(batch.queue==="aeges-crawl")await processCrawlStep(env,job.jobId,job.ownerId);else{message.ack();continue;}message.ack();}catch(error){console.error("Aeges queue task failed",batch.queue,error);message.retry();}}}
};
