package com.luminalabs.aeges;

import android.content.Context;
import android.net.Uri;
import org.json.JSONArray;
import java.io.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public final class AdBlocker {
    public interface UpdateCallback { void complete(int count,String error); }
    private static final Set<String> DEFAULT_BLOCKED=ConcurrentHashMap.newKeySet();
    private static volatile Set<String> remoteDomains=Collections.emptySet();
    private static volatile boolean enabled=true;
    private static final String CACHE_FILE="aeges-adblock-domains.txt";
    static {
        DEFAULT_BLOCKED.addAll(Arrays.asList("doubleclick.net","googlesyndication.com","googleadservices.com","adnxs.com","adsrvr.org","taboola.com","outbrain.com","scorecardresearch.com","amazon-adsystem.com","adservice.google.com","pagead2.googlesyndication.com"));
    }
    private AdBlocker() {}
    public static void setEnabled(boolean value){enabled=value;}
    public static boolean isEnabled(){return enabled;}
    public static void loadCache(Context context){
        new Thread(()->{
            File file=new File(context.getFilesDir(),CACHE_FILE);if(!file.isFile())return;
            HashSet<String> loaded=new HashSet<>();
            try(BufferedReader reader=new BufferedReader(new FileReader(file))){
                String line;while((line=reader.readLine())!=null)if(!line.isEmpty())loaded.add(line);
                remoteDomains=Collections.unmodifiableSet(loaded);
            }catch(IOException ignored){}
        },"aeges-adblock-cache").start();
    }
    public static void update(Context context,UpdateCallback callback){
        BrowserApi.getPublic(context,"/api/v1/adblock/filters",(data,error)->{
            if(error!=null){if(callback!=null)callback.complete(DEFAULT_BLOCKED.size()+remoteDomains.size(),error);return;}
            JSONArray domains=data.optJSONArray("domains");
            if(domains==null){if(callback!=null)callback.complete(DEFAULT_BLOCKED.size()+remoteDomains.size(),"Invalid filter response.");return;}
            HashSet<String> next=new HashSet<>();
            File file=new File(context.getFilesDir(),CACHE_FILE);
            try(BufferedWriter writer=new BufferedWriter(new FileWriter(file,false))){
                for(int i=0;i<domains.length();i++){
                    String host=domains.optString(i,"").toLowerCase(Locale.ROOT);
                    if(host.matches("(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*")){
                        next.add(host);writer.write(host);writer.newLine();
                    }
                }
                remoteDomains=Collections.unmodifiableSet(next);
                if(callback!=null)callback.complete(DEFAULT_BLOCKED.size()+remoteDomains.size(),null);
            }catch(IOException e){if(callback!=null)callback.complete(DEFAULT_BLOCKED.size()+remoteDomains.size(),"Unable to cache filter list.");}
        });
    }
    public static boolean shouldBlock(String raw){
        if(!enabled)return false;
        try{
            Uri uri=Uri.parse(raw);String host=uri.getHost();
            if(host==null)return false;
            String candidate=host.toLowerCase(Locale.ROOT);
            while(true){
                if(DEFAULT_BLOCKED.contains(candidate)||remoteDomains.contains(candidate))return true;
                int dot=candidate.indexOf('.');if(dot<0)break;candidate=candidate.substring(dot+1);
            }
        }catch(Exception ignored){}
        return false;
    }
}
