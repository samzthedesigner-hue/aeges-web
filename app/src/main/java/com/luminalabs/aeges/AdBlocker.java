package com.luminalabs.aeges;

import android.content.Context;
import android.net.Uri;
import org.json.JSONArray;
import java.io.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public final class AdBlocker {
    public interface UpdateCallback { void complete(int count,String error); }
    private static final Set<String> BLOCKED=ConcurrentHashMap.newKeySet();
    private static final String CACHE_FILE="aeges-adblock-domains.txt";
    private static volatile boolean enabled=true;
    public static void setEnabled(boolean value){enabled=value;}
    public static boolean isEnabled(){return enabled;}
    static {
        BLOCKED.addAll(Arrays.asList("doubleclick.net","googlesyndication.com","googleadservices.com","adnxs.com","adsrvr.org","taboola.com","outbrain.com","scorecardresearch.com","amazon-adsystem.com","adservice.google.com","pagead2.googlesyndication.com"));
    }
    private AdBlocker() {}
    public static void loadCache(Context context){
        new Thread(()->{
            File file=new File(context.getFilesDir(),CACHE_FILE);
            if(!file.isFile())return;
            try(BufferedReader reader=new BufferedReader(new FileReader(file))){
                String line;while((line=reader.readLine())!=null)if(!line.isEmpty())BLOCKED.add(line);
            }catch(IOException ignored){}
        },"aeges-adblock-cache").start();
    }
    public static void update(Context context,UpdateCallback callback){
        BrowserApi.getPublic(context,"/api/v1/adblock/filters",(data,error)->{
            if(error!=null){if(callback!=null)callback.complete(BLOCKED.size(),error);return;}
            JSONArray domains=data.optJSONArray("domains");
            if(domains==null){if(callback!=null)callback.complete(BLOCKED.size(),"Invalid filter response.");return;}
            File file=new File(context.getFilesDir(),CACHE_FILE);
            try(BufferedWriter writer=new BufferedWriter(new FileWriter(file,false))){
                for(int i=0;i<domains.length();i++){
                    String host=domains.optString(i,"").toLowerCase(Locale.ROOT);
                    if(host.matches("(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*")){
                        BLOCKED.add(host);writer.write(host);writer.newLine();
                    }
                }
                if(callback!=null)callback.complete(BLOCKED.size(),null);
            }catch(IOException e){if(callback!=null)callback.complete(BLOCKED.size(),"Unable to cache filter list.");}
        });
    }
    public static boolean shouldBlock(String raw){
        if(!enabled)return false;
        try{
            Uri uri=Uri.parse(raw);String host=uri.getHost();
            if(host==null)return false;
            host=host.toLowerCase(Locale.ROOT);
            String candidate=host;
            while(true){if(BLOCKED.contains(candidate))return true;int dot=candidate.indexOf('.');if(dot<0)break;candidate=candidate.substring(dot+1);}
        }catch(Exception ignored){}
        return false;
    }
}
