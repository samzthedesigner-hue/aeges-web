const enc=encodeURIComponent;
const clean=(s,max=400)=>String(s||"").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim().slice(0,max);
async function getJson(url){
  const response=await fetch(url,{headers:{"accept":"application/json","user-agent":"AegesBrowser/0.3"},signal:AbortSignal.timeout(7000)});
  if(!response.ok)throw new Error("Media source unavailable.");
  return response.json();
}
function safeUrl(value){try{const u=new URL(value);return u.protocol==="https:"||u.protocol==="http:"?u.href:null;}catch{return null;}}
export async function searchImages(query,limit=20){
  const url="https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch="+enc(query)+"&gsrnamespace=6&gsrlimit="+Math.min(50,limit)+"&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=640&format=json&origin=*";
  const data=await getJson(url);
  return Object.values(data.query?.pages||{}).map(page=>{
    const info=page.imageinfo?.[0]||{},image=safeUrl(info.thumburl||info.url),pageUrl=safeUrl(info.descriptionurl);
    if(!image||!pageUrl)return null;
    const description=info.extmetadata?.ImageDescription?.value||info.extmetadata?.ObjectName?.value||"";
    return {title:clean(page.title.replace(/^File:/,""),240),url:pageUrl,snippet:clean(description),source:"wikimedia_commons",type:"image",metadata:{image}};
  }).filter(Boolean).slice(0,limit);
}
export async function searchVideos(query,limit=20){
  try{
    const data=await getJson("https://api.dailymotion.com/videos?search="+enc(query)+"&limit="+Math.min(50,limit)+"&fields=id,title,description,url,thumbnail_url,created_time,duration");
    const results=(data.list||[]).map(v=>{
      const url=safeUrl(v.url),image=safeUrl(v.thumbnail_url);
      if(!url)return null;
      return {title:clean(v.title,240),url,snippet:clean(v.description),source:"dailymotion",type:"video",metadata:{image,duration:v.duration,created_at:v.created_time}};
    }).filter(Boolean);
    if(results.length)return results;
  }catch{}
  const data=await getJson("https://archive.org/advancedsearch.php?q="+enc("mediatype:movies AND ("+query+")")+"&fl[]=identifier&fl[]=title&fl[]=description&rows="+Math.min(50,limit)+"&output=json");
  return (data.response?.docs||[]).map(v=>{
    const url="https://archive.org/details/"+encodeURIComponent(v.identifier);
    return {title:clean(v.title||v.identifier,240),url,snippet:clean(v.description),source:"internet_archive","type":"video",metadata:{image:"https://archive.org/services/img/"+encodeURIComponent(v.identifier)}};
  }).filter(Boolean).slice(0,limit);
}
