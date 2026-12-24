-- Add only bounded status metadata to the existing singleton OAuth state table.
ALTER TABLE cansu_bing_oauth_state ADD COLUMN status TEXT;
ALTER TABLE cansu_bing_oauth_state ADD COLUMN status_at INTEGER;
