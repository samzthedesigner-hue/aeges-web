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
    private AutoCompleteTextView address;
    private ArrayAdapter<String> suggestionsAdapter;
    private final Handler autocompleteHandler=new Handler(Looper.getMainLooper());
    private Runnable autocompleteTask;
    private Runnable deviceHeartbeatTask;
    private FrameLayout viewport;
    private final ArrayList<Tab> tabs=new ArrayList<>();
    private int active=0;
    private BrowserDb db;
    private ValueCallback<Uri[]> pendingFileChooser;
    private PermissionRequest pendingWebPermission;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private boolean restoringTabs=false;
    private String pendingWebOrigin;
    private ArrayList<String> pendingWebPermissionNames;
    private static final int WEB_PERMISSION_REQUEST=71,GEO_PERMISSION_REQUEST=72;
    private static final class Tab { WebView view; String title="New tab",url="",internalAddress=""; boolean privateTab,loaded,readerMode,darkMode,homePage,internalPage; }
    @Override public void onCreate(Bundle b) {
        super.onCreate(b); db=new BrowserDb(this); AdBlocker.loadCache(this); buildUi(); AdBlocker.setEnabled(getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_ad_blocker",true)); restoreTabs(); if(!BrowserApi.baseUrl(this).isEmpty())AdBlocker.update(this,(count,error)->{}); if(BrowserApi.isSignedIn(this)){BrowserApi.registerDevice(this,(data,error)->{});refreshAddonSettings();}
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},7);
    }
    private void buildUi() {
        root=new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(0xff10131b);
        toolbar=new LinearLayout(this); toolbar.setPadding(8,8,8,8); toolbar.setGravity(Gravity.CENTER_VERTICAL);
        Button back=button("‹"); back.setOnClickListener(v->{if(current()!=null&&current().view.canGoBack())current().view.goBack();});
        Button forward=button("›"); forward.setOnClickListener(v->{if(current()!=null&&current().view.canGoForward())current().view.goForward();});
        Button reload=button("↻"); reload.setOnClickListener(v->{if(current()!=null)current().view.reload();});
        address=new AutoCompleteTextView(this); address.setSingleLine(true); address.setHint("Search or enter website"); address.setTextColor(-1); address.setHintTextColor(0xffaab3c2); address.setInputType( android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        suggestionsAdapter=new ArrayAdapter<>(this,android.R.layout.simple_dropdown_item_1line,new ArrayList<>());
        address.setThreshold(2);address.setAdapter(suggestionsAdapter);address.setOnItemClickListener((parent,view,position,id)->{String suggestion=suggestionsAdapter.getItem(position);if(suggestion!=null)navigate(suggestion);});
        address.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(android.text.Editable value){
                String query=value.toString().trim();
                if(autocompleteTask!=null)autocompleteHandler.removeCallbacks(autocompleteTask);
                if(query.length()<2||query.contains(" ")==false&&query.contains(".")||query.startsWith("http"))return;
                if(BrowserApi.baseUrl(MainActivity.this).isEmpty())return;
                autocompleteTask=()->BrowserApi.autocomplete(MainActivity.this,query,(data,error)->{
                    if(error!=null||!query.equals(address.getText().toString().trim()))return;
                    org.json.JSONArray values=data.optJSONArray("suggestions");ArrayList<String> items=new ArrayList<>();
                    if(values!=null)for(int i=0;i<values.length();i++)items.add(values.optString(i));
                    suggestionsAdapter.clear();suggestionsAdapter.addAll(items);suggestionsAdapter.notifyDataSetChanged();
                    if(!items.isEmpty()&&address.hasFocus())address.showDropDown();
                });
                autocompleteHandler.postDelayed(autocompleteTask,250);
            }
        });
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
        Button bookmark=button("☆");bookmark.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){try{org.json.JSONObject body=new org.json.JSONObject();body.put("title",t.title);body.put("url",t.url);BrowserApi.post(this,"/api/v1/bookmarks",body,(data,error)->toast(error==null?"Bookmark synced":"Bookmark not synced: "+error));}catch(Exception e){toast("Unable to save bookmark");}}});
        Button crawl=button("Crawl");crawl.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){Intent i=new Intent(this,BrowserService.class).setAction(BrowserService.ACTION_CRAWL).putExtra("url",t.url);if(Build.VERSION.SDK_INT>=26)startForegroundService(i);else startService(i);toast("Crawl started");}});
        Button menu=button("Menu");menu.setOnClickListener(v->showBrowserMenu());
        actions.addView(add);actions.addView(privateBtn);actions.addView(bookmark);actions.addView(crawl);actions.addView(menu);root.addView(actions);
        setContentView(root);
    }
    private Button button(String text){Button b=new Button(this);b.setText(text);b.setTextSize(12);b.setAllCaps(false);return b;}
    private int dp(int x){return (int)(x*getResources().getDisplayMetrics().density);}
    private Tab current(){return tabs.isEmpty()?null:tabs.get(active);}
    private void newTab(boolean priv){
        if(tabs.size()>=20){toast("Aeges supports up to 20 open tabs.");return;}
        Tab t=new Tab();t.privateTab=priv;t.darkMode=getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_dark_mode",false);t.view=new WebView(this);
        WebSettings s=t.view.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setDatabaseEnabled(true);s.setSupportMultipleWindows(true);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setAllowFileAccess(false);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setAllowContentAccess(true);s.setGeolocationEnabled(true);s.setMediaPlaybackRequiresUserGesture(true);if(Build.VERSION.SDK_INT>=26)s.setSafeBrowsingEnabled(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);String defaultUa=WebSettings.getDefaultUserAgent(this);boolean desktop=getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("desktop",false);s.setUserAgentString((desktop?defaultUa.replace("Android","X11; Linux x86_64").replace("Mobile",""):defaultUa)+" AegesBrowser/0.1");
        if(priv){s.setCacheMode(WebSettings.LOAD_NO_CACHE);t.view.clearCache(true);}
        t.view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                Uri uri=r.getUrl();String scheme=uri.getScheme()==null?"":uri.getScheme().toLowerCase(Locale.ROOT);
                if(scheme.equals("http")||scheme.equals("https"))return false;
                if(!r.hasGesture())return true;
                try{
                    Intent external;
                    if(scheme.equals("intent"))external=Intent.parseUri(uri.toString(),Intent.URI_INTENT_SCHEME);
                    else external=new Intent(Intent.ACTION_VIEW,uri);
                    startActivity(external);
                }catch(Exception ignored){}
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(AdBlocker.shouldBlock(r.getUrl().toString()))return new WebResourceResponse("text/plain","utf-8",new java.io.ByteArrayInputStream(new byte[0]));
                return super.shouldInterceptRequest(v,r);
            }
            @Override public void onPageStarted(WebView v,String url,Bitmap icon){t.loaded=true;t.homePage=url.startsWith("https://aeges.home/");t.internalPage=t.homePage||url.startsWith("https://aeges.search/");if(!t.internalPage)t.readerMode=false;t.url=t.internalPage?"":url;if(active==tabs.indexOf(t))address.setText(t.internalPage?t.internalAddress:t.url);}
            @Override public void onPageFinished(WebView v,String url){t.homePage=url.startsWith("https://aeges.home/");t.internalPage=t.homePage||url.startsWith("https://aeges.search/");t.url=t.internalPage?"":url;t.title=t.homePage?"Aeges Browser":t.internalPage?"Aeges Search":(v.getTitle()==null?url:v.getTitle());if(!t.privateTab&&!t.internalPage){try{org.json.JSONObject visit=new org.json.JSONObject();visit.put("title",t.title);visit.put("url",url);BrowserApi.post(MainActivity.this,"/api/v1/history",visit,(data,error)->{});}catch(Exception ignored){}}if(!t.internalPage&&t.darkMode)applyDarkMode(t,true);if(active==tabs.indexOf(t)){address.setText(t.internalPage?t.internalAddress:t.url);refreshTabs();}}
        });
        t.view.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){runOnUiThread(()->askWebPermission(request));}
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){runOnUiThread(()->askLocationPermission(origin,callback));}
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(pendingFileChooser!=null)pendingFileChooser.onReceiveValue(null);
                pendingFileChooser=callback;
                try{startActivityForResult(params.createIntent(),73);return true;}
                catch(Exception e){pendingFileChooser=null;callback.onReceiveValue(null);return false;}
            }
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean gesture,android.os.Message resultMsg){
                if(!gesture||tabs.size()>=20)return false;
                int before=tabs.size();newTab(false);if(tabs.size()==before)return false;
                WebView.WebViewTransport transport=(WebView.WebViewTransport)resultMsg.obj;
                transport.setWebView(current().view);resultMsg.sendToTarget();return true;
            }
        });
        t.view.setDownloadListener((url,ua,disposition,mime,length)->{
            if((mime!=null&&(mime.startsWith("video/")||mime.startsWith("audio/")))&&!getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_video_downloads",true)){toast("Video and audio downloads are disabled in Add-ons.");return;}
            requestDownloadSafety(url,ua,disposition,mime,t.url);
        });
        tabs.add(t);active=tabs.size()-1;viewport.removeAllViews();viewport.addView(t.view,new FrameLayout.LayoutParams(-1,-1));address.setText("");refreshTabs();if(!restoringTabs)showHomePage(t);
    }
    private void showHomePage(Tab tab){
        Runnable fallback=()->{if(tabs.contains(tab))renderHomePage(tab,null);};
        if(!BrowserApi.isSignedIn(this)){fallback.run();return;}
        BrowserApi.get(this,"/api/v1/bookmarks",(data,error)->{
            if(!tabs.contains(tab))return;
            if(error!=null){fallback.run();return;}
            renderHomePage(tab,data.optJSONArray("items"));
        });
    }
    private void renderHomePage(Tab tab,org.json.JSONArray bookmarks){
        StringBuilder html=new StringBuilder("<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><meta charset='utf-8'><style>body{margin:0;padding:28px 20px;background:#10131b;color:#e8edf5;font:16px sans-serif}main{max-width:900px;margin:auto}h1{font-size:34px;margin:18px 0 6px}.muted{color:#9aa8bd}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin:22px 0}.tile{display:block;padding:18px 14px;background:#1b2230;border:1px solid #303b4e;border-radius:14px;color:#e8edf5;text-decoration:none;overflow-wrap:anywhere}.tile strong{display:block;margin-bottom:5px}.section{margin-top:28px;font-size:18px}</style></head><body><main><h1>Aeges Browser</h1><p class='muted'>Search the web or enter an address in the bar above.</p><div class='section'>Quick access</div><div class='grid'>");
        String[][] shortcuts={{"Google","https://www.google.com"},{"YouTube","https://www.youtube.com"},{"Wikipedia","https://www.wikipedia.org"},{"GitHub","https://github.com"},{"Reddit","https://www.reddit.com"},{"Hacker News","https://news.ycombinator.com"}};
        for(String[] item:shortcuts)html.append("<a class='tile' href='").append(item[1]).append("'><strong>").append(item[0]).append("</strong><span class='muted'>").append(item[1].replace("https://","")).append("</span></a>");
        if(bookmarks!=null&&bookmarks.length()>0){
            html.append("</div><div class='section'>Your bookmarks</div><div class='grid'>");
            for(int i=0;i<bookmarks.length()&&i<30;i++){org.json.JSONObject item=bookmarks.optJSONObject(i);if(item==null)continue;String url=item.optString("url");if(!url.startsWith("https://")&&!url.startsWith("http://"))continue;html.append("<a class='tile' href='").append(escapeHtml(url)).append("'><strong>").append(escapeHtml(item.optString("title",url))).append("</strong><span class='muted'>").append(escapeHtml(url)).append("</span></a>");}
        }
        html.append("</div></main></body></html>");
        tab.homePage=true;tab.internalPage=true;tab.internalAddress="";tab.url="";tab.title="Aeges Browser";tab.loaded=true;
        tab.view.loadDataWithBaseURL("https://aeges.home/",html.toString(),"text/html","UTF-8",null);
    }
    private void refreshTabs(){
        tabsBar.removeAllViews();
        for(int i=0;i<tabs.size();i++){
            final int index=i;Button b=button((i==active?"● ":"")+tabs.get(i).title);
            b.setOnClickListener(v->selectTab(index));
            b.setOnLongClickListener(v->{closeTab(index);return true;});
            tabsBar.addView(b,new LinearLayout.LayoutParams(0,dp(42),1));
        }
    }
    private void selectTab(int index){
        if(index<0||index>=tabs.size())return;
        active=index;viewport.removeAllViews();Tab t=current();
        viewport.addView(t.view,new FrameLayout.LayoutParams(-1,-1));address.setText(t.url);
        if(!t.loaded&&!t.url.isEmpty()){t.loaded=true;t.view.loadUrl(t.url);}
        refreshTabs();
    }
    private void closeTab(int index){
        if(index<0||index>=tabs.size())return;
        Tab removed=tabs.remove(index);removed.view.stopLoading();removed.view.destroy();
        if(tabs.isEmpty()){active=0;newTab(false);return;}
        if(index<active)active--;else if(index==active)active=Math.min(index,tabs.size()-1);
        selectTab(active);
    }
    private void restoreTabs(){
        Cursor saved=null;ArrayList<String> urls=new ArrayList<>(),titles=new ArrayList<>();int selected=0;
        try{
            saved=db.getSavedTabs();
            while(saved.moveToNext()){
                String url=saved.getString(0),title=saved.getString(1);
                if(url==null||url.isEmpty())continue;
                urls.add(url);titles.add(title==null||title.isEmpty()?"Restored tab":title);
                if(saved.getInt(3)==1)selected=urls.size()-1;
            }
        }catch(Exception ignored){}finally{if(saved!=null)saved.close();}
        if(urls.isEmpty()){newTab(false);return;}
        restoringTabs=true;
        for(int i=0;i<urls.size()&&i<20;i++){
            newTab(false);Tab t=current();t.url=urls.get(i);t.title=titles.get(i);t.loaded=false;
        }
        restoringTabs=false;
        active=Math.min(selected,tabs.size()-1);selectTab(active);
    }
    private void saveTabs(){
        ArrayList<String> urls=new ArrayList<>(),titles=new ArrayList<>();int selected=0;
        for(int i=0;i<tabs.size();i++){Tab t=tabs.get(i);if(t.privateTab)continue;urls.add(t.url);titles.add(t.title);if(i==active)selected=urls.size()-1;}
        db.saveTabs(urls,titles,selected);
    }
    private String fallbackSearchUrl(String query){
        String q=Uri.encode(query),category=BrowserApi.searchCategory(this);
        switch(category){
            case "images":return "https://duckduckgo.com/?q="+q+"&iax=images&ia=images";
            case "videos":return "https://duckduckgo.com/?q="+q+"&iax=videos&ia=videos";
            case "academic":return "https://scholar.google.com/scholar?q="+q;
            case "books":return "https://books.google.com/books?q="+q;
            case "news":return "https://news.google.com/search?q="+q;
            case "programming":return "https://duckduckgo.com/?q="+Uri.encode("site:github.com OR site:stackoverflow.com "+query);
            case "education":return "https://duckduckgo.com/?q="+Uri.encode(query+" education");
            default:return "https://duckduckgo.com/?q="+q;
        }
    }
    private void navigate(String raw){
        String q=raw.trim();if(q.isEmpty())return;
        String url;
        if(q.matches("(?i)^https?://.*"))url=q;
        else if(q.matches("(?i)^[a-z0-9.-]+\\.[a-z]{2,}(:[0-9]+)?(/.*)?$"))url="https://"+q;
        else {
            if(BrowserApi.baseUrl(this).isEmpty()){url=fallbackSearchUrl(q);current().view.loadUrl(url);current().url=url;current().loaded=true;return;}
            final String query=q,category=BrowserApi.searchCategory(this);final Tab target=current();BrowserApi.search(this,query,(data,error)->{
                if(!tabs.contains(target))return;
                if(error!=null){String fallback=fallbackSearchUrl(query);target.view.loadUrl(fallback);target.url=fallback;return;}
                if(BrowserApi.isSignedIn(this)){try{org.json.JSONObject entry=new org.json.JSONObject();entry.put("query",query);entry.put("category",category);BrowserApi.post(this,"/api/v1/search/history",entry,(saved,saveError)->{});}catch(Exception ignored){}}
                target.internalPage=true;target.homePage=false;target.internalAddress=query;target.url="";target.view.loadDataWithBaseURL("https://aeges.search/",searchHtml(data,query),"text/html","UTF-8",null);
            });return;
        }
        current().view.loadUrl(url);current().url=url;
    }
    private String escapeHtml(String value){
        if(value==null)return "";return value.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\"","&quot;").replace("'","&#39;");
    }
    private String searchHtml(org.json.JSONObject data,String query){
        StringBuilder html=new StringBuilder("<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><meta charset='utf-8'><style>body{font:16px sans-serif;background:#10131b;color:#e8edf5;margin:0;padding:18px}h1{font-size:22px}article{padding:14px 0;border-bottom:1px solid #303746}a{color:#8ab4ff;font-size:18px;text-decoration:none}.url{color:#91a0b5;font-size:12px;word-break:break-all}.snippet{color:#c1cad7;line-height:1.45}article img{max-width:100%;max-height:240px;object-fit:contain;display:block;margin:8px 0}</style></head><body><h1>Aeges search</h1><p>Results for <b>").append(escapeHtml(query)).append("</b></p>");
        org.json.JSONArray results=data.optJSONArray("results");
        if(results==null||results.length()==0)html.append("<p>No results returned. Try another search.</p>");
        else for(int i=0;i<results.length();i++){org.json.JSONObject item=results.optJSONObject(i);if(item==null)continue;String link=item.optString("url");html.append("<article><a href='").append(escapeHtml(link)).append("'>").append(escapeHtml(item.optString("title"))).append("</a>");org.json.JSONObject metadata=item.optJSONObject("metadata");if(metadata!=null&&!metadata.isNull("image"))html.append("<img loading='lazy' src='").append(escapeHtml(metadata.optString("image"))).append("'>");html.append("<p class='url'>").append(escapeHtml(item.optString("source"))).append(" · ").append(escapeHtml(link)).append("</p><p class='snippet'>").append(escapeHtml(item.optString("snippet"))).append("</p></article>");}
        return html.append("</body></html>").toString();
    }

    private void askWebPermission(PermissionRequest request){
        ArrayList<String> needed=new ArrayList<>();
        for(String resource:request.getResources()){
            if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource))needed.add(Manifest.permission.CAMERA);
            else if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource))needed.add(Manifest.permission.RECORD_AUDIO);
            else {request.deny();return;}
        }
        String origin=request.getOrigin().toString();
        for(String permission:needed)if("block".equals(db.permissionDecision(origin,permission))){request.deny();return;}
        boolean allGranted=true;
        for(String permission:needed)allGranted&=checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
        boolean remembered=true;
        for(String permission:needed)remembered&="allow".equals(db.permissionDecision(origin,permission));
        if(allGranted&&remembered){request.grant(request.getResources());return;}
        new AlertDialog.Builder(this).setTitle("Website permission")
            .setMessage(origin+" wants to use "+(needed.size()>1?"your camera and microphone":needed.contains(Manifest.permission.CAMERA)?"your camera":"your microphone")+".")
            .setNegativeButton("Block",(d,w)->{for(String permission:needed)db.setPermissionDecision(origin,permission,"block");request.deny();})
            .setPositiveButton("Allow",(d,w)->{
                ArrayList<String> missing=new ArrayList<>();
                for(String permission:needed)if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED)missing.add(permission);
                if(missing.isEmpty()){for(String permission:needed)db.setPermissionDecision(origin,permission,"allow");request.grant(request.getResources());return;}
                pendingWebPermission=request;pendingWebOrigin=origin;pendingWebPermissionNames=needed;
                requestPermissions(missing.toArray(new String[0]),WEB_PERMISSION_REQUEST);
            }).show();
    }
    private void askLocationPermission(String origin,GeolocationPermissions.Callback callback){
        String decision=db.permissionDecision(origin,Manifest.permission.ACCESS_FINE_LOCATION);
        if("block".equals(decision)){callback.invoke(origin,false,false);return;}
        if("allow".equals(decision)&&checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED){callback.invoke(origin,true,false);return;}
        new AlertDialog.Builder(this).setTitle("Location permission")
            .setMessage(origin+" wants to access this device location.")
            .setNegativeButton("Block",(d,w)->{db.setPermissionDecision(origin,Manifest.permission.ACCESS_FINE_LOCATION,"block");callback.invoke(origin,false,false);})
            .setPositiveButton("Allow",(d,w)->{
                if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED){db.setPermissionDecision(origin,Manifest.permission.ACCESS_FINE_LOCATION,"allow");callback.invoke(origin,true,false);return;}
                pendingGeoOrigin=origin;pendingGeoCallback=callback;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION},GEO_PERMISSION_REQUEST);
            }).show();
    }
    @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] grantResults){
        super.onRequestPermissionsResult(requestCode,permissions,grantResults);
        if(requestCode==WEB_PERMISSION_REQUEST&&pendingWebPermission!=null){
            boolean granted=grantResults.length>0;
            for(int result:grantResults)granted&=result==PackageManager.PERMISSION_GRANTED;
            if(pendingWebPermissionNames!=null)for(String permission:pendingWebPermissionNames)db.setPermissionDecision(pendingWebOrigin,permission,granted?"allow":"block");
            try{if(granted)pendingWebPermission.grant(pendingWebPermission.getResources());else pendingWebPermission.deny();}catch(Exception ignored){}
            pendingWebPermission=null;pendingWebOrigin=null;pendingWebPermissionNames=null;
        }else if(requestCode==GEO_PERMISSION_REQUEST&&pendingGeoCallback!=null){
            boolean granted=grantResults.length>0&&grantResults[0]==PackageManager.PERMISSION_GRANTED;
            db.setPermissionDecision(pendingGeoOrigin,Manifest.permission.ACCESS_FINE_LOCATION,granted?"allow":"block");
            pendingGeoCallback.invoke(pendingGeoOrigin,granted,false);pendingGeoCallback=null;pendingGeoOrigin=null;
        }
    }
    private void requestDownloadSafety(String url,String userAgent,String disposition,String mime,String referer){
        if(BrowserApi.baseUrl(this).isEmpty()){beginDownload(url,userAgent,disposition,mime,referer);return;}
        try{
            org.json.JSONObject body=new org.json.JSONObject();body.put("url",url);
            BrowserApi.postPublic(this,"/api/v1/security/check-url",body,(result,error)->{
                if(error!=null||result==null||result.isNull("safe")){
                    new AlertDialog.Builder(this).setTitle("Download safety unknown").setMessage("Aeges could not verify this download URL. Continue anyway?")
                        .setNegativeButton("Cancel",null).setPositiveButton("Download",(d,w)->beginDownload(url,userAgent,disposition,mime,referer)).show();return;
                }
                if(!result.optBoolean("safe",false)){
                    new AlertDialog.Builder(this).setTitle("Potentially dangerous download").setMessage("This URL appears in a known threat feed. Downloading may put your device or accounts at risk.")
                        .setNegativeButton("Cancel",null).setPositiveButton("Download anyway",(d,w)->beginDownload(url,userAgent,disposition,mime,referer)).show();return;
                }
                beginDownload(url,userAgent,disposition,mime,referer);
            });
        }catch(Exception e){toast("Unable to check download URL.");}
    }
    private void beginDownload(String url,String userAgent,String disposition,String mime,String referer){
        try{
            android.app.DownloadManager.Request req=new android.app.DownloadManager.Request(Uri.parse(url));
            String cookie=CookieManager.getInstance().getCookie(url);if(cookie!=null)req.addRequestHeader("Cookie",cookie);
            if(userAgent!=null&&!userAgent.isEmpty())req.addRequestHeader("User-Agent",userAgent);
            if(referer!=null&&!referer.isEmpty())req.addRequestHeader("Referer",referer);
            req.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setTitle(URLUtil.guessFileName(url,disposition,mime));req.setAllowedOverMetered(true);req.setAllowedOverRoaming(false);
            long downloadId=((android.app.DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
            android.content.ContentValues record=new android.content.ContentValues();record.put("title",reqTitle(url,disposition,mime));record.put("url",url);record.put("status","queued");record.put("download_id",downloadId);record.put("created_at",System.currentTimeMillis());db.getWritableDatabase().insert("downloads",null,record);
            toast("Download queued");
        }catch(Exception e){toast("Unable to start download.");}
    }
    private String reqTitle(String url,String disposition,String mime){return URLUtil.guessFileName(url,disposition,mime);}
    private void showBrowserMenu(){
        String[] options={"Bookmarks","History","Search history","Downloads","Reading list","Save current page","Reader mode","Dark mode","Screenshot","Check site safety","News","Crawl topic","Add-ons","Settings","Aeges account"};
        new AlertDialog.Builder(this).setTitle("Aeges Browser").setItems(options,(d,which)->{
            if(which==0)showSavedRows("bookmarks","title","url");
            else if(which==1)showHistory();
            else if(which==2)showSearchHistory();
            else if(which==3)showDownloads();
            else if(which==4)showSavedRows("reading_list","title","url");
            else if(which==5)saveCurrentToReadingList();
            else if(which==6)toggleReaderMode();
            else if(which==7)toggleDarkMode();
            else if(which==8)captureScreenshot();
            else if(which==9)checkCurrentSiteSafety();
            else if(which==10)showNews();
            else if(which==11)showTopicCrawlDialog();
            else if(which==12)showAddons();
            else if(which==13)showSettings();
            else showAccount();
        }).show();
    }
    private void showSearchHistory(){
        BrowserApi.get(this,"/api/v1/search/history",(data,error)->{
            if(error!=null){toast(error);return;}
            org.json.JSONArray items=data.optJSONArray("items");ArrayList<String> labels=new ArrayList<>(),queries=new ArrayList<>(),categories=new ArrayList<>(),ids=new ArrayList<>();
            if(items!=null)for(int i=0;i<items.length();i++){org.json.JSONObject row=items.optJSONObject(i);if(row!=null){String query=row.optString("query");String category=row.optString("category","all");labels.add(query+" · "+category);queries.add(query);categories.add(category);ids.add(row.optString("id"));}}
            if(labels.isEmpty()){new AlertDialog.Builder(this).setTitle("Search history").setMessage("No saved searches.").setPositiveButton("OK",null).show();return;}
            AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Search history").setItems(labels.toArray(new String[0]),(d,w)->{BrowserApi.setSearchCategory(this,categories.get(w));BrowserApi.putSetting(this,"search_category",categories.get(w),(saved,saveError)->{});navigate(queries.get(w));}).setNegativeButton("Close",null).create();
            dialog.setOnShowListener(shown->dialog.getListView().setOnItemLongClickListener((parent,view,position,itemId)->{
                new AlertDialog.Builder(this).setMessage("Remove this search?").setNegativeButton("Cancel",null)
                    .setPositiveButton("Remove",(confirm,which)->BrowserApi.delete(this,"/api/v1/search/history/"+ids.get(position),(result,err)->{
                        if(err!=null)toast(err);else{dialog.dismiss();showSearchHistory();}
                    })).show();return true;
            }));
            dialog.show();
        });
    }
    private void showDownloads(){
        Cursor cursor=null;ArrayList<String> labels=new ArrayList<>();ArrayList<Long> localIds=new ArrayList<>(),downloadIds=new ArrayList<>();ArrayList<Boolean> complete=new ArrayList<>();
        android.app.DownloadManager manager=(android.app.DownloadManager)getSystemService(DOWNLOAD_SERVICE);
        try{
            cursor=db.getReadableDatabase().query("downloads",new String[]{"id","download_id","title","url"} ,null,null,null,null,"id DESC");
            while(cursor.moveToNext()){
                long localId=cursor.getLong(0),downloadId=cursor.isNull(1)?-1:cursor.getLong(1);
                String title=cursor.getString(2),url=cursor.getString(3),status="Unknown";boolean done=false;int percent=-1;
                if(downloadId>0){
                    Cursor state=manager.query(new android.app.DownloadManager.Query().setFilterById(downloadId));
                    if(state!=null){try{if(state.moveToFirst()){
                        int statusValue=state.getInt(state.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_STATUS));
                        long total=state.getLong(state.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                        long downloaded=state.getLong(state.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                        if(statusValue==android.app.DownloadManager.STATUS_SUCCESSFUL){status="Completed";done=true;percent=100;}
                        else if(statusValue==android.app.DownloadManager.STATUS_FAILED)status="Failed";
                        else if(statusValue==android.app.DownloadManager.STATUS_RUNNING)status="Downloading";
                        else if(statusValue==android.app.DownloadManager.STATUS_PAUSED)status="Paused";
                        else if(statusValue==android.app.DownloadManager.STATUS_PENDING)status="Queued";
                        if(total>0&&!done)percent=(int)(downloaded*100/total);
                        android.content.ContentValues update=new android.content.ContentValues();update.put("status",status);
                        db.getWritableDatabase().update("downloads",update,"id=?",new String[]{String.valueOf(localId)});
                    }}finally{state.close();}}
                }
                labels.add((title==null||title.isEmpty()?url:title)+"\n"+status+(percent>=0?" · "+percent+"%":""));
                localIds.add(localId);downloadIds.add(downloadId);complete.add(done);
            }
        }catch(Exception e){toast("Unable to load downloads.");return;}finally{if(cursor!=null)cursor.close();}
        if(labels.isEmpty()){new AlertDialog.Builder(this).setTitle("Downloads").setMessage("No downloads yet.").setPositiveButton("OK",null).show();return;}
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Downloads").setItems(labels.toArray(new String[0]),(d,w)->{
            long id=downloadIds.get(w);if(id<=0||!complete.get(w)){toast("This download is not ready yet.");return;}
            Uri uri=manager.getUriForDownloadedFile(id);if(uri==null){toast("Downloaded file is unavailable.");return;}
            String mime=manager.getMimeTypeForDownloadedFile(id);try{Intent open=new Intent(Intent.ACTION_VIEW);open.setDataAndType(uri,mime==null?"*/*":mime);open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivity(open);}catch(Exception e){toast("No app can open this file.");}
        }).setNegativeButton("Close",null).create();
        dialog.setOnShowListener(shown->dialog.getListView().setOnItemLongClickListener((parent,view,position,itemId)->{
            new AlertDialog.Builder(this).setMessage("Remove this download and its file?").setNegativeButton("Cancel",null)
                .setPositiveButton("Remove",(d,w)->{
                    long id=downloadIds.get(position);if(id>0)manager.remove(id);
                    db.getWritableDatabase().delete("downloads","id=?",new String[]{String.valueOf(localIds.get(position))});
                    dialog.dismiss();showDownloads();
                }).show();return true;
        }));
        dialog.show();
    }
    private void showSavedRows(String table,String titleCol,String urlCol){
        if(table.equals("bookmarks")||table.equals("reading_list")){
            String path=table.equals("bookmarks")?"/api/v1/bookmarks":"/api/v1/reading-list";
            BrowserApi.get(this,path,(data,error)->{
                if(error!=null){toast(error);return;}
                org.json.JSONArray items=data.optJSONArray("items");ArrayList<String> labels=new ArrayList<>(),urls=new ArrayList<>(),ids=new ArrayList<>();
                if(items!=null)for(int i=0;i<items.length();i++){org.json.JSONObject row=items.optJSONObject(i);if(row!=null){String u=row.optString("url");labels.add(row.optString("title",u)+"\n"+u);urls.add(u);ids.add(row.optString("id"));}}
                if(labels.isEmpty()){new AlertDialog.Builder(this).setMessage("Nothing saved here yet.").setPositiveButton("OK",null).show();return;}
                AlertDialog dialog=new AlertDialog.Builder(this).setTitle(table.replace('_',' ')).setItems(labels.toArray(new String[0]),(d,w)->navigate(urls.get(w))).setNegativeButton("Close",null).create();
                dialog.setOnShowListener(shown->dialog.getListView().setOnItemLongClickListener((parent,view,position,itemId)->{
                    String id=ids.get(position);
                    new AlertDialog.Builder(this).setMessage("Remove this saved page?").setNegativeButton("Cancel",null)
                        .setPositiveButton("Remove",(confirm,which)->BrowserApi.delete(this,path+"/"+id,(result,err)->{
                            if(err!=null)toast(err);else{toast("Removed.");dialog.dismiss();showSavedRows(table,titleCol,urlCol);}
                        })).show();return true;
                }));
                dialog.show();
            });return;
        }
        Cursor cur=null;ArrayList<String> labels=new ArrayList<>(),urls=new ArrayList<>();
        try{cur=db.getReadableDatabase().query(table,new String[]{titleCol,urlCol},null,null,null,null,"id DESC","100");
            while(cur.moveToNext()){String title=cur.getString(0),url=cur.getString(1);labels.add((title==null||title.isEmpty()?url:title)+"\n"+url);urls.add(url);}
        }catch(Exception ignored){}finally{if(cur!=null)cur.close();}
        if(labels.isEmpty()){new AlertDialog.Builder(this).setMessage("Nothing saved here yet.").setPositiveButton("OK",null).show();return;}
        new AlertDialog.Builder(this).setTitle(table.replace('_',' ')).setItems(labels.toArray(new String[0]),(d,which)->{if(urls.get(which)!=null)navigate(urls.get(which));}).setNegativeButton("Close",null).show();
    }
    private void showHistory(){
        BrowserApi.get(this,"/api/v1/history",(data,error)->{
            if(error!=null){toast(error);return;}
            org.json.JSONArray items=data.optJSONArray("items");ArrayList<String> labels=new ArrayList<>(),urls=new ArrayList<>();
            if(items!=null)for(int i=0;i<items.length();i++){org.json.JSONObject row=items.optJSONObject(i);if(row!=null){String u=row.optString("url");labels.add(row.optString("title",u)+"\n"+u);urls.add(u);}}
            AlertDialog.Builder b=new AlertDialog.Builder(this).setTitle("History").setItems(labels.toArray(new String[0]),(d,w)->navigate(urls.get(w))).setPositiveButton("Close",null);
            b.setNeutralButton("Clear history",(d,w)->BrowserApi.delete(this,"/api/v1/history",(result,err)->toast(err==null?"History cleared":"Unable to clear history: "+err)));b.show();
        });
    }
    private void toggleReaderMode(){
        if(!getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_reader_mode",true)){toast("Reader mode is disabled in Add-ons.");return;}
        Tab t=current();if(t==null||t.url.isEmpty())return;
        if(t.readerMode){t.readerMode=false;t.view.reload();return;}
        t.readerMode=true;
        String script="(function(){var nodes=[...document.querySelectorAll('article,main,[role=main]')];var best=nodes.sort((a,b)=>(b.innerText||'').length-(a.innerText||'').length)[0]||document.body;var text=(best.innerText||document.body.innerText||'').trim();var title=document.title;document.body.innerHTML='';var style=document.createElement('style');style.textContent='body{max-width:760px;margin:40px auto;padding:0 22px;background:#fff;color:#222;font:19px/1.75 Georgia,serif}h1{font:bold 32px/1.2 sans-serif}article{white-space:pre-wrap}';document.head.appendChild(style);var h=document.createElement('h1');h.textContent=title;var article=document.createElement('article');article.textContent=text;document.body.append(h,article);})()";
        t.view.evaluateJavascript(script,null);toast("Reader mode enabled. Reload the page to exit.");
    }
    private void toggleDarkMode(){
        if(!getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_dark_mode",false)){toast("Dark mode is disabled in Add-ons.");return;}
        Tab t=current();if(t==null)return;t.darkMode=!t.darkMode;applyDarkMode(t,t.darkMode);
    }
    private void applyDarkMode(Tab t,boolean enabled){
        String script=enabled
            ? "(function(){if(document.getElementById('aeges-dark-mode'))return;var s=document.createElement('style');s.id='aeges-dark-mode';s.textContent='html{background:#111!important;filter:invert(.88) hue-rotate(180deg)}img,video,iframe,canvas{filter:invert(1) hue-rotate(180deg)}';document.documentElement.appendChild(s)})()"
            : "(function(){var s=document.getElementById('aeges-dark-mode');if(s)s.remove()})()";
        t.view.evaluateJavascript(script,null);
    }
    private void captureScreenshot(){
        if(!getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_screenshot",true)){toast("Screenshots are disabled in Add-ons.");return;}
        Tab t=current();if(t==null||t.view.getWidth()<=0||t.view.getHeight()<=0){toast("No page to capture.");return;}
        android.graphics.Bitmap bitmap=android.graphics.Bitmap.createBitmap(t.view.getWidth(),t.view.getHeight(),android.graphics.Bitmap.Config.ARGB_8888);
        t.view.draw(new android.graphics.Canvas(bitmap));
        new Thread(()->{
            java.io.OutputStream out=null;
            try{
                String name="Aeges-"+System.currentTimeMillis()+".png";
                if(Build.VERSION.SDK_INT>=29){
                    android.content.ContentValues values=new android.content.ContentValues();values.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME,name);values.put(android.provider.MediaStore.Images.Media.MIME_TYPE,"image/png");values.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH,android.os.Environment.DIRECTORY_PICTURES+"/Aeges");values.put(android.provider.MediaStore.Images.Media.IS_PENDING,1);
                    Uri uri=getContentResolver().insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values);
                    if(uri==null)throw new java.io.IOException("Unable to create screenshot file.");
                    out=getContentResolver().openOutputStream(uri);bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);out.close();out=null;
                    values.clear();values.put(android.provider.MediaStore.Images.Media.IS_PENDING,0);getContentResolver().update(uri,values,null,null);
                }else{
                    java.io.File dir=new java.io.File(getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES),"Aeges");if(!dir.exists()&&!dir.mkdirs())throw new java.io.IOException("Unable to create screenshot folder.");
                    out=new java.io.FileOutputStream(new java.io.File(dir,name));bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);
                }
                runOnUiThread(()->toast("Screenshot saved to Pictures/Aeges."));
            }catch(Exception e){runOnUiThread(()->toast("Screenshot failed: "+e.getMessage()));}
            finally{try{if(out!=null)out.close();}catch(Exception ignored){}bitmap.recycle();}
        },"aeges-screenshot").start();
    }
    private void saveCurrentToReadingList(){
        Tab t=current();if(t==null||t.url.isEmpty()){toast("No page to save.");return;}
        try{org.json.JSONObject item=new org.json.JSONObject();item.put("title",t.title);item.put("url",t.url);BrowserApi.post(this,"/api/v1/reading-list",item,(data,error)->toast(error==null?"Saved to reading list":error));}
        catch(Exception e){toast("Unable to save page");}
    }
    private void checkCurrentSiteSafety(){
        Tab t=current();if(t==null||t.url.isEmpty()){toast("No website to check.");return;}
        try{
            org.json.JSONObject body=new org.json.JSONObject();body.put("url",t.url);
            BrowserApi.postPublic(this,"/api/v1/security/check-url",body,(data,error)->{
                if(error!=null){new AlertDialog.Builder(this).setTitle("Site safety unavailable").setMessage(error).setPositiveButton("OK",null).show();return;}
                String status=data.optString("status");
                new AlertDialog.Builder(this).setTitle(status.equals("known_malicious")?"Potentially dangerous website":status.equals("no_match")?"No known threat match":"Safety could not be determined")
                    .setMessage(data.optString("message")+"\nChecked: "+android.text.TextUtils.join(", ",data.optJSONArray("checked_sources")==null?new String[0]:jsonArrayStrings(data.optJSONArray("checked_sources"))))
                    .setPositiveButton("OK",null).show();
            });
        }catch(Exception e){toast("Unable to check this website.");}
    }
    private String[] jsonArrayStrings(org.json.JSONArray array){
        String[] values=new String[array.length()];for(int i=0;i<array.length();i++)values[i]=array.optString(i);return values;
    }
    private void showTopicCrawlDialog(){
        EditText input=new EditText(this);input.setSingleLine(true);input.setHint("Enter a topic to crawl");
        new AlertDialog.Builder(this).setTitle("Crawl a topic").setView(input).setNegativeButton("Cancel",null)
            .setPositiveButton("Start",(d,w)->{
                String topic=input.getText().toString().trim();if(topic.isEmpty()){toast("Enter a topic.");return;}
                try{org.json.JSONObject body=new org.json.JSONObject();body.put("topic",topic);body.put("max_pages",2);
                    BrowserApi.post(this,"/api/v1/crawl/topic",body,(result,error)->toast(error==null?"Topic crawl indexed "+result.optInt("pages_crawled")+" pages":error));
                }catch(Exception e){toast("Unable to start topic crawl.");}
            }).show();
    }
    private void showNews(){
        String[] labels={"All news","General","Technology","Science","Programming","Academic","Trending"};
        String[] categories={"all","general","technology","science","programming","academic","trending"};
        new AlertDialog.Builder(this).setTitle("Aeges News").setItems(labels,(d,w)->loadNewsCategory(categories[w])).setNegativeButton("Close",null).show();
    }
    private void loadNewsCategory(String category){
        String path=category.equals("trending")?"/api/v1/news/trending":"/api/v1/news?category="+Uri.encode(category)+"&limit=30";
        BrowserApi.getPublic(this,path,(data,error)->{
            if(error!=null){toast(error);return;}
            if(category.equals("trending")){
                org.json.JSONArray trending=data.optJSONArray("trending");ArrayList<String> topics=new ArrayList<>();
                if(trending!=null)for(int i=0;i<trending.length();i++)topics.add(trending.optString(i));
                if(topics.isEmpty()){toast("No trending topics available.");return;}
                new AlertDialog.Builder(this).setTitle("Trending topics").setItems(topics.toArray(new String[0]),(d,w)->navigate(topics.get(w))).setNegativeButton("Close",null).show();return;
            }
            org.json.JSONArray items=data.optJSONArray("items");ArrayList<String> titles=new ArrayList<>(),urls=new ArrayList<>(),snippets=new ArrayList<>();
            if(items!=null)for(int i=0;i<items.length();i++){org.json.JSONObject row=items.optJSONObject(i);if(row!=null){titles.add(row.optString("title")+" · "+row.optString("source"));urls.add(row.optString("url"));snippets.add(row.optString("snippet"));}}
            if(titles.isEmpty()){toast("No news feeds responded. Try again later.");return;}
            new AlertDialog.Builder(this).setTitle("Aeges News · "+category).setItems(titles.toArray(new String[0]),(d,w)->new AlertDialog.Builder(this).setTitle(titles.get(w)).setMessage(snippets.get(w)).setPositiveButton("Open",(x,y)->navigate(urls.get(w))).setNegativeButton("Close",null).show()).setNegativeButton("Close",null).show();
        });
    }
    private void showSettings(){
        String[] opts={"Use desktop site","Search category","Clear browsing history","Clear browser cache","Clear cookies and site data","Cloudflare backend URL","Manage site permissions","Update ad-block filters","Cloudflare cache statistics","Clear Cloudflare cache"};
        new AlertDialog.Builder(this).setTitle("Settings").setItems(opts,(d,w)->{
            if(w==0){boolean desktop=getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("desktop",false);desktop=!desktop;getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).edit().putBoolean("desktop",desktop).apply();for(Tab t:tabs){WebSettings s=t.view.getSettings();String ua=WebSettings.getDefaultUserAgent(this);s.setUserAgentString(desktop?ua.replace("Android","X11; Linux x86_64").replace("Mobile",""):ua);}if(current()!=null)current().view.reload();}
            else if(w==1)showSearchCategoryDialog();
            else if(w==2)clearSyncedHistory("Browsing and search history cleared.");
            else if(w==3){for(Tab t:tabs)t.view.clearCache(true);toast("Cache cleared");}
            else if(w==4)clearCookiesAndSiteData();
            else if(w==5)showBackendUrlDialog();
            else if(w==6)showSitePermissions();
            else if(w==7)AdBlocker.update(this,(count,error)->toast(error==null?"Ad-block filters updated ("+count+" domains)":"Filter update failed: "+error));
            else if(w==8)showCacheStats();
            else clearEdgeCache();
        }).show();
    }

    private void refreshAddonSettings(){
        BrowserApi.get(this,"/api/v1/addons",(data,error)->{
            if(error!=null)return;
            org.json.JSONArray items=data.optJSONArray("items");if(items==null)return;
            android.content.SharedPreferences.Editor editor=getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).edit();
            for(int i=0;i<items.length();i++){
                org.json.JSONObject item=items.optJSONObject(i);if(item==null)continue;
                editor.putBoolean("addon_"+item.optString("id"),item.optInt("enabled",0)==1);
            }
            editor.apply();
            AdBlocker.setEnabled(getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_ad_blocker",true));
            for(Tab tab:tabs){tab.darkMode=getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_dark_mode",false);if(tab.loaded)applyDarkMode(tab,tab.darkMode);}
            BrowserApi.get(this,"/api/v1/settings",(settingsData,settingsError)->{
                if(settingsError!=null)return;
                org.json.JSONObject settings=settingsData.optJSONObject("settings");
                if(settings!=null){String category=settings.optString("search_category","all");BrowserApi.setSearchCategory(this,category);}
            });
        });
    }
    private void showAddons(){
        BrowserApi.get(this,"/api/v1/addons",(data,error)->{
            if(error!=null){toast(error);return;}
            org.json.JSONArray items=data.optJSONArray("items");if(items==null||items.length()==0){toast("No built-in add-ons are available.");return;}
            String[] ids=new String[items.length()],names=new String[items.length()];boolean[] enabled=new boolean[items.length()];
            for(int i=0;i<items.length();i++){org.json.JSONObject item=items.optJSONObject(i);ids[i]=item==null?"":item.optString("id");names[i]=item==null?"":item.optString("name")+" — "+item.optString("description");enabled[i]=item!=null&&item.optInt("enabled",0)==1;}
            new AlertDialog.Builder(this).setTitle("Aeges Add-ons").setMultiChoiceItems(names,enabled,(dialog,which,isChecked)->{
                String id=ids[which];try{
                    org.json.JSONObject body=new org.json.JSONObject();body.put("enabled",isChecked);
                    BrowserApi.post(this,"/api/v1/addons/"+id+"/toggle",body,(result,err)->{
                        if(err!=null){toast("Unable to update "+id+": "+err);return;}
                        getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).edit().putBoolean("addon_"+id,isChecked).apply();
                        if(id.equals("ad_blocker"))AdBlocker.setEnabled(isChecked);
                        if(id.equals("dark_mode"))for(Tab tab:tabs){tab.darkMode=isChecked;applyDarkMode(tab,isChecked);}
                        toast((isChecked?"Enabled ":"Disabled ")+id.replace('_',' '));
                    });
                }catch(Exception e){toast("Unable to update add-on.");}
            }).setPositiveButton("Done",null).show();
        });
    }
    private void clearSyncedHistory(String successMessage){
        BrowserApi.delete(this,"/api/v1/history",(data,error)->{
            BrowserApi.delete(this,"/api/v1/search/history",(searchData,searchError)->{
                if(error==null&&searchError==null)toast(successMessage);
                else toast("Device data cleared; one or more synced history stores could not be cleared.");
            });
        });
    }
    private void clearCookiesAndSiteData(){
        new AlertDialog.Builder(this).setMessage("Clear cookies, cached site data, form data and browsing history on this device?")
            .setNegativeButton("Cancel",null).setPositiveButton("Clear",(d,w)->{
                CookieManager.getInstance().removeAllCookies(value->{CookieManager.getInstance().flush();});
                android.webkit.WebStorage.getInstance().deleteAllData();
                for(Tab tab:tabs){tab.view.clearCache(true);tab.view.clearFormData();tab.view.clearHistory();}
                db.clearSitePermissions();
                clearSyncedHistory("Cookies, site data and history cleared.");
            }).show();
    }
    private void showCacheStats(){
        BrowserApi.get(this,"/api/v1/cache/stats",(data,error)->{
            if(error!=null){toast(error);return;}
            org.json.JSONObject stats=data.optJSONObject("stats");if(stats==null){toast("Cache statistics unavailable.");return;}
            String message="Hits: "+stats.optInt("hits")+"\nMisses: "+stats.optInt("misses")+"\nWrites: "+stats.optInt("writes")+"\nKnown keys: "+stats.optInt("known_keys")+"\nHit rate: "+Math.round(stats.optDouble("hit_rate")*100)+"%\n\n"+stats.optString("scope");
            new AlertDialog.Builder(this).setTitle("Cloudflare cache statistics").setMessage(message).setPositiveButton("OK",null).show();
        });
    }
    private void clearEdgeCache(){
        new AlertDialog.Builder(this).setMessage("Clear Aeges-managed Cloudflare edge caches?").setNegativeButton("Cancel",null)
            .setPositiveButton("Clear",(d,w)->BrowserApi.post(this,"/api/v1/cache/clear",new org.json.JSONObject(),(data,error)->toast(error==null?"Aeges edge caches cleared.":error))).show();
    }
    private void showSitePermissions(){
        Cursor cursor=db.getSitePermissions();ArrayList<String> labels=new ArrayList<>(),origins=new ArrayList<>(),permissions=new ArrayList<>(),decisions=new ArrayList<>();
        try{while(cursor.moveToNext()){
            String origin=cursor.getString(0),permission=cursor.getString(1),decision=cursor.getString(2);
            labels.add(origin+"\n"+permission.substring(permission.lastIndexOf(".")+1)+" · "+decision);
            origins.add(origin);permissions.add(permission);decisions.add(decision);
        }}finally{cursor.close();}
        if(labels.isEmpty()){new AlertDialog.Builder(this).setTitle("Site permissions").setMessage("No saved site permissions.").setPositiveButton("OK",null).show();return;}
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Site permissions").setItems(labels.toArray(new String[0]),(d,w)->{
            String origin=origins.get(w),permission=permissions.get(w),decision=decisions.get(w);
            new AlertDialog.Builder(this).setTitle(origin).setMessage(permission+" is currently "+decision+".")
                .setNeutralButton("Reset",(x,y)->{db.clearPermissionDecision(origin,permission);showSitePermissions();})
                .setNegativeButton("Block",(x,y)->{db.setPermissionDecision(origin,permission,"block");showSitePermissions();})
                .setPositiveButton("Allow",(x,y)->{db.setPermissionDecision(origin,permission,"allow");showSitePermissions();}).show();
        }).setNeutralButton("Clear all",(d,w)->{db.clearSitePermissions();toast("All saved site permissions cleared.");}).setNegativeButton("Close",null).create();
        dialog.show();
    }
    private void showSearchCategoryDialog(){
        String[] categories={"All","General","Programming","Academic","Books","News","Social","Education","Images","Videos"};
        String[] values={"all","general","programming","academic","books","news","social","education","images","videos"};
        int selected=0;for(int i=0;i<values.length;i++)if(values[i].equals(BrowserApi.searchCategory(this)))selected=i;
        new AlertDialog.Builder(this).setTitle("Search category").setSingleChoiceItems(categories,selected,(dialog,which)->{
            BrowserApi.setSearchCategory(this,values[which]);BrowserApi.putSetting(this,"search_category",values[which],(result,error)->{if(error!=null)toast("Search category saved locally; cloud sync failed.");});dialog.dismiss();toast("Search category: "+categories[which]);
        }).setNegativeButton("Close",null).show();
    }
    private void showBackendUrlDialog(){
        EditText input=new EditText(this);input.setSingleLine(true);input.setHint("https://your-worker.workers.dev");input.setText(BrowserApi.baseUrl(this));
        new AlertDialog.Builder(this).setTitle("Aeges Cloudflare backend").setMessage("Enter the HTTPS URL of your deployed Aeges Worker.").setView(input)
            .setNegativeButton("Cancel",null).setPositiveButton("Save",(d,w)->{String value=input.getText().toString().trim();if(!value.isEmpty()&&!value.matches("(?i)^https://[^/]+/?$")){toast("Enter a valid HTTPS Worker origin.");return;}BrowserApi.setBaseUrl(this,value);if(BrowserApi.isSignedIn(this)){BrowserApi.registerDevice(this,(data,error)->{});refreshAddonSettings();}AdBlocker.update(this,(count,error)->{});toast("Backend URL saved.");}).show();
    }
    private void showDevices(){
        BrowserApi.get(this,"/api/v1/devices",(data,error)->{
            if(error!=null){toast(error);return;}
            org.json.JSONArray items=data.optJSONArray("items");ArrayList<String> labels=new ArrayList<>(),ids=new ArrayList<>();
            if(items!=null)for(int i=0;i<items.length();i++){
                org.json.JSONObject row=items.optJSONObject(i);if(row==null)continue;
                String id=row.optString("id"),label=row.optString("label","Android device");
                long seen=row.optLong("last_seen_at",0);
                boolean current=id.equals(BrowserApi.deviceId(this));
                labels.add(label+(current?" · This device":"")+"\nLast seen: "+(seen>0?new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm",java.util.Locale.getDefault()).format(new java.util.Date(seen*1000L)):"Unknown"));
                ids.add(id);
            }
            if(labels.isEmpty()){toast("No registered devices.");return;}
            new AlertDialog.Builder(this).setTitle("Aeges devices").setItems(labels.toArray(new String[0]),(dialog,which)->{
                String id=ids.get(which);if(id.equals(BrowserApi.deviceId(this))){toast("This is the current device.");return;}
                new AlertDialog.Builder(this).setMessage("Remove this device from your Aeges account?").setNegativeButton("Cancel",null)
                    .setPositiveButton("Remove",(d,w)->BrowserApi.delete(this,"/api/v1/devices/"+id,(result,err)->toast(err==null?"Device removed":err))).show();
            }).setNegativeButton("Close",null).show();
        });
    }
    private void showChangePasswordDialog(){
        EditText oldPassword=new EditText(this),newPassword=new EditText(this),confirm=new EditText(this);
        oldPassword.setSingleLine(true);oldPassword.setHint("Current password");oldPassword.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        newPassword.setSingleLine(true);newPassword.setHint("New password (12+ characters)");newPassword.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        confirm.setSingleLine(true);confirm.setHint("Confirm new password");confirm.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(20),dp(8),dp(20),0);form.addView(oldPassword);form.addView(newPassword);form.addView(confirm);
        new AlertDialog.Builder(this).setTitle("Change password").setView(form).setNegativeButton("Cancel",null)
            .setPositiveButton("Change",(d,w)->{
                String next=newPassword.getText().toString();
                if(!next.equals(confirm.getText().toString())){toast("New passwords do not match.");return;}
                BrowserApi.changePassword(this,oldPassword.getText().toString(),next,(data,error)->toast(error==null?data.optString("message","Password changed."):error));
            }).show();
    }
    private void showAccount(){
        if(BrowserApi.isSignedIn(this)){
            String[] actions={"Manage devices","Change password","Sign out"};
            new AlertDialog.Builder(this).setTitle("Aeges account").setMessage("You are signed in on this device.").setItems(actions,(d,w)->{
                if(w==0)showDevices();
                else if(w==1)showChangePasswordDialog();
                else new AlertDialog.Builder(this).setMessage("Sign out of this device?").setNegativeButton("Cancel",null)
                    .setPositiveButton("Sign out",(x,y)->BrowserApi.logout(this,(data,error)->{if(deviceHeartbeatTask!=null)autocompleteHandler.removeCallbacks(deviceHeartbeatTask);toast(error==null?"Signed out":error);})).show();
            }).setNegativeButton("Close",null).show();return;
        }
        EditText email=new EditText(this);email.setSingleLine(true);email.setHint("Email address");email.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText password=new EditText(this);password.setSingleLine(true);password.setHint("Password (12+ characters)");password.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(20),dp(8),dp(20),0);form.addView(email);form.addView(password);
        new AlertDialog.Builder(this).setTitle("Sign in to Aeges").setView(form).setNegativeButton("Cancel",null)
            .setPositiveButton("Sign in",(d,w)->BrowserApi.login(this,email.getText().toString().trim(),password.getText().toString(),(data,error)->{if(error==null){BrowserApi.registerDevice(this,(device,deviceError)->{});refreshAddonSettings();startDeviceHeartbeat();toast("Signed in to Aeges");}else toast(error);}))
            .setNeutralButton("Create account",(d,w)->BrowserApi.register(this,email.getText().toString().trim(),password.getText().toString(),(data,error)->toast(error==null?"Account created. Sign in to continue.":error))).show();
    }

    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_SHORT).show();}
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode==73&&pendingFileChooser!=null){
            Uri[] results=WebChromeClient.FileChooserParams.parseResult(resultCode,data);
            pendingFileChooser.onReceiveValue(results);pendingFileChooser=null;
        }
    }
    @Override public void onBackPressed(){Tab t=current();if(t!=null&&t.view.canGoBack())t.view.goBack();else if(tabs.size()>1)closeTab(active);else super.onBackPressed();}
    private void startDeviceHeartbeat(){
        if(!BrowserApi.isSignedIn(this)||BrowserApi.baseUrl(this).isEmpty())return;
        if(deviceHeartbeatTask==null)deviceHeartbeatTask=()->{
            if(isFinishing()||!BrowserApi.isSignedIn(this))return;
            BrowserApi.registerDevice(this,(data,error)->{});
            autocompleteHandler.postDelayed(deviceHeartbeatTask,300000);
        };
        autocompleteHandler.removeCallbacks(deviceHeartbeatTask);autocompleteHandler.postDelayed(deviceHeartbeatTask,300000);
    }
    @Override protected void onResume(){
        super.onResume();
        if(BrowserApi.isSignedIn(this)&&!BrowserApi.baseUrl(this).isEmpty()){BrowserApi.registerDevice(this,(data,error)->{});startDeviceHeartbeat();}
    }
    @Override protected void onPause(){if(deviceHeartbeatTask!=null)autocompleteHandler.removeCallbacks(deviceHeartbeatTask);if(autocompleteTask!=null)autocompleteHandler.removeCallbacks(autocompleteTask);saveTabs();super.onPause();}
    @Override protected void onDestroy(){if(deviceHeartbeatTask!=null)autocompleteHandler.removeCallbacks(deviceHeartbeatTask);if(autocompleteTask!=null)autocompleteHandler.removeCallbacks(autocompleteTask);for(Tab t:tabs)t.view.destroy();db.close();super.onDestroy();}
}
