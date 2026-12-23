package com.luminalabs.aeges;

import android.app.*;
import android.content.*;
import android.os.*;
import org.json.JSONObject;

public final class BrowserService extends Service {
    public static final String ACTION_CRAWL="com.luminalabs.aeges.CRAWL";
    private static final String CHANNEL="aeges_browser_tasks";
    private static final int NOTIFICATION_ID=41;
    @Override public void onCreate(){
        super.onCreate();
        if(Build.VERSION.SDK_INT>=26){
            NotificationChannel channel=new NotificationChannel(CHANNEL,"Browser tasks",NotificationManager.IMPORTANCE_LOW);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        String seed=intent==null?null:intent.getStringExtra("url");
        if(!ACTION_CRAWL.equals(intent==null?null:intent.getAction())||seed==null){
            stopSelf(startId);return START_NOT_STICKY;
        }
        showNotification("Crawling "+seed,true);
        try{
            JSONObject body=new JSONObject();body.put("url",seed);body.put("max_pages",5);
            BrowserApi.post(this,"/api/v1/crawl",body,(data,error)->{
                if(error!=null)showNotification("Crawl failed: "+error,false);
                else showNotification("Crawl complete · "+data.optInt("pages_crawled")+" pages indexed",false);
                stopSelf(startId);
            });
        }catch(Exception e){showNotification("Unable to start crawl",false);stopSelf(startId);}
        return START_NOT_STICKY;
    }
    private void showNotification(String message,boolean ongoing){
        Notification.Builder builder=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
        Notification notification=builder.setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Aeges Browser").setContentText(message).setOngoing(ongoing).build();
        NotificationManager manager=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        manager.notify(NOTIFICATION_ID,notification);
        if(ongoing)startForeground(NOTIFICATION_ID,notification);
        else stopForeground(false);
    }
    @Override public void onDestroy(){stopForeground(false);super.onDestroy();}
    @Override public IBinder onBind(Intent intent){return null;}
}
