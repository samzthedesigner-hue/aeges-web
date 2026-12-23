PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS addons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  version TEXT NOT NULL,
  enabled_by_default INTEGER NOT NULL DEFAULT 1,
  permissions_json TEXT NOT NULL DEFAULT '[]',
  builtin INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS user_addons (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addon_id TEXT NOT NULL REFERENCES addons(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL,
  installed_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,addon_id)
);
INSERT OR IGNORE INTO addons(id,name,description,version,enabled_by_default,permissions_json,builtin) VALUES
('ad_blocker','Ad and tracker blocker','Blocks requests to known advertising and tracking domains.','1.0.0',1,'[]',1),
('dark_mode','Dark mode','Applies a dark appearance to supported web pages.','1.0.0',0,'[]',1),
('reader_mode','Reader mode','Extracts the main article text into a clean reading view.','1.0.0',1,'[]',1),
('screenshot','Page screenshot','Captures the visible browser page.','1.0.0',1,'[]',1),
('video_downloads','Download manager','Hands supported downloads to the Android download manager.','1.0.0',1,'[]',1);
