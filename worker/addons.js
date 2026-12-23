import { requireSession } from "./auth.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
export async function handleAddons(request,env,path){
  if(!env.DB)return json({error:"Backend database is not configured."},503);
  const session=await requireSession(request,env);if(!session)return json({error:"Unauthenticated."},401);
  if(path==="/api/v1/addons"&&request.method==="GET"){
    const rows=await env.DB.prepare("SELECT a.id,a.name,a.description,a.version,a.permissions_json,a.builtin,COALESCE(ua.enabled,a.enabled_by_default) AS enabled FROM addons a LEFT JOIN user_addons ua ON ua.addon_id=a.id AND ua.user_id=? ORDER BY a.name").bind(session.user_id).all();
    return json({items:rows.results||[]});
  }
  const match=path.match(/^\/api\/v1\/addons\/([a-z0-9_-]+)\/toggle$/);
  if(match&&request.method==="POST"){
    const body=await request.json().catch(()=>null);
    if(typeof body?.enabled!=="boolean")return json({error:"enabled must be a boolean."},400);
    const addon=await env.DB.prepare("SELECT id FROM addons WHERE id=? AND builtin=1").bind(match[1]).first();
    if(!addon)return json({error:"Add-on not found."},404);
    const now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT INTO user_addons(user_id,addon_id,enabled,installed_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,addon_id) DO UPDATE SET enabled=excluded.enabled,updated_at=excluded.updated_at")
      .bind(session.user_id,match[1],body.enabled?1:0,now,now).run();
    return json({id:match[1],enabled:body.enabled});
  }
  return json({error:"Add-on route not found."},404);
}
