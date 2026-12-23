package com.luminalabs.aeges;

import android.app.*;
import android.content.*;
import android.os.*;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class BrowserService extends Service {
    public static final String ACTION_CRAWL="com.luminalabs.aeges.CRAWL";
    private static final String CHANNEL="aeges_browser_tasks";
    private static final int MAX_PAGES=25, MAX_DEPTH=2;
    private ExecutorService executor;
    @Override public void onCreate() {
        super.onCreate(); executor=Executors.newSingleThreadExecutor();
        if(Build.VERSION.SDK_INT>=26) {
            NotificationChannel ch=new NotificationChannel(CHANNEL,"Browser tasks",NotificationManager.IMPORTANCE_LOW);
            getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        String seed=intent==null?null:intent.getStringExtra("url");
        Notification n=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Aeges Browser").setContentText(seed==null?"Browser task running":"Crawling "+seed).setOngoing(true).build();
        startForeground(41,n);
        if(ACTION_CRAWL.equals(intent==null?null:intent.getAction()) && seed!=null) executor.execute(()->crawl(seed,startId));
        else { stopForeground(true); stopSelf(startId); }
        return START_NOT_STICKY;
    }
    private void crawl(String seed,int startId) {
        BrowserDb db=new BrowserDb(this);
        try {
            URL root=new URL(seed); String scheme=root.getProtocol().toLowerCase(Locale.ROOT);
            if(!scheme.equals("http")&&!scheme.equals("https")) return;
            String host=root.getHost().toLowerCase(Locale.ROOT);
            Set<String> disallow=new HashSet<>(), allow=new HashSet<>();
            HttpURLConnection rc=null;
            try {
                rc=(HttpURLConnection)new URL(root.getProtocol(),root.getHost(),"/robots.txt").openConnection();
                rc.setConnectTimeout(5000);rc.setReadTimeout(5000);rc.setRequestProperty("User-Agent","AegesBrowserBot/0.1");
                parseRobots(rc.getInputStream(),disallow,allow);
            } catch(Exception ignored) { /* unavailable robots.txt: continue */ }
            finally { if(rc!=null)rc.disconnect(); }
            ArrayDeque<UrlDepth> queue=new ArrayDeque<>(); Set<String> seen=new HashSet<>();
            queue.add(new UrlDepth(root.toString(),0));
            int count=0;
            while(!queue.isEmpty()&&count<MAX_PAGES&&!Thread.currentThread().isInterrupted()) {
                UrlDepth item=queue.removeFirst(); URL page=new URL(item.url);
                if(!page.getHost().equalsIgnoreCase(host)||!seen.add(page.toString())||!robotsAllows(page.getPath(),disallow,allow))continue;
                HttpURLConnection c=null;
                try {
                    c=(HttpURLConnection)page.openConnection();c.setConnectTimeout(8000);c.setReadTimeout(8000);
                    c.setInstanceFollowRedirects(true);c.setRequestProperty("User-Agent","AegesBrowserBot/0.1");
                    int code=c.getResponseCode();String type=c.getContentType();
                    if(code<200||code>=300||type==null||!type.toLowerCase(Locale.ROOT).contains("text/html"))continue;
                    StringBuilder html=new StringBuilder();
                    try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),java.nio.charset.StandardCharsets.UTF_8))){
                        char[] buf=new char[4096];int n;while((n=r.read(buf))>0&&html.length()<1_000_000)html.append(buf,0,n);
                    }
                    String source=html.toString(),title="";
                    java.util.regex.Matcher tm=java.util.regex.Pattern.compile("(?is)<title[^>]*>(.*?)</title>").matcher(source);
                    if(tm.find())title=android.text.Html.fromHtml(tm.group(1),android.text.Html.FROM_HTML_MODE_LEGACY).toString().trim();
                    String plain=android.text.Html.fromHtml(source.replaceAll("(?is)<script.*?</script>|<style.*?</style>"," "),android.text.Html.FROM_HTML_MODE_LEGACY).toString();
                    android.content.ContentValues v=new android.content.ContentValues();
                    v.put("seed_url",root.toString());v.put("url",c.getURL().toString());v.put("title",title);
                    v.put("content_text",plain.substring(0,Math.min(plain.length(),50000)));
                    v.put("crawled_at",System.currentTimeMillis());v.put("status",code);
                    db.getWritableDatabase().insertWithOnConflict("crawl_pages",null,v,android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE);
                    count++;
                    if(item.depth<MAX_DEPTH) {
                        java.util.regex.Matcher lm=java.util.regex.Pattern.compile("(?is)<a[^>]+href\\s*=\\s*['\"]([^'\"#]+)['\"]").matcher(source);
                        while(lm.find()&&queue.size()<MAX_PAGES*4) {
                            try {
                                URL next=new URL(c.getURL(),android.net.Uri.decode(lm.group(1)));
                                if((next.getProtocol().equals("http")||next.getProtocol().equals("https"))&&next.getHost().equalsIgnoreCase(host)&&!next.toString().contains("#"))
                                    queue.addLast(new UrlDepth(next.toString(),item.depth+1));
                            } catch(Exception ignored) {}
                        }
                    }
                } catch(Exception ignored) { }
                finally { if(c!=null)c.disconnect(); }
                try { Thread.sleep(1000); } catch(InterruptedException e){Thread.currentThread().interrupt();break;}
            }
        } catch(Exception ignored) { }
        finally { db.close();stopForeground(true);stopSelf(startId); }
    }
    private static final class UrlDepth { final String url;final int depth;UrlDepth(String u,int d){url=u;depth=d;} }
    private void parseRobots(InputStream in,Set<String> disallow,Set<String> allow)throws IOException {
        if(in==null)return;
        boolean applies=false, sawAgent=false;
        try(BufferedReader r=new BufferedReader(new InputStreamReader(in,java.nio.charset.StandardCharsets.UTF_8))){
            String line;while((line=r.readLine())!=null){
                String clean=line.split("#",2)[0].trim();int p=clean.indexOf(':');if(p<0)continue;
                String key=clean.substring(0,p).trim().toLowerCase(Locale.ROOT),value=clean.substring(p+1).trim();
                if(key.equals("user-agent")){if(sawAgent&& !value.equals("*"))applies=false;else applies=value.equals("*")||value.toLowerCase(Locale.ROOT).contains("aeges");sawAgent=true;}
                else if(applies&&key.equals("disallow")&&!value.isEmpty())disallow.add(value);
                else if(applies&&key.equals("allow")&&!value.isEmpty())allow.add(value);
            }
        }
    }
    private boolean robotsAllows(String path,Set<String> disallow,Set<String> allow){
        int denied=-1,permitted=-1;
        for(String p:disallow)if(path.startsWith(p))denied=Math.max(denied,p.length());
        for(String p:allow)if(path.startsWith(p))permitted=Math.max(permitted,p.length());
        return denied<0||permitted>=denied;
    }
    @Override public void onDestroy(){if(executor!=null)executor.shutdownNow();super.onDestroy();}
    @Override public IBinder onBind(Intent i){return null;}
}
