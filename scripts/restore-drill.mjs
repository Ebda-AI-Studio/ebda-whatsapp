#!/usr/bin/env node
// Restore drill for Ebda Chat (docs/runbooks/backup-restore.md "Drill"). Restores one night's snapshot of EVERY workspace into a LOCAL workerd
// and compares it row by row. READ-ONLY on Cloudflare: a D1 export and `r2 object get`, nothing else. Everything it writes (D1 export, snapshots,
// restored data, key copy, logs) lives in one temp folder that is removed on success, failure and Ctrl-C / TERM / HUP.
//
//   node scripts/restore-drill.mjs --dir <folder> --date YYYY-MM-DD     made-up data: <folder>/d1.sql + <folder>/backups/<workspace>/<date>/...
//   node scripts/restore-drill.mjs --from-r2 [--date YYYY-MM-DD]        REAL customer data: run it only with Ahmad's yes
//   [--port 8797]
// Environment (never argv): BACKUP_HMAC_KEY (+ _PREVIOUS), needed when the manifests are signed.
// Exit 0 = DRILL PASS, 1 = FAIL. Not covered: R2 bodies and media (not in the snapshot), erasure filtering (no ERASURE_HMAC_KEY on this machine).
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WRANGLER = join(ROOT, 'node_modules/.bin/wrangler');
const { values: a } = parseArgs({ options: { dir: { type: 'string' }, 'from-r2': { type: 'boolean', default: false }, date: { type: 'string' }, port: { type: 'string', default: '8797' } } });
const cairo = (ms) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }).format(ms); // "YYYY-MM-DD HH:mm"
const DATE = a.date ?? cairo(Date.now()).slice(0, 10);
if (!a.dir === !a['from-r2'] || !/^\d{4}-\d{2}-\d{2}$/.test(DATE) || (a.dir && !a.date)) {
  console.error('usage: restore-drill.mjs (--dir <made-up data> --date YYYY-MM-DD | --from-r2 [--date YYYY-MM-DD]) [--port n]');
  process.exit(2);
}

// The handlers come FIRST: nothing secret or restored is written before there is something that removes it.
let work = null;
let stopping = false;
const groups = new Set(); // the process groups this script started, and no others
const alive = (pid) => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return e.code !== 'ESRCH';
  }
};
const killAll = () => {
  for (const pid of groups) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {}
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A step that must not go on once the clean-up has started: it would write the folder again. */
const halted = () => new Promise(() => {});

/** True when the work folder is gone. Says loudly when it is not. */
function removeWork() {
  if (!work || !existsSync(work)) return true;
  try {
    rmSync(work, { recursive: true, maxRetries: 10, retryDelay: 200 });
  } catch {}
  if (!existsSync(work)) return true;
  console.error(`NOT REMOVED ${work} : customer data and the key copy may still be in it. Delete it by hand.`);
  return false;
}

/** The one way out: stop every child, wait until it is gone (it may still be writing), then remove the folder. */
async function finish(code) {
  if (stopping) return;
  stopping = true;
  killAll();
  for (let i = 0; i < 100 && [...groups].some(alive); i++) await sleep(100);
  process.exit(removeWork() ? code : code || 1);
}
// Last resort, for an exit that did not come through finish().
process.on('exit', () => {
  if (stopping) return;
  killAll();
  if (!removeWork()) process.exitCode = 1;
});
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(signal, () => void finish(code));
work = mkdtempSync(join(tmpdir(), 'ebda-wa-drill-'));
mkdirSync(join(work, 'tmp'));

const state = join(work, 'state');
const config = join(work, 'wrangler.jsonc');
// TMPDIR: what wrangler and miniflare put in the temp folder goes inside ours, so it is removed with it.
const env = { ...process.env, TMPDIR: join(work, 'tmp'), WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: join(work, 'logs'), NO_PROXY: '127.0.0.1,localhost', CI: 'true' };

/** A child in its own process group. Never synchronous: the signal handlers must be able to run while it works. */
function start(cmd, args, cwd) {
  const child = spawn(cmd, args, { cwd, env, detached: true });
  if (child.pid) groups.add(child.pid);
  child.on('close', () => {
    if (child.pid && !alive(child.pid)) groups.delete(child.pid);
  });
  return child;
}

async function exec(cmd, args, cwd) {
  if (stopping) await halted();
  const child = start(cmd, args, cwd);
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
  child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
  const status = await new Promise((done) => {
    child.on('error', () => done(1));
    child.on('close', done);
  });
  if (stopping) await halted();
  return { status, stdout, stderr };
}

/** Never prints the child's output for real data: a failed statement would quote rows. */
async function run(what, cmd, args, cwd = work) {
  console.log(`step: ${what}`);
  const r = await exec(cmd, args, cwd);
  if (r.status !== 0) throw new Error(`${what} failed${a.dir ? `: ${(r.stderr || r.stdout).slice(-600)}` : ''}`);
  return r.stdout;
}
const local = (what, ...args) => run(what, WRANGLER, [...args, '--local', '--persist-to', state, '--config', config]);

function writeConfig() {
  const compat = /"compatibility_date":\s*"([\d-]+)"/.exec(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8'))[1];
  writeFileSync(
    config,
    JSON.stringify({
      name: 'ebda-wa-restore-drill',
      main: join(ROOT, 'scripts/restore-drill/worker.ts'),
      compatibility_date: compat,
      compatibility_flags: ['nodejs_compat'],
      durable_objects: { bindings: [{ name: 'WORKSPACE_DO', class_name: 'DrillWorkspaceDO' }] },
      migrations: [{ tag: 'v1', new_sqlite_classes: ['DrillWorkspaceDO'] }],
      // DB is an EMPTY platform schema the restore reads; EXPORT receives the backup's D1 export. The ids are not real databases.
      d1_databases: [
        { binding: 'DB', database_name: 'drill-db', database_id: '00000000-0000-4000-8000-000000000001', migrations_dir: join(ROOT, 'migrations/d1') },
        { binding: 'EXPORT', database_name: 'drill-export', database_id: '00000000-0000-4000-8000-000000000002' },
      ],
      r2_buckets: [{ binding: 'BACKUPS', bucket_name: 'drill-backups' }],
    }),
  );
  const keys = ['BACKUP_HMAC_KEY', 'BACKUP_HMAC_KEY_PREVIOUS'].filter((k) => process.env[k]);
  writeFileSync(join(work, '.dev.vars'), keys.map((k) => `${k}=${process.env[k]}\n`).join(''), { mode: 0o600 });
}

async function fetchD1() {
  const file = join(work, 'd1.sql');
  if (a.dir) copyFileSync(join(a.dir, 'd1.sql'), file);
  else await run('D1 export', WRANGLER, ['d1', 'export', 'ebda-wa-platform', '--remote', '--output', file], ROOT);
  return file;
}

/** The snapshot object as a local file, or null when there is none. */
async function fetchObject(key) {
  if (a.dir) return existsSync(join(a.dir, key)) ? join(a.dir, key) : null;
  if (stopping) await halted();
  const file = join(work, 'objects', key);
  mkdirSync(dirname(file), { recursive: true });
  const r = await exec(WRANGLER, ['r2', 'object', 'get', `ebda-wa-backups/${key}`, '--remote', '--file', file], ROOT);
  if (r.status === 0) return file;
  // Only "it is not there" may count as missing; a network or login failure must stop the drill.
  if (/does not exist|not found|NoSuchKey/i.test(`${r.stderr}${r.stdout}`)) return null;
  throw new Error('r2 object get failed');
}

const base = `http://127.0.0.1:${a.port}`;
async function call(method, path, body) {
  const res = await fetch(base + path, { method, body });
  if (!res.ok) throw new Error(`the local worker answered ${res.status}`);
  return res;
}

async function boot() {
  let output = '';
  let exited = false;
  if (stopping) await halted();
  const worker = start(WRANGLER, ['dev', '--local', '--ip', '127.0.0.1', '--port', a.port, '--inspector-port', '0', '--persist-to', state, '--config', config], work);
  worker.stdout.on('data', (d) => (output += d));
  worker.stderr.on('data', (d) => (output += d));
  worker.on('exit', () => (exited = true));
  console.log('worker: starting');
  for (let i = 0; i < 90 && !exited; i++) {
    try {
      if ((await (await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) })).text()) === 'restore drill') return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`the local worker did not start${a.dir ? `: ${output.slice(-900)}` : ''}`);
}

/** One workspace → { status: 'restored' | 'deleted' | 'not-yet-dumped' | 'FAILED', note } */
async function drillOne(ws) {
  const prefix = `backups/${ws.id}/${DATE}/`;
  const manifestFile = await fetchObject(`${prefix}manifest.json`);
  if (!manifestFile) {
    if (ws.offboarding === 'done') return { status: 'deleted', note: 'offboarded, no snapshot' };
    if (cairo(ws.created_at) >= `${DATE} 02:00`) return { status: 'not-yet-dumped', note: 'created after that night' };
    return { status: 'FAILED', note: 'NO SNAPSHOT' };
  }
  const tables = Object.entries(JSON.parse(readFileSync(manifestFile, 'utf8')).tables ?? {});
  if (!tables.some(([, t]) => t.rows > 0)) return { status: 'FAILED', note: 'EMPTY snapshot' };
  const files = [['manifest.json', manifestFile]];
  for (const [table] of tables) {
    if (!/^[a-z_]+$/.test(table)) return { status: 'FAILED', note: 'unsafe table name in the manifest' };
    const file = await fetchObject(`${prefix}${table}.ndjson`);
    if (!file) return { status: 'FAILED', note: `missing file: ${table}` };
    files.push([`${table}.ndjson`, file]);
  }
  for (const [name, file] of files) await call('PUT', `/object?key=${encodeURIComponent(prefix + name)}`, readFileSync(file));
  const r = await (await call('POST', `/restore?ws=${encodeURIComponent(ws.id)}&date=${DATE}`)).json();
  return r.ok ? { status: 'restored', note: `${r.rows} rows` } : { status: 'FAILED', note: r.reason };
}

async function main() {
  await run('assistant assets', process.execPath, ['scripts/build-help-corpus.mjs'], ROOT);
  writeConfig();
  await local('local D1 schema', 'd1', 'migrations', 'apply', 'DB');
  await local('loading the D1 export', 'd1', 'execute', 'EXPORT', '--file', await fetchD1());
  const sql ='SELECT w.id, w.created_at, o.state AS offboarding FROM workspaces w LEFT JOIN offboarding o ON o.workspace_id = w.id ORDER BY w.id';
  const workspaces = JSON.parse(await local('reading the workspace list', 'd1', 'execute', 'EXPORT', '--json', '--command', sql))[0].results;
  if (!workspaces.length) throw new Error('the D1 export lists no workspace: nothing to prove');
  if (workspaces.some((w) => !/^[A-Za-z0-9_-]+$/.test(w.id))) throw new Error('unsafe workspace id in the D1 export');
  await boot();
  const count = { restored: 0, deleted: 0, 'not-yet-dumped': 0, FAILED: 0 };
  let noSnapshot = 0;
  for (const ws of workspaces) {
    if (stopping) await halted();
    let out;
    try {
      out = await drillOne(ws);
    } catch (e) {
      out = { status: 'FAILED', note: e.message };
    }
    count[out.status]++;
    if (out.note === 'NO SNAPSHOT') noSnapshot++;
    console.log(`…${ws.id.slice(-6)}  ${out.status}  ${out.note}`);
  }
  const pass = count.FAILED === 0 && count.restored > 0 && count.restored + count.deleted + count['not-yet-dumped'] === workspaces.length;
  console.log(`day ${DATE}: ${workspaces.length} workspaces in the D1 export; ${count.restored} restored and equal, ${count.deleted} deleted, ${count['not-yet-dumped']} not yet dumped, ${count.FAILED} failed`);
  // Told apart: the drill cannot see whether such a workspace holds nothing (never backed up) or lost its backup.
  if (noSnapshot) console.log(`of the failed, ${noSnapshot} have no snapshot at all (an empty workspace has none either)`);
  console.log(pass ? 'DRILL PASS' : 'DRILL FAIL');
  return pass ? 0 : 1;
}

main().then(finish, (e) => {
  console.error(`DRILL FAIL: ${e.message}`);
  return finish(1);
});
