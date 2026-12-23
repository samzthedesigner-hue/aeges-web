import { requireSession } from "./auth.js";
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const ALLOWED={search_category:new Set(["all","general","programming","academic","books","news","social","education","images","videos"])};
export async function handleSettings(request,env,path){
  if(!env.DB)return json({error:"Backend database is not configured."},503);
  const session=await requireSession(request,env);if(!session)return json({error:"Unauthenticated."},401);
  if(path!=="/api/v1/settings")return json({error:"Settings route not found."},404);
  if(request.method==="GET"){
    const rows=await env.DB.prepare("SELECT setting_key,value_json,updated_at FROM user_settings WHERE user_id=?").bind(session.user_id).all();
    const settings={};for(const row of rows.results||[]){try{settings[row.setting_key]=JSON.parse(row.value_json);}catch{}}
    return json({settings});
  }
  if(request.method==="PUT"){
    const body=await request.json().catch(()=>null);
    if(!body||typeof body.key!=="string"||!Object.prototype.hasOwnProperty.call(ALLOWED,body.key)||!ALLOWED[body.key].has(body.value))return json({error:"Unsupported setting or value."},400);
    const now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT INTO user_settings(user_id,setting_key,value_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at")
      .bind(session.user_id,body.key,JSON.stringify(body.value),now).run();
    return json({key:body.key,value:body.value,updated_at:now});
  }
  return json({error:"Method not allowed."},405);
}
