import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script with no type declarations
import { CONFIG, LABEL, changedFiles, check, protectedChanges } from '../scripts/ci/deploy-change-label.mjs';

// Canon D07-008 / Decision 7 / Ruling DEPLOY-LABEL-1: the label is needed ONLY for money, auth, destructive migrations and infra deletes.
const M = (file: string) => ({ file, status: 'M' });
const A = (file: string) => ({ file, status: 'A' });
const D = (file: string) => ({ file, status: 'D' });

describe('deploy-change-label (money, auth, destructive migrations, infra deletes only)', () => {
  it('a money path needs the label, passes with it, and says why', () => {
    for (const f of ['src/core/billing/topups.ts', 'src/core/billing/refund-excess.ts', 'src/routes/wallet.ts', 'src/routes/packages.ts', 'src/routes/instapay.ts', 'src/core/store-link/orders.ts', 'src/core/campaigns/wallet.ts', 'src/core/ai/credits.ts']) {
      expect(check([M(f)], []).ok, f).toBe(false);
      expect(check([M(f)], []).changed[0].kind, f).toBe('money');
      expect(check([M(f)], [LABEL]).ok, f).toBe(true);
    }
  });
  it('an auth path needs the label', () => {
    for (const f of ['src/core/identity/session.ts', 'src/core/otp.ts', 'src/core/enc-keys.ts', 'src/core/meta/signature.ts', 'src/routes/members.ts', 'src/routes/invitations.ts', 'src/routes/operator.ts', 'src/routes/offboarding.ts', 'src/core/workspace-do.ts', 'src/core/request-guards.ts', 'src/core/numbers/token.ts', 'src/core/ai/secrets.ts', 'src/addons/ebda/identity.ts', 'src/addons/ebda/otp-policy.ts']) {
      expect(check([M(f)], []).ok, f).toBe(false);
      expect(check([M(f)], [LABEL]).ok, f).toBe(true);
    }
  });
  it('a NEW migration with DROP / RENAME / TRUNCATE needs the label; an additive one does not; an old one edited is not "added"', () => {
    const sql = (t: string) => () => t;
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('ALTER TABLE contacts DROP COLUMN note;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('ALTER TABLE contacts RENAME TO people;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('DROP INDEX i;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('DROP TRIGGER tr;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('DROP VIEW v;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [LABEL], sql('TRUNCATE t;')).ok).toBe(true);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('ALTER TABLE contacts ADD COLUMN note TEXT;')).ok).toBe(true);
    expect(check([M('migrations/d1/0001_platform.sql')], [], sql('DROP TABLE x;')).ok).toBe(true);
  });
  it('a Durable Object migration line ADDED with a destructive statement needs the label', () => {
    expect(check([M('src/core/do-migrations.ts')], [], () => '', () => '', () => "+  'ALTER TABLE contacts DROP COLUMN note',").ok).toBe(false);
    expect(check([M('src/core/do-migrations.ts')], [], () => '', () => '', () => "+  'ALTER TABLE contacts ADD COLUMN note TEXT',").ok).toBe(true);
  });
  it('src/index.ts needs the label only when the diff touches webhook signature verification or the store-access guard (it also holds routing and health code)', () => {
    const lines = (t: string) => () => t;
    expect(check([M('src/index.ts')], [], () => '', () => '', lines('+  if (!(await verifyMetaSignature(raw, sig, secret))) {')).ok).toBe(false);
    expect(check([M('src/index.ts')], [], () => '', lines('-app.post("/webhooks/kashier", handler)'), () => '').ok).toBe(false);
    expect(check([M('src/index.ts')], [], () => '', () => '', lines('+app.get("/health", (c) => c.json({ ok: true }))')).ok).toBe(true);
  });
  it('infra deletes need the label: a deleted wrangler config / deploy workflow / deploy script, or a removed wrangler binding', () => {
    for (const f of ['wrangler.jsonc', '.github/workflows/cf-deploy.yml', 'scripts/deploy.sh']) expect(check([D(f)], []).ok, f).toBe(false);
    expect(check([M('wrangler.jsonc')], [], () => '', () => '-      "binding": "DB",').ok).toBe(false);
    expect(check([M('wrangler.jsonc')], [LABEL], () => '', () => '-      "binding": "DB",').ok).toBe(true);
    expect(check([M('wrangler.jsonc')], [], () => '', () => '-  // an old comment').ok).toBe(true);
  });
  it('editing the deploy workflow, deploy script, verify-prod, wrangler.jsonc (no removal) or this check no longer needs the label (negative controls)', () => {
    for (const f of ['.github/workflows/cf-deploy.yml', 'scripts/deploy.sh', 'scripts/verify-prod.mjs', 'wrangler.jsonc', '.github/workflows/deploy-change-label.yml', 'scripts/ci/deploy-change-label.mjs', 'src/index.ts', 'docs/help/ar/01.md', '.github/workflows/ci.yml'])
      expect(check([M(f)], []).ok, f).toBe(true);
  });
  it('test files never count, even under a protected path', () => {
    expect(check([M('src/core/billing/topups.test.ts'), M('test/billing-topups.test.ts'), A('test/migrations/x.sql')], [], () => 'DROP TABLE x;').ok).toBe(true);
  });
  it('the path list is one JSON file and every pattern in it compiles and matches at least one tracked path', () => {
    const extra = [...CONFIG.authDiffLines.map((r: { file: string }) => r.file), ...CONFIG.infraDelete.deletedFiles];
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: new URL('../', import.meta.url).pathname, encoding: 'utf8' }).split('\n').filter(Boolean);
    const lists = { money: CONFIG.money, auth: CONFIG.auth, 'migrations': CONFIG.destructiveMigration.paths, 'do-migrations': CONFIG.destructiveMigration.doMigrationFiles } as Record<string, string[]>;
    for (const [name, list] of Object.entries(lists)) for (const p of list) expect(files.some((f) => new RegExp(p).test(f)), `${name}: ${p} matches no tracked file`).toBe(true);
    for (const p of extra) expect(files.some((f) => new RegExp(p).test(f)), `${p} matches no tracked file`).toBe(true);
    expect(protectedChanges([M('src/core/billing/money.ts')]).length).toBe(1);
  });
});

describe('changedFiles on a real PR merge commit (stale base)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dcl-'));
  afterAll(() => rmSync(dir, { recursive: true }));
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null' } }).trim();
  const put = (cwd: string, f: string, t: string) => { mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); writeFileSync(path.join(cwd, f), t); };
  it('lists the PR\'s own files with A/M/D status, not the files main gained after the PR base', () => {
    const cwd = path.join(dir, 'r'); mkdirSync(cwd);
    git(cwd, 'init', '-q', '-b', 'main'); git(cwd, 'config', 'user.email', 't@t'); git(cwd, 'config', 'user.name', 't');
    put(cwd, 'README.md', 'x'); git(cwd, 'add', '.'); git(cwd, 'commit', '-qm', 'base');
    const staleBase = git(cwd, 'rev-parse', 'HEAD');
    git(cwd, 'checkout', '-q', '-b', 'pr'); put(cwd, 'src/core/billing/x.ts', '1'); git(cwd, 'add', '.'); git(cwd, 'commit', '-qm', 'pr');
    git(cwd, 'checkout', '-q', 'main'); put(cwd, 'wrangler.jsonc', '{}'); git(cwd, 'add', '.'); git(cwd, 'commit', '-qm', 'main moved');
    git(cwd, 'checkout', '-q', '-b', 'merge'); git(cwd, 'merge', '-q', '--no-ff', 'pr', '-m', 'merge');
    const files = changedFiles(cwd, staleBase);
    expect(files).toEqual([{ file: 'src/core/billing/x.ts', status: 'A' }]);
    expect(check(files, []).ok).toBe(false);
    expect(check(files, [LABEL]).ok).toBe(true);
  });
});

describe('the real script (CLI) on a real git history', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dcl-cli-'));
  afterAll(() => rmSync(dir, { recursive: true }));
  const env = { PATH: process.env.PATH ?? '', HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env }).trim();
  const put = (f: string, t: string) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), t); };
  const here = new URL('../scripts/ci/', import.meta.url).pathname;
  const run = (base: string, labels: string[]) => spawnSync('node', ['scripts/ci/deploy-change-label.mjs', '--base', base, '--labels', JSON.stringify(labels)], { cwd: dir, encoding: 'utf8', env });
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  mkdirSync(path.join(dir, 'scripts/ci'), { recursive: true });
  for (const f of ['deploy-change-label.mjs', 'deploy-change-paths.json']) copyFileSync(path.join(here, f), path.join(dir, 'scripts/ci', f));
  put('src/core/do-migrations.ts', "export const DO_MIGRATIONS = [\n  'CREATE TABLE a (id INTEGER)',\n];\n");
  put('wrangler.jsonc', '{\n  "d1_databases": [\n    { "binding": "DB", "database_id": "x" }\n  ]\n}\n');
  put('src/index.ts', "export const a = 1;\nexport const health = 'ok';\n");
  git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  const branch = (name: string, edit: () => void) => { git('checkout', '-q', '-b', name, base); edit(); git('add', '.'); git('commit', '-qm', name); };

  it('an added Durable Object migration line with DROP COLUMN exits 1 without the label and 0 with it; an additive line exits 0', () => {
    branch('do-drop', () => put('src/core/do-migrations.ts', "export const DO_MIGRATIONS = [\n  'CREATE TABLE a (id INTEGER)',\n  'ALTER TABLE a DROP COLUMN id',\n];\n"));
    expect(run(base, []).status).toBe(1);
    expect(run(base, [LABEL]).status).toBe(0);
    branch('do-add', () => put('src/core/do-migrations.ts', "export const DO_MIGRATIONS = [\n  'CREATE TABLE a (id INTEGER)',\n  'ALTER TABLE a ADD COLUMN n TEXT',\n];\n"));
    expect(run(base, []).status).toBe(0);
  });
  it('a removed wrangler binding exits 1 without the label and 0 with it; adding a binding exits 0', () => {
    branch('wr-remove', () => put('wrangler.jsonc', '{\n  "d1_databases": []\n}\n'));
    expect(run(base, []).status).toBe(1);
    expect(run(base, [LABEL]).status).toBe(0);
    branch('wr-add', () => put('wrangler.jsonc', '{\n  "d1_databases": [\n    { "binding": "DB2", "database_id": "y" },\n    { "binding": "DB", "database_id": "x" }\n  ]\n}\n'));
    expect(run(base, []).status).toBe(0);
  });
  it('src/index.ts: a signature-verification change exits 1, an unrelated change exits 0', () => {
    branch('idx-sig', () => put('src/index.ts', "export const a = 1;\nexport const ok = verifyMetaSignature(raw, sig, secret);\n"));
    expect(run(base, []).status).toBe(1);
    branch('idx-other', () => put('src/index.ts', "export const a = 1;\nexport const health = 'fine';\n"));
    expect(run(base, []).status).toBe(0);
  });
});
