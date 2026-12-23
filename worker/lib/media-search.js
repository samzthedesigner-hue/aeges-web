import {json} from "./http.js";
const esc=s=>encodeURIComponent(s);
function clean(s){return(s||"").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g," ").trim();}
export async function mediaSearchRoutes(request,path){
 if(!["/api/v1/search/images","/api/v1/search/videos"].includes(path))return null;
 const q=(new URL(request.url).searchParams.get("q")||"").trim();if(!q)return json({error:"A search query is required."},400);
 const mode=path.endsWith("/images")?"images":"videos",url="https://html.duckduckgo.com/html/?q="+esc(q)+"&iax="+mode+"&ia="+mode;
 try{
  const r=await fetch(url,{headers:{"user-agent":"Mozilla/5.0 AegesBrowser/1.0","accept":"text/html"},signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw Error("Search provider unavailable");
  const html=await r.text(),items=[];
  const anchors=[...html.matchAll(/<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  for(const a of anchors.slice(0,25)){
   const href=a[1].startsWith("//")?"https:"+a[1]:a[1],title=clean(a[2]);
   if(mode==="images"){
    const image=html.match(/<img[^>]+class=["'][^"']*result__icon[^"']*["'][^>]+src=["']([^"']+)/i)?.[1]||"";
    items.push({title,url:href,thumbnail:image,source:"duckduckgo",type:"image"});
   }else items.push({title,url:href,thumbnail:null,source:"duckduckgo",type:"video"});
  }
  return json({query:q,type:mode,total:items.length,[mode]:items});
 }catch(e){return json({query:q,type:mode,[mode]:[],error:e.message||"Search failed"},502);}
}
