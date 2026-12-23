PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS auth_users (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE COLLATE NOCASE,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,email_verified INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'active',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,last_login_at INTEGER);
CREATE TABLE IF NOT EXISTS auth_sessions (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,device_id TEXT,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER,last_seen_at INTEGER);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id,expires_at);
CREATE TABLE IF NOT EXISTS auth_tokens (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,purpose TEXT NOT NULL,expires_at INTEGER NOT NULL,consumed_at INTEGER,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS email_outbox (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,recipient TEXT NOT NULL,template TEXT NOT NULL,token_hash TEXT NOT NULL,created_at INTEGER NOT NULL,sent_at INTEGER,status TEXT NOT NULL DEFAULT 'pending');
CREATE TABLE IF NOT EXISTS user_preferences (user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,preference_key TEXT NOT NULL,value_json TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(user_id,preference_key));
CREATE TABLE IF NOT EXISTS browser_sessions (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,device_id TEXT,label TEXT,state_json TEXT NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS browser_events (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,device_id TEXT,event_type TEXT NOT NULL,payload_json TEXT NOT NULL,created_at INTEGER NOT NULL,synced_at INTEGER);
CREATE INDEX IF NOT EXISTS browser_events_user_time ON browser_events(user_id,created_at);
CREATE TABLE IF NOT EXISTS search_cache (cache_key TEXT PRIMARY KEY,response_json TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS crawl_pages (id TEXT PRIMARY KEY,owner_id TEXT REFERENCES auth_users(id) ON DELETE CASCADE,url TEXT NOT NULL,canonical_url TEXT NOT NULL,domain TEXT NOT NULL,title TEXT,description TEXT,text_content TEXT,html_hash TEXT,content_type TEXT,status_code INTEGER,metadata_json TEXT,crawled_at INTEGER NOT NULL,UNIQUE(owner_id,canonical_url));
CREATE INDEX IF NOT EXISTS crawl_pages_domain ON crawl_pages(domain,crawled_at DESC);
CREATE VIRTUAL TABLE IF NOT EXISTS crawl_fts USING fts5(page_id UNINDEXED,title,description,text_content,tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS crawl_tasks (id TEXT PRIMARY KEY,owner_id TEXT REFERENCES auth_users(id) ON DELETE CASCADE,seed_url TEXT NOT NULL,status TEXT NOT NULL,max_pages INTEGER NOT NULL,pages_crawled INTEGER NOT NULL DEFAULT 0,error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,finished_at INTEGER);
ALTER TABLE crawl_tasks ADD COLUMN max_depth INTEGER NOT NULL DEFAULT 2;
CREATE TABLE IF NOT EXISTS crawl_queue (id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES crawl_tasks(id) ON DELETE CASCADE,url TEXT NOT NULL,depth INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',UNIQUE(job_id,url));
CREATE INDEX IF NOT EXISTS crawl_queue_pending ON crawl_queue(job_id,status);
CREATE UNIQUE INDEX IF NOT EXISTS reading_list_user_url ON reading_list(user_id,url);
CREATE TABLE IF NOT EXISTS download_jobs (id TEXT PRIMARY KEY,owner_id TEXT REFERENCES auth_users(id) ON DELETE CASCADE,url TEXT NOT NULL,filename TEXT NOT NULL,mime_type TEXT,status TEXT NOT NULL,bytes_downloaded INTEGER NOT NULL DEFAULT 0,total_bytes INTEGER,object_key TEXT,error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS news_items (id TEXT PRIMARY KEY,category TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL UNIQUE,snippet TEXT,published_at TEXT,source TEXT NOT NULL,fetched_at INTEGER NOT NULL);
ALTER TABLE download_jobs ADD COLUMN file_type TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE download_jobs ADD COLUMN progress REAL NOT NULL DEFAULT 0;
ALTER TABLE download_jobs ADD COLUMN upload_id TEXT;
ALTER TABLE download_jobs ADD COLUMN parts_json TEXT NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS news_category_time ON news_items(category,fetched_at DESC);
CREATE TABLE IF NOT EXISTS addon_catalog (id TEXT PRIMARY KEY,name TEXT NOT NULL,version TEXT NOT NULL,description TEXT NOT NULL,author TEXT NOT NULL,permissions_json TEXT NOT NULL,size INTEGER NOT NULL DEFAULT 0,rating REAL NOT NULL DEFAULT 0,downloads INTEGER NOT NULL DEFAULT 0,category TEXT NOT NULL DEFAULT 'utility',manifest_json TEXT);
CREATE TABLE IF NOT EXISTS user_addons (user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,addon_id TEXT NOT NULL REFERENCES addon_catalog(id) ON DELETE CASCADE,enabled INTEGER NOT NULL DEFAULT 0,installed_at INTEGER NOT NULL,PRIMARY KEY(user_id,addon_id));
CREATE TABLE IF NOT EXISTS addon_permissions (user_id TEXT NOT NULL,addon_id TEXT NOT NULL,permission TEXT NOT NULL,granted_at INTEGER NOT NULL,revoked_at INTEGER,PRIMARY KEY(user_id,addon_id,permission),FOREIGN KEY(user_id,addon_id) REFERENCES user_addons(user_id,addon_id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS relay_operations (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,device_id TEXT,operation_type TEXT NOT NULL,payload_json TEXT NOT NULL,created_at INTEGER NOT NULL,acknowledged_at INTEGER);
CREATE INDEX IF NOT EXISTS relay_pending ON relay_operations(user_id,device_id,acknowledged_at);
CREATE TABLE IF NOT EXISTS client_devices (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,label TEXT NOT NULL,platform TEXT NOT NULL DEFAULT 'android',created_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,disconnected_at INTEGER);
CREATE TABLE IF NOT EXISTS privacy_state (user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,device_id TEXT NOT NULL,incognito INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,PRIMARY KEY(user_id,device_id));
CREATE TABLE IF NOT EXISTS threat_domains (domain TEXT PRIMARY KEY,threat_type TEXT NOT NULL,source TEXT NOT NULL,added_at INTEGER NOT NULL,expires_at INTEGER);
CREATE TABLE IF NOT EXISTS request_limits (bucket_key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,request_count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS backend_activity (singleton_id INTEGER PRIMARY KEY CHECK(singleton_id=1),last_activity_at INTEGER NOT NULL,total_requests INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO backend_activity(singleton_id,last_activity_at,total_requests) VALUES(1,unixepoch(),0);
INSERT OR IGNORE INTO addon_catalog(id,name,version,description,author,permissions_json,size,rating,downloads,category) VALUES
('ad-blocker','Ad Blocker','1.0.0','Blocks ads on web pages','AEGIS','["blockContent","pageModification"]',0,0,0,'privacy'),
('dark-mode','Dark Mode','1.0.0','Forces dark theme on pages','AEGIS','["pageModification"]',0,0,0,'appearance'),
('video-downloader','Video Downloader','1.0.0','Detects downloadable media resources','AEGIS','["downloads","pageAccess"]',0,0,0,'media'),
('reader-mode','Reader Mode','1.0.0','Strips clutter and shows clean text','AEGIS','["pageModification","pageAccess"]',0,0,0,'productivity'),
('screenshot','Screenshot','1.0.0','Captures page screenshots','AEGIS','["pageAccess"]',0,0,0,'tools'),
('ad-blocker-pro','Ad Blocker Pro','1.2.0','Advanced ad blocking with custom filter lists','AEGIS','["blockContent","pageModification","storage"]',245760,4.8,15234,'privacy'),
('translator','Universal Translator','2.0.1','Translate page content','AEGIS','["pageAccess","network"]',512000,4.5,8921,'productivity'),
('password-manager','Secure Password Manager','3.1.0','Secure credential storage and autofill integration','AEGIS','["storage","pageAccess"]',1024000,4.7,12045,'security'),
('speed-dial','Speed Dial','1.0.5','Quick access to favorite sites','AEGIS','["storage"]',102400,4.2,5678,'productivity'),
('screenshot-pro','Screenshot Pro','2.3.0','Full-page screenshots with annotation','AEGIS','["pageAccess","downloads"]',307200,4.6,7654,'tools'),
('video-downloader-pro','Video Downloader Pro','4.0.2','Detects downloadable media where permitted','AEGIS','["downloads","pageAccess","network"]',819200,4.4,9876,'media'),
('reader-mode-pro','Reader Mode Pro','2.1.3','Clean reading experience with customization','AEGIS','["pageModification","pageAccess"]',204800,4.3,6543,'productivity'),
('dark-mode-pro','Dark Mode Pro','3.0.0','Advanced dark mode with scheduling','AEGIS','["pageModification"]',153600,4.9,18765,'appearance');
