import { createHash } from 'node:crypto';
import { BRAND_ASSET_SHA256 } from './brand-assets';
import { COOKIE_BAR } from './tokens';

/**
 * Design language v2.1 guards (docs: design/DESIGN.md "Banned" + "Guards"). Pure functions over source text; a product's unit test walks its CSS / TS / HTML
 * and fails on any issue. Escape hatch (reason REQUIRED): `/* design-allow: <rule> - <why> *\/` on the same line or the line above.
 *
 *   bg-grid / bg-glow / glass / orb / gradient-text   banned AI-tell backgrounds (cssIssues)
 *   ar-letter-spacing                                 letter-spacing on Arabic (arabicSpacingIssues)
 *   ornament                                          Arabic-Islamic ornament assets (ornamentIssues, BRAND-TECH-1)
 *   logo-parity                                       product logo/favicon bytes differ from assets/brand (logoParityIssues, LOGO-KEEP-1)
 *   demo-raster                                       raster screenshot of a demo store on a marketing/company page (demoRasterIssues)
 *   cookie-bar                                        measured cookie bar geometry (cookieBarIssues)
 *   link                                              dead "#", admin hosts, coming-soon linked as live (linkIssues)
 */
export interface Issue { rule: string; line: number; text: string }

const allowed = (lines: string[], i: number, rule: string): boolean => {
  const re = new RegExp(`design-allow:\\s*${rule}\\s*-\\s*\\S`);
  return re.test(lines[i] ?? '') || re.test(lines[i - 1] ?? '');
};

const CSS_RULES: Array<{ rule: string; re: RegExp }> = [
  { rule: 'bg-grid', re: /repeating-(?:linear|radial|conic)-gradient\(/ },
  { rule: 'bg-glow', re: /(?<![\w-])radial-gradient\(/ },
  { rule: 'glass', re: /(?<![\w-])(?:-webkit-)?backdrop-filter\s*:/ },
  { rule: 'orb', re: /(?<![\w-])filter\s*:[^;]*blur\(/ },
  { rule: 'gradient-text', re: /background-clip\s*:\s*text|-webkit-background-clip\s*:\s*text|-webkit-text-fill-color\s*:\s*transparent/ },
];

/** Banned backgrounds and effects in consumer CSS (also works on CSS inside a TS template string). A two-layer linear-gradient grid is caught via `background-size`. */
export function cssIssues(src: string): Issue[] {
  const lines = src.split('\n');
  const out: Issue[] = [];
  lines.forEach((text, i) => {
    for (const { rule, re } of CSS_RULES) if (re.test(text) && !allowed(lines, i, rule)) out.push({ rule, line: i + 1, text: text.trim().slice(0, 120) });
    // grid made of two linear-gradients tiled with background-size
    if (twoLinearGradients(text) && /background-size/.test(lines.slice(i, i + 3).join(' ')) && !allowed(lines, i, 'bg-grid'))
      out.push({ rule: 'bg-grid', line: i + 1, text: text.trim().slice(0, 120) });
  });
  return out;
}

/** Linear string scans (no backtracking regex over input: CodeQL js/polynomial-redos). */
function twoLinearGradients(text: string): boolean {
  const a = text.indexOf('linear-gradient(');
  const b = a < 0 ? -1 : text.indexOf('linear-gradient(', a + 1);
  if (b <= a) return false;
  const between = text.slice(a, b).trimEnd();
  return between.endsWith(',') && between.slice(0, -1).trimEnd().endsWith(')');
}

/** Flat `selector { body }` blocks (innermost braces), same matches as /([^{}]+)\{([^{}]*)\}/g but linear. */
function cssBlocks(css: string): Array<{ index: number; selector: string; body: string }> {
  const out: Array<{ index: number; selector: string; body: string }> = [];
  let pos = 0;
  for (;;) {
    const open = css.indexOf('{', pos);
    if (open < 0) break;
    const close = css.indexOf('}', open);
    if (close < 0) break;
    const inner = css.indexOf('{', open + 1);
    if (inner >= 0 && inner < close) { pos = open + 1; continue; }
    const start = open === 0 ? 0 : Math.max(css.lastIndexOf('}', open - 1), css.lastIndexOf('{', open - 1)) + 1;
    if (open > start) out.push({ index: start, selector: css.slice(start, open), body: css.slice(open + 1, close) });
    pos = close + 1;
  }
  return out;
}

const AR_SCOPE = /:lang\(\s*ar\s*\)|\[lang\s*[|^]?=\s*["']?ar|\[dir\s*=\s*["']?rtl/;
const LATIN_SCOPE = /:lang\(\s*en\s*\)|\[lang\s*[|^]?=\s*["']?en/;

/**
 * No letter-spacing on Arabic (it breaks joining). Fails when (a) a rule scoped to :lang(ar)/[dir=rtl] sets a non-zero letter-spacing, or
 * (b) an unscoped rule sets a NEGATIVE letter-spacing and the file has no ar-scoped `letter-spacing: 0|normal` reset (the accounts h1 bug, -0.256px).
 */
export function arabicSpacingIssues(css: string): Issue[] {
  const out: Issue[] = [];
  const AR_ONLY = /:lang\(\s*ar\s*\)|\[lang\s*[|^]?=\s*["']?ar/;
  const blocks = cssBlocks(css);
  const hasReset = blocks.some((b) => AR_ONLY.test(b.selector) && /letter-spacing\s*:\s*(?:0(?:px|em|rem)?|normal)\s*(?:;|$)/.test(b.body));
  for (const m of blocks) {
    const selector = m.selector.trim();
    const ls = /letter-spacing\s*:\s*([^;}]+)/.exec(m.body);
    if (!ls) continue;
    const v = ls[1]!.trim();
    const zero = /^(?:0(?:\.0+)?(?:px|em|rem)?|normal)$/.test(v);
    const negative = /^-/.test(v);
    const line = css.slice(0, m.index + m.selector.length + 1 + m.body.indexOf('letter-spacing')).split('\n').length;
    const lines = css.split('\n');
    if (allowed(lines, line - 1, 'ar-letter-spacing')) continue;
    if (AR_SCOPE.test(selector) && !zero) out.push({ rule: 'ar-letter-spacing', line, text: `${selector} { letter-spacing: ${v} }` });
    else if (!AR_SCOPE.test(selector) && !LATIN_SCOPE.test(selector) && negative && !hasReset) out.push({ rule: 'ar-letter-spacing', line, text: `${selector} { letter-spacing: ${v} } (applies to Arabic; scope to :lang(en) or add html:lang(ar) { letter-spacing: 0 })` });
  }
  return out;
}

/** Arabic-Islamic ornament (BRAND-TECH-1): a file name or a reference to girih / medallion / arabesque / mashrabiya / muqarnas / tessellation / tess / medal. `files` = path -> text (assets: path only, empty text). */
export const ORNAMENT_RE = /girih|medallion|arabesque|mashrabiya|muqarnas|tessellat|islamic[-_ ]?(?:pattern|ornament|geometr)|\.(?:tess|medal)\b|[-_/](?:tess|medal)[-_.]/i;
export function ornamentIssues(files: Record<string, string>): Issue[] {
  const out: Issue[] = [];
  for (const [path, text] of Object.entries(files)) {
    if (ORNAMENT_RE.test(path)) out.push({ rule: 'ornament', line: 0, text: path });
    const lines = text.split('\n');
    lines.forEach((l, i) => {
      if (ORNAMENT_RE.test(l) && !allowed(lines, i, 'ornament')) out.push({ rule: 'ornament', line: i + 1, text: `${path}: ${l.trim().slice(0, 100)}` });
    });
  }
  return out;
}

/** Hash of a file as stored in `BRAND_ASSET_SHA256`. */
export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

/**
 * Logo parity (LOGO-KEEP-1): `product` maps a product file path to the assets/brand file it must equal, e.g. `{ 'public/logo.svg': '03d-symbol-gold.svg' }`;
 * `read` returns the product file's bytes (undefined = missing). The favicon file `05d-favicon-32.svg` is for the favicon only, never a header mark.
 */
export function logoParityIssues(product: Record<string, string>, read: (path: string) => Uint8Array | undefined): Issue[] {
  const out: Issue[] = [];
  for (const [path, brandFile] of Object.entries(product)) {
    const want = (BRAND_ASSET_SHA256 as Record<string, string>)[brandFile];
    const bytes = read(path);
    if (!want) out.push({ rule: 'logo-parity', line: 0, text: `${path}: unknown brand file ${brandFile}` });
    else if (!bytes) out.push({ rule: 'logo-parity', line: 0, text: `${path}: missing` });
    else if (sha256(bytes) !== want) out.push({ rule: 'logo-parity', line: 0, text: `${path}: differs from assets/brand/${brandFile}` });
  }
  return out;
}

/** Marketing / company-site links: no empty or "#" href, no admin or API host, no coming-soon product linked as live (`comingSoon` = hrefs or substrings that are not live yet). */
export function linkIssues(html: string, comingSoon: readonly string[] = []): Issue[] {
  const out: Issue[] = [];
  const lines = html.split('\n');
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/<a\b[^>]*\bhref=(?:"([^"]*)"|'([^']*)')/g)) {
      const href = (m[1] ?? m[2] ?? '').trim();
      const bad = href === '' || href === '#' || /^javascript:/i.test(href) ? 'dead link'
        : /(?:^|\/\/)(?:admin|api)\.ebda\.app|\/admin(?:\/|$)/i.test(href) ? 'admin/app link on a public page'
        : comingSoon.some((c) => href.includes(c)) ? 'coming-soon linked as live' : '';
      if (bad && !allowed(lines, i, 'link')) out.push({ rule: 'link', line: i + 1, text: `${bad}: ${href}` });
    }
  });
  return out;
}

/**
 * Marketing and company pages never use raster screenshots of demo stores: product visuals are HTML/CSS (system journey, template-token product cards, HTML admin
 * fragments), crisp at any DPR. Flags an <img>/<source>/srcset/url() whose source names a demo store or a screenshot folder (`demo/`, `storedemo`, `demo-store`, `shots/`).
 */
export const DEMO_RASTER_RE = /storedemo|demo-store|[\/_-]demo[\/_-]|\bdemo\/|\/shots?\//i;
export function demoRasterIssues(src: string): Issue[] {
  const out: Issue[] = [];
  const lines = src.split('\n');
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/(?:<(?:img|source)\b[^>]*?\b(?:src|srcset)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+))/gi)) {
      const ref = m[1] ?? m[2] ?? '';
      if (/\.(?:png|jpe?g|webp|avif|gif)(?:[?#\s,]|$)/i.test(ref) && DEMO_RASTER_RE.test(ref) && !allowed(lines, i, 'demo-raster')) out.push({ rule: 'demo-raster', line: i + 1, text: ref.slice(0, 100) });
    }
  });
  return out;
}

/**
 * Cookie bar geometry from a browser (`getBoundingClientRect()` of `.ebda-cookie-bar` + the viewport): bottom equals the viewport height, full width, never centered
 * (its top is in the lower half), and at most 72px tall at >= 768px wide. Use in a Playwright/jsdom-with-layout test at 390 and 1440.
 */
export function cookieBarIssues(box: { top: number; bottom: number; left: number; right: number; height: number }, vp: { width: number; height: number }): Issue[] {
  const bad: string[] = [];
  if (Math.abs(box.bottom - vp.height) > 1) bad.push(`bottom ${box.bottom} != viewport height ${vp.height}`);
  if (box.top < vp.height / 2) bad.push('top is in the upper half (centered or floating card)');
  if (box.left > 1 || Math.abs(box.right - vp.width) > 1) bad.push('not full width');
  if (vp.width >= COOKIE_BAR.desktopMinWidth && box.height > COOKIE_BAR.maxHeightDesktop) bad.push(`height ${box.height} > ${COOKIE_BAR.maxHeightDesktop} on desktop`);
  return bad.map((text) => ({ rule: 'cookie-bar', line: 0, text }));
}
