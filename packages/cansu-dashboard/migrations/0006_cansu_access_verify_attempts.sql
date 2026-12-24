-- Isolated Cansu only: additive verification throttle (apply only during authorized cutover).
CREATE TABLE IF NOT EXISTS cansu_access_verify_attempts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 attempted_at INTEGER NOT NULL,
 requester_ip_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cansu_verify_attempts_age ON cansu_access_verify_attempts(attempted_at);
CREATE INDEX IF NOT EXISTS idx_cansu_verify_attempts_origin_age ON cansu_access_verify_attempts(requester_ip_hash, attempted_at);
