import { handleAuth } from "./auth.js";
import { search, autocomplete } from "./search.js";
import { handleData } from "./data.js";
import { getNews, getTrending } from "./news.js";
import { handleCrawl } from "./crawl.js";
import { getAdBlockFilters } from "./adblock.js";
import { checkUrlSafety } from "./security.js";
import { handleAddons } from "./addons.js";
import { handleSettings } from "./settings.js";
import { searchImages, searchVideos } from "./media_search.js";
import { handleCache } from "./cache_api.js";
import { handleSearchHistory } from "./search_history.js";
import { enforceApiRateLimit } from "./rate_limit.js";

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
    const rateLimitResponse=await enforceApiRateLimit(request,env,url.pathname);
    if(rateLimitResponse)return rateLimitResponse;
    if (url.pathname.startsWith(API_PREFIX + "auth/")) return handleAuth(request, env, url.pathname);
    if (url.pathname === API_PREFIX + "crawl" || url.pathname.startsWith(API_PREFIX + "crawl/")) return handleCrawl(request, env, url.pathname);
    if (url.pathname === API_PREFIX + "addons" || url.pathname.startsWith(API_PREFIX + "addons/")) return handleAddons(request, env, url.pathname);
    if (url.pathname === API_PREFIX + "settings") return handleSettings(request, env, url.pathname);
    if (url.pathname === API_PREFIX + "cache/stats" || url.pathname === API_PREFIX + "cache/clear") return handleCache(request,env,url.pathname,url.origin);
    if (url.pathname === API_PREFIX + "search/history" || url.pathname.startsWith(API_PREFIX + "search/history/")) return handleSearchHistory(request,env,url.pathname);
    if (["/api/v1/bookmarks","/api/v1/history","/api/v1/reading-list","/api/v1/devices"].some(p => url.pathname === p || url.pathname.startsWith(p + "/"))) return handleData(request, env, url.pathname);
    if (url.pathname === API_PREFIX + "health" && (request.method === "GET" || request.method === "HEAD")) {
      return json({ ok: true, service: "aeges-browser-api", version: "0.4.0", timestamp: new Date().toISOString(), database: Boolean(env.DB) });
    }
    if (url.pathname === API_PREFIX + "news" && request.method === "GET") {
      const category=(url.searchParams.get("category")||"all").toLowerCase();
      const limit=Number(url.searchParams.get("limit")||20);
      if(!["all","general","technology","science","programming","academic"].includes(category)) return json({error:"Unsupported news category."},400);
      if(!Number.isInteger(limit)||limit<1||limit>50) return json({error:"limit must be an integer from 1 to 50."},400);
      const items=await getNews(category,limit,url.origin);
      return json({category,count:items.length,items});
    }
    if (url.pathname === API_PREFIX + "adblock/filters" && request.method === "GET") {
      try { return await getAdBlockFilters(url.origin); } catch { return json({error:"Filter lists are temporarily unavailable."},502); }
    }
    if (url.pathname === API_PREFIX + "news/trending" && request.method === "GET") {
      return json({topics:await getTrending(url.origin)});
    }
    if (url.pathname === API_PREFIX + "security/check-url" && request.method === "POST") {
      const body=await request.json().catch(()=>null);
      if(typeof body?.url!=="string"||body.url.length>2048)return json({error:"Provide a valid URL to check."},400);
      const result=await checkUrlSafety(body.url,url.origin);
      return json(result,result.status==="invalid"?400:200);
    }
    if (url.pathname === API_PREFIX + "search" && request.method === "GET") {
      const query = (url.searchParams.get("q") || "").trim();
      const type = (url.searchParams.get("type") || "all").toLowerCase();
      const limit = Number(url.searchParams.get("limit") || 20);
      if (!query) return json({ error: "A search query is required." }, 400);
      if (query.length > 300) return json({ error: "Search query is too long." }, 413);
      if (!["all","general","programming","academic","books","news","social","education","images","videos"].includes(type)) return json({ error: "Unsupported search category." }, 400);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return json({ error: "limit must be an integer from 1 to 50." }, 400);
      try {
        const results = type==="images" ? await searchImages(query,limit) : type==="videos" ? await searchVideos(query,limit) : await search(query,type,limit);
        return json({ query, type, count: results.length, results });
      } catch { return json({error:"Search providers are temporarily unavailable."},502); }
    }
    if (url.pathname === API_PREFIX + "autocomplete" && request.method === "GET") {
      const query=(url.searchParams.get("q")||"").trim();
      if(!query) return json({suggestions:[]});
      if(query.length>200) return json({error:"Search query is too long."},413);
      return json({query,suggestions:await autocomplete(query)});
    }
    return json({ error: "API route not found." }, 404);
  }
};
