export const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store",
    "x-content-type-options":"nosniff", "referrer-policy":"no-referrer", ...extra }
});
export const now = () => Math.floor(Date.now()/1000);
export const id = () => crypto.randomUUID();
export const sha256 = async value => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
};
export const body = async request => {
  const type=request.headers.get("content-type")||"";
  if(!type.includes("application/json")) throw new Error("Content-Type must be application/json");
  const raw=await request.text(); if(raw.length>1_000_000) throw new Error("Request body too large");
  return raw ? JSON.parse(raw) : {};
};
export const safeUrl = value => {
  try {
    const u=new URL(value);
    if(!["http:","https:"].includes(u.protocol) || u.username || u.password) return null;
    const h=u.hostname.toLowerCase();
    if(h==="localhost" || h.endsWith(".localhost") || h.endsWith(".local") ||
       h==="0.0.0.0" || h==="::1" || h.startsWith("127.") || h.startsWith("10.") ||
       h.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
       h==="169.254.169.254" || h.endsWith(".internal")) return null;
    return u;
  } catch { return null; }
};
export const safeFetchUrl = value => {
  const u=safeUrl(value); if(!u) return null;
  const host=u.hostname.replace(/^\[|\]$/g,"");
  if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":")) return null;
  return u;
};
export async function rateLimit(db,key,limit=120,window=60) {
  const t=now(), start=t-(t%window);
  await db.prepare("INSERT INTO request_limits(bucket_key,window_start,request_count) VALUES(?,?,1) ON CONFLICT(bucket_key) DO UPDATE SET request_count=CASE WHEN window_start=excluded.window_start THEN request_count+1 ELSE 1 END, window_start=excluded.window_start").bind(key,start).run();
  const row=await db.prepare("SELECT request_count FROM request_limits WHERE bucket_key=?").bind(key).first();
  return (row?.request_count||0)<=limit;
}
export async function authenticated(request,env) {
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token) return null;
  const hash=await sha256(token), t=now();
  const row=await env.DB.prepare("SELECT s.id AS session_id,s.device_id,u.id AS user_id,u.email,u.email_verified FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active'").bind(hash,t).first();
  if(row) env.DB.prepare("UPDATE auth_sessions SET last_seen_at=? WHERE id=?").bind(t,row.session_id).run();
  return row||null;
}
export const requireAuth = async (request,env) => {
 const user=await authenticated(request,env); return user ? {user} : {response:json({error:"Authentication required"},401)};
};
