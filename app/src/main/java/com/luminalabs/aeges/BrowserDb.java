package com.luminalabs.aeges;

import android.content.*;
import android.database.*;
import android.database.sqlite.*;

public final class BrowserDb extends SQLiteOpenHelper {
    public BrowserDb(Context c) { super(c,"aeges-browser.db",null,4); }
    @Override public void onCreate(SQLiteDatabase db) {
        // Device-only state and local caches. Cross-device browser records live in Cloudflare D1.
        db.execSQL("CREATE TABLE downloads(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,url TEXT NOT NULL,path TEXT,status TEXT,download_id INTEGER,created_at INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE tab_sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,url TEXT,title TEXT,position INTEGER NOT NULL,last_active INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE site_permissions(origin TEXT NOT NULL,permission TEXT NOT NULL,decision TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(origin,permission))");
        db.execSQL("CREATE TABLE password_vault(id INTEGER PRIMARY KEY AUTOINCREMENT,origin TEXT NOT NULL,username TEXT NOT NULL,secret_cipher BLOB NOT NULL,iv_version INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(origin,username))");
        db.execSQL("CREATE TABLE adblock_exceptions(host TEXT PRIMARY KEY,created_at INTEGER NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion) {
        if(oldVersion<2) {
            db.execSQL("ALTER TABLE bookmarks ADD COLUMN folder TEXT");
            db.execSQL("CREATE TABLE IF NOT EXISTS reading_list(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,url TEXT NOT NULL UNIQUE,saved_at INTEGER NOT NULL,read_at INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS site_permissions(origin TEXT NOT NULL,permission TEXT NOT NULL,decision TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(origin,permission))");
            db.execSQL("CREATE TABLE IF NOT EXISTS password_vault(id INTEGER PRIMARY KEY AUTOINCREMENT,origin TEXT NOT NULL,username TEXT NOT NULL,secret_cipher BLOB NOT NULL,iv_version INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(origin,username))");
            db.execSQL("CREATE TABLE IF NOT EXISTS adblock_exceptions(host TEXT PRIMARY KEY,created_at INTEGER NOT NULL)");
        }
        if(oldVersion<4) {
            try{db.execSQL("ALTER TABLE downloads ADD COLUMN download_id INTEGER");}catch(SQLiteException ignored){}
        }
        // Version 3 stops creating or writing local bookmark/history/reading-list/crawl tables.
        // Legacy tables on an upgraded device are left untouched rather than silently deleting user data.
    }
    public void saveTabs(java.util.List<String> urls,java.util.List<String> titles,int activeIndex) {
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try {db.delete("tab_sessions",null,null);for(int i=0;i<urls.size();i++){ContentValues v=new ContentValues();v.put("url",urls.get(i));v.put("title",titles.get(i));v.put("position",i);v.put("last_active",i==activeIndex?1:0);db.insert("tab_sessions",null,v);}db.setTransactionSuccessful();}
        finally {db.endTransaction();}
    }
    public Cursor getSavedTabs(){return getReadableDatabase().query("tab_sessions",new String[]{"url","title","position","last_active"},null,null,null,null,"position ASC");}
    public String permissionDecision(String origin,String permission){
        Cursor cursor=null;
        try{cursor=getReadableDatabase().query("site_permissions",new String[]{"decision"},"origin=? AND permission=?",new String[]{origin,permission},null,null,null);
            return cursor.moveToFirst()?cursor.getString(0):null;
        }finally{if(cursor!=null)cursor.close();}
    }
    public void setPermissionDecision(String origin,String permission,String decision){
        ContentValues values=new ContentValues();values.put("origin",origin);values.put("permission",permission);values.put("decision",decision);values.put("updated_at",System.currentTimeMillis());
        getWritableDatabase().insertWithOnConflict("site_permissions",null,values,SQLiteDatabase.CONFLICT_REPLACE);
    }
    public void clearSitePermissions(){getWritableDatabase().delete("site_permissions",null,null);}
    public void clearPermissionDecision(String origin,String permission){getWritableDatabase().delete("site_permissions","origin=? AND permission=?",new String[]{origin,permission});}
    public Cursor getSitePermissions(){return getReadableDatabase().query("site_permissions",new String[]{"origin","permission","decision","updated_at"},null,null,null,null,"origin ASC,permission ASC");}
    public void savePassword(String origin,String username,char[] password)throws Exception {
        byte[] encrypted=VaultCrypto.encrypt(new String(password).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        ContentValues v=new ContentValues();v.put("origin",origin);v.put("username",username);v.put("secret_cipher",encrypted);v.put("iv_version",1);v.put("updated_at",System.currentTimeMillis());
        getWritableDatabase().insertWithOnConflict("password_vault",null,v,SQLiteDatabase.CONFLICT_REPLACE);
        java.util.Arrays.fill(password,'\0');java.util.Arrays.fill(encrypted,(byte)0);
    }
}
