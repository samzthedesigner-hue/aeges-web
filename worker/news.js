import { cacheHit, cacheMiss, cacheWrite } from "./cache_metrics.js";
const FEEDS={
  general:[
    ["BBC News","https://feeds.bbci.co.uk/news/rss.xml"],
    ["Reuters","https://feeds.reuters.com/reuters/topNews"],
    ["Associated Press","https://apnews.com/rss"],
    ["NPR","https://feeds.npr.org/1001/rss.xml"],
    ["Al Jazeera","https://www.aljazeera.com/xml/rss/all.xml"],
    ["The Guardian","https://www.theguardian.com/world/rss"]
  ],
  technology:[
    ["Ars Technica","https://feeds.arstechnica.com/arstechnica/index"],
    ["The Verge","https://www.theverge.com/rss/index.xml"],
    ["TechCrunch","https://techcrunch.com/feed/"],
    ["Wired","https://www.wired.com/feed/rss"],
    ["Hacker News","https://hnrss.org/frontpage"],
    ["Lobsters","https://lobste.rs/rss"]
  ],
  science:[
    ["ScienceDaily","https://www.sciencedaily.com/rss/all.xml"],
    ["Nature","https://www.nature.com/nature.rss"],
    ["Science Magazine","https://www.sciencemag.org/rss/news_current.xml"],
    ["New Scientist","https://feeds.newscientist.com/science"]
  ],
  programming:[
    ["DEV Community","https://dev.to/feed"],
    ["freeCodeCamp","https://www.freecodecamp.org/news/rss"],
    ["GitHub Blog","https://github.blog/feed/"],
    ["Stack Overflow Blog","https://stackoverflow.blog/feed/"]
  ],
  academic:[
    ["arXiv Computer Science","https://export.arxiv.org/rss/cs"],
    ["arXiv Mathematics","https://export.arxiv.org/rss/math"],
    ["arXiv Physics","https://export.arxiv.org/rss/physics"],
    ["arXiv Quantitative Biology","https://export.arxiv.org/rss/q-bio"]
  ]
};
const clean=(s,max=500)=>String(s||"").replace(/<!\[CDATA\[|\]\]>/g,"").replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/\s+/g," ").trim().slice(0,max);
function tag(block,name){
  const re=new RegExp("<"+name+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+name+">","i");
  return block.match(re)?.[1]||"";
}
function parseFeed(xml,source,category){
  const blocks=[...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map(x=>x[2]);
  return blocks.slice(0,15).map(block=>{
    const title=clean(tag(block,"title"),240);
    let link=tag(block,"link");
    if(!link){const m=block.match(/<link[^>]+href=["']([^"']+)["']/i);link=m?.[1]||"";}
    link=clean(link,2048);
    const summary=clean(tag(block,"description")||tag(block,"summary")||tag(block,"content"),400);
    const published=clean(tag(block,"pubDate")||tag(block,"published")||tag(block,"updated"),100);
    try{const u=new URL(link);if(!["http:","https:"].includes(u.protocol))return null;}catch{return null;}
    if(!title||!link)return null;
    return {title,url:link,snippet:summary,published,source,category};
  }).filter(Boolean);
}
export async function getNews(category="all",limit=20,origin="https://aeges.invalid"){
  const cache=globalThis.caches?.default;
  const cacheKey=new Request(new URL("/__aeges-cache/news?category="+encodeURIComponent(category),origin));
  if(cache){const hit=await cache.match(cacheKey);if(hit){cacheHit(cacheKey.url);const cached=await hit.json();return cached.slice(0,limit);}cacheMiss();}else cacheMiss();
  const categories=category==="all"?Object.keys(FEEDS):[category];
  const selected=category==="all"
    ? categories.flatMap(c=>(FEEDS[c]||[]).slice(0,2).map(([source,url])=>({category:c,source,url})))
    : categories.flatMap(c=>(FEEDS[c]||[]).map(([source,url])=>({category:c,source,url})));
  const settled=await Promise.allSettled(selected.map(async feed=>{
    const response=await fetch(feed.url,{headers:{"user-agent":"AegesBrowser/0.3 (+https://github.com/samzthedesigner-hue/aeges-web)","accept":"application/rss+xml, application/atom+xml, application/xml, text/xml"},signal:AbortSignal.timeout(6000)});
    if(!response.ok)throw new Error("feed unavailable");
    const xml=await response.text();
    return parseFeed(xml,feed.source,feed.category);
  }));
  const items=[];
  for(const result of settled)if(result.status==="fulfilled")items.push(...result.value);
  const seen=new Set();
  const ordered=items.filter(x=>{const key=x.url.toLowerCase();if(seen.has(key))return false;seen.add(key);return true;})
    .sort((a,b)=>(Date.parse(b.published||"")||0)-(Date.parse(a.published||"")||0));
  if(cache){await cache.put(cacheKey,new Response(JSON.stringify(ordered),{headers:{"content-type":"application/json","cache-control":"public, max-age=900"}}));cacheWrite(cacheKey.url);}
  return ordered.slice(0,limit);
}
export async function getTrending(origin="https://aeges.invalid"){
  const items=await getNews("all",80,origin),counts=new Map();
  const stop=new Set(["about","after","again","could","their","there","these","those","where","which","while","would","today","from","with","into","over","more","than","this","that","have","will","your","what","when","been","were","says","said","news"]);
  for(const item of items)for(const word of item.title.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g)||[])if(!stop.has(word))counts.set(word,(counts.get(word)||0)+1);
  return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([topic,count])=>({topic,count}));
}
