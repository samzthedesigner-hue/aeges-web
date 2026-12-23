package com.luminalabs.aeges;

import android.Manifest;
import android.app.*;
import android.database.Cursor;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.view.*;
import android.view.inputmethod.*;
import android.webkit.*;
import android.widget.*;
import android.net.Uri;
import java.util.*;

public final class MainActivity extends Activity {
    private LinearLayout root,toolbar,tabsBar;
    private EditText address;
    private FrameLayout viewport;
    private final ArrayList<Tab> tabs=new ArrayList<>();
    private int active=0;
    private BrowserDb db;
    private static final class Tab { WebView view; String title="New tab",url=""; boolean privateTab; }
    @Override public void onCreate(Bundle b) {
        super.onCreate(b); db=new BrowserDb(this); buildUi(); newTab(false);
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},7);
    }
    private void buildUi() {
        root=new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(0xff10131b);
        toolbar=new LinearLayout(this); toolbar.setPadding(8,8,8,8); toolbar.setGravity(Gravity.CENTER_VERTICAL);
        Button back=button("‹"); back.setOnClickListener(v->{if(current()!=null&&current().view.canGoBack())current().view.goBack();});
        Button forward=button("›"); forward.setOnClickListener(v->{if(current()!=null&&current().view.canGoForward())current().view.goForward();});
        Button reload=button("↻"); reload.setOnClickListener(v->{if(current()!=null)current().view.reload();});
        address=new EditText(this); address.setSingleLine(true); address.setHint("Search or enter website"); address.setTextColor(-1); address.setHintTextColor(0xffaab3c2); address.setInputType( android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((v,a,e)->{if(a==EditorInfo.IME_ACTION_GO||a==EditorInfo.IME_ACTION_DONE){navigate(address.getText().toString());((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(address.getWindowToken(),0);return true;}return false;});
        Button go=button("Go"); go.setOnClickListener(v->navigate(address.getText().toString()));
        toolbar.addView(back);toolbar.addView(forward);toolbar.addView(reload);
        toolbar.addView(address,new LinearLayout.LayoutParams(0,dp(48),1));toolbar.addView(go);
        root.addView(toolbar);
        tabsBar=new LinearLayout(this); tabsBar.setOrientation(LinearLayout.HORIZONTAL); root.addView(tabsBar);
        viewport=new FrameLayout(this); root.addView(viewport,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout actions=new LinearLayout(this); actions.setGravity(Gravity.CENTER); actions.setPadding(4,4,4,4);
        Button add=button("+ Tab");add.setOnClickListener(v->newTab(false));
        Button privateBtn=button("Private");privateBtn.setOnClickListener(v->{Intent p=new Intent(this,PrivateBrowserActivity.class);startActivity(p);});
        Button bookmark=button("☆");bookmark.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){db.bookmark(t.title,t.url);toast("Bookmarked");}});
        Button crawl=button("Crawl");crawl.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){Intent i=new Intent(this,BrowserService.class).setAction(BrowserService.ACTION_CRAWL).putExtra("url",t.url);if(Build.VERSION.SDK_INT>=26)startForegroundService(i);else startService(i);toast("Crawl started");}});
        Button menu=button("Menu");menu.setOnClickListener(v->showBrowserMenu());
        actions.addView(add);actions.addView(privateBtn);actions.addView(bookmark);actions.addView(crawl);actions.addView(menu);root.addView(actions);
        setContentView(root);
    }
    private Button button(String text){Button b=new Button(this);b.setText(text);b.setTextSize(12);b.setAllCaps(false);return b;}
    private int dp(int x){return (int)(x*getResources().getDisplayMetrics().density);}
    private Tab current(){return tabs.isEmpty()?null:tabs.get(active);}
    private void newTab(boolean priv){
        Tab t=new Tab();t.privateTab=priv;t.view=new WebView(this);
        WebSettings s=t.view.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setDatabaseEnabled(true);s.setSupportMultipleWindows(true);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setUserAgentString(s.getUserAgentString()+" AegesBrowser/0.1");
        if(priv){s.setCacheMode(WebSettings.LOAD_NO_CACHE);t.view.clearCache(true);}
        t.view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return false;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(AdBlocker.shouldBlock(r.getUrl().toString()))return new WebResourceResponse("text/plain","utf-8",new java.io.ByteArrayInputStream(new byte[0]));
                return super.shouldInterceptRequest(v,r);
            }
            @Override public void onPageStarted(WebView v,String url,Bitmap icon){t.url=url;if(active==tabs.indexOf(t))address.setText(url);}
            @Override public void onPageFinished(WebView v,String url){t.url=url;t.title=v.getTitle()==null?url:v.getTitle();if(!t.privateTab)db.visit(t.title,url);if(active==tabs.indexOf(t)){address.setText(url);refreshTabs();}}
        });
        t.view.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){request.deny();}
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean gesture,android.os.Message resultMsg){return false;}
        });
        t.view.setDownloadListener((url,ua,disposition,mime,length)->{
            android.app.DownloadManager.Request req=new android.app.DownloadManager.Request(Uri.parse(url));
            req.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setTitle(URLUtil.guessFileName(url,disposition,mime));req.setAllowedOverMetered(true);req.setAllowedOverRoaming(false);
            ((android.app.DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
            android.content.ContentValues record=new android.content.ContentValues();record.put("title",reqTitle(url,disposition,mime));record.put("url",url);record.put("status","queued");record.put("created_at",System.currentTimeMillis());db.getWritableDatabase().insert("downloads",null,record);
            toast("Download queued");
        });
        tabs.add(t);active=tabs.size()-1;viewport.removeAllViews();viewport.addView(t.view,new FrameLayout.LayoutParams(-1,-1));refreshTabs();
    }
    private void refreshTabs(){
        tabsBar.removeAllViews();
        for(int i=0;i<tabs.size();i++){final int index=i;Button b=button((i==active?"● ":"")+tabs.get(i).title);b.setOnClickListener(v->{active=index;viewport.removeAllViews();viewport.addView(current().view,new FrameLayout.LayoutParams(-1,-1));address.setText(current().url);refreshTabs();});tabsBar.addView(b,new LinearLayout.LayoutParams(0,dp(42),1));}
    }
    private void navigate(String raw){
        String q=raw.trim();if(q.isEmpty())return;
        String url;
        if(q.matches("(?i)^https?://.*"))url=q;
        else if(q.matches("(?i)^[a-z0-9.-]+\\.[a-z]{2,}(:[0-9]+)?(/.*)?$"))url="https://"+q;
        else url="https://duckduckgo.com/?q="+Uri.encode(q);
        current().view.loadUrl(url);current().url=url;
    }

    private String reqTitle(String url,String disposition,String mime){return URLUtil.guessFileName(url,disposition,mime);}
    private void showBrowserMenu(){
        String[] options={"Bookmarks","History","Downloads","Reading list","Settings"};
        new AlertDialog.Builder(this).setTitle("Aeges Browser").setItems(options,(d,which)->{
            if(which==0)showSavedRows("bookmarks","title","url");
            else if(which==1)showHistory();
            else if(which==2)showSavedRows("downloads","title","url");
            else if(which==3)showSavedRows("reading_list","title","url");
            else showSettings();
        }).show();
    }
    private void showSavedRows(String table,String titleCol,String urlCol){
        Cursor cur=null;ArrayList<String> labels=new ArrayList<>(),urls=new ArrayList<>();
        try{cur=db.getReadableDatabase().query(table,new String[]{titleCol,urlCol},null,null,null,null,"id DESC","100");
            while(cur.moveToNext()){String title=cur.getString(0),url=cur.getString(1);labels.add((title==null||title.isEmpty()?url:title)+"\\n"+url);urls.add(url);}
        }catch(Exception ignored){}finally{if(cur!=null)cur.close();}
        if(labels.isEmpty()){new AlertDialog.Builder(this).setMessage("Nothing saved here yet.").setPositiveButton("OK",null).show();return;}
        new AlertDialog.Builder(this).setTitle(table.replace('_',' ')).setItems(labels.toArray(new String[0]),(d,which)->{if(urls.get(which)!=null)navigate(urls.get(which));}).setNegativeButton("Close",null).show();
    }
    private void showHistory(){
        Cursor cur=null;ArrayList<String> labels=new ArrayList<>(),urls=new ArrayList<>();
        try{cur=db.getReadableDatabase().query("history",new String[]{"title","url"},null,null,null,null,"visited_at DESC","100");while(cur.moveToNext()){String u=cur.getString(1);labels.add((cur.getString(0)==null?u:cur.getString(0))+"\\n"+u);urls.add(u);}}
        finally{if(cur!=null)cur.close();}
        AlertDialog.Builder b=new AlertDialog.Builder(this).setTitle("History").setItems(labels.toArray(new String[0]),(d,w)->navigate(urls.get(w))).setPositiveButton("Close",null);
        b.setNeutralButton("Clear history",(d,w)->db.getWritableDatabase().delete("history",null,null));b.show();
    }
    private void showSettings(){
        String[] opts={"Use desktop site","Clear browsing history","Clear browser cache"};
        new AlertDialog.Builder(this).setTitle("Settings").setItems(opts,(d,w)->{
            if(w==0){boolean desktop=getPreferences(0).getBoolean("desktop",false);desktop=!desktop;getPreferences(0).edit().putBoolean("desktop",desktop).apply();for(Tab t:tabs){WebSettings s=t.view.getSettings();String ua=WebSettings.getDefaultUserAgent(this);s.setUserAgentString(desktop?ua.replace("Android","X11; Linux x86_64").replace("Mobile",""):ua);}if(current()!=null)current().view.reload();}
            else if(w==1){db.getWritableDatabase().delete("history",null,null);toast("History cleared");}
            else {for(Tab t:tabs)t.view.clearCache(true);toast("Cache cleared");}
        }).show();
    }
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_SHORT).show();}
    @Override public void onBackPressed(){Tab t=current();if(t!=null&&t.view.canGoBack())t.view.goBack();else if(tabs.size()>1){viewport.removeView(t.view);tabs.remove(active);active=Math.max(0,active-1);viewport.addView(current().view);refreshTabs();}else super.onBackPressed();}
    @Override protected void onDestroy(){for(Tab t:tabs)t.view.destroy();db.close();super.onDestroy();}
}
