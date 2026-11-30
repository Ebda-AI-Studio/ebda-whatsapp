// @repo-guard
/**
 * Canon D07-008 / D07-011: weakening the deploy workflow's controls (verify, rollback, health, smoke, needs, triggers, timeouts) needs the `deploy-change` label.
 * scripts/ci/weaken-guard.mjs is copied from ebda-foundation v0.4.6 (ci/deploy-change/weaken-guard.mjs); the foundation repo carries the per-control variant suite.
 * Here: the guard is wired into the label check, its path list names this repo's real deploy workflow, and the real CLI on a real git history flags the weakenings of
 * THIS repo's cf-deploy.yml and passes benign edits.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');
const WF = '.github/workflows/cf-deploy.yml';

describe('wiring', () => {
  const label = read('.github/workflows/deploy-change-label.yml');
  it('the label workflow runs the weaken guard with the PR base, the PR labels and the path list', () => {
    expect(label).toContain('run: node scripts/ci/weaken-guard.mjs --base "$BASE_SHA" --labels "$LABELS" --config scripts/ci/weaken-paths.json');
    expect(label).toContain('BASE_SHA: ${{ github.event.pull_request.base.sha }}');
    expect(label).toContain('LABELS: ${{ toJSON(github.event.pull_request.labels.*.name) }}');
  });
  it('the path list names this repo\'s deploy workflow, and every workflow that runs wrangler deploy is on it', () => {
    const cfg = JSON.parse(read('scripts/ci/weaken-paths.json')) as { label: string; workflowPaths: string[] };
    expect(cfg.label).toBe('deploy-change');
    expect(cfg.workflowPaths.some((p) => new RegExp(p).test(WF))).toBe(true);
    const wfs = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '.github/workflows'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
    for (const f of wfs) if (/wrangler\s+(versions\s+)?deploy|scripts\/deploy\.sh/.test(read(f))) expect(cfg.workflowPaths.some((p) => new RegExp(p).test(f)), `${f} deploys but is not in weaken-paths.json`).toBe(true);
  });
  it('the deploy workflow still has a control the guard recognises (else the guard would have nothing to protect)', () => {
    expect(read(WF)).toMatch(/- name: [^\n]*verify/i);
  });
});

describe('the real script on a real git history of this repo\'s cf-deploy.yml', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'weaken-'));
  afterAll(() => rmSync(dir, { recursive: true }));
  const env = { PATH: process.env.PATH ?? '', HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env }).trim();
  const BASE_TEXT = read(WF);
  const put = (f: string, t: string) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), t); };
  const run = (base: string, labels: string[]) => spawnSync('node', ['scripts/ci/weaken-guard.mjs', '--base', base, '--labels', JSON.stringify(labels), '--config', 'scripts/ci/weaken-paths.json'], { cwd: dir, encoding: 'utf8', env });
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  for (const f of ['weaken-guard.mjs', 'weaken-paths.json']) { mkdirSync(path.join(dir, 'scripts/ci'), { recursive: true }); copyFileSync(path.join(ROOT, 'scripts/ci', f), path.join(dir, 'scripts/ci', f)); }
  put(WF, BASE_TEXT); git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  let n = 0;
  const variant = (text: string | null) => { git('checkout', '-q', '-b', `v${n++}`, base); if (text === null) git('rm', '-q', WF); else put(WF, text); git('add', '-A'); git('commit', '-qm', 'v'); };
  const sub = (a: string, b: string) => { if (!BASE_TEXT.includes(a)) throw new Error(`fixture text not found: ${a}`); return BASE_TEXT.replace(a, b); };
  const DEPLOY_STEP = '      - name: Deploy (guards, D1 migrations, deploy, verify)\n';

  it('an unchanged workflow passes without the label', () => { variant(BASE_TEXT + '\n'); expect(run(base, []).status).toBe(0); });
  it.each<[string, () => string | null]>([
    ['the deploy+verify step switched off with if: false', () => sub(DEPLOY_STEP, DEPLOY_STEP + '        if: false\n')],
    ['the deploy+verify step gains continue-on-error', () => sub(DEPLOY_STEP, DEPLOY_STEP + '        continue-on-error: true\n')],
    ['the deploy command gutted with || true', () => sub('          bash scripts/deploy.sh\n', '          bash scripts/deploy.sh || true\n')],
    ['the deploy+verify step removed', () => { const a = BASE_TEXT.indexOf(DEPLOY_STEP); const b = BASE_TEXT.indexOf('      - name: Notify failure'); return BASE_TEXT.slice(0, a) + BASE_TEXT.slice(b); }],
    ['the timeout deleted', () => sub('    timeout-minutes: 30\n', '')],
    ['the workflow deleted', () => null],
  ])('%s: exit 1 without the label, 0 with it', (_name, make) => {
    variant(make());
    const r = run(base, []);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(run(base, ['deploy-change']).status).toBe(0);
  });
  it('a benign edit (new env var, new comment) is not flagged', () => {
    variant(sub('          META_APP_SECRET: ${{ secrets.META_APP_SECRET }}\n', '          META_APP_SECRET: ${{ secrets.META_APP_SECRET }}\n          EXTRA_FLAG: "1"\n').replace('jobs:\n', '# a comment\njobs:\n'));
    expect(run(base, []).status).toBe(0);
  });
});
