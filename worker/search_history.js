import { requireSession } from "./auth.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export async function handleSearchHistory(request,env,path){
  if(!env.DB)return json({error:"Backend database is not configured."},503);
  const session=await requireSession(request,env);if(!session)return json({error:"Unauthenticated."},401);
  if(path==="/api/v1/search/history"&&request.method==="GET"){
    const rows=await env.DB.prepare("SELECT id,query,category,created_at FROM search_queries WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(session.user_id).all();
    return json({items:rows.results||[]});
  }
  if(path==="/api/v1/search/history"&&request.method==="POST"){
    const body=await request.json().catch(()=>null),query=typeof body?.query==="string"?body.query.trim():"",category=typeof body?.category==="string"?body.category:"all";
    const allowed=["all","general","programming","academic","books","news","social","education","images","videos"];
    if(!query||query.length>200||!allowed.includes(category))return json({error:"Invalid search history entry."},400);
    const id=crypto.randomUUID(),now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT INTO search_queries(id,user_id,query,category,created_at) VALUES(?,?,?,?,?)").bind(id,session.user_id,query,category,now).run();
    await env.DB.prepare("DELETE FROM search_queries WHERE user_id=? AND id NOT IN (SELECT id FROM search_queries WHERE user_id=? ORDER BY created_at DESC LIMIT 1000)").bind(session.user_id,session.user_id).run();
    return json({id,query,category,created_at:now},201);
  }
  if(path==="/api/v1/search/history"&&request.method==="DELETE"){
    await env.DB.prepare("DELETE FROM search_queries WHERE user_id=?").bind(session.user_id).run();return json({deleted:true});
  }
  const match=path.match(/^\/api\/v1\/search\/history\/([0-9a-f-]{36})$/i);
  if(match&&request.method==="DELETE"){
    const result=await env.DB.prepare("DELETE FROM search_queries WHERE id=? AND user_id=?").bind(match[1],session.user_id).run();
    return json({deleted:(result.meta?.changes||0)>0});
  }
  return json({error:"Search history route not found."},404);
}
