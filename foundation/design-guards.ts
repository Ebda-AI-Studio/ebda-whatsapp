import { createHash } from 'node:crypto';
import { BRAND_ASSET_SHA256 } from './brand-assets';
import { CONTROL, COOKIE_BAR, INFO, ROLES, TOKENS, hueSat, isOrange } from './tokens';

/**
 * Design language v2.1 guards (docs: design/DESIGN.md "Banned" + "Guards"). Pure functions over source text; a product's unit test walks its CSS / TS / HTML
 * and fails on any issue. Escape hatch (reason REQUIRED): `/* design-allow: <rule> - <why> *\/` on the same line or the line above.
 *
 *   bg-grid / bg-glow / glass / orb / gradient-text   banned AI-tell backgrounds (cssIssues)
 *   ar-letter-spacing                                 letter-spacing on Arabic (arabicSpacingIssues)
 *   ornament                                          Arabic-Islamic ornament assets (ornamentIssues, BRAND-TECH-1)
 *   logo-parity                                       product logo/favicon bytes differ from assets/brand (logoParityIssues, LOGO-KEEP-1)
 *   demo-raster                                       raster screenshot of a demo store on a marketing/company page (demoRasterIssues)
 *   store-photo                                       a raster in an HTML-built store band that is not an allowed demo product photo, or photos without the demo label (storePhotoIssues)
 *   cookie-bar                                        measured cookie bar geometry (cookieBarIssues)
 *   link                                              dead "#", admin hosts, coming-soon linked as live (linkIssues)
 *   target-size                                       interactive target under 44 px (48 px in a `merchant-flow`), Decision 40 / D12-016 (targetSizeIssues)
 *   font-family                                       any family outside the Plex pair (fontFamilyIssues, D12-002)
 *   orange                                            an orange-hue colour in an Ebda surface (orangeIssues, D12-002)
 *   token-copy                                        a foundation colour written by hand instead of its variable (tokenCopyIssues, SURFACE-TOKENS-1)
 *   token-source / font-source                        a surface that never loads tokens.css, or names Plex and never loads it (surfaceSourceIssues)
 *   info-blue                                         an `info` colour that is saturated blue instead of steel (infoIssues, UIUX F2)
 */
export interface Issue { rule: string; line: number; text: string }

const allowCache = new WeakMap<string[], Map<string, boolean>>();
const allowed = (lines: string[], i: number, rule: string): boolean => {
  // memoised per (lines, line, rule): a minified file with thousands of issues on one long line must not re-test that line for every issue
  let m = allowCache.get(lines);
  if (!m) allowCache.set(lines, (m = new Map()));
  const key = `${i}:${rule}`;
  let hit = m.get(key);
  if (hit === undefined) {
    const re = new RegExp(`design-allow:\\s*${rule}\\s*-\\s*\\S`);
    hit = re.test(lines[i] ?? '') || re.test(lines[i - 1] ?? '');
    m.set(key, hit);
  }
  return hit;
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
 * Product photos inside a store built in HTML (Ahmad via the coordinator, 2026-12-07; DESIGN.md "Product visuals"). A company page may show the demo store's own
 * merchandise photos inside the HTML-built store, by EXACT file name, as long as the band says they are demo photos and AI-generated. A screenshot, or any other raster
 * in that band, still fails. `band` is the HTML of the section that holds the store; `allowed` is the set of exact paths (e.g. `/storefront/ring-silver-1024.webp`);
 * `label` is the text that must appear in the band when any photo is used (for example the Arabic or English "photos are AI-generated" line).
 */
export function storePhotoIssues(band: string, allowed: ReadonlySet<string>, label: RegExp): Issue[] {
  const out: Issue[] = [];
  let used = 0;
  band.split('\n').forEach((l, i) => {
    for (const tag of l.match(/<(?:img|picture|source|video)\b[^<>]*>/gi) ?? [])
      for (const m of tag.matchAll(/\b(?:src|srcset|poster)\s*=\s*["']([^"']+)["']/gi))
        for (const u of (m[1] ?? '').split(',').map((x) => x.trim().split(/\s+/)[0] ?? '')) {
          if (allowed.has(u)) used++;
          else out.push({ rule: 'store-photo', line: i + 1, text: `${u.slice(0, 100)} is not one of the demo store's product photos` });
        }
  });
  if (used && !label.test(band.replace(/<[^<>]+>/g, ' '))) out.push({ rule: 'store-photo', line: 0, text: 'product photos are used but the band does not say they are demo, AI-generated photos' });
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

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Decision 40 / D12-016: tap targets >= 44 px everywhere, >= 48 px on one-handed merchant flows. D12-002: one type family (the Plex pair), no orange.
// Everything below is a LINEAR scan (indexOf / char loops, no nested quantifiers): CodeQL js/polynomial-redos and js/redos clean, bounded by MAX_TAG.

export const TARGET_MIN_PX = 44;
export const TARGET_MERCHANT_MIN_PX = 48;
const MAX_TAG = 4000;

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isWord = (c: string | undefined) => c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || isDigit(c) || c === '_' || c === '-');
/** Remove a trailing `!important` (linear; no regex over untrusted whitespace). */
const noImportant = (v: string): string => { const t = v.trimEnd(); return t.endsWith('!important') ? t.slice(0, -10).trimEnd() : t; };
const isSpace = (c: string | undefined) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';

/** Number with optional unit at the start of `v` (whole string must be consumed); undefined otherwise. */
function parseNum(v: string): { n: number; unit: string } | undefined {
  let i = 0;
  if (v[i] === '-') i++;
  const start = i;
  while (isDigit(v[i])) i++;
  if (v[i] === '.') { i++; while (isDigit(v[i])) i++; }
  if (i === start || (i === start + 1 && v[start] === '.')) return undefined;
  const unit = v.slice(i);
  for (const ch of unit) if (!((ch >= 'a' && ch <= 'z') || ch === '%')) return undefined;
  return { n: Number(v.slice(0, i)), unit };
}

/** px value of a CSS length (px, or rem/em at 16px); undefined for %/auto/calc/other units. */
function px(v: string): number | undefined {
  const p = parseNum(v.trim());
  if (!p) return undefined;
  if (p.unit === '' && p.n !== 0) return undefined; // unitless non-zero is not a CSS length
  if (p.unit === '' || p.unit === 'px') return p.n;
  return p.unit === 'rem' || p.unit === 'em' ? p.n * 16 : undefined;
}

/** CSS custom properties the guard knows without reading the source: the foundation control tokens. Values are px. */
export const KNOWN_VARS: Readonly<Record<string, number>> = {
  '--ebda-control-sm': CONTROL.sm, '--ebda-control-md': CONTROL.md, '--ebda-control-lg': CONTROL.lg, '--ebda-control-height': CONTROL.height,
};

/** `--name: value` declarations of a source (a consumer's own tokens resolve through these). */
function declaredVars(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  let pos = 0;
  for (;;) {
    const at = src.indexOf('--', pos);
    if (at < 0) break;
    pos = at + 2;
    if (at > 0 && isWord(src[at - 1])) continue;
    let j = at + 2;
    while (isWord(src[j])) j++;
    let k = j;
    while (isSpace(src[k])) k++;
    if (src[k] !== ':') continue;
    const end = Math.min(...[src.indexOf(';', k), src.indexOf('}', k), src.indexOf('\n', k)].filter((x) => x >= 0), src.length);
    out[src.slice(at, j)] = src.slice(k + 1, end).trim();
  }
  return out;
}

/** Start offsets of every line, built once; `lineAt` is a binary search (O(log n) per lookup, never a rescan from the top). */
function lineStarts(src: string): number[] {
  const out = [0];
  for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) out.push(i + 1);
  return out;
}
function lineAt(starts: number[], index: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid]! <= index) lo = mid; else hi = mid - 1; }
  return lo + 1;
}

type Len = number | 'unresolved' | undefined;
/** Resolve a CSS length: px/rem, or var(--x[, fallback]) through KNOWN_VARS and the source's own declarations. An unknown var is 'unresolved' (a var() is never trusted). */
function resolveLen(raw: string, vars: Record<string, string>, depth = 0): Len {
  const v = noImportant(raw.trim());
  if (v.startsWith('var(') && v.endsWith(')')) {
    if (depth > 5) return 'unresolved';
    const inner = v.slice(4, -1);
    const comma = inner.indexOf(',');
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const known = KNOWN_VARS[name];
    if (known !== undefined) return known;
    if (vars[name] !== undefined) return resolveLen(vars[name]!, vars, depth + 1);
    if (comma >= 0) return resolveLen(inner.slice(comma + 1), vars, depth + 1);
    return 'unresolved';
  }
  return px(v);
}

/** `a:b;c:d` declarations -> [lowercase name, value] (linear). */
function decls(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const part of body.split(';')) {
    const c = part.indexOf(':');
    if (c > 0) out.push([part.slice(0, c).trim().toLowerCase(), part.slice(c + 1).trim()]);
  }
  return out;
}

const SIZE_PROPS: ReadonlyArray<{ axis: 'h' | 'w'; fixed: readonly string[]; min: readonly string[] }> = [
  { axis: 'h', fixed: ['height', 'block-size', 'height'], min: ['min-height', 'min-block-size'] },
  { axis: 'w', fixed: ['width', 'inline-size'], min: ['min-width', 'min-inline-size'] },
];
const CAMEL: Record<string, string> = { height: 'height', blockSize: 'block-size', minHeight: 'min-height', minBlockSize: 'min-block-size', width: 'width', inlineSize: 'inline-size', minWidth: 'min-width', minInlineSize: 'min-inline-size' };

/** Effective px of an axis from declarations: max(fixed, min). 'unresolved' if any relevant value is an unknown var. */
function axisSize(d: Array<[string, string]>, axis: (typeof SIZE_PROPS)[number], vars: Record<string, string>): number | 'unresolved' | undefined {
  let eff: number | undefined;
  for (const [name, value] of d) {
    if (!axis.fixed.includes(name) && !axis.min.includes(name)) continue;
    const r = resolveLen(value, vars);
    if (r === 'unresolved') return 'unresolved';
    if (r !== undefined) eff = Math.max(eff ?? 0, r);
  }
  return eff;
}

const INTERACTIVE_TAG = new Set(['button', 'a', 'input', 'select', 'summary']);
const MERCHANT_MARK = 'merchant-flow';

/** Interactive CSS selector: button/a/input/select/summary as a whole word, role=button-ish, or a class/id containing btn/button. */
function interactiveSelector(sel: string): boolean {
  // the block's "selector" starts after the previous brace, so it carries the comment above the rule: "a wide table" is not an <a>
  const s = sel.replace(/\/\*[\s\S]*?\*\//g, ' ').toLowerCase();
  if (/\[role\s*=\s*["']?(?:button|link|tab|menuitem|switch|checkbox|radio)/.test(s)) return true;
  for (const part of s.split(/[\s,>+~]+/)) {
    const bare = part.split(/[.#:[]/, 1)[0]!;
    if (INTERACTIVE_TAG.has(bare)) return true;
    for (const seg of part.split(/(?=[.#])/)) if ((seg[0] === '.' || seg[0] === '#') && (seg.includes('btn') || seg.includes('button'))) return true;
  }
  return false;
}

interface Tag { index: number; name: string; attrs: Array<[string, string]> }

/** Linear JSX/HTML opening-tag scanner: honours quotes and balanced `{...}` (with strings inside), gives up on a tag longer than MAX_TAG. */
function* tags(src: string): Generator<Tag> {
  let pos = 0;
  for (;;) {
    const lt = src.indexOf('<', pos);
    if (lt < 0) return;
    pos = lt + 1;
    let i = lt + 1;
    while (isWord(src[i])) i++;
    const name = src.slice(lt + 1, i).toLowerCase();
    if (!name || !isSpace(src[i])) continue;
    let depth = 0, quote = '';
    const limit = Math.min(src.length, lt + MAX_TAG);
    let end = -1;
    for (let j = i; j < limit; j++) {
      const c = src[j]!;
      if (quote) { if (c === '\\' && depth > 0) j++; else if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'" || (c === '`' && depth > 0)) { quote = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
      else if (c === '>' && depth === 0) { end = j; break; }
      else if (c === '<' && depth === 0) break;
    }
    if (end < 0) continue;
    yield { index: lt, name, attrs: readAttrs(src.slice(i, end)) };
    pos = end + 1;
  }
}

function readAttrs(t: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let i = 0;
  while (i < t.length) {
    while (i < t.length && (isSpace(t[i]) || t[i] === '/')) i++;
    const s = i;
    while (i < t.length && !isSpace(t[i]) && t[i] !== '=' && t[i] !== '/') i++;
    const name = t.slice(s, i);
    if (!name) { i++; continue; }
    while (isSpace(t[i])) i++;
    if (t[i] !== '=') { out.push([name, '']); continue; }
    i++;
    while (isSpace(t[i])) i++;
    let v = '';
    if (t[i] === '"' || t[i] === "'") { const q = t[i]!; const e = t.indexOf(q, i + 1); v = t.slice(i + 1, e < 0 ? t.length : e); i = e < 0 ? t.length : e + 1; }
    else if (t[i] === '{') {
      let depth = 0, quote = '';
      const s2 = i;
      for (; i < t.length; i++) {
        const c = t[i]!;
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'" || c === '`') quote = c;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) { i++; break; }
      }
      v = t.slice(s2, i);
    } else { const s2 = i; while (i < t.length && !isSpace(t[i])) i++; v = t.slice(s2, i); }
    out.push([name, v]);
  }
  return out;
}

/** String-literal contents inside a JSX expression (`{cn("h-10", x && 'y')}`), or the value itself. */
function literalWords(v: string): string[] {
  if (v[0] !== '{') return v.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < v.length; i++) {
    const q = v[i]!;
    if (q !== '"' && q !== "'" && q !== '`') continue;
    const e = v.indexOf(q, i + 1);
    if (e < 0) break;
    out.push(...v.slice(i + 1, e).split(/\s+/).filter(Boolean));
    i = e;
  }
  return out;
}

/** Declarations of an inline style: HTML `style="a:b"` or a JSX object `{{ minHeight: 40, height: '32px' }}` (numbers are px). */
function inlineStyle(v: string): Array<[string, string]> {
  if (v[0] !== '{') return decls(v);
  const out: Array<[string, string]> = [];
  for (const part of v.replace(/^\{\{?|\}?\}$/g, '').split(',')) {
    const c = part.indexOf(':');
    if (c <= 0) continue;
    const key = CAMEL[part.slice(0, c).trim().replace(/^["']|["']$/g, '')];
    if (!key) continue;
    let val = part.slice(c + 1).trim().replace(/^["'`]|["'`]$/g, '');
    if (parseNum(val) && parseNum(val)!.unit === '') val = `${val}px`;
    out.push([key, val]);
  }
  return out;
}

/** Tailwind size class -> [axis, kind, px]: `h-11`, `min-w-[44px]`, `size-8`. */
function twSize(cls: string): { axes: Array<'h' | 'w'>; min: boolean; px: number } | undefined {
  const c = cls.slice(cls.lastIndexOf(':') + 1);
  const table: Array<[string, Array<'h' | 'w'>, boolean]> = [['min-h-', ['h'], true], ['min-w-', ['w'], true], ['size-', ['h', 'w'], false], ['h-', ['h'], false], ['w-', ['w'], false]];
  for (const [prefix, axes, min] of table) {
    if (!c.startsWith(prefix)) continue;
    const v = c.slice(prefix.length);
    if (v.startsWith('[') && v.endsWith(']')) { const p = px(v.slice(1, -1)); return p === undefined ? undefined : { axes, min, px: p }; }
    const n = parseNum(v);
    return n && n.unit === '' ? { axes, min, px: n.n * 4 } : undefined;
  }
  return undefined;
}

/**
 * Interactive targets below the floor. Floor = 44 px; 48 px when the element or rule carries the `merchant-flow` marker (class, selector, or the whole file via
 * `opts.merchantFlow`). Checks (a) CSS rules on interactive selectors, (b) inline `style` attributes and JSX style objects, (c) Tailwind `h-/w-/size-/min-*` (and `[Npx]`)
 * on <button>/<a>/<input>/<select>/<summary>/role=button tags. Effective size = max(min-*, fixed). `var(--ebda-control-*)` resolves to its TOKEN value, a var declared in
 * the same source resolves through it, an unknown var is itself an issue (never trusted). Allow: `design-allow: target-size - <why>`.
 */
export function targetSizeIssues(src: string, opts: { merchantFlow?: boolean; vars?: Record<string, string> } = {}): Issue[] {
  const out: Issue[] = [];
  const lines = src.split('\n');
  const vars = { ...declaredVars(src), ...opts.vars };
  const starts = lineStarts(src);
  const lineOf = (index: number) => lineAt(starts, index);
  const floorFor = (marked: boolean) => (opts.merchantFlow || marked ? TARGET_MERCHANT_MIN_PX : TARGET_MIN_PX);
  const push = (index: number, text: string) => {
    const line = lineOf(index);
    if (!allowed(lines, line - 1, 'target-size')) out.push({ rule: 'target-size', line, text: text.slice(0, 140) });
  };
  const judge = (index: number, what: string, d: Array<[string, string]>, floor: number) => {
    for (const axis of SIZE_PROPS) {
      const eff = axisSize(d, axis, vars);
      if (eff === undefined) continue;
      if (eff === 'unresolved') { push(index, `${what}: unresolved var() in a ${axis.axis === 'h' ? 'height' : 'width'}: declare it in the source or pass opts.vars`); return; }
      if (eff < floor) { push(index, `${what}: ${axis.axis === 'h' ? 'height' : 'width'} ${eff}px < ${floor}px`); return; }
    }
  };

  for (const b of cssBlocks(src)) {
    if (!interactiveSelector(b.selector)) continue;
    const prevLine = lines[lineOf(b.index) - 2] ?? '';
    judge(b.index + b.selector.length, b.selector.trim(), decls(b.body), floorFor(b.selector.includes(MERCHANT_MARK) || prevLine.includes(MERCHANT_MARK)));
  }

  for (const t of tags(src)) {
    const attr = (n: string) => t.attrs.find(([k]) => k === n)?.[1];
    const role = attr('role');
    if (!INTERACTIVE_TAG.has(t.name) && !(role !== undefined && role.replace(/["'{}`\s]/g, '') === 'button')) continue;
    const type = (attr('type') ?? '').replace(/["'{}`\s]/g, '');
    if (t.name === 'input' && (type === 'hidden' || type === 'checkbox' || type === 'radio')) continue;
    const classes = literalWords(attr('className') ?? attr('class') ?? '');
    const floor = floorFor(classes.some((c) => c.includes(MERCHANT_MARK)) || t.attrs.some(([k, v]) => k.includes(MERCHANT_MARK) || v.includes(MERCHANT_MARK)));
    const d: Array<[string, string]> = [];
    for (const c of classes) {
      const sz = twSize(c);
      if (!sz) continue;
      for (const ax of sz.axes) d.push([ax === 'h' ? (sz.min ? 'min-height' : 'height') : sz.min ? 'min-width' : 'width', `${sz.px}px`]);
    }
    const style = attr('style');
    if (style) d.push(...inlineStyle(style));
    judge(t.index, `<${t.name}>`, d, floor);
  }
  return out;
}

/** The Plex pair (FONT.stack), generic/system fallbacks, and monospace generics (code blocks). Anything else in a font-family is a second family. */
export const ALLOWED_FONT_FAMILIES: readonly string[] = ['ibm plex sans arabic', 'ibm plex sans', 'system-ui', '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'sans-serif', 'ui-sans-serif', 'monospace', 'ui-monospace', 'inherit', 'initial', 'unset', 'revert'];

function badFamily(list: string): string | undefined {
  for (const raw of list.split(',')) {
    const fam = noImportant(raw.trim()).replace(/^["']|["']$/g, '').trim().toLowerCase();
    if (!fam || fam.startsWith('var(')) continue;
    if (!ALLOWED_FONT_FAMILIES.includes(fam)) return raw.trim();
  }
  return undefined;
}

/** Tokens of a `font` shorthand value, whitespace-split outside quotes/parens. */
function fontTokens(v: string): string[] {
  const out: string[] = [];
  let cur = '', q = '', depth = 0;
  for (const c of v) {
    if (q) { cur += c; if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (isSpace(c) && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

/** Values of every `prop:` declaration in `src` (multi-line aware): [line, value]. ONE forward pass: after a value is read the scan resumes at its end, so repeated or unterminated
 *  occurrences cost O(n) in total. */
function propValues(src: string, prop: string): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  const starts = lineStarts(src);
  let pos = 0;
  for (;;) {
    const at = src.indexOf(prop, pos);
    if (at < 0) break;
    pos = at + prop.length;
    if (isWord(src[at - 1]) || isWord(src[pos])) continue;
    let k = pos;
    while (isSpace(src[k])) k++;
    if (src[k] !== ':') continue;
    let end = k + 1;
    while (end < src.length && src[end] !== ';' && src[end] !== '}') end++;
    out.push([lineAt(starts, at), src.slice(k + 1, end)]);
    pos = end;
  }
  return out;
}

/** JS/TS object keys `fontFamily: 'Inter, sans-serif'` (string or template literal values only; an identifier or expression cannot be read statically). One forward pass. */
function jsFontFamilies(src: string): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  const starts = lineStarts(src);
  let pos = 0;
  for (;;) {
    const at = src.indexOf('fontFamily', pos);
    if (at < 0) break;
    pos = at + 10;
    if (isWord(src[at - 1]) || isWord(src[pos])) continue;
    let k = pos;
    if (src[k] === '"' || src[k] === "'") k++; // quoted key
    while (isSpace(src[k])) k++;
    if (src[k] !== ':') continue;
    k++;
    while (isSpace(src[k])) k++;
    const q = src[k];
    if (q !== '"' && q !== "'" && q !== '`') continue;
    const e = src.indexOf(q, k + 1);
    if (e < 0) break;
    out.push([lineAt(starts, at), src.slice(k + 1, e)]);
    pos = e + 1;
  }
  return out;
}

/**
 * One font family (D12-002, DS-FONT-1): every CSS `font-family` (also across lines) / `font` shorthand and Tailwind `font-serif` / `font-[...]` must resolve to the
 * Plex pair. Monospace generics are fine (code). `var(...)` is a token reference, checked at the token (tokens.css is guarded by the same function). Merchant storefront
 * looks keep their own fonts: `design-allow: font-family - <why>`.
 */
export function fontFamilyIssues(src: string): Issue[] {
  const out: Issue[] = [];
  const lines = src.split('\n');
  const add = (line: number, what: string) => { if (!allowed(lines, line - 1, 'font-family')) out.push({ rule: 'font-family', line, text: what.slice(0, 120) }); };
  for (const [line, v] of propValues(src, 'font-family')) { const b = badFamily(v); if (b) add(line, `font-family: ${b}`); }
  for (const [line, v] of jsFontFamilies(src)) { const b = badFamily(v); if (b) add(line, `fontFamily: ${b}`); }
  for (const [line, v] of propValues(src, 'font')) {
    if (v.includes('var(')) continue;
    const toks = fontTokens(v.trim());
    const sizeAt = toks.findIndex((t) => { const first = t.split('/')[0]!; const p = parseNum(first); return !!p && p.unit !== '' && (p.unit === 'px' || p.unit === 'rem' || p.unit === 'em' || p.unit === '%'); });
    if (sizeAt < 0) continue;
    let rest = toks.slice(sizeAt + 1);
    while (rest[0] && (rest[0] === '/' || rest[0].startsWith('/'))) rest = rest.slice(rest[0] === '/' ? 2 : 1);
    const b = badFamily(rest.join(' '));
    if (b) add(line, `font: ${b}`);
  }
  lines.forEach((text, i) => {
    let pos = 0;
    for (;;) {
      const at = text.indexOf('font-', pos);
      if (at < 0) break;
      pos = at + 5;
      if (isWord(text[at - 1]) && text[at - 1] !== ' ') { if (text[at - 1] !== ':' ) continue; }
      let j = pos;
      if (text[j] === '[') { const e = text.indexOf(']', j); if (e < 0) continue; const inner = text.slice(j + 1, e); const lead = inner[0]; if (!isDigit(lead) && !/^(?:length|weight|color):/.test(inner)) add(i + 1, `tailwind font-[${inner}]`); continue; }
      while (isWord(text[j])) j++;
      if (text.slice(pos, j) === 'serif') add(i + 1, 'tailwind font-serif');
    }
  });
  return out;
}

const hex6 = (h: string) => (h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h);
const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return toHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
function oklchToHex(L: number, C: number, H: number): string {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  const g = (x: number) => { const c = Math.max(0, Math.min(1, x)); return (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255; };
  return toHex(g(lin[0]!), g(lin[1]!), g(lin[2]!));
}

/** Arguments of every `fn(...)` call in lower-cased `text`: [matched text, args split on space / comma / slash]. One forward pass. */
function calls(text: string, fn: string): Array<[string, string[]]> {
  const out: Array<[string, string[]]> = [];
  let pos = 0;
  for (;;) {
    const at = text.indexOf(`${fn}(`, pos);
    if (at < 0) break;
    pos = at + fn.length + 1;
    if (isWord(text[at - 1])) continue;
    const end = text.indexOf(')', pos);
    if (end < 0) break;
    out.push([text.slice(at, end + 1), text.slice(pos, end).split(/[\s,/]+/).filter(Boolean)]);
    pos = end + 1;
  }
  return out;
}
const chan = (t: string, scale: number): number => (t.endsWith('%') ? (parseFloat(t) / 100) * scale : parseFloat(t));
const deg = (t: string): number => ((parseFloat(t) % 360) + 360) % 360;
/** Remove `/* ... *\/` spans from one line (linear). */
function stripComments(t: string): string {
  let out = '', i = 0;
  for (;;) {
    const a = t.indexOf('/*', i);
    if (a < 0) return out + t.slice(i);
    out += t.slice(i, a);
    const b = t.indexOf('*/', a + 2);
    if (b < 0) return out;
    i = b + 2;
  }
}
const NAMED_ORANGE = new Set(['orange', 'darkorange', 'orangered']);

function hwbToHex(h: number, w: number, b: number): string {
  if (w + b >= 1) { const g = (w / (w + b)) * 255; return toHex(g, g, g); }
  const base = hslToHex(h, 1, 0.5).slice(1).match(/../g)!.map((x) => parseInt(x, 16) / 255);
  return toHex(...(base.map((c) => (c * (1 - w - b) + w) * 255) as [number, number, number]));
}
function linToHex(r: number, g: number, b: number): string {
  const e = (x: number) => { const c = Math.max(0, Math.min(1, x)); return (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255; };
  return toHex(e(r), e(g), e(b));
}
/** CIE LCH (D50, as CSS lch()) to sRGB hex: Lab -> XYZ D50 -> Bradford to D65 -> linear sRGB. */
function lchToHex(L: number, C: number, H: number): string {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const fy = (L + 16) / 116, fx = a / 500 + fy, fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const X = 0.96422 * inv(fx), Y = L > 8 ? fy ** 3 : L / (24389 / 27), Z = 0.82521 * inv(fz);
  const x = 0.9555766 * X - 0.0230393 * Y + 0.0631636 * Z, y = -0.0282895 * X + 1.0099416 * Y + 0.0210077 * Z, z = 0.0122982 * X - 0.020483 * Y + 1.3299098 * Z;
  return linToHex(3.2404542 * x - 1.5371385 * y - 0.4985314 * z, -0.969266 * x + 1.8760108 * y + 0.041556 * z, 0.0556434 * x - 0.2040259 * y + 1.0572252 * z);
}

/** Every foundation colour and the variable that carries it (tokens.css). The design-guards test keeps this equal to tokens.css. */
export const COLOUR_VARS: Readonly<Record<string, string>> = {
  '--ebda-night': TOKENS.night, '--ebda-gold': TOKENS.gold, '--ebda-lift': TOKENS.lift, '--ebda-cream': TOKENS.cream,
  '--ebda-night-surface': ROLES.night.surface, '--ebda-night-line': ROLES.night.line, '--ebda-night-text': ROLES.night.text, '--ebda-night-muted': ROLES.night.muted,
  '--ebda-cream-ink': ROLES.cream.ink, '--ebda-cream-line': ROLES.cream.line, '--ebda-cream-line-strong': ROLES.cream.lineStrong, '--ebda-cream-muted': ROLES.cream.muted,
  '--ebda-info': INFO.solid, '--ebda-info-ink': INFO.ink, '--ebda-info-dark': INFO.dark.solid, '--ebda-info-ink-dark': INFO.dark.ink,
};
const VAR_OF: Readonly<Record<string, string>> = { '#fafafa': '--ebda-cream-app', ...Object.fromEntries(Object.entries(COLOUR_VARS).map(([k, v]) => [v.toLowerCase(), k])) };

/** The custom properties one line declares, as [name, value]. Plain splitting, no regex over the whole line: linear on a minified file. */
function customProps(code: string): Array<[string, string]> {
  return code.split(/[;{}]/).flatMap((d): Array<[string, string]> => {
    const colon = d.indexOf(':');
    const at = colon < 0 ? -1 : d.lastIndexOf('--', colon);
    return at < 0 ? [] : [[d.slice(at, colon).trim(), d.slice(colon + 1).trim()]];
  });
}

/** A surface uses the foundation's variables, never a copy of their values (SURFACE-TOKENS-1): flags a foundation colour or the retired grey canvas #FAFAFA as a hex
 *  literal, and a foundation colour variable declared again. Comments are ignored. Allow: `design-allow: token-copy - <why>` (an e-mail or an SVG file cannot read a variable). */
export function tokenCopyIssues(src: string): Issue[] {
  const lines = src.split('\n');
  return lines.flatMap((text, i) => {
    const code = stripComments(text);
    const again = customProps(code).filter(([name]) => Object.hasOwn(COLOUR_VARS, name)).map(([name]) => `${name} is declared again: load tokens.css`);
    const copies = [...code.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z_-])/gi)].map((m) => [m[0], VAR_OF[hex6(m[0]).toLowerCase()]] as const).filter(([, v]) => v).map(([h, v]) => `${h}: use var(${v})`);
    return allowed(lines, i, 'token-copy') ? [] : [...again, ...copies].map((t) => ({ rule: 'token-copy', line: i + 1, text: t }));
  });
}

/** What a whole surface must load once: the foundation's tokens, and the Plex files (naming the family without an @font-face shows the system font). `files` = path -> source. */
export function surfaceSourceIssues(files: Record<string, string>): Issue[] {
  const all = Object.values(files).map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
  const out: Issue[] = [];
  if (!/(?:@import|import|from|readFileSync\(|href=)[^\n;]*tokens\.css/.test(all)) out.push({ rule: 'token-source', line: 0, text: 'no file of this surface loads the foundation tokens.css' });
  const face = all.split('@font-face').slice(1).some((b) => /IBM Plex Sans Arabic/.test(b.slice(0, b.indexOf('}') + 1)));
  if (!face && !/fontFaceCss\(|@fontsource\/ibm-plex-sans-arabic|\bIBM_Plex_Sans_Arabic\(/.test(all)) out.push({ rule: 'font-source', line: 0, text: 'no file of this surface loads IBM Plex Sans Arabic: emit fontFaceCss(baseUrl) and serve the files' });
  return out;
}

/** `info` is steel (UIUX F2): a custom property named `info` must not hold a saturated blue, as a hex, hsl() or a bare `H S% L%` triplet. Allow: `design-allow: info-blue - <why>`. */
export function infoIssues(src: string): Issue[] {
  const lines = src.split('\n');
  return lines.flatMap((text, i) => customProps(stripComments(text)).flatMap(([name, v]) => {
    if (!name.split('-').includes('info')) return [];
    const t = /^(?:hsla?\()?\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(v);
    const hex = /^#(?:[0-9a-f]{6}|[0-9a-f]{3})$/i.test(v) ? hex6(v) : t ? hslToHex(deg(t[1]!), Number(t[2]) / 100, Number(t[3]) / 100) : undefined;
    if (!hex || allowed(lines, i, 'info-blue')) return [];
    const { hue, sat } = hueSat(hex);
    return hue >= 180 && hue <= 260 && sat > 0.5 ? [{ rule: 'info-blue', line: i + 1, text: `${name}: ${v} (steel: ${INFO.solid}, ink ${INFO.ink})` }] : [];
  }));
}

/**
 * No orange hue in any Ebda surface (D12-002; merchants choose their own colours inside their storefront). Detects `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `hsl()`,
 * `hwb()`, `lch()`, `oklch()`, `color(srgb|display-p3 r g b)` (display-p3 read as sRGB: a close lower bound), the keywords orange / darkorange / orangered in a value in any
 * case, and Tailwind `*-orange-*` classes. A colour is orange when `isOrange` (hue 20-40 deg, saturation > 0.8; brass/gold #B08D57 is metal and passes, Ruling METAL-1).
 * Linear: one pass per line, no per-occurrence slicing. Allow: `design-allow: orange - <why>`.
 */
export function orangeIssues(src: string): Issue[] {
  const out: Issue[] = [];
  const lines = src.split('\n');
  lines.forEach((text, i) => {
    const hits: string[] = [];
    for (let at = text.indexOf('#'); at >= 0; at = text.indexOf('#', at + 1)) {
      let j = at + 1;
      while (j < text.length && ((text[j]! >= '0' && text[j]! <= '9') || (text[j]! >= 'a' && text[j]! <= 'f') || (text[j]! >= 'A' && text[j]! <= 'F'))) j++;
      if (isWord(text[j]) && text[j] !== '-' && text[j] !== '_') continue; // part of a longer word, not a colour
      const h = text.slice(at, j);
      const body = h.length === 5 ? h.slice(0, 4) : h.length === 9 ? h.slice(0, 7) : h;
      if ((body.length === 7 || body.length === 4) && isOrange(hex6(body))) hits.push(h);
    }
    const low = text.toLowerCase();
    for (const fn of ['rgb', 'rgba']) for (const [m, a] of calls(low, fn)) if (a.length >= 3 && isOrange(toHex(chan(a[0]!, 255), chan(a[1]!, 255), chan(a[2]!, 255)))) hits.push(m);
    for (const fn of ['hsl', 'hsla']) for (const [m, a] of calls(low, fn)) if (a.length >= 3 && isOrange(hslToHex(deg(a[0]!), parseFloat(a[1]!) / 100, parseFloat(a[2]!) / 100))) hits.push(m);
    for (const [m, a] of calls(low, 'hwb')) if (a.length >= 3 && isOrange(hwbToHex(deg(a[0]!), parseFloat(a[1]!) / 100, parseFloat(a[2]!) / 100))) hits.push(m);
    for (const [m, a] of calls(low, 'lch')) if (a.length >= 3 && a[0] !== 'from' && isOrange(lchToHex(chan(a[0]!, 100), parseFloat(a[1]!), parseFloat(a[2]!)))) hits.push(m);
    for (const [m, a] of calls(low, 'oklch')) if (a.length >= 3 && a[0] !== 'from' && isOrange(oklchToHex(chan(a[0]!, 1), parseFloat(a[1]!), parseFloat(a[2]!)))) hits.push(m);
    for (const [m, a] of calls(low, 'color')) if (a.length >= 4 && (a[0] === 'srgb' || a[0] === 'display-p3') && isOrange(toHex(chan(a[1]!, 1) * 255, chan(a[2]!, 1) * 255, chan(a[3]!, 1) * 255))) hits.push(m);
    const code = stripComments(low);
    const trimmed = code.trimStart();
    if (!trimmed.startsWith('//') && !trimmed.startsWith('*')) {
      const firstColon = code.indexOf(':');
      for (let at = code.indexOf('orange'); at >= 0; at = code.indexOf('orange', at + 1)) {
        let s = at, e = at + 6;
        while (s > 0 && isWord(code[s - 1]) && code[s - 1] !== '_') s--;
        while (isWord(code[e]) && code[e] !== '_') e++;
        const word = code.slice(s, e);
        let q = s;
        while (q > 0 && (isSpace(code[q - 1]) || code[q - 1] === '"' || code[q - 1] === "'" || code[q - 1] === '`')) q--;
        const lastCh = code[q - 1];
        const valueContext = (firstColon >= 0 && firstColon < s) || lastCh === '=' || lastCh === '(';
        const tw = /(?:^|-)orange-\d+/.test(word) || word.endsWith('-orange');
        if (tw || (NAMED_ORANGE.has(word) && valueContext)) hits.push(word);
      }
    }
    for (const hit of hits) if (!allowed(lines, i, 'orange')) out.push({ rule: 'orange', line: i + 1, text: hit });
  });
  return out;
}

/**
 * A spinner is only for an action already in flight on a button; a region that is loading shows a skeleton (`./loading`). A spinner with no open
 * button in the five lines up to it is reported. Source text only, so a product ratchets the count instead of starting at zero.
 */
export function spinnerIssues(src: string): Issue[] {
  const lines = src.split('\n');
  const out: Issue[] = [];
  lines.forEach((text, i) => {
    if (/^\s*(?:import\b|\/\/|\*|\/\*)/.test(text)) return;
    const hit = /\banimate-spin\b|<(?:Spinner|Loader2|Loader2Icon|LoaderCircle)\b/.exec(text);
    if (!hit) return;
    const before = lines.slice(Math.max(0, i - 5), i).join('\n') + '\n' + text.slice(0, hit.index);
    const opened = Math.max(before.lastIndexOf('<button'), before.lastIndexOf('<Button'));
    const closed = Math.max(before.lastIndexOf('</button>'), before.lastIndexOf('</Button>'));
    if (opened > closed) return;
    if (!allowed(lines, i, 'region-spinner')) out.push({ rule: 'region-spinner', line: i + 1, text: text.trim().slice(0, 120) });
  });
  return out;
}
