-- Support the account-wide retention cutoff without scanning every site.
-- Additive only: does not change any rows or the 450-day retention policy.
CREATE INDEX IF NOT EXISTS idx_privacy_pageviews_day
  ON privacy_pageviews_daily (day);
