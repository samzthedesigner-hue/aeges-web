package com.luminalabs.aeges;

import android.app.*;
import android.content.*;
import android.os.*;
import android.net.Uri;
import android.webkit.*;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class BrowserService extends Service {
    public static final String ACTION_CRAWL="com.luminalabs.aeges.CRAWL";
    private static final String CHANNEL="aeges_browser_tasks";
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
        Notification n=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle("Aeges Browser").setContentText(seed==null?"Browser task running":"Crawling "+seed).setOngoing(true).build();
        startForeground(41,n);
        if(ACTION_CRAWL.equals(intent==null?null:intent.getAction()) && seed!=null) {
            executor.execute(()->crawl(seed));
        } else { stopSelf(startId); }
        return START_NOT_STICKY;
    }
    private void crawl(String seed) {
        BrowserDb db=new BrowserDb(this);
        try {
            URL start=new URL(seed);
            if(!"http".equals(start.getProtocol())&&!"https".equals(start.getProtocol())) return;
            HttpURLConnection robots=(HttpURLConnection)new URL(start.getProtocol(),start.getHost(),"/robots.txt").openConnection();
            robots.setConnectTimeout(5000); robots.setReadTimeout(5000); robots.setRequestProperty("User-Agent","AegesBrowserBot/0.1 (+user-initiated browser crawl)");
            String rules=""; try(BufferedReader r=new BufferedReader(new InputStreamReader(robots.getInputStream()))) { String line; while((line=r.readLine())!=null) rules+=line+"\n"; } catch(Exception ignored) {} finally { robots.disconnect(); }
            if(rules.contains("Disallow: /")) return;
            HttpURLConnection c=(HttpURLConnection)start.openConnection(); c.setConnectTimeout(8000); c.setReadTimeout(8000);
            c.setInstanceFollowRedirects(true); c.setRequestProperty("User-Agent","AegesBrowserBot/0.1 (+user-initiated browser crawl)");
            int code=c.getResponseCode(); String type=c.getContentType();
            if(code>=200&&code<300&&type!=null&&type.contains("text/html")) {
                StringBuilder html=new StringBuilder(); try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream()))) {
                    char[] buf=new char[4096]; int n; while((n=r.read(buf))>0&&html.length()<1_000_000) html.append(buf,0,n);
                }
                String title=""; java.util.regex.Matcher tm=java.util.regex.Pattern.compile("(?is)<title[^>]*>(.*?)</title>").matcher(html);
                if(tm.find()) title=android.text.Html.fromHtml(tm.group(1),android.text.Html.FROM_HTML_MODE_LEGACY).toString();
                String text=android.text.Html.fromHtml(html.toString().replaceAll("(?is)<script.*?</script>|<style.*?</style>"," "),android.text.Html.FROM_HTML_MODE_LEGACY).toString();
                android.content.ContentValues v=new android.content.ContentValues(); v.put("seed_url",seed); v.put("url",c.getURL().toString()); v.put("title",title); v.put("content_text",text.substring(0,Math.min(text.length(),50000))); v.put("crawled_at",System.currentTimeMillis()); v.put("status",code);
                db.getWritableDatabase().insertWithOnConflict("crawl_pages",null,v,android.database.sqlite.SQLiteDatabase.CONFLICT_REPLACE);
            }
            c.disconnect();
        } catch(Exception ignored) { }
        finally { db.close(); stopForeground(true); stopSelf(); }
    }
    @Override public void onDestroy() { if(executor!=null) executor.shutdownNow(); super.onDestroy(); }
    @Override public android.os.IBinder onBind(Intent i) { return null; }
}
