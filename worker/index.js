const API_PREFIX = "/api/v1/";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

function isSameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  return !origin || origin === url.origin;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (!isSameOrigin(request, url)) {
      return json({ error: "Cross-origin API requests are not allowed." }, 403);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed." }, 405);
    }

    if (url.pathname === API_PREFIX + "health") {
      return json({
        ok: true,
        service: "browser-api",
        version: "0.1.0",
        timestamp: new Date().toISOString(),
      });
    }

    if (url.pathname === API_PREFIX + "search") {
      const query = (url.searchParams.get("q") || "").trim();
      if (!query) return json({ error: "A search query is required." }, 400);
      if (query.length > 500) return json({ error: "Search query is too long." }, 413);

      const destination = new URL("https://duckduckgo.com/");
      destination.searchParams.set("q", query);
      return new Response(null, {
        status: 302,
        headers: {
          "location": destination.href,
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
          "x-content-type-options": "nosniff",
        },
      });
    }

    return json({ error: "API route not found." }, 404);
  },
};
