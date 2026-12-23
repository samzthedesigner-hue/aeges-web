const counters={hits:0,misses:0,writes:0,clears:0};
const keys=new Set();
export function cacheHit(key){counters.hits++;keys.add(key);}
export function cacheMiss(){counters.misses++;}
export function cacheWrite(key){counters.writes++;keys.add(key);}
export function cacheStats(){const total=counters.hits+counters.misses;return {...counters,known_keys:keys.size,hit_rate:total?counters.hits/total:0,scope:"current Worker isolate; not a global Cloudflare cache metric"};}
export async function clearAegesCaches(origin){
  const cache=globalThis.caches?.default;
  if(!cache){counters.clears++;keys.clear();return {deleted:0,available:false};}
  const paths=[
    "/__aeges-cache/news?category=all","/__aeges-cache/news?category=general","/__aeges-cache/news?category=technology","/__aeges-cache/news?category=science","/__aeges-cache/news?category=programming","/__aeges-cache/news?category=academic",
    "/__aeges-cache/adblock/hosts-v1","/__aeges-cache/security/openphish-v1","/__aeges-cache/security/phishing-domains-v1"
  ];
  let deleted=0;
  for(const path of paths){try{if(await cache.delete(new Request(new URL(path,origin))))deleted++;}catch{}}
  counters.clears++;keys.clear();
  return {deleted,available:true};
}
