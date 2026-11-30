import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
    for (const f of ['src/core/billing/topups.ts', 'src/core/billing/refund-excess.ts', 'src/routes/wallet.ts', 'src/routes/packages.ts', 'src/routes/instapay.ts', 'src/core/store-link/orders.ts']) {
      expect(check([M(f)], []).ok, f).toBe(false);
      expect(check([M(f)], []).changed[0].kind, f).toBe('money');
      expect(check([M(f)], [LABEL]).ok, f).toBe(true);
    }
  });
  it('an auth path needs the label', () => {
    for (const f of ['src/core/identity/session.ts', 'src/core/otp.ts', 'src/core/enc-keys.ts', 'src/core/meta/signature.ts', 'src/routes/members.ts', 'src/routes/invitations.ts']) {
      expect(check([M(f)], []).ok, f).toBe(false);
      expect(check([M(f)], [LABEL]).ok, f).toBe(true);
    }
  });
  it('a NEW migration with DROP / RENAME / TRUNCATE needs the label; an additive one does not; an old one edited is not "added"', () => {
    const sql = (t: string) => () => t;
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('ALTER TABLE contacts DROP COLUMN note;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('ALTER TABLE contacts RENAME TO people;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('DROP INDEX i;')).ok).toBe(false);
    expect(check([A('migrations/d1/0099_x.sql')], [LABEL], sql('TRUNCATE t;')).ok).toBe(true);
    expect(check([A('migrations/d1/0099_x.sql')], [], sql('ALTER TABLE contacts ADD COLUMN note TEXT;')).ok).toBe(true);
    expect(check([M('migrations/d1/0001_platform.sql')], [], sql('DROP TABLE x;')).ok).toBe(true);
  });
  it('a Durable Object migration line ADDED with a destructive statement needs the label', () => {
    expect(check([M('src/core/do-migrations.ts')], [], () => '', () => '', () => "+  'ALTER TABLE contacts DROP COLUMN note',").ok).toBe(false);
    expect(check([M('src/core/do-migrations.ts')], [], () => '', () => '', () => "+  'ALTER TABLE contacts ADD COLUMN note TEXT',").ok).toBe(true);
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
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: new URL('../', import.meta.url).pathname, encoding: 'utf8' }).split('\n').filter(Boolean);
    const lists = { money: CONFIG.money, auth: CONFIG.auth, 'migrations': CONFIG.destructiveMigration.paths, 'do-migrations': CONFIG.destructiveMigration.doMigrationFiles } as Record<string, string[]>;
    for (const [name, list] of Object.entries(lists)) for (const p of list) expect(files.some((f) => new RegExp(p).test(f)), `${name}: ${p} matches no tracked file`).toBe(true);
    expect(protectedChanges([M('src/core/billing/money.ts')]).length).toBe(1);
  });
});

describe('changedFiles on a real PR merge commit (stale base)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dcl-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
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
