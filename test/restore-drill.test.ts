// The restore drill end to end on MADE-UP data: the real CLI, a real local workerd, the product's own importSnapshot.
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKUP_TABLES } from '../src/core/backup';

const ROOT = join(import.meta.dirname, '..');
const DATE = '2026-12-20';
const KEY = 'drill-test-hmac-key-0123456789-abcdef';
const BEFORE = Date.parse('2026-12-01T12:00:00Z');
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true });
});

const contacts = [
  { id: 1, wa_id: '200000000001', profile_name: 'تجربة', last_inbound_at: 10 },
  { id: 2, wa_id: '200000000002', profile_name: null, last_inbound_at: null },
];
const TABLES = {
  contacts,
  conversations: [{ id: 1, contact_id: 1, last_message_at: 10, unread: 1 }],
  messages: [{ id: 1, wamid: 'wamid.drill.1', conversation_id: 1, direction: 'in', type: 'text', preview: 'اهلا', status: null, status_rank: 0, created_at: 10, updated_at: 10 }],
  message_status_events: [] as object[],
};

const sort = (v: unknown): unknown => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sort(x)])) : v);

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'drill-test-'));
  made.push(dir);
  mkdirSync(join(dir, 'tmp'));
  return dir;
}
function put(dir: string, key: string, body: string) {
  mkdirSync(dirname(join(dir, 'data', key)), { recursive: true });
  writeFileSync(join(dir, 'data', key), body);
}
function snapshot(dir: string, ws: string, tables: Record<string, object[]>, sign = false, partial = false) {
  const entries: Record<string, { rows: number; sha256: string }> = {};
  // A real snapshot lists every backed-up table; those not given here are empty.
  const all = partial ? tables : { ...Object.fromEntries(BACKUP_TABLES.map((t) => [t, []])), ...tables };
  for (const [table, rows] of Object.entries(all) as [string, object[]][]) {
    const body = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
    entries[table] = { rows: rows.length, sha256: createHash('sha256').update(body).digest('hex') };
    put(dir, `backups/${ws}/${DATE}/${table}.ndjson`, body);
  }
  const manifest = { workspaceId: ws, date: DATE, schemaVersion: 1, tables: entries };
  const signature = sign ? { signature: `hmac-sha256:${createHmac('sha256', KEY).update(JSON.stringify(sort(manifest))).digest('hex')}` } : {};
  put(dir, `backups/${ws}/${DATE}/manifest.json`, JSON.stringify({ ...manifest, ...signature }));
}
function d1(dir: string, workspaces: { id: string; created?: number; offboarded?: boolean }[]) {
  put(
    dir,
    'd1.sql',
    [
      'CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);',
      'CREATE TABLE offboarding (workspace_id TEXT PRIMARY KEY, state TEXT NOT NULL);',
      ...workspaces.map((w) => `INSERT INTO workspaces VALUES ('${w.id}', 'made up', ${w.created ?? BEFORE});`),
      ...workspaces.filter((w) => w.offboarded).map((w) => `INSERT INTO offboarding VALUES ('${w.id}', 'done');`),
    ].join('\n'),
  );
}

let port = 41000 + Math.floor(Math.random() * 2000);
/** Runs the CLI with its own empty temp folder; `left` is what it left behind there. */
function drill(dir: string, env: Record<string, string> = {}, onLine?: (text: string, kill: () => void) => void) {
  const child = spawn(process.execPath, ['scripts/restore-drill.mjs', '--dir', join(dir, 'data'), '--date', DATE, '--port', String(++port)], { cwd: ROOT, env: { ...process.env, TMPDIR: join(dir, 'tmp'), ...env } });
  let out = '';
  const read = (d: Buffer) => {
    out += d.toString();
    onLine?.(out, () => child.kill('SIGTERM'));
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  return new Promise<{ code: number | null; out: string; left: string[] }>((done) =>
    child.on('close', (code) => done({ code, out, left: readdirSync(join(dir, 'tmp')) })),
  );
}

describe('restore drill', () => {
  it('passes when every workspace is restored row for row, signed, and removes everything it wrote', async () => {
    const dir = sandbox();
    d1(dir, [{ id: 'ws-good' }, { id: 'ws-gone', offboarded: true }, { id: 'ws-new', created: Date.parse(`${DATE}T12:00:00Z`) }]);
    snapshot(dir, 'ws-good', TABLES, true);
    const r = await drill(dir, { BACKUP_HMAC_KEY: KEY });
    expect(r.out).toContain('1 restored and equal, 1 deleted, 1 not yet dumped, 0 failed');
    expect(r.out).toContain('DRILL PASS');
    expect(r.code).toBe(0);
    expect(r.left).toEqual([]);
  }, 240_000);

  it('fails on a missing, an empty and a tampered snapshot, and still removes everything', async () => {
    const dir = sandbox();
    d1(dir, [{ id: 'ws-good' }, { id: 'ws-missing' }, { id: 'ws-empty' }, { id: 'ws-tampered' }]);
    snapshot(dir, 'ws-good', TABLES);
    snapshot(dir, 'ws-empty', { contacts: [], conversations: [], messages: [], message_status_events: [] });
    snapshot(dir, 'ws-tampered', TABLES);
    put(dir, `backups/ws-tampered/${DATE}/contacts.ndjson`, `${JSON.stringify({ ...contacts[0], wa_id: '200000000009' })}\n${JSON.stringify(contacts[1])}\n`);
    const r = await drill(dir);
    expect(r.out).toMatch(/issing +FAILED +NO SNAPSHOT/);
    expect(r.out).toMatch(/-empty +FAILED +EMPTY snapshot/);
    expect(r.out).toContain('backup checksum mismatch: contacts');
    expect(r.out).toContain('DRILL FAIL');
    expect(r.code).toBe(1);
    expect(r.left).toEqual([]);
  }, 240_000);

  it('fails on a manifest that leaves backed-up tables out', async () => {
    const dir = sandbox();
    d1(dir, [{ id: 'ws-short' }]);
    snapshot(dir, 'ws-short', TABLES, false, true);
    const r = await drill(dir);
    expect(r.out).toContain('tables absent from the manifest: notes');
    expect(r.code).toBe(1);
    expect(r.left).toEqual([]);
  }, 240_000);

  it.each([
    ['during a wrangler step', 'step: loading the D1 export'],
    ['while the worker starts', 'worker: starting'],
    ['in the middle of the restores', ' restored '],
  ])('removes everything, key copy included, when it is stopped %s', async (_when, marker) => {
    const dir = sandbox();
    d1(dir, [{ id: 'ws-a' }, { id: 'ws-b' }, { id: 'ws-c' }]);
    for (const ws of ['ws-a', 'ws-b', 'ws-c']) snapshot(dir, ws, TABLES, true);
    let stopped = false;
    const r = await drill(dir, { BACKUP_HMAC_KEY: KEY }, (text, kill) => {
      if (!stopped && text.includes(marker)) {
        stopped = true;
        kill();
      }
    });
    expect(stopped).toBe(true);
    expect(r.code).toBe(143);
    expect(r.left).toEqual([]);
    await expect(fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) })).rejects.toThrow();
  }, 240_000);
});
