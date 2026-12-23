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
    private AegesApiClient api;
    private final android.os.Handler suggestionHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private android.widget.ListPopupWindow suggestionsPopup;
    private Runnable suggestionTask;
    private final android.os.Handler heartbeatHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private final java.util.Set<String> safeApproved=java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    private final Runnable heartbeatTask=new Runnable(){@Override public void run(){if(api!=null&&api.isSignedIn())api.heartbeat();heartbeatHandler.postDelayed(this,30000);}};
    private static final class Tab { WebView view; String title="New tab",url=""; boolean privateTab; }
    @Override public void onCreate(Bundle b) {
        super.onCreate(b); db=new BrowserDb(this); api=new AegesApiClient(this); buildUi(); restoreTabs(); heartbeatHandler.postDelayed(heartbeatTask,30000);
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
        address.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int count,int after){}public void onTextChanged(CharSequence s,int st,int before,int count){if(!address.hasFocus()||!api.isConfigured()||s.length()<2){hideSuggestions();return;}if(suggestionTask!=null)suggestionHandler.removeCallbacks(suggestionTask);String query=s.toString().trim();suggestionTask=()->api.autocomplete(query,(data,error)->{if(error==null&&data!=null&&address.hasFocus()&&address.getText().toString().trim().equals(query))showSuggestions(data);});suggestionHandler.postDelayed(suggestionTask,350);}public void afterTextChanged(android.text.Editable e){}});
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
        Button bookmark=button("☆");bookmark.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){db.bookmark(t.title,t.url);try{org.json.JSONObject item=new org.json.JSONObject().put("title",t.title).put("url",t.url);api.request("POST","/api/v1/bookmarks",item,(data,error)->toast(error==null?"Bookmark synced":"Saved locally; cloud sync unavailable"));api.pushEvent("bookmark",item);}catch(Exception ignored){toast("Bookmarked locally");}}});
        Button readLater=button("Read");readLater.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){android.content.ContentValues value=new android.content.ContentValues();value.put("title",t.title);value.put("url",t.url);value.put("saved_at",System.currentTimeMillis());db.getWritableDatabase().insertWithOnConflict("reading_list",null,value,android.database.sqlite.SQLiteDatabase.CONFLICT_IGNORE);try{org.json.JSONObject item=new org.json.JSONObject().put("title",t.title).put("url",t.url);if(api.isSignedIn())api.saveReadingList(t.title,t.url,(data,error)->toast(error==null?"Saved to cloud reading list":"Saved locally; cloud sync failed"));else toast("Saved to local reading list");api.pushEvent("reading_list",item);}catch(Exception ignored){toast("Saved locally");}}});
        Button crawl=button("Crawl");crawl.setOnClickListener(v->{Tab t=current();if(t!=null&&!t.url.isEmpty()){if(!api.isSignedIn()){showAccountDialog();return;}api.crawl(t.url,(data,error)->toast(error==null?"Cloud crawl queued":"Crawl failed: "+error));}});
        Button menu=button("Menu");menu.setOnClickListener(v->showBrowserMenu());
        actions.addView(add);actions.addView(privateBtn);actions.addView(bookmark);actions.addView(readLater);actions.addView(crawl);actions.addView(menu);root.addView(actions);
        setContentView(root);
    }
    private Button button(String text){Button b=new Button(this);b.setText(text);b.setTextSize(12);b.setAllCaps(false);return b;}
    private int dp(int x){return (int)(x*getResources().getDisplayMetrics().density);}
    private void restoreTabs(){
        Cursor saved=db.getSavedTabs();ArrayList<String> urls=new ArrayList<>(),titles=new ArrayList<>();int selected=0;
        try{while(saved.moveToNext()){urls.add(saved.getString(0));titles.add(saved.getString(1));if(saved.getInt(3)==1)selected=urls.size()-1;}}finally{saved.close();}
        if(urls.isEmpty()){newTab(false);return;}
        for(int i=0;i<urls.size();i++){newTab(false);current().title=titles.get(i);current().url=urls.get(i);current().view.loadUrl(urls.get(i));}
        active=Math.min(selected,tabs.size()-1);viewport.removeAllViews();viewport.addView(current().view,new FrameLayout.LayoutParams(-1,-1));address.setText(current().url);refreshTabs();
    }
    private Tab current(){return tabs.isEmpty()?null:tabs.get(active);}
    private void newTab(boolean priv){
        Tab t=new Tab();t.privateTab=priv;t.view=new WebView(this);
        WebSettings s=t.view.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setDatabaseEnabled(true);s.setSupportMultipleWindows(true);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setUserAgentString(s.getUserAgentString()+" AegesBrowser/0.1");
        if(priv){s.setCacheMode(WebSettings.LOAD_NO_CACHE);t.view.clearCache(true);}
        t.view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){String target=r.getUrl().toString();if(safeApproved.remove(target))return false;if(!target.startsWith("http://")&&!target.startsWith("https://"))return false;if(api.isConfigured()){api.checkUrl(target,(data,error)->{if(error!=null||data==null){safeApproved.add(target);v.loadUrl(target);}else if(data.optBoolean("safe",true)){safeApproved.add(target);v.loadUrl(target);}else toast("Aeges blocked a reported unsafe website");});return true;}return false;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(AdBlocker.shouldBlock(r.getUrl().toString()))return new WebResourceResponse("text/plain","utf-8",new java.io.ByteArrayInputStream(new byte[0]));
                return super.shouldInterceptRequest(v,r);
            }
            @Override public void onPageStarted(WebView v,String url,Bitmap icon){t.url=url;if(active==tabs.indexOf(t))address.setText(url);}
            @Override public void onPageFinished(WebView v,String url){t.url=url;t.title=v.getTitle()==null?url:v.getTitle();if(!t.privateTab){db.visit(t.title,url);try{api.pushEvent("history",new org.json.JSONObject().put("title",t.title).put("url",url));}catch(Exception ignored){}}if(active==tabs.indexOf(t)){address.setText(url);refreshTabs();}}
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
    private void showSuggestions(org.json.JSONObject data){
        org.json.JSONArray rows=data.optJSONArray("suggestions");ArrayList<String> values=new ArrayList<>();if(rows!=null)for(int i=0;i<rows.length();i++){String value=rows.optString(i);if(!value.isEmpty())values.add(value);}
        if(values.isEmpty()){hideSuggestions();return;}
        if(suggestionsPopup==null){suggestionsPopup=new android.widget.ListPopupWindow(this);suggestionsPopup.setAnchorView(address);suggestionsPopup.setWidth(-1);suggestionsPopup.setHeight(dp(220));suggestionsPopup.setModal(false);suggestionsPopup.setOnItemClickListener((parent,view,position,id)->{String value=(String)parent.getItemAtPosition(position);hideSuggestions();address.setText(value);navigate(value);});}
        suggestionsPopup.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_list_item_1,values));if(!suggestionsPopup.isShowing())suggestionsPopup.show();
    }
    private void hideSuggestions(){if(suggestionsPopup!=null&&suggestionsPopup.isShowing())suggestionsPopup.dismiss();}
    private void navigate(String raw){
        String q=raw.trim();if(q.isEmpty())return;if(suggestionTask!=null)suggestionHandler.removeCallbacks(suggestionTask);hideSuggestions();
        if(q.matches("(?i)^https?://.*")){current().view.loadUrl(q);current().url=q;return;}
        if(q.matches("(?i)^[a-z0-9.-]+\\.[a-z]{2,}(:[0-9]+)?(/.*)?$")){String u="https://"+q;current().view.loadUrl(u);current().url=u;return;}
        if(api.isConfigured()){api.search(q,"all",(data,error)->{if(error==null&&data!=null)showSearchResults(data);else current().view.loadUrl("https://duckduckgo.com/?q="+Uri.encode(q));});}
        else current().view.loadUrl("https://duckduckgo.com/?q="+Uri.encode(q));
    }

    private void showSearchPrompt(){
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(18),dp(8),dp(18),dp(8));
        EditText input=new EditText(this);input.setSingleLine(true);input.setHint("Search the web");input.setTextColor(0xff111111);
        Spinner category=new Spinner(this);String[] types={"all","general","programming","academic","books","social","news","education","images","videos"};
        category.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,types));form.addView(input);form.addView(category);
        new AlertDialog.Builder(this).setTitle("AEGIS Meta-search").setView(form).setPositiveButton("Search",(d,w)->{String q=input.getText().toString().trim(),type=String.valueOf(category.getSelectedItem());if(q.isEmpty())return;if(!api.isConfigured()){navigate(q);return;}api.search(q,type,(data,error)->{if(error!=null||data==null){toast("Meta-search failed: "+error);return;}if("images".equals(type)||"videos".equals(type))showMediaResults(data,type);else showSearchResults(data);});}).setNegativeButton("Cancel",null).show();
    }
    private void showMediaResults(org.json.JSONObject data,String type){
        org.json.JSONArray rows=data.optJSONArray(type);StringBuilder h=new StringBuilder("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{font:16px sans-serif;background:#10131b;color:#e8edf5;padding:14px}a{color:#8ab4ff}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}img{width:100%;height:140px;object-fit:cover;border-radius:8px}article{background:#202736;padding:8px;border-radius:8px}</style><h2>Aeges "+esc(type)+" search</h2><div class='grid'>");
        if(rows!=null)for(int i=0;i<rows.length();i++){org.json.JSONObject x=rows.optJSONObject(i);if(x==null)continue;String url=x.optString("url"),image=x.optString("thumbnail",url);h.append("<article><a href='").append(esc(url)).append("'>");if("images".equals(type))h.append("<img src='").append(esc(image)).append("'>");h.append("<p>").append(esc(x.optString("title"))).append("</p></a></article>");}
        h.append("</div>");current().view.loadDataWithBaseURL("https://aeges.app/",h.toString(),"text/html","UTF-8",null);current().title=type+" results";current().url="aeges://"+type;address.setText(type+" results");refreshTabs();
    }
    private String esc(String value){return value==null?"":value.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\"","&quot;").replace("'","&#39;");}
    private void showSearchResults(org.json.JSONObject data){
        org.json.JSONArray rows=data.optJSONArray("results");StringBuilder h=new StringBuilder("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{font:16px sans-serif;background:#10131b;color:#e8edf5;padding:16px}a{color:#8ab4ff;font-size:18px}article{padding:14px 0;border-bottom:1px solid #303747}.muted{color:#9ba8bb;font-size:12px}</style><h2>Search results</h2><p class='muted'>");
        h.append(esc(data.optString("query"))).append(" · ").append(data.optInt("total")).append(" results</p>");
        if(rows!=null)for(int i=0;i<rows.length();i++){org.json.JSONObject x=rows.optJSONObject(i);if(x==null)continue;h.append("<article><a href='").append(esc(x.optString("url"))).append("'>").append(esc(x.optString("title"))).append("</a><p>").append(esc(x.optString("snippet"))).append("</p><div class='muted'>").append(esc(x.optString("source"))).append("</div></article>");}
        current().view.loadDataWithBaseURL("https://aeges.app/",h.toString(),"text/html","UTF-8",null);current().title="Search results";current().url="aeges://search";address.setText("Search results");refreshTabs();
    }
    private void showNews(){
        if(!api.isConfigured()){toast("Set the Cloudflare backend URL first");return;}
        String[] categories={"All","General","Technology","Science","Programming","Academic","Trending"};
        new AlertDialog.Builder(this).setTitle("AEGIS News").setItems(categories,(d,w)->{if(w==6)api.trendingNews((data,error)->renderNews(data,error,"Trending","items"));else{String[] keys={"all","general","technology","science","programming","academic"};api.news(keys[w],(data,error)->renderNews(data,error,categories[w],"news"));}}).setNegativeButton("Close",null).show();
    }
    private void renderNews(org.json.JSONObject data,String error,String title,String key){
        if(error!=null||data==null){toast("News unavailable: "+error);return;}org.json.JSONArray rows=data.optJSONArray(key);StringBuilder h=new StringBuilder("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{font:16px sans-serif;background:#10131b;color:#e8edf5;padding:16px}a{color:#8ab4ff;font-size:18px}article{padding:14px 0;border-bottom:1px solid #303747}.muted{color:#9ba8bb;font-size:12px}</style><h2>Aeges "+esc(title)+" News</h2>");if(rows!=null)for(int i=0;i<rows.length();i++){org.json.JSONObject x=rows.optJSONObject(i);if(x==null)continue;h.append("<article><a href='").append(esc(x.optString("url"))).append("'>").append(esc(x.optString("title"))).append("</a><p>").append(esc(x.optString("snippet"))).append("</p><div class='muted'>").append(esc(x.optString("category"))).append(" · ").append(esc(x.optString("source"))).append("</div></article>");}current().view.loadDataWithBaseURL("https://aeges.app/",h.toString(),"text/html","UTF-8",null);current().title="Aeges "+title;current().url="aeges://news";address.setText("Aeges "+title);refreshTabs();
    }
    private void showCloudRows(String path,String key){
        api.request("GET",path,null,(data,error)->{if(error!=null||data==null){toast("Cloud data unavailable: "+error);return;}org.json.JSONArray rows=data.optJSONArray(key);if(rows==null){toast("No cloud records");return;}ArrayList<String> labels=new ArrayList<>(),urls=new ArrayList<>();for(int i=0;i<rows.length();i++){org.json.JSONObject x=rows.optJSONObject(i);if(x==null)continue;String u=x.optString("url");urls.add(u);labels.add((x.optString("title").isEmpty()?u:x.optString("title"))+"\n"+u);}if(labels.isEmpty()){toast("Nothing saved yet");return;}new AlertDialog.Builder(this).setTitle(key).setItems(labels.toArray(new String[0]),(d,w)->navigate(urls.get(w))).setNegativeButton("Close",null).show();});
    }
    private void showAddons(){
        if(!api.isSignedIn()){showAccountDialog();return;}
        new AlertDialog.Builder(this).setTitle("Aeges Add-ons").setItems(new String[]{"Installed add-ons","Browse repository"},(d,w)->{if(w==0)showInstalledAddons();else showAddonRepository();}).setNegativeButton("Close",null).show();
    }
    private void showAddonRepository(){
        String[] options={"Popular","Top rated","Recently added","Search repository","Browse category"};
        new AlertDialog.Builder(this).setTitle("AEGIS Add-on Repository").setItems(options,(d,w)->{
            if(w==0)loadAddonRepository("","popular","");
            else if(w==1)loadAddonRepository("","rating","");
            else if(w==2)loadAddonRepository("","recent","");
            else if(w==3){EditText q=new EditText(this);q.setSingleLine(true);q.setHint("Name or description");q.setTextColor(0xff111111);new AlertDialog.Builder(this).setTitle("Search add-ons").setView(q).setPositiveButton("Search",(x,y)->loadAddonRepository(q.getText().toString(),"popular","")).setNegativeButton("Cancel",null).show();}
            else api.addonCategories((data,error)->{if(error!=null||data==null){toast("Categories unavailable");return;}org.json.JSONArray rows=data.optJSONArray("categories");if(rows==null||rows.length()==0){toast("No categories available");return;}ArrayList<String> names=new ArrayList<>();for(int i=0;i<rows.length();i++)names.add(rows.optJSONObject(i).optString("name"));new AlertDialog.Builder(this).setTitle("Add-on categories").setItems(names.toArray(new String[0]),(x,y)->loadAddonRepository("","popular",names.get(y))).setNegativeButton("Close",null).show();});
        }).setNegativeButton("Close",null).show();
    }
    private void loadAddonRepository(String query,String sort,String category){
        api.addonCatalog(query,sort,category,(data,error)->{if(error!=null||data==null){toast("Add-on catalogue unavailable: "+error);return;}org.json.JSONArray rows=data.optJSONArray("available");if(rows==null||rows.length()==0){toast("No matching add-ons");return;}ArrayList<String> labels=new ArrayList<>(),ids=new ArrayList<>();ArrayList<org.json.JSONObject> details=new ArrayList<>();for(int i=0;i<rows.length();i++){org.json.JSONObject a=rows.optJSONObject(i);if(a==null)continue;ids.add(a.optString("id"));details.add(a);labels.add(a.optString("name")+" · "+a.optString("version")+"\n"+a.optString("description"));}new AlertDialog.Builder(this).setTitle("Aeges Add-on Repository").setItems(labels.toArray(new String[0]),(d,w)->{org.json.JSONObject a=details.get(w);String info=a.optString("description")+"\nAuthor: "+a.optString("author")+"\nRating: "+a.optDouble("rating")+" · Downloads: "+a.optInt("downloads")+"\nPermissions: "+a.optJSONArray("permissions");new AlertDialog.Builder(this).setTitle(a.optString("name")).setMessage(info).setPositiveButton("Install",(x,y)->api.installAddon(ids.get(w),(installed,installError)->toast(installError==null?"Add-on installed. Review its permissions before enabling.":"Install failed: "+installError))).setNegativeButton("Close",null).show();}).setNegativeButton("Close",null).show();});
    }
    private void showInstalledAddons(){
        api.installedAddons((data,error)->{if(error!=null||data==null){toast("Installed add-ons unavailable: "+error);return;}org.json.JSONArray rows=data.optJSONArray("addons");if(rows==null||rows.length()==0){toast("No add-ons installed");return;}ArrayList<String> labels=new ArrayList<>(),ids=new ArrayList<>();ArrayList<Boolean> enabled=new ArrayList<>();for(int i=0;i<rows.length();i++){org.json.JSONObject a=rows.optJSONObject(i);if(a==null)continue;ids.add(a.optString("id"));enabled.add(a.optInt("enabled")==1||a.optBoolean("enabled"));labels.add(a.optString("name")+(enabled.get(enabled.size()-1)?" · Enabled":" · Disabled"));}new AlertDialog.Builder(this).setTitle("Installed add-ons").setItems(labels.toArray(new String[0]),(d,w)->{String addonId=ids.get(w);boolean was=enabled.get(w);new AlertDialog.Builder(this).setTitle(labels.get(w)).setItems(new String[]{was?"Disable":"Enable","Review permissions","Uninstall"},(x,action)->{if(action==0)api.toggleAddon(addonId,!was,(result,e)->toast(e==null?"Add-on state updated":"Could not update add-on: "+e));else if(action==1)showAddonPermissions(addonId);else api.uninstallAddon(addonId,(result,e)->toast(e==null?"Add-on removed":result!=null?result.optString("error","Uninstall failed"):"Uninstall failed"));}).setNegativeButton("Close",null).show();}).setNegativeButton("Close",null).show();});
    }
    private void showAddonPermissions(String addonId){
        new AlertDialog.Builder(this).setTitle("Add-on permissions").setItems(new String[]{"Grant permission","Revoke permission"},(d,choice)->{
            String[] permissions={"pageAccess","pageModification","blockContent","storage","network","downloads"};
            new AlertDialog.Builder(this).setTitle(choice==0?"Grant permission":"Revoke permission").setItems(permissions,(x,w)->new AlertDialog.Builder(this).setMessage((choice==0?"Grant ":"Revoke ")+permissions[w]+" for this add-on?").setPositiveButton(choice==0?"Grant":"Revoke",(y,z)->api.setAddonPermission(addonId,permissions[w],choice==0,(r,e)->toast(e==null?"Permission updated":"Permission update failed: "+e))).setNegativeButton("Cancel",null).show()).setNegativeButton("Back",null).show();
        }).setNegativeButton("Close",null).show();
    }
    private void showCloudDownload(){
        if(!api.isSignedIn()){showAccountDialog();return;}
        new AlertDialog.Builder(this).setTitle("Aeges Cloud Downloads").setItems(new String[]{"Start a cloud download","Manage cloud downloads"},(d,w)->{if(w==0)showCloudDownloadPrompt();else showCloudDownloads();}).setNegativeButton("Close",null).show();
    }
    private void showCloudDownloadPrompt(){
        EditText input=new EditText(this);input.setSingleLine(true);input.setHint("https://example.com/file");input.setTextColor(0xff111111);
        new AlertDialog.Builder(this).setTitle("Download to Aeges Cloud").setView(input).setPositiveButton("Start",(d,w)->api.startCloudDownload(input.getText().toString(),(data,error)->toast(error==null?"Cloud download queued: "+data.optString("downloadId"):"Cloud download failed: "+error))).setNegativeButton("Cancel",null).show();
    }
    private void showCloudDownloads(){
        api.cloudDownloads((data,error)->{if(error!=null||data==null){toast("Cloud downloads unavailable: "+error);return;}org.json.JSONArray rows=data.optJSONArray("downloads");if(rows==null||rows.length()==0){toast("No cloud downloads");return;}ArrayList<String> labels=new ArrayList<>(),ids=new ArrayList<>(),statuses=new ArrayList<>();for(int i=0;i<rows.length();i++){org.json.JSONObject x=rows.optJSONObject(i);if(x==null)continue;ids.add(x.optString("id"));String status=x.optString("status");statuses.add(status);labels.add(x.optString("filename")+" · "+status+" · "+String.format(java.util.Locale.US,"%.1f%%",x.optDouble("progress")));}new AlertDialog.Builder(this).setTitle("Cloud downloads").setItems(labels.toArray(new String[0]),(d,w)->{String id=ids.get(w),status=statuses.get(w);ArrayList<String> actions=new ArrayList<>();if("completed".equals(status))actions.add("Save to device");if("downloading".equals(status)||"queued".equals(status))actions.add("Pause");if("paused".equals(status))actions.add("Resume");if(!"completed".equals(status)&&!"cancelled".equals(status))actions.add("Cancel");new AlertDialog.Builder(this).setTitle(labels.get(w)).setItems(actions.toArray(new String[0]),(x,action)->{String selected=actions.get(action);if("Save to device".equals(selected)){try{api.enqueueCloudFileDownload(id);toast("Saving cloud file to device");}catch(Exception e){toast("Could not start file transfer: "+e.getMessage());}}else api.downloadAction(id,selected.toLowerCase(java.util.Locale.ROOT),(result,actionError)->toast(actionError==null?"Download status: "+result.optString("status"):"Download action failed: "+actionError));}).setNegativeButton("Close",null).show();}).setNegativeButton("Refresh", (d,w)->showCloudDownloads()).show();});
    }
    private void showSecurityCheck(){Tab t=current();if(t==null||t.url.isEmpty()){toast("No website is open");return;}api.checkUrl(t.url,(data,error)->{if(error!=null)toast("Security check unavailable: "+error);else toast(data.optBoolean("safe",false)?"No threat match found (not a safety guarantee)":"Aeges reports this website as unsafe");});}
    private void syncLocalDataToCloud(){
        if(!api.isSignedIn())return;
        org.json.JSONArray events=new org.json.JSONArray();
        Cursor c=null;
        try{
            c=db.getReadableDatabase().query("bookmarks",new String[]{"title","url","folder","created_at"},null,null,null,null,"created_at DESC","60");
            while(c.moveToNext()){org.json.JSONObject p=new org.json.JSONObject().put("title",c.getString(0)).put("url",c.getString(1)).put("folder",c.getString(2));events.put(new org.json.JSONObject().put("type","bookmark").put("payload",p).put("createdAt",c.getLong(3)/1000));}
        }catch(Exception ignored){}finally{if(c!=null)c.close();}
        try{
            c=db.getReadableDatabase().query("history",new String[]{"title","url","visited_at"},null,null,null,null,"visited_at DESC","60");
            while(c.moveToNext()){org.json.JSONObject p=new org.json.JSONObject().put("title",c.getString(0)).put("url",c.getString(1));events.put(new org.json.JSONObject().put("type","history").put("payload",p).put("createdAt",c.getLong(2)/1000));}
        }catch(Exception ignored){}finally{if(c!=null)c.close();}
        try{
            c=db.getReadableDatabase().query("reading_list",new String[]{"title","url","saved_at"},null,null,null,null,"saved_at DESC","60");
            while(c.moveToNext()){org.json.JSONObject p=new org.json.JSONObject().put("title",c.getString(0)).put("url",c.getString(1));events.put(new org.json.JSONObject().put("type","reading_list").put("payload",p).put("createdAt",c.getLong(2)/1000));}
        }catch(Exception ignored){}finally{if(c!=null)c.close();}
        api.pushEvents(events,(data,error)->toast(error==null?"Local browser data synced to Aeges Cloudflare database":"Cloud sync incomplete: "+error));
    }
    private void showBackendStatus(){
        if(!api.isConfigured()){toast("Set the Cloudflare backend URL first");return;}
        api.request("GET","/api/v1/health",null,(health,error)->{if(error!=null){toast("Backend unavailable: "+error);return;}api.request("GET","/api/v1/cache/stats",null,(cache,cacheError)->{StringBuilder info=new StringBuilder("Service: ").append(health.optString("status")).append("\nPlatform: ").append(health.optString("platform")).append("\nActive accounts: ").append(health.optInt("users")).append("\nConnected devices: ").append(health.optInt("activeDevices")).append("\nTotal requests: ").append(health.optLong("totalRequests")).append("\nSearch cache: ").append(cacheError==null?cache.optInt("size")+" entries":"unavailable");if(api.isSignedIn())api.request("GET","/api/v1/relay/status",null,(relay,relayError)->{if(relayError==null){info.append("\nRelay devices: ").append(relay.optInt("connectedDevices")).append("\nPending operations: ").append(relay.optInt("pendingOperations"));org.json.JSONObject stats=relay.optJSONObject("stats");if(stats!=null)info.append("\nSearches: ").append(stats.optInt("searches")).append("\nCrawls: ").append(stats.optInt("crawls")).append("\nDownloads: ").append(stats.optInt("downloads")).append("\nAuth events: ").append(stats.optInt("authEvents")).append("\nAdd-on events: ").append(stats.optInt("addonEvents"));}new AlertDialog.Builder(this).setTitle("Aeges backend status").setMessage(info.toString()).setPositiveButton("OK",null).show();});else new AlertDialog.Builder(this).setTitle("Aeges backend status").setMessage(info.toString()).setPositiveButton("OK",null).show();});});
    }
    private void showBackendSettings(){
        EditText input=new EditText(this);input.setSingleLine(true);input.setText(api.getBackendUrl());input.setHint("https://your-worker.workers.dev");input.setTextColor(0xff111111);
        new AlertDialog.Builder(this).setTitle("Cloudflare backend URL").setMessage("Enter the HTTPS URL of the Aeges Worker.").setView(input).setPositiveButton("Save",(d,w)->{try{api.setBackendUrl(input.getText().toString());api.request("GET","/api/v1/health",null,(data,error)->toast(error==null?"Cloudflare backend connected":"Backend check failed: "+error));}catch(Exception e){toast(e.getMessage());}}).setNegativeButton("Cancel",null).show();
    }
    private void showAccountDialog(){
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(20),dp(8),dp(20),dp(8));
        EditText email=new EditText(this);email.setSingleLine(true);email.setHint("Email address");email.setInputType( android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText password=new EditText(this);password.setSingleLine(true);password.setHint("Password (minimum 10 characters)");password.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        form.addView(email);form.addView(password);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle(api.isSignedIn()?"Aeges account":"Sign in or create account").setView(form)
          .setPositiveButton("Sign in",null).setNegativeButton("Register",null).setNeutralButton(api.isSignedIn()?"Sign out":"Cancel",null).create();
        dialog.setOnShowListener(v->{dialog.getButton(-1).setOnClickListener(x->{api.login(email.getText().toString(),password.getText().toString(),(data,error)->{if(error==null){toast("Signed in to Aeges");syncLocalDataToCloud();dialog.dismiss();}else toast("Sign-in failed: "+error);});});dialog.getButton(-2).setOnClickListener(x->{api.register(email.getText().toString(),password.getText().toString(),(data,error)->toast(error==null?"Account created. Email verification is pending.":"Registration failed: "+error));});dialog.getButton(-3).setOnClickListener(x->{if(api.isSignedIn())api.logout((data,error)->toast("Signed out"));dialog.dismiss();});});
        dialog.show();
    }
    private String reqTitle(String url,String disposition,String mime){return URLUtil.guessFileName(url,disposition,mime);}
    private void showBrowserMenu(){
        String[] options={"Search AEGIS","News feed","Account","Cloudflare backend","Add-ons","Cloud downloads","Check current website","Bookmarks","History","Downloads","Reading list","Backend status","Settings"};
        new AlertDialog.Builder(this).setTitle("Aeges Browser").setItems(options,(d,which)->{
            if(which==0)showSearchPrompt();
            else if(which==1)showNews();
            else if(which==2)showAccountDialog();
            else if(which==3)showBackendSettings();
            else if(which==4)showAddons();
            else if(which==5)showCloudDownload();
            else if(which==6)showSecurityCheck();
            else if(which==7){if(api.isSignedIn())showCloudRows("/api/v1/bookmarks","bookmarks");else showSavedRows("bookmarks","title","url");}
            else if(which==8){if(api.isSignedIn())showCloudRows("/api/v1/history?limit=100","history");else showHistory();}
            else if(which==9)showSavedRows("downloads","title","url");
            else if(which==10){if(api.isSignedIn())showCloudRows("/api/v1/reading-list","items");else showSavedRows("reading_list","title","url");}
            else if(which==11)showBackendStatus();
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
            if(w==0){boolean desktop=getPreferences(0).getBoolean("desktop",false);desktop=!desktop;getPreferences(0).edit().putBoolean("desktop",desktop).apply();for(Tab t:tabs){WebSettings s=t.view.getSettings();String ua=WebSettings.getDefaultUserAgent(this);s.setUserAgentString(desktop?ua.replace("Android","X11; Linux x86_64").replace("Mobile",""):ua);}if(api.isSignedIn())try{api.request("PUT","/api/v1/preferences",new org.json.JSONObject().put("preferences",new org.json.JSONObject().put("desktopSite",desktop)),null);}catch(Exception ignored){}if(current()!=null)current().view.reload();}
            else if(w==1){db.getWritableDatabase().delete("history",null,null);if(api.isSignedIn()){api.request("DELETE","/api/v1/history",null,null);try{api.request("POST","/api/v1/privacy/clear-data",new org.json.JSONObject().put("clientId",api.getDeviceId()),null);}catch(Exception ignored){}}toast("History cleared");}
            else {for(Tab t:tabs)t.view.clearCache(true);toast("Cache cleared");}
        }).show();
    }
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_SHORT).show();}
    @Override public void onBackPressed(){Tab t=current();if(t!=null&&t.view.canGoBack())t.view.goBack();else if(tabs.size()>1){viewport.removeView(t.view);tabs.remove(active);active=Math.max(0,active-1);viewport.addView(current().view);refreshTabs();}else super.onBackPressed();}
    @Override protected void onPause(){
        super.onPause();
        ArrayList<String> urls=new ArrayList<>(),titles=new ArrayList<>();
        for(Tab tab:tabs){urls.add(tab.url==null?"":tab.url);titles.add(tab.title==null?"New tab":tab.title);}
        db.saveTabs(urls,titles,active);
        if(api!=null&&api.isSignedIn())try{org.json.JSONArray rows=new org.json.JSONArray();for(int i=0;i<urls.size();i++)rows.put(new org.json.JSONObject().put("url",urls.get(i)).put("title",titles.get(i)));api.saveSession(rows,active);}catch(Exception ignored){}
    }
    @Override protected void onDestroy(){for(Tab t:tabs)t.view.destroy();heartbeatHandler.removeCallbacks(heartbeatTask);if(suggestionTask!=null)suggestionHandler.removeCallbacks(suggestionTask);hideSuggestions();api.disconnect();db.close();api.close();super.onDestroy();}
}
