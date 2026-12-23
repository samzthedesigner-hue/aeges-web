package com.luminalabs.aeges;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class AegesApiClient {
    public interface Callback { void complete(JSONObject data, String error); }
    private static final String PREFS="aeges_backend";
    private final Context context;
    private final SharedPreferences prefs;
    private final ExecutorService io=Executors.newFixedThreadPool(3);
    private final Handler main=new Handler(Looper.getMainLooper());
    private final String deviceId;
    public AegesApiClient(Context c) {
        context=c.getApplicationContext();prefs=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
        String d=prefs.getString("device_id",null);
        if(d==null){d=UUID.randomUUID().toString();prefs.edit().putString("device_id",d).apply();}
        deviceId=d;
    }
    public String getBackendUrl(){return prefs.getString("backend_url","");}
    public boolean isConfigured(){return !getBackendUrl().isEmpty();}
    public boolean isSignedIn(){return !getToken().isEmpty();}
    public String getDeviceId(){return deviceId;}
    public void setBackendUrl(String value){String v=value==null?"":value.trim();if(!v.isEmpty()){if(!v.startsWith("https://"))throw new IllegalArgumentException("Use the HTTPS Cloudflare Worker URL.");while(v.endsWith("/"))v=v.substring(0,v.length()-1);}prefs.edit().putString("backend_url",v).apply();}
    public void saveToken(String token) throws Exception {
        if(token==null||token.isEmpty()){prefs.edit().remove("session_token").remove("user_id").apply();return;}
        byte[] encrypted=VaultCrypto.encrypt(token.getBytes(StandardCharsets.UTF_8));
        prefs.edit().putString("session_token",Base64.encodeToString(encrypted,Base64.NO_WRAP)).apply();
        java.util.Arrays.fill(encrypted,(byte)0);
    }
    private String getToken(){
        try{String raw=prefs.getString("session_token","");if(raw.isEmpty())return "";byte[] bytes=Base64.decode(raw,Base64.NO_WRAP);byte[] clear=VaultCrypto.decrypt(bytes);String token=new String(clear,StandardCharsets.UTF_8);java.util.Arrays.fill(clear,(byte)0);return token;}
        catch(Exception e){return "";}
    }
    public void request(String method,String path,JSONObject payload,Callback callback){
        io.execute(()->{
            JSONObject result=null;String error=null;HttpURLConnection c=null;
            try{
                if(!isConfigured())throw new IOException("Set the Cloudflare backend URL in Aeges settings first.");
                URL url=new URL(getBackendUrl()+path);c=(HttpURLConnection)url.openConnection();c.setRequestMethod(method);c.setConnectTimeout(12000);c.setReadTimeout(20000);c.setRequestProperty("Accept","application/json");c.setRequestProperty("X-Client-ID",deviceId);
                String token=getToken();if(!token.isEmpty())c.setRequestProperty("Authorization","Bearer "+token);
                if(payload!=null){c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json; charset=utf-8");try(OutputStream out=c.getOutputStream()){out.write(payload.toString().getBytes(StandardCharsets.UTF_8));}}
                int status=c.getResponseCode();InputStream stream=status>=400?c.getErrorStream():c.getInputStream();StringBuilder text=new StringBuilder();
                if(stream!=null)try(BufferedReader reader=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))){String line;while((line=reader.readLine())!=null)text.append(line);}
                result=text.length()>0?new JSONObject(text.toString()):new JSONObject();
                if(status<200||status>=300)error=result.optString("error","Backend returned HTTP "+status);
            }catch(Exception e){error=e.getMessage()==null?"Backend request failed":e.getMessage();}
            finally{if(c!=null)c.disconnect();}
            JSONObject finalResult=result;String finalError=error;main.post(()->{if(callback!=null)callback.complete(finalResult,finalError);});
        });
    }
    public void login(String email,String password,Callback cb){
        try{JSONObject b=new JSONObject().put("email",email).put("password",password).put("deviceId",deviceId);
            request("POST","/api/v1/auth/login",b,(data,error)->{String authError=error;if(authError==null)try{saveToken(data.optString("token"));prefs.edit().putString("user_id",data.optJSONObject("user").optString("id")).apply();try{pushEvent("auth",new JSONObject().put("action","login"));}catch(Exception ignored){}registerDevice();}catch(Exception e){authError=e.getMessage();}if(cb!=null)cb.complete(data,authError);});
        }catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}
    }
    public void register(String email,String password,Callback cb){try{request("POST","/api/v1/auth/register",new JSONObject().put("email",email).put("password",password),cb);}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void logout(Callback cb){try{org.json.JSONArray events=new org.json.JSONArray().put(new JSONObject().put("type","auth").put("payload",new JSONObject().put("action","logout")).put("createdAt",System.currentTimeMillis()/1000));pushEvents(events,(ignored,pushError)->finishLogout(cb));}catch(Exception e){finishLogout(cb);}}
    private void finishLogout(Callback cb){request("POST","/api/v1/auth/logout",new JSONObject(),(data,error)->{try{saveToken("");}catch(Exception ignored){}if(cb!=null)cb.complete(data,error);});}
    public void registerDevice(){try{request("POST","/api/v1/register",new JSONObject().put("clientId",deviceId).put("label","Aeges Android").put("platform","android"),null);}catch(Exception ignored){}}
    public void pushEvent(String type,JSONObject payload){try{org.json.JSONArray events=new org.json.JSONArray().put(new JSONObject().put("type",type).put("payload",payload).put("createdAt",System.currentTimeMillis()/1000));pushEvents(events,null);}catch(Exception ignored){}}
    public void pushEvents(org.json.JSONArray events,Callback cb){if(!isSignedIn()||events==null||events.length()==0){if(cb!=null)cb.complete(new JSONObject(),"");return;}try{request("POST","/api/v1/sync/push",new JSONObject().put("deviceId",deviceId).put("events",events),cb);}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void autocomplete(String query,Callback cb){request("GET","/api/v1/autocomplete?q="+Uri.encode(query),null,cb);}
    public void search(String query,Callback cb){search(query,"all",cb);}
    public void search(String query,String type,Callback cb){try{pushEvent("search",new JSONObject().put("query",query).put("type",type));}catch(Exception ignored){}String endpoint=("images".equals(type)||"videos".equals(type))?"/api/v1/search/"+type:"/api/v1/search";request("GET",endpoint+"?q="+Uri.encode(query)+"&type="+Uri.encode(type)+"&limit=20",null,cb);}
    public void news(Callback cb){news("all",cb);}
    public void news(String category,Callback cb){request("GET","/api/v1/news?category="+Uri.encode(category)+"&limit=30",null,cb);}
    public void trendingNews(Callback cb){request("GET","/api/v1/news/trending",null,cb);}
    public void crawl(String url,Callback cb){try{pushEvent("crawl",new JSONObject().put("url",url));request("POST","/api/v1/crawl",new JSONObject().put("url",url),cb);}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void heartbeat(){if(isSignedIn())try{request("POST","/api/v1/heartbeat",new JSONObject().put("clientId",deviceId),null);}catch(Exception ignored){}}
    public void disconnect(){if(isSignedIn())try{request("POST","/api/v1/disconnect",new JSONObject().put("clientId",deviceId),null);}catch(Exception ignored){}}
    public void checkUrl(String url,Callback cb){try{request("POST","/api/v1/security/check-url",new JSONObject().put("url",url),cb);}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void saveReadingList(String title,String url,Callback cb){try{request("POST","/api/v1/reading-list",new JSONObject().put("title",title).put("url",url),cb);}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void startCloudDownload(String url,Callback cb){try{pushEvent("download",new JSONObject().put("url",url).put("status","queued"));request("POST","/api/v1/downloads",new JSONObject().put("url",url),cb);}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void cloudDownloads(Callback cb){request("GET","/api/v1/downloads",null,cb);}
    public void downloadAction(String downloadId,String action,Callback cb){try{pushEvent("download",new JSONObject().put("downloadId",downloadId).put("status",action));}catch(Exception ignored){}request("POST","/api/v1/downloads/"+Uri.encode(downloadId)+"/"+action,new JSONObject(),cb);}
    public long enqueueCloudFileDownload(String downloadId){android.app.DownloadManager.Request req=new android.app.DownloadManager.Request(Uri.parse(getBackendUrl()+"/api/v1/downloads/"+Uri.encode(downloadId)+"/file"));req.addRequestHeader("Authorization","Bearer "+getToken());req.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);req.setTitle("Aeges cloud download");req.setAllowedOverMetered(true);req.setAllowedOverRoaming(false);return ((android.app.DownloadManager)context.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);}
    public void addonCatalog(Callback cb){addonCatalog("","popular","",cb);}
    public void addonCatalog(String query,String sort,String category,Callback cb){String path="/api/v1/addons/repository?sort="+Uri.encode(sort==null?"popular":sort)+"&q="+Uri.encode(query==null?"":query)+"&category="+Uri.encode(category==null?"":category);request("GET",path,null,cb);}
    public void addonCategories(Callback cb){request("GET","/api/v1/addons/categories",null,cb);}
    public void uninstallAddon(String addonId,Callback cb){try{request("POST","/api/v1/addons/uninstall",new JSONObject().put("addonId",addonId),(data,error)->{if(error==null)try{pushEvent("addon",new JSONObject().put("addonId",addonId).put("action","uninstall"));}catch(Exception ignored){}if(cb!=null)cb.complete(data,error);});}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void installedAddons(Callback cb){request("GET","/api/v1/addons/list",null,cb);}
    public void toggleAddon(String addonId,boolean enabled,Callback cb){try{request("POST","/api/v1/addons/toggle",new JSONObject().put("addonId",addonId).put("enabled",enabled),(data,error)->{if(error==null)try{pushEvent("addon",new JSONObject().put("addonId",addonId).put("action",enabled?"enable":"disable"));}catch(Exception ignored){}if(cb!=null)cb.complete(data,error);});}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void setAddonPermission(String addonId,String permission,boolean granted,Callback cb){try{request("POST","/api/v1/addons/permissions",new JSONObject().put("addonId",addonId).put("permission",permission).put("granted",granted),(data,error)->{if(error==null)try{pushEvent("addon",new JSONObject().put("addonId",addonId).put("action",granted?"grant_permission":"revoke_permission").put("permission",permission));}catch(Exception ignored){}if(cb!=null)cb.complete(data,error);});}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void installAddon(String addonId,Callback cb){try{request("POST","/api/v1/addons/install",new JSONObject().put("addonId",addonId),(data,error)->{if(error==null)try{pushEvent("addon",new JSONObject().put("addonId",addonId).put("action","install"));}catch(Exception ignored){}if(cb!=null)cb.complete(data,error);});}catch(Exception e){if(cb!=null)cb.complete(null,e.getMessage());}}
    public void saveSession(org.json.JSONArray tabs,int active){if(!isSignedIn())return;try{org.json.JSONObject state=new org.json.JSONObject().put("tabs",tabs).put("active",active);String uid=prefs.getString("user_id","");String sid=deviceId+"-"+uid;request("PUT","/api/v1/sessions",new JSONObject().put("id",sid).put("deviceId",deviceId).put("label","Aeges Android").put("state",state),null);}catch(Exception ignored){}}
    public void close(){io.shutdown();}
}
