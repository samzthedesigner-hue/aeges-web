package com.luminalabs.aeges;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

public final class BrowserApi {
    public interface Callback { void onComplete(JSONObject data, String error); }
    private static final String PREFS="aeges_api";
    private static final ExecutorService IO=Executors.newFixedThreadPool(2);
    private static final Handler MAIN=new Handler(Looper.getMainLooper());
    private BrowserApi() {}
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences(PREFS,Context.MODE_PRIVATE);}
    public static String baseUrl(Context c){return prefs(c).getString("base_url","");}
    public static void setBaseUrl(Context c,String value){prefs(c).edit().putString("base_url",value.trim().replaceAll("/+$","")).apply();}
    private static String token(Context c){
        String encoded=prefs(c).getString("token","");
        if(encoded.isEmpty())return "";
        try{return new String(VaultCrypto.decrypt(Base64.decode(encoded,Base64.NO_WRAP)),StandardCharsets.UTF_8);}
        catch(Exception e){return "";}
    }
    private static void saveToken(Context c,String value){
        try{byte[] encrypted=VaultCrypto.encrypt(value.getBytes(StandardCharsets.UTF_8));prefs(c).edit().putString("token",Base64.encodeToString(encrypted,Base64.NO_WRAP)).apply();}
        catch(Exception ignored){}
    }
    public static boolean isSignedIn(Context c){return !token(c).isEmpty();}
    public static void clearSession(Context c){prefs(c).edit().remove("token").remove("user_id").apply();}
    public static void login(Context c,String email,String password,Callback cb){
        JSONObject body=new JSONObject();try{body.put("email",email);body.put("password",password);body.put("android_id",installId(c));}catch(Exception ignored){}
        request(c,"POST","/api/v1/auth/login",body,false,(data,error)->{
            if(error==null){String t=data.optString("access_token","");if(!t.isEmpty()){saveToken(c,t);prefs(c).edit().putString("user_id",data.optJSONObject("user")!=null?data.optJSONObject("user").optString("id",""):"").apply();}else error="The server did not return a session token.";}
            cb.onComplete(data,error);
        });
    }
    public static void register(Context c,String email,String password,Callback cb){
        JSONObject body=new JSONObject();try{body.put("email",email);body.put("password",password);}catch(Exception ignored){}
        request(c,"POST","/api/v1/auth/register",body,false,cb);
    }
    private static String installId(Context c){
        String id=android.provider.Settings.Secure.getString(c.getContentResolver(),android.provider.Settings.Secure.ANDROID_ID);
        if(id!=null&&!id.isEmpty())return id;
        id=prefs(c).getString("install_id","");
        if(id.isEmpty()){id=java.util.UUID.randomUUID().toString();prefs(c).edit().putString("install_id",id).apply();}
        return id;
    }
    public static String deviceId(Context c){
        String userId=prefs(c).getString("user_id","");
        try{
            byte[] hash=java.security.MessageDigest.getInstance("SHA-256").digest((userId+":"+installId(c)).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex=new StringBuilder();for(byte value:hash)hex.append(String.format(java.util.Locale.ROOT,"%02x",value&255));
            String id=hex.substring(0,32);
            return id.substring(0,8)+"-"+id.substring(8,12)+"-"+id.substring(12,16)+"-"+id.substring(16,20)+"-"+id.substring(20,32);
        }catch(Exception e){return java.util.UUID.nameUUIDFromBytes((userId+":"+installId(c)).getBytes(StandardCharsets.UTF_8)).toString();}
    }
    public static void registerDevice(Context c,Callback cb){
        String device=deviceId(c);
        JSONObject body=new JSONObject();
        try{body.put("id",device);body.put("label",android.os.Build.MANUFACTURER+" "+android.os.Build.MODEL);}catch(Exception ignored){}
        request(c,"POST","/api/v1/devices",body,true,cb);
    }
    public static void logout(Context c,Callback cb){request(c,"POST","/api/v1/auth/logout",new JSONObject(),true,(data,error)->{clearSession(c);cb.onComplete(data,error);});}
    public static void changePassword(Context c,String oldPassword,String newPassword,Callback cb){JSONObject body=new JSONObject();try{body.put("old_password",oldPassword);body.put("new_password",newPassword);}catch(Exception ignored){}request(c,"POST","/api/v1/auth/change-password",body,true,cb);}
    public static void get(Context c,String path,Callback cb){request(c,"GET",path,null,true,cb);}
    public static void getPublic(Context c,String path,Callback cb){request(c,"GET",path,null,false,cb);}
    public static void autocomplete(Context c,String query,Callback cb){
        try{String encoded=java.net.URLEncoder.encode(query,"UTF-8");request(c,"GET","/api/v1/autocomplete?q="+encoded,null,false,cb);}
        catch(Exception e){cb.onComplete(new JSONObject(),e.getMessage());}
    }
    public static String searchCategory(Context c){return prefs(c).getString("search_category","all");}
    public static void setSearchCategory(Context c,String category){prefs(c).edit().putString("search_category",category).apply();}
    public static void search(Context c,String query,Callback cb){
        try{String encoded=java.net.URLEncoder.encode(query,"UTF-8");String type=java.net.URLEncoder.encode(searchCategory(c),"UTF-8");request(c,"GET","/api/v1/search?q="+encoded+"&type="+type+"&limit=20",null,false,cb);}
        catch(Exception e){cb.onComplete(new JSONObject(),e.getMessage());}
    }
    public static void post(Context c,String path,JSONObject body,Callback cb){request(c,"POST",path,body,true,cb);}
    public static void postPublic(Context c,String path,JSONObject body,Callback cb){request(c,"POST",path,body,false,cb);}
    public static void putSetting(Context c,String key,String value,Callback cb){JSONObject body=new JSONObject();try{body.put("key",key);body.put("value",value);}catch(Exception ignored){}request(c,"PUT","/api/v1/settings",body,true,cb);}
    public static void delete(Context c,String path,Callback cb){request(c,"DELETE",path,null,true,cb);}
    private static void request(Context context,String method,String path,JSONObject body,boolean authenticated,Callback callback){
        final Context app=context.getApplicationContext();
        IO.execute(()->{
            JSONObject result=null;String error=null;HttpsURLConnection connection=null;
            try{
                String base=baseUrl(app);
                if(base.isEmpty())throw new IOException("Set your Aeges Cloudflare backend URL in Settings first.");
                URL endpoint=new URL(base+path);
                if(!"https".equalsIgnoreCase(endpoint.getProtocol()))throw new IOException("Aeges backend must use HTTPS.");
                connection=(HttpsURLConnection)endpoint.openConnection();
                connection.setRequestMethod(method);connection.setConnectTimeout(10000);connection.setReadTimeout(15000);
                connection.setRequestProperty("Accept","application/json");
                String access=authenticated?token(app):"";
                if(authenticated&&access.isEmpty())throw new IOException("Sign in to your Aeges account first.");
                if(!access.isEmpty())connection.setRequestProperty("Authorization","Bearer "+access);
                if(body!=null){connection.setDoOutput(true);connection.setRequestProperty("Content-Type","application/json; charset=utf-8");try(OutputStream out=connection.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}}
                int status=connection.getResponseCode();
                InputStream stream=status>=200&&status<400?connection.getInputStream():connection.getErrorStream();
                StringBuilder text=new StringBuilder();
                if(stream!=null)try(BufferedReader reader=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))){String line;while((line=reader.readLine())!=null)text.append(line);}
                result=text.length()==0?new JSONObject():new JSONObject(text.toString());
                if(status<200||status>=300)error=result.optString("error","Aeges backend request failed ("+status+").");
            }catch(Exception e){error=e.getMessage()==null?"Unable to reach Aeges backend.":e.getMessage();}
            finally{if(connection!=null)connection.disconnect();}
            JSONObject finalResult=result;String finalError=error;
            MAIN.post(()->callback.onComplete(finalResult==null?new JSONObject():finalResult,finalError));
        });
    }
}
