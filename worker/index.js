import { handleAuth } from "./auth.js";

const API_PREFIX = "/api/v1/";
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'"
  }});
}
function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  return !origin || origin === url.origin;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!sameOrigin(request, url)) return json({ error: "Cross-origin API requests are not allowed." }, 403);
    if (url.pathname.startsWith(API_PREFIX + "auth/")) return handleAuth(request, env, url.pathname);
    if (url.pathname === API_PREFIX + "health" && (request.method === "GET" || request.method === "HEAD")) {
      return json({ ok: true, service: "aeges-browser-api", version: "0.2.0", timestamp: new Date().toISOString(), database: Boolean(env.DB) });
    }
    if (url.pathname === API_PREFIX + "search" && request.method === "GET") {
      const query = (url.searchParams.get("q") || "").trim();
      if (!query) return json({ error: "A search query is required." }, 400);
      if (query.length > 500) return json({ error: "Search query is too long." }, 413);
      const destination = new URL("https://duckduckgo.com/");
      destination.searchParams.set("q", query);
      return Response.redirect(destination.href, 302);
    }
    return json({ error: "API route not found." }, 404);
  }
};
