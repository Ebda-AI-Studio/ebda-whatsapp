// @repo-guard
/**
 * Canon M07 (design guards in the product), D12-002 (night + gold, no orange, one type family) and D12-016 (tap targets >= 44 px, 48 px on one-handed merchant flows).
 * Instantiated from ebda-foundation design/design-guard.test.template.ts for Ebda Chat's web UI (web/src, web/brands css, web/index.html; test files excluded).
 *
 * Violations are not hidden: BASELINE lists every existing one with an owner and a reason, and the test is a RATCHET both ways (a new violation fails; a fixed one fails until
 * its baseline line is deleted). Escape hatch for a single line: `/* design-allow: <rule> - <why> *\/`.
 *
 * The target-size / font-family / orange guards exist on ebda-foundation main (#222) but are not in a released tag yet; this repo vendors released tags only
 * (foundation.lock.json). Until the bump that vendors them they are skipped, loudly: the last test fails if the vendored foundation has them and this file does not run them,
 * or if the lock moves past v0.4.5 without them. Their BASELINE counts below were measured against foundation main (2026-11-30).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as G from '../foundation/design-guards';

const ROOT = new URL('../', import.meta.url).pathname;
const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d).flatMap((n) => (n === 'node_modules' ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])) : []);
const rel = (f: string) => f.slice(ROOT.length);
const FILES = [...walk(join(ROOT, 'web/src')), ...walk(join(ROOT, 'web/brands')).filter((f) => f.endsWith('.css')), join(ROOT, 'web/index.html')]
  .filter((f) => /\.(css|tsx?|html)$/.test(f) && !/\.test\.tsx?$/.test(f));
const text = Object.fromEntries(FILES.map((f) => [rel(f), readFileSync(f, 'utf8')]));
// Chat marks no element or directory `merchant-flow` yet, so the 48 px floor is not instrumented here (listed in the PR as unverified); 44 px applies everywhere.
const MERCHANT_FLOW = /(?:^|\/)merchant-flow\//;

type Entry = { count: number; owner: string; why: string };
const BASELINE: Record<string, Entry> = {
  'target-size web/src/styles.css': { count: 10, owner: 'Chat UI (visual review M06)', why: 'measured against foundation main: .lang-btn/.link-btn/.search input (32-40 px, raised to 44 only under the coarse-pointer block, lines ~235-237 and ~495), .toast .btn.ghost 40 px, .tag-list .tag .icon-btn 24 px, radio/checkbox inputs 18-20 px inside 44 px labels, and two false positives (.rail a flex width, the 1 px visually-hidden .rail a > span). The guard is blind to media queries and label wrappers; fixing the real ones changes visuals, so each needs a design review, not a mass rewrite.' },
};

BASELINE['logo-parity web/brands/ebda'] = { count: 2, owner: 'Chat UI + Ahmad (brand, LOGO-KEEP-1)', why: 'web/brands/ebda/public/brand/symbol-gold.svg and favicon.svg are not byte-equal to the foundation 03d-symbol-gold.svg / 05d-favicon-32.svg. Replacing them is a visible brand change: needs Ahmad (M06) and a side-by-side, so it is listed, not done here.' };

const count = (rule: string, hits: Array<{ file: string }>) => {
  const per: Record<string, number> = {};
  for (const h of hits) per[`${rule} ${h.file}`] = (per[`${rule} ${h.file}`] ?? 0) + 1;
  return per;
};
/** Ratchet: the measured per-(rule file) counts for `rules` must equal the BASELINE entries for those rules, exactly. */
function ratchet(rules: string[], measured: Record<string, number>) {
  const expected = Object.fromEntries(Object.entries(BASELINE).filter(([k]) => rules.includes(k.split(' ')[0]!)).map(([k, v]) => [k, v.count]));
  expect(measured, 'a NEW design violation, or a fixed one whose BASELINE line must now be deleted/lowered').toEqual(expected);
}
const per = <T extends { line: number }>(fn: (src: string) => T[]) => Object.entries(text).flatMap(([file, s]) => fn(s).map((i) => ({ file, ...i })));

describe('design guards (vendored foundation, released tag)', () => {
  it('the scan is not vacuous: it reads the real web UI files', () => {
    expect(Object.keys(text)).toEqual(expect.arrayContaining(['web/src/styles.css', 'web/src/status.css', 'web/index.html']));
    expect(FILES.length).toBeGreaterThan(30);
  });
  it('no banned backgrounds (grid, glow, glass, orb, gradient text)', () => expect(per(G.cssIssues).map((i) => `${i.file}:${i.line} ${i.rule}`)).toEqual([]));
  it('no letter-spacing on Arabic', () => expect(per(G.arabicSpacingIssues).map((i) => `${i.file}:${i.line}`)).toEqual([]));
  it('no ornament assets or references', () => expect(G.ornamentIssues({ ...text, ...Object.fromEntries(walk(join(ROOT, 'web/brands')).map((f) => [rel(f), ''])) })).toEqual([]));
  it('public links are real', () => expect(per((s) => G.linkIssues(s)).map((i) => `${i.file}:${i.line} ${i.text}`)).toEqual([]));
  it('no demo-store rasters on a marketing page', () => expect(per(G.demoRasterIssues).map((i) => `${i.file}:${i.line} ${i.text}`)).toEqual([]));
  it('the ebda brand logo files equal assets/brand (LOGO-KEEP-1), or are baselined', () => {
    const read = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p)) : undefined);
    const issues = G.logoParityIssues({ 'web/brands/ebda/public/brand/symbol-gold.svg': '03d-symbol-gold.svg', 'web/brands/ebda/public/brand/favicon.svg': '05d-favicon-32.svg' }, read);
    expect(issues.length, 'logo drift: BASELINE it with an owner or fix it').toBe(BASELINE['logo-parity web/brands/ebda']?.count ?? 0);
  });
});

type Fn = (src: string, o?: { merchantFlow?: boolean }) => Array<{ line: number; text: string }>;
const U = G as unknown as Record<string, Fn | undefined>;
const HAS = typeof U.targetSizeIssues === 'function' && typeof U.fontFamilyIssues === 'function' && typeof U.orangeIssues === 'function';

describe.runIf(HAS)('design guards released after v0.4.5 (target size, one font family, no orange)', () => {
  const hits = (fn: Fn, o?: { merchantFlow?: boolean }) => Object.entries(text).flatMap(([file, s]) => fn(s, o ?? { merchantFlow: MERCHANT_FLOW.test(file) }).map((i) => ({ file, ...i })));
  it('interactive targets are at least 44 px (48 px on merchant flows)', () => ratchet(['target-size'], count('target-size', hits(U.targetSizeIssues!))));
  it('one font family: the Plex pair', () => ratchet(['font-family'], count('font-family', hits(U.fontFamilyIssues!))));
  it('no orange hue', () => ratchet(['orange'], count('orange', hits(U.orangeIssues!))));
});

describe('release gate for the guards the vendored foundation does not have yet', () => {
  it('either the vendored foundation carries target-size / font-family / orange (and the block above runs), or the lock is still v0.4.5', () => {
    const lock = JSON.parse(readFileSync(join(ROOT, 'foundation.lock.json'), 'utf8')) as { tag: string };
    if (HAS) return;
    expect(lock.tag, 'foundation moved past v0.4.5 without the target-size / font-family / orange guards: re-vendor a release that has them').toBe('v0.4.5');
  });
});
