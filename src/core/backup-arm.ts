// A workspace's nightly backup was armed only by a received message or a task of its own, so one that holds settings and had neither was never backed up.
// The daily pass asks every living workspace to arm it; the workspace itself decides whether it holds anything.
import type { Env } from '../env';

const BATCH = 10;

export async function armBackups(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT w.id FROM workspaces w LEFT JOIN offboarding o ON o.workspace_id = w.id AND o.state IN ('running', 'done') WHERE o.workspace_id IS NULL ORDER BY w.id",
  ).all<{ id: string }>();
  let failed = 0;
  for (let i = 0; i < results.length; i += BATCH) {
    const settled = await Promise.allSettled(results.slice(i, i + BATCH).map((w) => env.WORKSPACE_DO.get(env.WORKSPACE_DO.idFromName(w.id)).armBackup()));
    failed += settled.filter((s) => s.status === 'rejected').length;
  }
  // Counts only. The next daily pass asks again.
  if (failed) console.error(JSON.stringify({ cron: 'backup_arm', failed, of: results.length }));
}
