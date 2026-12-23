const OPENPHISH="https://openphish.com/feed.txt";
async function openPhishMatch(url,origin){
  const cache=globalThis.caches?.default;
  const key=new Request(new URL("/__aeges-cache/security/openphish-v1",origin));
  let text;
  if(cache){const hit=await cache.match(key);if(hit)text=await hit.text();}
  if(!text){
    const response=await fetch(OPENPHISH,{signal:AbortSignal.timeout(7000),headers:{"accept":"text/plain"}});
    if(!response.ok)throw new Error("Phishing feed unavailable.");
    text=await response.text();
    if(text.length>3000000)throw new Error("Phishing feed exceeded size limit.");
    if(cache)await cache.put(key,new Response(text,{headers:{"content-type":"text/plain","cache-control":"public, max-age=1800"}}));
  }
  const candidate=url.href.replace(/\/$/,"").toLowerCase();
  const host=url.hostname.toLowerCase();
  return text.split(/\r?\n/).some(line=>{
    const entry=line.trim().toLowerCase().replace(/\/$/,"");
    if(!entry||entry.startsWith("#"))return false;
    try{const u=new URL(entry);return u.href.replace(/\/$/,"")===candidate||u.hostname===host;}catch{return false;}
  });
}
async function urlHausMatch(url){
  const response=await fetch("https://urlhaus-api.abuse.ch/v1/url/",{
    method:"POST",headers:{"content-type":"application/x-www-form-urlencoded","accept":"application/json"},
    body:new URLSearchParams({url:url.href}),signal:AbortSignal.timeout(6000)
  });
  if(!response.ok)throw new Error("URLhaus unavailable.");
  const data=await response.json();
  return data.query_status==="ok";
}
export async function checkUrlSafety(raw,origin){
  let url;
  try{url=new URL(raw);if(!["http:","https:"].includes(url.protocol)||url.username||url.password||raw.length>2048)throw new Error();}catch{return {url:raw,safe:null,status:"invalid",checked_sources:[],message:"Only valid HTTP or HTTPS URLs can be checked."};}
  const results=await Promise.allSettled([openPhishMatch(url,origin),urlHausMatch(url)]);
  const checked=[],matches=[];
  if(results[0].status==="fulfilled"){checked.push("OpenPhish");if(results[0].value)matches.push("OpenPhish");}
  if(results[1].status==="fulfilled"){checked.push("URLhaus");if(results[1].value)matches.push("URLhaus");}
  if(matches.length)return {url:url.href,safe:false,status:"known_malicious",checked_sources:checked,matches,message:"This URL appears in a known threat feed. Do not open it."};
  if(!checked.length)return {url:url.href,safe:null,status:"unavailable",checked_sources:[],message:"Threat feeds are unavailable. Safety could not be determined."};
  return {url:url.href,safe:true,status:"no_match",checked_sources:checked,matches:[],message:"No match was found in the checked threat feeds. This is not a guarantee that the site is safe."};
}
