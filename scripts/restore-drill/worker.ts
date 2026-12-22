// The restore drill's local Worker. It runs ONLY under `wrangler dev --local` (scripts/restore-drill.mjs writes its config) and is never deployed.
// It restores a snapshot with the product's own WorkspaceDO.importSnapshot, exports the restored workspace again and compares row by row.
import { BACKUP_TABLES } from '../../src/core/backup';
import { WorkspaceDO } from '../../src/core/workspace-do';
import type { Env } from '../../src/env';

/** A restored workspace must not act: no retention purge, no campaign sweep, no send, no backup of its own. */
export class DrillWorkspaceDO extends WorkspaceDO {
  override async alarm(): Promise<void> {}
}

const CHECK_DATE = '9999-01-01'; // the restored copy is exported under this folder, never over the snapshot it came from
type Row = Record<string, unknown>;

async function ndjson(env: Env, key: string): Promise<Row[]> {
  const body = (await (await env.BACKUPS.get(key))?.text()) ?? '';
  return body.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Row);
}

/** Each backed-up row against the restored row in the same place, on the columns the backup has (a later migration may have added more). */
function same(before: Row[], after: Row[]): boolean {
  if (before.length !== after.length) return false;
  return before.every((row, i) => Object.keys(row).every((k) => row[k] === after[i]![k]));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('restore drill');
    if (req.method === 'PUT' && url.pathname === '/object') {
      await env.BACKUPS.put(url.searchParams.get('key')!, await req.arrayBuffer());
      return new Response('ok');
    }
    if (req.method === 'POST' && url.pathname === '/restore') {
      const ws = url.searchParams.get('ws')!;
      const prefix = `backups/${ws}/${url.searchParams.get('date')!}/`;
      const stub = env.WORKSPACE_DO.get(env.WORKSPACE_DO.idFromName(ws));
      const imported = await stub.importSnapshot(prefix);
      if (!imported.ok) return Response.json({ ok: false, reason: imported.reason });
      // importSnapshot takes what the manifest lists: a table the manifest leaves out would be lost without a word.
      const absent = BACKUP_TABLES.filter((t) => !(t in imported.manifest.tables));
      if (absent.length) return Response.json({ ok: false, reason: `tables absent from the manifest: ${absent.join(', ')}` });
      const restored = await stub.exportSnapshot(CHECK_DATE);
      const differs: string[] = [];
      let rows = 0;
      for (const [table, entry] of Object.entries(restored.tables)) {
        const before = await ndjson(env, `${prefix}${table}.ndjson`);
        const after = await ndjson(env, `backups/${ws}/${CHECK_DATE}/${table}.ndjson`);
        if (!same(before, after) || after.length !== entry.rows) differs.push(table);
        rows += after.length;
      }
      return Response.json(differs.length ? { ok: false, reason: `restored rows differ from the backup: ${differs.join(', ')}` } : { ok: true, rows });
    }
    return new Response('not found', { status: 404 });
  },
};
