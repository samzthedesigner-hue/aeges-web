import {json} from "./http.js";
const enc=encodeURIComponent;
async function get(url){const r=await fetch(url,{headers:{"user-agent":"AegesBrowser/1.0 (media search)","accept":"application/json"},signal:AbortSignal.timeout(9000)});if(!r.ok)throw Error("Search provider returned HTTP "+r.status);return r.json();}
export async function mediaSearchRoutes(request,path){
 if(!["/api/v1/search/images","/api/v1/search/videos"].includes(path))return null;
 const u=new URL(request.url),q=(u.searchParams.get("q")||"").trim(),limit=Math.min(40,Math.max(1,Number(u.searchParams.get("limit")||20)));
 if(!q)return json({error:"A search query is required."},400);
 if(path.endsWith("/images")){
  const settled=await Promise.allSettled([
   (async()=>{const d=await get("https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch="+enc(q)+"&srnamespace=6&format=json&srlimit="+limit);return(d.query?.search||[]).map(x=>{const name=x.title.replace(/^File:/,""),url="https://commons.wikimedia.org/wiki/Special:FilePath/"+enc(name);return{title:name,url,thumbnail:url,source:"wikimedia_commons",type:"image"};});})(),
   (async()=>{const d=await get("https://openlibrary.org/search.json?q="+enc(q)+"&limit="+limit);return(d.docs||[]).filter(x=>x.cover_i).map(x=>{const url="https://covers.openlibrary.org/b/id/"+x.cover_i+"-L.jpg";return{title:x.title,url,thumbnail:url,source:"openlibrary_cover",type:"image"};});})(),
   (async()=>{const d=await get("https://gutendex.com/books?search="+enc(q));return(d.results||[]).filter(x=>x.formats?.["image/jpeg"]).slice(0,limit).map(x=>({title:x.title,url:x.formats["image/jpeg"],thumbnail:x.formats["image/jpeg"],source:"gutenberg_cover",type:"image"}));})()
  ]);
  const images=settled.flatMap(x=>x.status==="fulfilled"?x.value:[]).slice(0,limit);
  return json({query:q,type:"images",total:images.length,images,providersSucceeded:settled.filter(x=>x.status==="fulfilled").length});
 }
 try{
  const d=await get("https://archive.org/advancedsearch.php?q="+enc(q)+"+AND+mediatype:(movies)&fl[]=identifier&fl[]=title&fl[]=description&rows="+limit+"&output=json");
  const videos=(d.response?.docs||[]).map(x=>({title:x.title||x.identifier,url:"https://archive.org/details/"+x.identifier,thumbnail:"https://archive.org/services/img/"+x.identifier,snippet:String(x.description||"").slice(0,300),source:"internet_archive_video",type:"video"}));
  return json({query:q,type:"videos",total:videos.length,videos});
 }catch(e){return json({query:q,type:"videos",videos:[],error:e.message||"Video search failed"},502);}
}
