-- Apply only after authorized D1 quota reset; tiny metadata state, no index build.
-- Same existing 450-day cleanup cutoff is supplied by the collector.
CREATE TABLE IF NOT EXISTS cansu_privacy_retention_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  completed_day TEXT NOT NULL,
  cutoff_day TEXT NOT NULL CHECK (cutoff_day <= completed_day)
);
INSERT OR IGNORE INTO cansu_privacy_retention_state (id, completed_day, cutoff_day)
VALUES (1, '0001-01-01', '0001-01-01');

-- SQLite trigger is part of the guarded state transition's atomic statement.
-- A repeat or older day does not update the row and therefore never scans the
-- large pageviews table. Failure to delete rolls back the completed-day update.
CREATE TRIGGER IF NOT EXISTS cansu_privacy_retention_after_insert
AFTER INSERT ON cansu_privacy_retention_state
WHEN NEW.completed_day > '0001-01-01'
BEGIN
  DELETE FROM privacy_pageviews_daily WHERE day < NEW.cutoff_day;
END;

CREATE TRIGGER IF NOT EXISTS cansu_privacy_retention_after_update
AFTER UPDATE OF completed_day ON cansu_privacy_retention_state
WHEN NEW.completed_day > OLD.completed_day
BEGIN
  DELETE FROM privacy_pageviews_daily WHERE day < NEW.cutoff_day;
END;
