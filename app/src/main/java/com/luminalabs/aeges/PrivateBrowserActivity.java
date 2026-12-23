package com.luminalabs.aeges;

import android.app.*;
import android.os.*;
import android.view.*;
import android.view.inputmethod.*;
import android.webkit.*;
import android.widget.*;
import android.net.Uri;

public final class PrivateBrowserActivity extends Activity {
    private static boolean privateSuffixConfigured=false;
    private WebView web;
    private EditText address;
    @Override public void onCreate(Bundle state) {
        if(Build.VERSION.SDK_INT>=28&&!privateSuffixConfigured){WebView.setDataDirectorySuffix("aeges-private");privateSuffixConfigured=true;}
        super.onCreate(state);
        AdBlocker.loadCache(this);AdBlocker.setEnabled(getSharedPreferences("aeges_browser_settings",MODE_PRIVATE).getBoolean("addon_ad_blocker",true));
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff171326);
        LinearLayout bar=new LinearLayout(this);bar.setPadding(6,6,6,6);
        Button back=new Button(this);back.setText("‹");back.setOnClickListener(v->{if(web.canGoBack())web.goBack();});
        address=new EditText(this);address.setSingleLine(true);address.setHint("Private browsing");address.setTextColor(-1);address.setHintTextColor(0xffb5abc9);address.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((v,a,e)->{if(a==EditorInfo.IME_ACTION_GO){load(address.getText().toString());((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(address.getWindowToken(),0);return true;}return false;});
        Button go=new Button(this);go.setText("Go");go.setOnClickListener(v->load(address.getText().toString()));
        Button close=new Button(this);close.setText("Close private");close.setOnClickListener(v->finish());
        bar.addView(back);bar.addView(address,new LinearLayout.LayoutParams(0,dp(48),1));bar.addView(go);bar.addView(close);root.addView(bar);
        web=new WebView(this);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setCacheMode(WebSettings.LOAD_NO_CACHE);s.setAllowFileAccess(false);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setAllowContentAccess(true);s.setGeolocationEnabled(true);s.setMediaPlaybackRequiresUserGesture(true);if(Build.VERSION.SDK_INT>=26)s.setSafeBrowsingEnabled(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
            Uri uri=r.getUrl();String scheme=uri.getScheme()==null?"":uri.getScheme().toLowerCase(java.util.Locale.ROOT);
            if(scheme.equals("http")||scheme.equals("https"))return false;
            if(!r.hasGesture())return true;
            try{startActivity(scheme.equals("intent")?android.content.Intent.parseUri(uri.toString(),android.content.Intent.URI_INTENT_SCHEME):new android.content.Intent(android.content.Intent.ACTION_VIEW,uri));}catch(Exception ignored){}
            return true;
        }@Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){if(AdBlocker.shouldBlock(r.getUrl().toString()))return new WebResourceResponse("text/plain","utf-8",new java.io.ByteArrayInputStream(new byte[0]));return super.shouldInterceptRequest(v,r);}@Override public void onPageStarted(WebView v,String u,android.graphics.Bitmap b){address.setText(u);}});
        web.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest r){r.deny();}});
        web.setDownloadListener((u,ua,d,mime,len)->{DownloadManager.Request r=new DownloadManager.Request(Uri.parse(u));r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);r.setTitle(URLUtil.guessFileName(u,d,mime));((DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(r);});
        root.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
        load("https://duckduckgo.com/");
    }
    private int dp(int n){return (int)(n*getResources().getDisplayMetrics().density);}
    private void load(String raw){String q=raw.trim();if(q.isEmpty())return;String u=q.matches("(?i)^https?://.*")?q:q.matches("(?i)^[a-z0-9.-]+\\.[a-z]{2,}(:[0-9]+)?(/.*)?$")?"https://"+q:"https://duckduckgo.com/?q="+Uri.encode(q);web.loadUrl(u);}
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){
        if(web!=null){web.stopLoading();web.clearHistory();web.clearCache(true);web.loadUrl("about:blank");web.destroy();web=null;}
        CookieManager cm=CookieManager.getInstance();cm.removeAllCookies(null);cm.flush();WebStorage.getInstance().deleteAllData();
        super.onDestroy();
    }
}
