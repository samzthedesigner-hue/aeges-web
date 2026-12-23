import {json,body,now,id,sha256} from "./http.js";
const enc=new TextEncoder();
async function passwordHash(password,salt){const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:enc.encode(salt),iterations:310000,hash:"SHA-256"},material,256);return [...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,"0")).join("");}
const validEmail=e=>typeof e==="string"&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validPassword=p=>typeof p==="string"&&p.length>=10&&p.length<=256;
async function queueEmail(env,userId,email,template,token,origin){
 const hash=await sha256(token),t=now();
 await env.DB.prepare("INSERT INTO email_outbox(id,user_id,recipient,template,token_hash,created_at) VALUES(?,?,?,?,?,?)").bind(id(),userId,email,template,hash,t).run();
 await env.DB.prepare("INSERT INTO auth_tokens(id,user_id,token_hash,purpose,expires_at,created_at) VALUES(?,?,?,?,?,?)").bind(id(),userId,hash,template==="verify_email"?"verify_email":"reset_password",t+(template==="verify_email"?86400:1800),t).run();
 if(env.EMAIL_DELIVERY) {
  const link=new URL(template==="verify_email"?"/verify-email":"/reset-password",origin);link.searchParams.set("token",token);
  const res=await env.EMAIL_DELIVERY.fetch("https://email-delivery/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({to:email,subject:template==="verify_email"?"Verify your Aeges account":"Reset your Aeges password",text:link.href})});
  if(res.ok)await env.DB.prepare("UPDATE email_outbox SET sent_at=?,status='sent' WHERE id=?").bind(t,(await env.DB.prepare("SELECT id FROM email_outbox WHERE token_hash=?").bind(hash).first()).id).run();
 }
}
export async function authRoutes(request,env,path){
 const t=now(),method=request.method;
 if(path==="/api/v1/auth/register"&&method==="POST"){
  const b=await body(request),email=String(b.email||"").trim().toLowerCase(),password=b.password;
  if(!validEmail(email)||!validPassword(password))return json({error:"Provide a valid email and a password of at least 10 characters."},400);
  const salt=crypto.randomUUID()+crypto.randomUUID(),hash=await passwordHash(password,salt),uid=id();
  try{await env.DB.batch([env.DB.prepare("INSERT INTO auth_users(id,email,password_hash,password_salt,created_at,updated_at) VALUES(?,?,?,?,?,?)").bind(uid,email,hash,salt,t,t),env.DB.prepare("INSERT INTO users(id,created_at,updated_at) VALUES(?,?,?)").bind(uid,t,t)]);}catch{return json({error:"An account with this email may already exist."},409);}
  await queueEmail(env,uid,email,"verify_email",crypto.randomUUID()+crypto.randomUUID(),env.PUBLIC_APP_ORIGIN||new URL(request.url).origin);
  return json({status:"registered",userId:uid,email,verification:"pending",emailDelivery:env.EMAIL_DELIVERY?"submitted":"outbox_pending"});
 }
 if(path==="/api/v1/auth/verify-email"&&method==="POST"){
  const b=await body(request),hash=await sha256(String(b.token||"")),row=await env.DB.prepare("SELECT id,user_id FROM auth_tokens WHERE token_hash=? AND purpose='verify_email' AND consumed_at IS NULL AND expires_at>?").bind(hash,t).first();
  if(!row)return json({error:"Verification token is invalid or expired."},400);
  await env.DB.batch([env.DB.prepare("UPDATE auth_tokens SET consumed_at=? WHERE id=?").bind(t,row.id),env.DB.prepare("UPDATE auth_users SET email_verified=1,updated_at=? WHERE id=?").bind(t,row.user_id)]);
  return json({status:"verified"});
 }
 if(path==="/api/v1/auth/login"&&method==="POST"){
  const b=await body(request),email=String(b.email||"").trim().toLowerCase(),password=String(b.password||"");
  const u=await env.DB.prepare("SELECT id,email,password_hash,password_salt,email_verified,status FROM auth_users WHERE email=?").bind(email).first();
  if(!u||u.status!=="active"||await passwordHash(password,u.password_salt||"")!==u.password_hash)return json({error:"Invalid email or password."},401);
  if(!u.email_verified&&env.REQUIRE_VERIFIED_EMAIL==="true")return json({error:"Verify your email before signing in."},403);
  const token=crypto.randomUUID()+crypto.randomUUID(),sid=id(),expires=t+2592000,tokenHash=await sha256(token);
  await env.DB.batch([env.DB.prepare("INSERT INTO auth_sessions(id,user_id,token_hash,device_id,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?,?,?)").bind(sid,u.id,tokenHash,String(b.deviceId||""),t,expires,t),env.DB.prepare("UPDATE auth_users SET last_login_at=?,updated_at=? WHERE id=?").bind(t,t,u.id),env.DB.prepare("INSERT INTO relay_operations(id,user_id,operation_type,payload_json,created_at) VALUES(?,?,?,?,?)").bind(id(),u.id,"auth_login",JSON.stringify({email:u.email}),t)]);
  return json({token,tokenType:"Bearer",expiresAt:expires,user:{id:u.id,email:u.email,emailVerified:!!u.email_verified}});
 }
 if(path==="/api/v1/auth/logout"&&method==="POST"){const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");if(token)await env.DB.prepare("UPDATE auth_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL").bind(t,await sha256(token)).run();return json({status:"logged_out"});}
 if(path==="/api/v1/auth/me"&&method==="GET"){const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Authentication required"},401);const u=await env.DB.prepare("SELECT u.id,u.email,u.email_verified,u.created_at,u.last_login_at FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?").bind(await sha256(token),t).first();return u?json({user:{...u,emailVerified:!!u.email_verified}}):json({error:"Authentication required"},401);}
 if(path==="/api/v1/auth/password/change"&&method==="POST"){
  const b=await body(request),token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,""),sess=await env.DB.prepare("SELECT id,user_id FROM auth_sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?").bind(await sha256(token),t).first();
  if(!sess)return json({error:"Authentication required"},401);if(!validPassword(b.newPassword))return json({error:"New password must contain at least 10 characters."},400);
  const u=await env.DB.prepare("SELECT password_hash,password_salt FROM auth_users WHERE id=?").bind(sess.user_id).first();if(await passwordHash(String(b.currentPassword||""),u.password_salt)!==u.password_hash)return json({error:"Current password is incorrect."},403);
  const salt=crypto.randomUUID()+crypto.randomUUID(),hash=await passwordHash(b.newPassword,salt);
  await env.DB.batch([env.DB.prepare("UPDATE auth_users SET password_hash=?,password_salt=?,updated_at=? WHERE id=?").bind(hash,salt,t,sess.user_id),env.DB.prepare("UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL").bind(t,sess.user_id,sess.id)]);
  return json({status:"password_changed",otherSessionsRevoked:true});
 }
 if(path==="/api/v1/auth/password/reset/request"&&method==="POST"){const b=await body(request),email=String(b.email||"").trim().toLowerCase(),u=await env.DB.prepare("SELECT id,email FROM auth_users WHERE email=? AND status='active'").bind(email).first();if(u)await queueEmail(env,u.id,email,"reset_password",crypto.randomUUID()+crypto.randomUUID(),env.PUBLIC_APP_ORIGIN||new URL(request.url).origin);return json({status:"if_account_exists_reset_instructions_will_be_sent"});}
 if(path==="/api/v1/auth/password/reset"&&method==="POST"){
  const b=await body(request),hash=await sha256(String(b.token||""));if(!validPassword(b.newPassword))return json({error:"New password must contain at least 10 characters."},400);
  const row=await env.DB.prepare("SELECT id,user_id FROM auth_tokens WHERE token_hash=? AND purpose='reset_password' AND consumed_at IS NULL AND expires_at>?").bind(hash,t).first();if(!row)return json({error:"Reset token is invalid or expired."},400);
  const salt=crypto.randomUUID()+crypto.randomUUID(),pw=await passwordHash(b.newPassword,salt);
  await env.DB.batch([env.DB.prepare("UPDATE auth_tokens SET consumed_at=? WHERE id=?").bind(t,row.id),env.DB.prepare("UPDATE auth_users SET password_hash=?,password_salt=?,updated_at=? WHERE id=?").bind(pw,salt,t,row.user_id),env.DB.prepare("UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").bind(t,row.user_id)]);
  return json({status:"password_reset"});
 }
 return null;
}
