// What the observability tables keep (review on #64, point 3): every /v1
// request writes a log row, anonymous ones included, and the tables share the
// Railway volume with users and plans. Log lines are kept 14 days and at most
// 200,000 rows; spans 62 days, so this month's spend and the 7-day dashboard
// stay whole. The alert history is small and is kept. Over the row cap the
// oldest http.request lines go first (an open plan page polls every 5 s), so
// events like plan.opened, which /ops/plans relies on, stay.
import type { Db } from '../db.js';

export const RETENTION = { logDays: 14, spanDays: 62, maxLogRows: 200_000 } as const;

export function pruneObs(
  db: Db,
  now: Date,
  { maxLogRows = RETENTION.maxLogRows }: { maxLogRows?: number } = {},
): { logs: number; spans: number } {
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  let logs = Number(
    db.prepare('DELETE FROM logs WHERE time < ?').run(before(RETENTION.logDays)).changes,
  );
  const over = () =>
    Math.max(
      0,
      (db.prepare('SELECT COUNT(*) AS n FROM logs').get() as { n: number }).n - maxLogRows,
    );
  for (const filter of ["WHERE event = 'http.request'", '']) {
    const n = over();
    if (n === 0) break;
    logs += Number(
      db
        .prepare(`DELETE FROM logs WHERE id IN (SELECT id FROM logs ${filter} ORDER BY id LIMIT ?)`)
        .run(n).changes,
    );
  }
  const spans = Number(
    db.prepare('DELETE FROM spans WHERE ended_at < ?').run(before(RETENTION.spanDays)).changes,
  );
  return { logs, spans };
}
