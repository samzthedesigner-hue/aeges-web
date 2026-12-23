const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const PASSWORD_ITERATIONS = 310000;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...headers
  }});

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const fromB64url = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return b64url(bytes);
}
async function deviceIdForUser(userId,androidId){
  if(typeof androidId!=="string"||!androidId||androidId.length>128)return null;
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(userId+":"+androidId));
  const hex=[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("").slice(0,32);
  return hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20,32);
}
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64url(salt), iterations: PASSWORD_ITERATIONS }, key, 256);
  return b64url(bits);
}
function validEmail(email) {
  return typeof email === "string" && email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function validPassword(password) {
  return typeof password === "string" && password.length >= 12 && password.length <= 256;
}
export async function checkRateLimit(request, env, scope, maximum) {
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const key=await digest(scope+":"+ip);
  const now=Math.floor(Date.now()/1000), window=900, cutoff=now-window;
  await env.DB.prepare("INSERT INTO auth_rate_limits(rate_key,window_started_at,attempts) VALUES(?,?,1) ON CONFLICT(rate_key) DO UPDATE SET attempts=CASE WHEN auth_rate_limits.window_started_at <= ? THEN 1 ELSE auth_rate_limits.attempts+1 END, window_started_at=CASE WHEN auth_rate_limits.window_started_at <= ? THEN excluded.window_started_at ELSE auth_rate_limits.window_started_at END")
    .bind(key,now,cutoff,cutoff).run();
  const row=await env.DB.prepare("SELECT attempts FROM auth_rate_limits WHERE rate_key=?").bind(key).first();
  return (row?.attempts||0)<=maximum;
}
export async function requireSession(request, env) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || token.length > 128) return null;
  const tokenHash = await digest(token);
  const now = Math.floor(Date.now() / 1000);
  return env.DB.prepare(`
    SELECT s.id AS session_id, s.user_id, u.email
    FROM auth_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).bind(tokenHash, now).first();
}
export async function handleAuth(request, env, path) {
  if (!env.DB) return json({ error: "Backend database is not configured." }, 503);
  if (request.method === "POST" && path === "/api/v1/auth/register") {
    if (!await checkRateLimit(request,env,"register",5)) return json({error:"Too many registration attempts. Try again in 15 minutes."},429);
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body?.password;
    if (!validEmail(email) || !validPassword(password)) return json({ error: "Provide a valid email and a password of 12–256 characters." }, 400);
    const exists = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (exists) return json({ error: "An account with this email already exists." }, 409);
    const id = crypto.randomUUID();
    const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await passwordHash(password, salt);
    const now = Math.floor(Date.now() / 1000);
    try{
      await env.DB.prepare("INSERT INTO users (id,email,password_hash,password_salt,created_at,updated_at,email_verified) VALUES (?,?,?,?,?,?,0)")
        .bind(id,email,hash,salt,now,now).run();
    }catch(error){
      if(String(error?.message||error).includes("users.email"))return json({error:"An account with this email already exists."},409);
      throw error;
    }
    return json({ user: { id, email, email_verified: false }, message: "Account created. Sign in to continue." }, 201);
  }
  if (request.method === "POST" && path === "/api/v1/auth/login") {
    if (!await checkRateLimit(request,env,"login",10)) return json({error:"Too many login attempts. Try again in 15 minutes."},429);
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body?.password;
    if (!validEmail(email) || typeof password !== "string" || password.length > 256) return json({ error: "Invalid email or password." }, 400);
    const user = await env.DB.prepare("SELECT id,email,password_hash,password_salt FROM users WHERE email = ?").bind(email).first();
    if (!user) { await passwordHash(password, b64url(new Uint8Array(16))); return json({ error: "Invalid email or password." }, 401); }
    const candidate = await passwordHash(password, user.password_salt);
    if (candidate !== user.password_hash) return json({ error: "Invalid email or password." }, 401);
    const token = randomToken();
    const now = Math.floor(Date.now() / 1000);
    const deviceId=await deviceIdForUser(user.id,body.android_id);
    await env.DB.prepare("INSERT INTO auth_sessions (id,user_id,token_hash,device_id,created_at,expires_at) VALUES (?,?,?,?,?,?)")
      .bind(crypto.randomUUID(),user.id,await digest(token),deviceId,now,now+SESSION_TTL_SECONDS).run();
    return json({ user: { id: user.id, email: user.email }, access_token: token, token_type: "Bearer", expires_in: SESSION_TTL_SECONDS });
  }
  if(request.method==="POST"&&path==="/api/v1/auth/change-password"){
    if(!await checkRateLimit(request,env,"password_change",5))return json({error:"Too many password-change attempts. Try again later."},429);
    const session=await requireSession(request,env);if(!session)return json({error:"Unauthenticated."},401);
    const body=await request.json().catch(()=>null),oldPassword=body?.old_password,newPassword=body?.new_password;
    if(typeof oldPassword!=="string"||oldPassword.length>256||!validPassword(newPassword))return json({error:"Provide the current password and a new password of 12–256 characters."},400);
    const user=await env.DB.prepare("SELECT password_hash,password_salt FROM users WHERE id=?").bind(session.user_id).first();
    if(!user||await passwordHash(oldPassword,user.password_salt)!==user.password_hash)return json({error:"Current password is incorrect."},401);
    const salt=b64url(crypto.getRandomValues(new Uint8Array(16))),hash=await passwordHash(newPassword,salt),now=Math.floor(Date.now()/1000);
    await env.DB.prepare("UPDATE users SET password_hash=?,password_salt=?,updated_at=? WHERE id=?").bind(hash,salt,now,session.user_id).run();
    await env.DB.prepare("DELETE FROM auth_sessions WHERE user_id=? AND id<>?").bind(session.user_id,session.session_id).run();
    return json({ok:true,message:"Password changed. Other signed-in devices have been signed out."});
  }
  if (request.method === "POST" && path === "/api/v1/auth/logout") {
    const session = await requireSession(request, env);
    if (!session) return json({ error: "Unauthenticated." }, 401);
    await env.DB.prepare("DELETE FROM auth_sessions WHERE id = ?").bind(session.session_id).run();
    return json({ ok: true });
  }
  if (request.method === "GET" && path === "/api/v1/auth/me") {
    const session = await requireSession(request, env);
    if (!session) return json({ error: "Unauthenticated." }, 401);
    return json({ user: { id: session.user_id, email: session.email } });
  }
  return json({ error: "Authentication route not found." }, 404);
}
