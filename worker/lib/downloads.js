import {json,body,now,id,safeFetchUrl} from "./http.js";
const MAX_BYTES=500*1024*1024, PART_SIZE=8*1024*1024;
const ALLOWED=/^(image\/(jpeg|png|gif|webp|svg\+xml)|video\/(mp4|webm|avi|x-matroska|quicktime)|audio\/(mpeg|wav|ogg|mp4|flac)|application\/(pdf|zip|x-tar|gzip|json|xml|msword|epub\+zip|x-mobipocket-ebook|vnd\.openxmlformats-officedocument\..+|vnd\.ms-.+)|text\/(plain|html|csv)|application\/octet-stream)(?:;|$)/i;
const keyFor=(owner,id,name)=>owner+"/"+id+"/"+name;
async function fetchSafe(url,headers){let target=safeFetchUrl(url);if(!target)throw Error("Unsafe download URL");for(let i=0;i<5;i++){const r=await fetch(target.href,{headers,redirect:"manual",signal:AbortSignal.timeout(25000)});if([301,302,303,307,308].includes(r.status)){const location=r.headers.get("location");if(!location)throw Error("Invalid download redirect");target=safeFetchUrl(new URL(location,target).href);if(!target)throw Error("Unsafe download redirect blocked");continue;}return r;}throw Error("Download redirect limit exceeded");}
function filenameFrom(url,header){const m=(header||"").match(/filename\*?=(?:UTF-8''|["']?)([^;"']+)/i);let name=m?decodeURIComponent(m[1]):new URL(url).pathname.split("/").pop()||"download";return name.replace(/[\\/:*?"<>|\x00-\x1f]/g,"_").slice(0,180)||"download";}
function joinChunks(chunks,total){const out=new Uint8Array(total);let at=0;for(const c of chunks){out.set(c,at);at+=c.byteLength;}return out;}
async function setStatus(env,id,owner,status,extra={}){const fields=Object.keys(extra),sets=["status=?","updated_at=?",...fields.map(k=>k+"=?")];const vals=[status,now(),...fields.map(k=>extra[k]),id,owner];await env.DB.prepare("UPDATE download_jobs SET "+sets.join(",")+" WHERE id=? AND owner_id=?").bind(...vals).run();}
export async function processDownload(env,downloadId,ownerId){
 let row=await env.DB.prepare("SELECT * FROM download_jobs WHERE id=? AND owner_id=?").bind(downloadId,ownerId).first();
 if(!row||["cancelled","completed","failed","paused"].includes(row.status))return;
 if(!env.FILES){await setStatus(env,downloadId,ownerId,"failed",{error:"R2 storage is not configured"});return;}
 let offset=Number(row.bytes_downloaded)||0,parts=JSON.parse(row.parts_json||"[]"),key=keyFor(ownerId,downloadId,row.filename),upload;
 try{
  upload=row.upload_id?env.FILES.resumeMultipartUpload(key,row.upload_id):await env.FILES.createMultipartUpload(key);
  let headers={accept:"*/*","user-agent":"AegesBrowser/1.0"};if(offset)headers.Range="bytes="+offset+"-";
  let response=await fetchSafe(row.url,headers);
  if(offset&&response.status!==206){
   await upload.abort().catch(()=>{});offset=0;parts=[];upload=await env.FILES.createMultipartUpload(key);
   await env.DB.prepare("UPDATE download_jobs SET bytes_downloaded=0,parts_json='[]',upload_id=?,total_bytes=NULL WHERE id=? AND owner_id=?").bind(upload.uploadId,downloadId,ownerId).run();
   response=await fetchSafe(row.url,{"user-agent":"AegesBrowser/1.0"});
  }
  if(!response.ok)throw Error("Download returned HTTP "+response.status);
  const type=(response.headers.get("content-type")||"application/octet-stream").split(";")[0].trim();
  if(!ALLOWED.test(type+";"))throw Error("File type is not allowed: "+type);
  const length=Number(response.headers.get("content-length")||0),range=response.headers.get("content-range"),rangeTotal=range?Number(range.split("/").pop()):0,total=rangeTotal||((Number(row.total_bytes)||0)|| (offset+length));
  if(total>MAX_BYTES||offset+length>MAX_BYTES)throw Error("File exceeds 500 MB limit");
  await env.DB.prepare("UPDATE download_jobs SET status='downloading',mime_type=?,total_bytes=?,upload_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(type,total||null,upload.uploadId,now(),downloadId,ownerId).run();
  const reader=response.body.getReader();let chunks=[],buffered=0,partNo=parts.length?Math.max(...parts.map(p=>p.partNumber))+1:1;
  while(true){
   const state=await env.DB.prepare("SELECT status FROM download_jobs WHERE id=? AND owner_id=?").bind(downloadId,ownerId).first();
   if(!state||state.status==="cancelled"){await upload.abort().catch(()=>{});return;}
   if(state.status==="paused")return;
   const {done,value}=await reader.read();if(done)break;
   chunks.push(value);buffered+=value.byteLength;if(offset+buffered>MAX_BYTES)throw Error("File exceeds 500 MB limit");
   while(buffered>=PART_SIZE){
    const all=joinChunks(chunks,buffered),part=all.slice(0,PART_SIZE),remain=all.slice(PART_SIZE);
    const uploaded=await upload.uploadPart(partNo,part);parts.push({partNumber:partNo,etag:uploaded.etag});partNo++;offset+=part.byteLength;
    await env.DB.prepare("UPDATE download_jobs SET bytes_downloaded=?,parts_json=?,progress=?,updated_at=? WHERE id=? AND owner_id=?").bind(offset,JSON.stringify(parts),total?Math.min(99.9,offset/total*100):0,now(),downloadId,ownerId).run();
    chunks=remain.byteLength?[remain]:[];buffered=remain.byteLength;
    if(env.DOWNLOAD_QUEUE){await reader.cancel();await env.DOWNLOAD_QUEUE.send({downloadId,ownerId});return;}
   }
  }
  const state=await env.DB.prepare("SELECT status FROM download_jobs WHERE id=? AND owner_id=?").bind(downloadId,ownerId).first();
  if(!state||state.status==="cancelled"){await upload.abort().catch(()=>{});return;}
  if(state.status==="paused")return;
  if(buffered){const final=joinChunks(chunks,buffered),uploaded=await upload.uploadPart(partNo,final);parts.push({partNumber:partNo,etag:uploaded.etag});offset+=final.byteLength;}
  if(!parts.length){await upload.abort().catch(()=>{});await env.FILES.put(key,new Uint8Array(0),{httpMetadata:{contentType:type}});}
  else await upload.complete(parts.sort((a,b)=>a.partNumber-b.partNumber));
  await env.DB.prepare("UPDATE download_jobs SET status='completed',bytes_downloaded=?,total_bytes=?,progress=100,parts_json=?,updated_at=? WHERE id=? AND owner_id=?").bind(offset,total||offset,JSON.stringify(parts),now(),downloadId,ownerId).run();
 }catch(error){
  const state=await env.DB.prepare("SELECT status FROM download_jobs WHERE id=? AND owner_id=?").bind(downloadId,ownerId).first().catch(()=>null);
  if(state?.status==="paused"||state?.status==="cancelled")return;
  await setStatus(env,downloadId,ownerId,"failed",{error:String(error.message||error).slice(0,500)});
 }
}
export async function downloadRoutes(request,env,path,user,ctx){
 if(path==="/api/v1/downloads"&&request.method==="POST"){
  if(!env.FILES)return json({error:"Download storage binding is not configured."},503);
  const b=await body(request),u=safeFetchUrl(b.url);if(!u)return json({error:"Invalid or disallowed download URL"},400);
  const did=id(),t=now(),name=String(b.filename||filenameFrom(u.href,"")).slice(0,180);
  await env.DB.prepare("INSERT INTO download_jobs(id,owner_id,url,filename,file_type,status,created_at,updated_at) VALUES(?,?,?,?,?,'queued',?,?)").bind(did,user.user_id,u.href,name,String(b.fileType||"auto").slice(0,40),t,t).run();
  if(env.DOWNLOAD_QUEUE)await env.DOWNLOAD_QUEUE.send({downloadId:did,ownerId:user.user_id});else ctx.waitUntil(processDownload(env,did,user.user_id));
  return json({downloadId:did,status:"queued"});
 }
 const m=path.match(/^\/api\/v1\/downloads\/([\w-]+)(?:\/(file|pause|resume|cancel))?$/);
 if(m){
  let row=await env.DB.prepare("SELECT * FROM download_jobs WHERE id=? AND owner_id=?").bind(m[1],user.user_id).first();if(!row)return json({error:"Download not found"},404);
  if(m[2]==="pause"&&request.method==="POST"){if(!["queued","downloading"].includes(row.status))return json({status:row.status});await setStatus(env,m[1],user.user_id,"paused");return json({status:"paused"});}
  if(m[2]==="resume"&&request.method==="POST"){if(row.status!=="paused")return json({status:row.status});await setStatus(env,m[1],user.user_id,"queued");if(env.DOWNLOAD_QUEUE)await env.DOWNLOAD_QUEUE.send({downloadId:m[1],ownerId:user.user_id});else ctx.waitUntil(processDownload(env,m[1],user.user_id));return json({status:"queued"});}
  if(m[2]==="cancel"&&request.method==="POST"){if(["completed","cancelled","failed"].includes(row.status))return json({status:row.status});await setStatus(env,m[1],user.user_id,"cancelled");if(row.upload_id&&env.FILES){try{await env.FILES.resumeMultipartUpload(keyFor(user.user_id,m[1],row.filename),row.upload_id).abort();}catch{}}return json({status:"cancelled"});}
  if(m[2]==="file"&&request.method==="GET"){if(row.status!=="completed"||!row.object_key&&!row.filename||!env.FILES)return json({error:"File is not ready"},409);const obj=await env.FILES.get(keyFor(user.user_id,m[1],row.filename));if(!obj)return json({error:"Stored file not found"},404);return new Response(obj.body,{headers:{"content-type":row.mime_type||"application/octet-stream","content-disposition":'attachment; filename="'+row.filename.replace(/"/g,"")+'"',"content-length":String(obj.size),"cache-control":"private, no-store"}});}
  return json({id:row.id,url:row.url,filename:row.filename,fileType:row.file_type,status:row.status,progress:row.progress,downloadedSize:row.bytes_downloaded,totalSize:row.total_bytes,mimeType:row.mime_type,error:row.error});
 }
 if(path==="/api/v1/downloads"&&request.method==="GET"){const rows=await env.DB.prepare("SELECT id,url,filename,file_type,status,progress,bytes_downloaded,total_bytes,mime_type,error,created_at FROM download_jobs WHERE owner_id=? ORDER BY created_at DESC LIMIT 100").bind(user.user_id).all();return json({downloads:rows.results||[]});}
 return null;
}
