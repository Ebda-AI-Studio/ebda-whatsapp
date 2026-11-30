// @repo-guard
/**
 * Canon D07-021: the shared foundation migration guard (vendored, sha-pinned) is wired into CI for PRs, uses the label `destructive-migration`,
 * and behaves on this repo's real migration format. Complements migrations-additive.test.ts (which scans ALL migrations, including Durable Object ones, in the suite).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = new URL('../', import.meta.url).pathname;
const GUARD = join(ROOT, 'scripts/foundation/migration-guard.mjs');
const run = (args: string[], labels = '') => spawnSync('node', [GUARD, ...args], { encoding: 'utf8', env: { ...process.env, PR_LABELS: labels } });
const tmp = mkdtempSync(join(tmpdir(), 'mig-guard-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const sql = (name: string, body: string) => { const f = join(tmp, name); writeFileSync(f, body); return f; };

describe('the vendored guard on this repo', () => {
  it('passes every real D1 migration (so wiring it cannot red-main on history)', () => {
    const dir = join(ROOT, 'migrations/d1');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => join(dir, f));
    expect(files.length).toBeGreaterThan(10);
    const r = run(['--files', ...files]);
    expect(r.status, r.stderr).toBe(0);
  });
  it('fails a destructive migration, passes it with the destructive-migration label, passes an additive one', () => {
    const bad = sql('0999_bad.sql', 'ALTER TABLE contacts DROP COLUMN note;');
    expect(run(['--files', bad]).status).toBe(1);
    expect(run(['--files', bad], JSON.stringify(['destructive-migration'])).status).toBe(0);
    expect(run(['--files', bad], JSON.stringify(['destructive-migrations-not-really'])).status).toBe(1);
    expect(run(['--files', sql('0998_ok.sql', 'ALTER TABLE contacts ADD COLUMN note TEXT;')]).status).toBe(0);
  });
});

describe('CI wiring', () => {
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  it('ci.yml runs the guard on pull requests with the PR labels and the migrations dir, before install', () => {
    expect(ci).toMatch(/if: github\.event_name == 'pull_request'\n(?:.*\n)*?\s+run: node scripts\/foundation\/migration-guard\.mjs --base "origin\/\$\{BASE_REF\}" --dir migrations/);
    expect(ci).toContain('PR_LABELS: ${{ toJSON(github.event.pull_request.labels.*.name) }}');
    expect(ci.indexOf('migration-guard.mjs')).toBeLessThan(ci.indexOf('npm ci'));
  });
  it('the guard is a locked foundation file', () => {
    const lock = JSON.parse(readFileSync(join(ROOT, 'foundation.lock.json'), 'utf8')) as { files: Record<string, string> };
    expect(Object.keys(lock.files)).toContain('scripts/foundation/migration-guard.mjs');
  });
});
