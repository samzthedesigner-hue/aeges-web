import { cacheHit, cacheMiss, cacheWrite } from "./cache_metrics.js";
const SOURCE="https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts";
export async function getAdBlockFilters(origin="https://aeges.invalid"){
  const cache=globalThis.caches?.default;
  const key=new Request(new URL("/__aeges-cache/adblock/hosts-v1",origin));
  if(cache){const hit=await cache.match(key);if(hit){cacheHit(key.url);return hit;}cacheMiss();}else cacheMiss();
  const response=await fetch(SOURCE,{headers:{"accept":"text/plain"},signal:AbortSignal.timeout(9000)});
  if(!response.ok)throw new Error("Filter source unavailable.");
  const text=await response.text();
  if(text.length>2500000)throw new Error("Filter source exceeded size limit.");
  const domains=new Set();
  for(const line of text.split(/\r?\n/)){
    const clean=line.trim();
    if(!clean||clean.startsWith("#"))continue;
    const parts=clean.split(/\s+/);
    if(parts.length<2||!["0.0.0.0","127.0.0.1","::"].includes(parts[0]))continue;
    for(const candidate of parts.slice(1)){
      const host=candidate.toLowerCase().replace(/^\.+|\.+$/g,"");
      if(host==="localhost"||host==="localhost.localdomain"||host.endsWith(".local")||host.endsWith(".localhost")||/^\d{1,3}(\.\d{1,3}){3}$/.test(host))continue;
      if(host.length<=253&&/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(host))domains.add(host);
      if(domains.size>=60000)break;
    }
    if(domains.size>=60000)break;
  }
  const payload={source:SOURCE,updated_at:new Date().toISOString(),count:domains.size,domains:[...domains]};
  const result=new Response(JSON.stringify(payload),{headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=43200","x-content-type-options":"nosniff"}});
  if(cache){await cache.put(key,result.clone());cacheWrite(key.url);}
  return result;
}
