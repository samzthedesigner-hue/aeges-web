import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const env = { ASSETS: { fetch: async () => new Response("asset") } };

test("health endpoint reports service identity", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/health"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service, "aeges-browser-api");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("search validates query, category and limit", async () => {
  assert.equal((await worker.fetch(new Request("https://browser.example/api/v1/search"),env)).status,400);
  assert.equal((await worker.fetch(new Request("https://browser.example/api/v1/search?q="+ "x".repeat(301)),env)).status,413);
  assert.equal((await worker.fetch(new Request("https://browser.example/api/v1/search?q=test&type=madeup"),env)).status,400);
  assert.equal((await worker.fetch(new Request("https://browser.example/api/v1/search?q=test&limit=100"),env)).status,400);
});

test("autocomplete handles an empty query without upstream calls", async () => {
  const response=await worker.fetch(new Request("https://browser.example/api/v1/autocomplete"),env);
  assert.deepEqual(await response.json(),{suggestions:[]});
});

test("API rejects cross-origin requests", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/health", {
    headers: { Origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 403);
});

test("unknown API routes return JSON 404", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/unknown"), env);
  assert.equal(response.status, 404);
});

test("non-API requests are served as static assets", async () => {
  const response = await worker.fetch(new Request("https://browser.example/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "asset");
});

test("private browser data routes require an authenticated account", async () => {
  const db={prepare:()=>({bind:()=>({first:async()=>null})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/bookmarks"),{...env,DB:db});
  assert.equal(response.status,401);
});

test("authentication routes fail closed when D1 is not configured", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "person@example.com", password: "correct horse battery" })
  }), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /database is not configured/i);
});

test("authentication routes reject cross-origin requests", async () => {
  const response = await worker.fetch(new Request("https://browser.example/api/v1/auth/login", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "content-type": "application/json" },
    body: JSON.stringify({ email: "person@example.com", password: "correct horse battery" })
  }), env);
  assert.equal(response.status, 403);
});

test("metasearch aggregates independent programming sources and tolerates failures", async () => {
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async (input)=>{
    const url=new URL(String(input));
    if(url.hostname==="api.stackexchange.com") return Response.json({items:[{title:"Java async patterns",link:"https://stackoverflow.com/questions/1",score:12,is_answered:true,tags:["java"]}]});
    if(url.hostname==="api.github.com") return Response.json({items:[{full_name:"sample/project",html_url:"https://github.com/sample/project",description:"Java project",stargazers_count:5,language:"Java",forks_count:1}]});
    if(url.hostname==="hn.algolia.com") return Response.json({hits:[{objectID:"2",title:"Java discussion",url:"https://example.org/java",points:4,author:"reader",num_comments:2}]});
    if(url.hostname==="dev.to") return Response.json([]);
    if(url.hostname==="registry.npmjs.org") return Response.json({objects:[]});
    if(url.hostname==="pypi.org") return new Response("missing",{status:404});
    return new Response("unexpected upstream",{status:502});
  };
  try {
    const response=await worker.fetch(new Request("https://browser.example/api/v1/search?q=java&type=programming&limit=10"),env);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.type,"programming");
    assert.equal(body.count,3);
    assert.ok(body.results.some(x=>x.source==="stackoverflow"));
    assert.ok(body.results.some(x=>x.source==="github"));
    assert.ok(body.results.some(x=>x.source==="hackernews"));
  } finally { globalThis.fetch=originalFetch; }
});

test("news endpoint aggregates allowlisted RSS feeds and validates categories", async () => {
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async (input)=>{
    const url=new URL(String(input));
    if(url.hostname==="feeds.arstechnica.com") return new Response("<rss><channel><item><title>Technology update</title><link>https://news.example/one</link><description>Research and software</description><pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>",{headers:{"content-type":"application/rss+xml"}});
    return new Response("upstream unavailable",{status:503});
  };
  try {
    const response=await worker.fetch(new Request("https://browser.example/api/v1/news?category=technology&limit=10"),env);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.count,1);
    assert.equal(body.items[0].source,"Ars Technica");
    assert.equal((await worker.fetch(new Request("https://browser.example/api/v1/news?category=unknown"),env)).status,400);
  } finally {globalThis.fetch=originalFetch;}
});

test("crawl endpoint rejects missing database and unauthenticated callers", async () => {
  const missing=await worker.fetch(new Request("https://browser.example/api/v1/crawl",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:"https://example.com"})}),env);
  assert.equal(missing.status,503);
  const db={prepare:()=>({bind:()=>({first:async()=>null})})};
  const unauth=await worker.fetch(new Request("https://browser.example/api/v1/crawl",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:"https://example.com"})}),{...env,DB:db});
  assert.equal(unauth.status,401);
});

test("crawl endpoint refuses non-public URL targets", async () => {
  const db={prepare:()=>({bind:()=>({first:async()=>({session_id:"s",user_id:"u",email:"person@example.com"})})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/crawl",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer test-token"},body:JSON.stringify({url:"http://127.0.0.1/admin"})}),{...env,DB:db});
  assert.equal(response.status,400);
});

test("ad-block endpoint returns validated domains from the filter source", async () => {
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async()=>new Response("# test list\n0.0.0.0 ads.example tracker.example\n127.0.0.1 localhost\n");
  try {
    const response=await worker.fetch(new Request("https://browser.example/api/v1/adblock/filters"),env);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.ok(body.domains.includes("ads.example"));
    assert.ok(body.domains.includes("tracker.example"));
    assert.ok(!body.domains.includes("localhost"));
    assert.ok(!body.domains.includes("0.0.0.0"));
  } finally {globalThis.fetch=originalFetch;}
});

test("site safety endpoint reports a known phishing URL", async () => {
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(input)=>{
    const url=new URL(String(input));
    if(url.hostname==="openphish.com")return new Response("https://phish.example/login\n");
    if(url.hostname==="raw.githubusercontent.com")return new Response("phish.example\n");
    return new Response("unexpected",{status:500});
  };
  try{
    const response=await worker.fetch(new Request("https://browser.example/api/v1/security/check-url",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:"https://phish.example/login"})}),env);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.safe,false);
    assert.equal(body.status,"known_malicious");
  }finally{globalThis.fetch=originalFetch;}
});

test("add-on catalogue requires an authenticated account", async () => {
  const db={prepare:()=>({bind:()=>({first:async()=>null})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/addons"),{...env,DB:db});
  assert.equal(response.status,401);
});

test("account settings require an authenticated session", async () => {
  const db={prepare:()=>({bind:()=>({first:async()=>null})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/settings"),{...env,DB:db});
  assert.equal(response.status,401);
});

test("image and video search endpoints normalize media results", async () => {
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(input)=>{
    const url=new URL(String(input));
    if(url.hostname==="commons.wikimedia.org")return Response.json({query:{pages:{"1":{title:"File:Sample image.jpg",imageinfo:[{thumburl:"https://upload.wikimedia.org/sample.jpg",descriptionurl:"https://commons.wikimedia.org/wiki/File:Sample_image.jpg",extmetadata:{ImageDescription:{value:"A sample image"}}}]}}}});
    if(url.hostname==="api.dailymotion.com")return Response.json({list:[{id:"v1",title:"Sample video",description:"A sample clip",url:"https://www.dailymotion.com/video/v1",thumbnail_url:"https://example.org/thumb.jpg",duration:60}]});
    return new Response("unexpected",{status:502});
  };
  try{
    const images=await worker.fetch(new Request("https://browser.example/api/v1/search?q=sample&type=images"),env);
    const imageBody=await images.json();
    assert.equal(imageBody.count,1);
    assert.equal(imageBody.results[0].source,"wikimedia_commons");
    const videos=await worker.fetch(new Request("https://browser.example/api/v1/search?q=sample&type=videos"),env);
    const videoBody=await videos.json();
    assert.equal(videoBody.count,1);
    assert.equal(videoBody.results[0].source,"dailymotion");
  }finally{globalThis.fetch=originalFetch;}
});

test("cache management endpoints require an authenticated account", async () => {
  const db={prepare:()=>({bind:()=>({first:async()=>null})})};
  const stats=await worker.fetch(new Request("https://browser.example/api/v1/cache/stats"),{...env,DB:db});
  assert.equal(stats.status,401);
  const clear=await worker.fetch(new Request("https://browser.example/api/v1/cache/clear",{method:"POST"}),{...env,DB:db});
  assert.equal(clear.status,401);
});

test("all-category metasearch fans out across the configured public adapters", async () => {
  const originalFetch=globalThis.fetch,hosts=new Set();
  globalThis.fetch=async(input)=>{
    hosts.add(new URL(String(input)).hostname);
    return Response.json({});
  };
  try{
    const response=await worker.fetch(new Request("https://browser.example/api/v1/search?q=distributed+systems&type=all&limit=10"),env);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.type,"all");
    assert.ok(hosts.has("api.crossref.org"));
    assert.ok(hosts.has("crates.io"));
    assert.ok(hosts.has("api.openaire.eu"));
    assert.ok(hosts.has("api.dailymotion.com")===false);
    assert.ok(hosts.size>=25);
  }finally{globalThis.fetch=originalFetch;}
});

test("search history requires an authenticated account", async () => {
  const db={prepare:()=>({bind:()=>({first:async()=>null})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/search/history"),{...env,DB:db});
  assert.equal(response.status,401);
});

test("public search requests are rate limited per IP when D1 is configured", async () => {
  const now=Math.floor(Date.now()/1000);
  const db={prepare:()=>({bind:()=>({first:async()=>({request_count:41,window_started_at:now}),run:async()=>({})})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/search?q=test",{headers:{"CF-Connecting-IP":"203.0.113.10"}}),{...env,DB:db});
  assert.equal(response.status,429);
  assert.ok(Number(response.headers.get("retry-after"))>=1);
});

test("removing a registered device revokes its account sessions", async () => {
  const calls=[],now=Math.floor(Date.now()/1000);
  const db={prepare:(sql)=>({bind:(...args)=>({
    first:async()=>{
      if(sql.includes("api_rate_limits"))return {request_count:1,window_started_at:now};
      if(sql.includes("auth_sessions")&&sql.includes("JOIN users"))return {user_id:"user-1"};
      if(sql.includes("FROM devices"))return {id:"device-1"};
      return null;
    },
    run:async()=>{calls.push({sql,args});return {meta:{changes:1}};}
  })})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/devices/device-1",{method:"DELETE",headers:{authorization:"Bearer test-token","CF-Connecting-IP":"203.0.113.11"}}),{...env,DB:db});
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(body.deleted,true);
  assert.ok(calls.some(call=>call.sql.includes("DELETE FROM auth_sessions")&&call.sql.includes("device_id")));
});

test("ported AEGIS general search adapters parse DuckDuckGo and Mojeek results", async () => {
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(input)=>{
    const url=new URL(String(input));
    if(url.hostname==="html.duckduckgo.com")return new Response('<div class="result"><a class="result__a" href="https://example.com/ddg">DuckDuckGo sample</a><a class="result__snippet">Search snippet</a></div>');
    if(url.hostname==="www.mojeek.com")return new Response('<ul><li class="result"><h2><a href="https://example.com/mojeek">Mojeek sample</a></h2><p class="s">Mojeek snippet</p></li></ul>');
    if(url.hostname==="searx.be"||url.hostname==="search.sapti.me"||url.hostname==="searx.tiekoetter.com")return Response.json({results:[]});
    return Response.json({});
  };
  try{
    const response=await worker.fetch(new Request("https://browser.example/api/v1/search?q=sample&type=general&limit=20"),env);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.ok(body.results.some(x=>x.source==="duckduckgo"));
    assert.ok(body.results.some(x=>x.source==="mojeek"));
  }finally{globalThis.fetch=originalFetch;}
});

test("password changes require an authenticated account session", async () => {
  const now=Math.floor(Date.now()/1000);
  const db={prepare:()=>({bind:()=>({first:async()=>({request_count:1,window_started_at:now}),run:async()=>({})})})};
  const response=await worker.fetch(new Request("https://browser.example/api/v1/auth/change-password",{method:"POST",headers:{"content-type":"application/json","CF-Connecting-IP":"203.0.113.12"},body:JSON.stringify({old_password:"old-password",new_password:"new-password-123"})}),{...env,DB:db});
  assert.equal(response.status,401);
});
