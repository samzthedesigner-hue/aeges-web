import { requireSession } from "./auth.js";
import { cacheStats, clearAegesCaches } from "./cache_metrics.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function handleCache(request,env,path,origin){
  if(!env.DB)return json({error:"Backend database is not configured."},503);
  const session=await requireSession(request,env);if(!session)return json({error:"Unauthenticated."},401);
  if(path==="/api/v1/cache/stats"&&request.method==="GET")return json({stats:cacheStats()});
  if(path==="/api/v1/cache/clear"&&request.method==="POST")return json({result:await clearAegesCaches(origin),stats:cacheStats()});
  return json({error:"Cache route not found."},404);
}
