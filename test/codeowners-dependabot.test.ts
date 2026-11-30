// @repo-guard
/**
 * Canon D05-044 (CODEOWNERS) + D07-014 (Dependabot): the gate files exist, every security-critical path has an owner by the real
 * "last matching pattern wins" rule, no pattern is stale (matches no tracked file), and Dependabot covers actions + npm (root and /foundation).
 * Source templates: ebda-foundation docs/codeowners/ebda-whatsapp.CODEOWNERS and docs/dependabot/ebda-whatsapp.dependabot.yml.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../', import.meta.url);
const OWNER = '@voidengineer-911';
const read = (p: string) => readFileSync(new URL(p, ROOT), 'utf8');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

export function parseCodeowners(text: string): { pattern: string; owners: string[] }[] {
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => { const [pattern, ...owners] = l.split(/\s+/); return { pattern: pattern!, owners }; });
}
/** GitHub-style match for the subset we use: anchored `/x`, directory `x/`, `*`, `**`, bare names anywhere. */
export function matches(pattern: string, path: string): boolean {
  const anchored = pattern.startsWith('/') || pattern.slice(0, -1).includes('/');
  let p = pattern.replace(/^\//, '');
  const dir = p.endsWith('/');
  if (dir) p = p.slice(0, -1);
  const body = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*');
  const prefix = anchored ? '^' : '(^|/)';
  return new RegExp(dir ? `${prefix}${body}/` : `${prefix}${body}(/.*)?$`).test(path);
}
export function ownersOf(rules: { pattern: string; owners: string[] }[], path: string): string[] {
  let o: string[] = [];
  for (const r of rules) if (matches(r.pattern, path)) o = r.owners;
  return o;
}

const explicit = (rules: { pattern: string }[], path: string) => rules.some((r) => r.pattern !== '*' && matches(r.pattern, path));

describe('the matcher (so the coverage test cannot rot into a vacuous pass)', () => {
  const rules = parseCodeowners('*  @a\n/.github/  @b\n/migrations/  @c\n/src/**/*webhook*  @d\nwrangler.jsonc  @e\n');
  it('last match wins, anchored dirs, globs, bare names', () => {
    expect(ownersOf(rules, 'README.md')).toEqual(['@a']);
    expect(ownersOf(rules, '.github/workflows/ci.yml')).toEqual(['@b']);
    expect(ownersOf(rules, 'migrations/0001.sql')).toEqual(['@c']);
    expect(ownersOf(rules, 'src/core/connectors/webhook.ts')).toEqual(['@d']);
    expect(ownersOf(rules, 'wrangler.jsonc')).toEqual(['@e']);
    expect(ownersOf(rules, 'src/migrations/x.ts')).toEqual(['@a']);
  });
});

describe('CODEOWNERS', () => {
  const rules = parseCodeowners(read('.github/CODEOWNERS'));
  const CRITICAL = [
    '.github/workflows/ci.yml', '.github/workflows/cf-deploy.yml', '.github/CODEOWNERS', '.github/dependabot.yml',
    'scripts/ci/deploy-change-label.mjs', 'scripts/foundation/merge-gate.sh', 'scripts/deploy.sh', 'scripts/verify-prod.mjs', 'foundation.lock.json',
    'src/core/connectors/webhook.ts', 'src/core/billing/payments.ts', 'src/core/billing/engine.ts', 'src/core/billing/refund-excess.ts', 'src/env.ts', 'wrangler.jsonc',
  ];
  it('every critical path is tracked and owned', () => {
    for (const p of CRITICAL) {
      expect(files, `${p} is not a tracked file (update CRITICAL)`).toContain(p);
      expect(ownersOf(rules, p), p).toEqual([OWNER]);
      expect(explicit(rules, p), `${p} is only covered by the * catch-all`).toBe(true);
    }
  });
  it('every file under src/core/billing/ is owned individually by an explicit pattern', () => {
    const billing = files.filter((f) => f.startsWith('src/core/billing/'));
    expect(billing.length).toBeGreaterThan(20);
    for (const p of billing) { expect(ownersOf(rules, p), p).toEqual([OWNER]); expect(explicit(rules, p), p).toBe(true); }
  });
  it('every migration and route file is owned', () => {
    for (const p of files.filter((f) => /^(migrations|src\/routes)\//.test(f))) expect(ownersOf(rules, p), p).toEqual([OWNER]);
    for (const p of files.filter((f) => /^(migrations|src\/routes)\//.test(f))) expect(explicit(rules, p), `${p} only covered by *`).toBe(true);
  });
  it('no stale pattern: each non-catch-all pattern matches at least one tracked file', () => {
    for (const r of rules.filter((x) => x.pattern !== '*')) expect(files.some((f) => matches(r.pattern, f)), `${r.pattern} matches nothing`).toBe(true);
  });
  it('every rule has an owner', () => {
    for (const r of rules) expect(r.owners.length, r.pattern).toBeGreaterThan(0);
  });
});

describe('dependabot', () => {
  const text = read('.github/dependabot.yml');
  it('covers github-actions at / and npm at / and /foundation, weekly, grouped, majors ignored', () => {
    expect(text).toMatch(/package-ecosystem: 'github-actions'\s+directory: '\/'/);
    expect(text).toMatch(/package-ecosystem: 'npm'\s+directories:\s+- '\/'\s+- '\/foundation'/);
    expect((text.match(/interval: 'weekly'/g) ?? []).length).toBe(2);
    expect(text).toMatch(/groups:/);
    expect(text).toMatch(/version-update:semver-major/);
  });
  it('every directory it names has a package.json (or the workflows dir for actions)', () => {
    expect(files).toContain('package.json');
    expect(files).toContain('foundation/package.json');
    expect(files.some((f) => f.startsWith('.github/workflows/'))).toBe(true);
  });
});
