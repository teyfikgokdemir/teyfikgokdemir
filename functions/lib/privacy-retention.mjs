// One global UTC retention transition per day. No request data is stored here.
const STATE_SQL = 'INSERT INTO cansu_privacy_retention_state (id, completed_day, cutoff_day) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET completed_day = excluded.completed_day, cutoff_day = excluded.cutoff_day WHERE cansu_privacy_retention_state.completed_day < excluded.completed_day';
const CHECK_SQL = "SELECT COUNT(*) AS trigger_count FROM sqlite_master WHERE type = 'trigger' AND name IN ('cansu_privacy_retention_after_insert','cansu_privacy_retention_after_update')";
const LEGACY_SQL = 'DELETE FROM privacy_pageviews_daily WHERE day < ?';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function createPrivacyRetentionCleanup() {
  let completedDay = '';
  const pending = new Map();
  return async function cleanup(db, day, cutoff) {
    if (!DATE_PATTERN.test(day) || !DATE_PATTERN.test(cutoff) || cutoff > day) throw new Error('Invalid retention date');
    if (completedDay >= day) return;
    if (pending.has(day)) return pending.get(day);
    const job = (async () => {
      // Never create or repair schema from a public request. Retain original
      // deletion semantics if an operator has not installed both triggers.
      const schema = await db.prepare(CHECK_SQL).first();
      const result = Number(schema?.trigger_count) === 2
        ? await db.prepare(STATE_SQL).bind(day, cutoff).run()
        : await db.prepare(LEGACY_SQL).bind(cutoff).run();
      if (result?.success === false) throw new Error('Retention maintenance failed');
      // Update only after successful atomic transition; a failure is retryable.
      if (day > completedDay) completedDay = day;
    })().finally(() => pending.delete(day));
    pending.set(day, job);
    return job;
  };
}
