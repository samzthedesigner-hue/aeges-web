ALTER TABLE auth_sessions ADD COLUMN device_id TEXT;
CREATE INDEX IF NOT EXISTS auth_sessions_user_device ON auth_sessions(user_id,device_id);
