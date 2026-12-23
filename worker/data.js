import { requireSession } from "./auth.js";

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{
  "content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"
}});
async function bodyOf(request) {
  const length=Number(request.headers.get("content-length")||0);
  if(length>8192) return null;
  return request.json().catch(()=>null);
}
function safeUrl(value) {
  try { const u=new URL(value); return (u.protocol==="https:"||u.protocol==="http:")&&u.username===""&&u.password===""&&value.length<=2048; }
  catch { return false; }
}
function idFrom(path,base) {
  const tail=path.slice(base.length);
  return tail && !tail.includes("/") && /^[a-zA-Z0-9_-]{1,80}$/.test(tail) ? tail : null;
}
export async function handleData(request,env,path) {
  if(!env.DB) return json({error:"Backend database is not configured."},503);
  const session=await requireSession(request,env);
  if(!session) return json({error:"Unauthenticated."},401);
  const now=Math.floor(Date.now()/1000);
  if(path==="/api/v1/bookmarks" && request.method==="GET") {
    const rows=await env.DB.prepare("SELECT id,title,url,folder,created_at,updated_at FROM bookmarks WHERE user_id=? ORDER BY updated_at DESC LIMIT 500").bind(session.user_id).all();
    return json({items:rows.results||[]});
  }
  if(path==="/api/v1/bookmarks" && request.method==="POST") {
    const b=await bodyOf(request);
    if(!b||typeof b.title!=="string"||b.title.length>500||!safeUrl(b.url)|| (b.folder!=null&&(typeof b.folder!=="string"||b.folder.length>120))) return json({error:"Invalid bookmark."},400);
    const id=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO bookmarks(id,user_id,title,url,folder,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,url) DO UPDATE SET title=excluded.title,folder=excluded.folder,updated_at=excluded.updated_at")
      .bind(id,session.user_id,b.title.trim()||b.url,b.url,b.folder||null,now,now).run();
    const row=await env.DB.prepare("SELECT id,title,url,folder,created_at,updated_at FROM bookmarks WHERE user_id=? AND url=?").bind(session.user_id,b.url).first();
    return json({item:row},201);
  }
  if(path.startsWith("/api/v1/bookmarks/") && request.method==="DELETE") {
    const id=idFrom(path,"/api/v1/bookmarks/");
    if(!id) return json({error:"Invalid bookmark id."},400);
    const result=await env.DB.prepare("DELETE FROM bookmarks WHERE id=? AND user_id=?").bind(id,session.user_id).run();
    return json({deleted:(result.meta?.changes||0)>0});
  }
  if(path==="/api/v1/history" && request.method==="GET") {
    const rows=await env.DB.prepare("SELECT id,title,url,visited_at FROM history_sync WHERE user_id=? ORDER BY visited_at DESC LIMIT 500").bind(session.user_id).all();
    return json({items:rows.results||[]});
  }
  if(path==="/api/v1/history" && request.method==="POST") {
    const b=await bodyOf(request);
    if(!b||!safeUrl(b.url)|| (b.title!=null&&(typeof b.title!=="string"||b.title.length>500))) return json({error:"Invalid history record."},400);
    const id=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO history_sync(id,user_id,title,url,visited_at) VALUES(?,?,?,?,?)").bind(id,session.user_id,b.title||null,b.url,now).run();
    await env.DB.prepare("DELETE FROM history_sync WHERE user_id=? AND id NOT IN (SELECT id FROM history_sync WHERE user_id=? ORDER BY visited_at DESC LIMIT 2000)").bind(session.user_id,session.user_id).run();
    return json({id,visited_at:now},201);
  }
  if(path==="/api/v1/history" && request.method==="DELETE") {
    await env.DB.prepare("DELETE FROM history_sync WHERE user_id=?").bind(session.user_id).run();
    return json({cleared:true});
  }
  if(path==="/api/v1/reading-list" && request.method==="GET") {
    const rows=await env.DB.prepare("SELECT id,title,url,saved_at,read_at FROM reading_list WHERE user_id=? ORDER BY saved_at DESC LIMIT 500").bind(session.user_id).all();
    return json({items:rows.results||[]});
  }
  if(path==="/api/v1/reading-list" && request.method==="POST") {
    const b=await bodyOf(request);
    if(!b||typeof b.title!=="string"||b.title.length>500||!safeUrl(b.url)) return json({error:"Invalid reading-list item."},400);
    const id=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO reading_list(id,user_id,title,url,saved_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,url) DO UPDATE SET title=excluded.title")
      .bind(id,session.user_id,b.title.trim()||b.url,b.url,now).run();
    const row=await env.DB.prepare("SELECT id,title,url,saved_at,read_at FROM reading_list WHERE user_id=? AND url=?").bind(session.user_id,b.url).first();
    return json({item:row},201);
  }
  if(path.startsWith("/api/v1/reading-list/")) {
    const id=idFrom(path,"/api/v1/reading-list/");
    if(!id) return json({error:"Invalid reading-list id."},400);
    if(request.method==="DELETE") {
      const result=await env.DB.prepare("DELETE FROM reading_list WHERE id=? AND user_id=?").bind(id,session.user_id).run();
      return json({deleted:(result.meta?.changes||0)>0});
    }
    if(request.method==="PATCH") {
      await env.DB.prepare("UPDATE reading_list SET read_at=? WHERE id=? AND user_id=?").bind(now,id,session.user_id).run();
      return json({updated:true});
    }
  }
  if(path==="/api/v1/devices" && request.method==="GET") {
    const rows=await env.DB.prepare("SELECT id,label,last_seen_at FROM devices WHERE user_id=? ORDER BY last_seen_at DESC").bind(session.user_id).all();
    return json({items:rows.results||[]});
  }
  if(path.startsWith("/api/v1/devices/") && request.method==="DELETE") {
    const id=idFrom(path,"/api/v1/devices/");
    if(!id) return json({error:"Invalid device id."},400);
    const device=await env.DB.prepare("SELECT id FROM devices WHERE id=? AND user_id=?").bind(id,session.user_id).first();
    if(!device)return json({deleted:false});
    await env.DB.prepare("DELETE FROM auth_sessions WHERE user_id=? AND device_id=?").bind(session.user_id,id).run();
    const result=await env.DB.prepare("DELETE FROM devices WHERE id=? AND user_id=?").bind(id,session.user_id).run();
    return json({deleted:(result.meta?.changes||0)>0});
  }
  if(path==="/api/v1/devices" && request.method==="POST") {
    const b=await bodyOf(request);
    if(!b||typeof b.id!=="string"||! /^[a-zA-Z0-9_-]{8,80}$/.test(b.id)||typeof b.label!=="string"||!b.label.trim()||b.label.length>120) return json({error:"Invalid device registration."},400);
    await env.DB.prepare("INSERT INTO devices(id,user_id,label,last_seen_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,last_seen_at=excluded.last_seen_at WHERE devices.user_id=excluded.user_id")
      .bind(b.id,session.user_id,b.label.trim(),now).run();
    return json({id:b.id,last_seen_at:now},201);
  }
  return json({error:"Data route not found."},404);
}
