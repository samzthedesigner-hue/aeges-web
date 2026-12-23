import pathlib
import sqlite3

root = pathlib.Path(__file__).resolve().parents[1]
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for migration in ("0001_browser_core.sql", "0002_aegis_backend.sql"):
    db.executescript((root / "migrations" / migration).read_text(encoding="utf-8"))

uid = "user-test"
now = 1_800_000_000
db.execute("INSERT INTO users(id,created_at,updated_at) VALUES(?,?,?)", (uid, now, now))
db.execute("INSERT INTO auth_users(id,email,password_hash,password_salt,created_at,updated_at) VALUES(?,?,?,?,?,?)",
           (uid, "test@example.com", "hash", "salt", now, now))
db.execute("INSERT INTO devices(id,user_id,label,last_seen_at) VALUES(?,?,?,?)", ("old-device", uid, "Legacy device", now))
db.execute("INSERT INTO bookmarks(id,user_id,title,url,created_at,updated_at) VALUES(?,?,?,?,?,?)",
           ("bookmark-1", uid, "Example", "https://example.com", now, now))
db.execute("INSERT INTO reading_list(id,user_id,title,url,saved_at) VALUES(?,?,?,?,?)",
           ("read-1", uid, "Example", "https://example.com/read", now))
db.execute("INSERT INTO history_sync(id,user_id,title,url,visited_at) VALUES(?,?,?,?,?)",
           ("history-1", uid, "Example", "https://example.com", now))
db.execute("INSERT INTO crawl_tasks(id,owner_id,seed_url,status,max_pages,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
           ("crawl-1", uid, "https://example.com", "queued", 10, now, now))
db.execute("INSERT INTO crawl_queue(id,job_id,url,depth) VALUES(?,?,?,?)",
           ("queue-1", "crawl-1", "https://example.com", 0))
db.execute("INSERT INTO crawl_pages(id,owner_id,url,canonical_url,domain,title,text_content,crawled_at) VALUES(?,?,?,?,?,?,?,?)",
           ("page-1", uid, "https://example.com", "https://example.com", "example.com", "Example", "body", now))
db.execute("INSERT INTO crawl_fts(page_id,title,description,text_content) VALUES(?,?,?,?)",
           ("page-1", "Example", "", "body"))
db.execute("INSERT INTO download_jobs(id,owner_id,url,filename,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
           ("download-1", uid, "https://example.com/file", "file", "queued", now, now))
db.execute("INSERT INTO client_devices(id,user_id,label,created_at,last_seen_at) VALUES(?,?,?,?,?)",
           ("device-1", uid, "Android", now, now))
db.execute("INSERT INTO user_preferences(user_id,preference_key,value_json,updated_at) VALUES(?,?,?,?)",
           (uid, "theme", '"dark"', now))
db.execute("INSERT INTO browser_sessions(id,user_id,device_id,label,state_json,updated_at) VALUES(?,?,?,?,?,?)",
           ("session-1", uid, "device-1", "Session", "{}", now))
db.execute("INSERT INTO browser_events(id,user_id,device_id,event_type,payload_json,created_at) VALUES(?,?,?,?,?,?)",
           ("event-1", uid, "device-1", "history", "{}", now))
db.execute("INSERT INTO relay_operations(id,user_id,device_id,operation_type,payload_json,created_at) VALUES(?,?,?,?,?,?)",
           ("relay-1", uid, "device-1", "sync", "{}", now))
db.execute("INSERT INTO privacy_state(user_id,device_id,incognito,updated_at) VALUES(?,?,?,?)",
           (uid, "device-1", 1, now))
db.execute("INSERT INTO user_addons(user_id,addon_id,enabled,installed_at) VALUES(?,?,?,?)",
           (uid, "ad-blocker", 0, now))
db.execute("INSERT INTO addon_permissions(user_id,addon_id,permission,granted_at) VALUES(?,?,?,?)",
           (uid, "ad-blocker", "blockContent", now))
db.execute("INSERT INTO auth_sessions(id,user_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)",
           ("auth-session-1", uid, "token-hash", now, now + 3600))
columns = {row[1] for row in db.execute("PRAGMA table_info(download_jobs)")}
assert {"file_type", "progress", "upload_id", "parts_json"}.issubset(columns)
crawl_columns = {row[1] for row in db.execute("PRAGMA table_info(crawl_tasks)")}
assert "max_depth" in crawl_columns
db.commit()

assert db.execute("SELECT COUNT(*) FROM crawl_fts WHERE crawl_fts MATCH 'Example'").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM user_addons WHERE user_id=?", (uid,)).fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM bookmarks WHERE user_id=?", (uid,)).fetchone()[0] == 1
print("D1 migrations and core foreign-key relationships passed SQLite integration checks.")
