package com.luminalabs.aeges;

import android.content.*;
import android.database.*;
import android.database.sqlite.*;

public final class BrowserDb extends SQLiteOpenHelper {
    public BrowserDb(Context c) { super(c, "aeges-browser.db", null, 1); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE bookmarks(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,url TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE history(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,url TEXT NOT NULL,visited_at INTEGER NOT NULL)");
        db.execSQL("CREATE INDEX history_visited ON history(visited_at DESC)");
        db.execSQL("CREATE TABLE downloads(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,url TEXT NOT NULL,path TEXT,status TEXT,created_at INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE crawl_pages(id INTEGER PRIMARY KEY AUTOINCREMENT,seed_url TEXT NOT NULL,url TEXT NOT NULL UNIQUE,title TEXT,content_text TEXT,crawled_at INTEGER NOT NULL,status INTEGER)");
        db.execSQL("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE tab_sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,url TEXT,title TEXT,position INTEGER NOT NULL,last_active INTEGER NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion) { }
    public void visit(String title,String url) {
        ContentValues v=new ContentValues(); v.put("title",title); v.put("url",url); v.put("visited_at",System.currentTimeMillis());
        getWritableDatabase().insert("history",null,v);
        getWritableDatabase().execSQL("DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY visited_at DESC LIMIT 2000)");
    }
    public void bookmark(String title,String url) {
        ContentValues v=new ContentValues(); v.put("title",title); v.put("url",url); v.put("created_at",System.currentTimeMillis());
        getWritableDatabase().insertWithOnConflict("bookmarks",null,v,SQLiteDatabase.CONFLICT_REPLACE);
    }
}
