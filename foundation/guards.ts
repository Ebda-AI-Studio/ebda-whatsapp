/**
 * Design-token guard rules, shared by every Ebda product (docs: design/DESIGN.md "Guard rules").
 * A product's own test walks its UI source, calls `countRule` per file and keeps a shrinking per-file baseline
 * (see ebda-store tests/unit/admin-design-tokens.test.ts). Pure functions, no file access.
 *
 *   G1  raw Tailwind palette colour (text-red-500, bg-emerald-50/10): use the semantic roles and their `-ink` text pair
 *   G2  one-off type size `text-[13px]`: use the type scale
 *   G3  hex colour literal: colours come from the CSS variables
 *   G4  the bare `rounded` class (4px): control, surface or pill radius only
 *   G5  letter-spacing (`tracking-*` other than tracking-normal): it breaks Arabic letter joining
 *   G6  a `data-ui="nav"` item that does not take its classes from the product's nav-class function (`navIssues`)
 *   G7  a text-glyph icon (↑ ↓ ◉ ◌ ⧉ ✕ ⋮ ▼ ◀ ▶ ↶ ↷) in JSX text: icons are lucide components (`iconGlyphIssues`, UIUX F1)
 *   G9  a raw page-container cap `max-w-2xl..7xl`, `max-w-screen-*`, `max-w-[Npx|Nrem]` (FLUID-SIZING-1): pages use `ebda-page-full` / `ebda-page-reading`
 *   G10 a fixed pixel width `w-[Npx]` / `min-w-[Npx]` / `max-w-[Npx]` of 3+ digits: size with fluid tokens, container queries or the page tokens
 */
const PALETTE = 'gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';

export const GUARD_RULES = {
  G1: new RegExp(
    `(?<![\\w-])(?:[a-z-]+:)*(?:text|bg|border|ring|from|to|via|fill|stroke|divide|outline|decoration|accent|caret|placeholder)-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?(?![\\w-])`,
    'g',
  ),
  G2: /(?<![\w-])(?:[a-z-]+:)*text-\[\d+(?:\.\d+)?(?:px|rem)\](?![\w-])/g,
  G3: /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b/g,
  G4: /(?<=[\s'"`:])(?:[a-z-]+:)*rounded(?=[\s'"`])/g,
  G5: /(?<![\w-])(?:[a-z-]+:)*tracking-(?:tighter|tight|wide|wider|widest)(?![\w-])/g,
  G9: /(?<![\w-])(?:[a-z-]+:)*max-w-(?:[2-7]xl|screen-(?:sm|md|lg|xl|2xl)|\[\d+(?:\.\d+)?(?:px|rem)\])(?![\w-])/g,
  G10: /(?<![\w-])(?:[a-z-]+:)*(?:min-)?w-\[\d{3,}px\](?![\w-])/g,
} as const;

export type GuardRule = keyof typeof GUARD_RULES;

/** The source with line and block comments blanked (so prose never trips a rule). Linear scans, no backtracking regex (CodeQL js/polynomial-redos). */
export function stripComments(src: string): string {
  const blank = (t: string) => t.replace(/[^\n]/g, ' ');
  // pass 1: block comments (an unclosed `/*` stays as written)
  let pass1 = '';
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('/*', i);
    const close = open < 0 ? -1 : src.indexOf('*/', open + 2);
    if (close < 0) { pass1 += src.slice(i); break; }
    pass1 += src.slice(i, open) + blank(src.slice(open, close + 2));
    i = close + 2;
  }
  // pass 2: line comments, unless the `//` follows : ' " ` (a URL or a string)
  let out = '';
  i = 0;
  while (i < pass1.length) {
    const at = pass1.indexOf('//', i);
    if (at < 0) { out += pass1.slice(i); break; }
    const prev = at === 0 ? '' : pass1[at - 1]!;
    if (at > 0 && ':\'"`'.includes(prev)) { out += pass1.slice(i, at + 1); i = at + 1; continue; }
    let eol = pass1.indexOf('\n', at);
    if (eol < 0) eol = pass1.length;
    out += pass1.slice(i, at) + ' '.repeat(eol - at);
    i = eol;
  }
  return out;
}

export function countRule(rule: GuardRule, src: string): number {
  return (stripComments(src).match(GUARD_RULES[rule]) ?? []).length;
}

/** The JSX opening tag starting at `i` (brace-balanced, so `=>` inside handlers does not end it). */
export function openingTag(src: string, i: number): string {
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0 && src[j - 1] !== '=') return src.slice(i, j + 1);
  }
  return src.slice(i);
}

/** Everything the className attribute can resolve to (static string or the whole expression). */
export function classAttr(tag: string): string {
  const s = tag.match(/\bclassName="([^"]*)"/);
  if (s) return s[1] ?? '';
  const at = tag.search(/\bclassName=\{/);
  if (at < 0) return '';
  let depth = 0;
  const start = tag.indexOf('{', at);
  for (let j = start; j < tag.length; j++) {
    if (tag[j] === '{') depth++;
    else if (tag[j] === '}' && --depth === 0) return tag.slice(start + 1, j);
  }
  return tag.slice(start + 1);
}

/** G6: `file:line` of every `data-ui="nav"` tag whose className does not call one of `navFns`. */
export function navIssues(file: string, src: string, navFns: readonly string[]): string[] {
  const out: string[] = [];
  const call = new RegExp(`\\b(?:${navFns.join('|')})\\(`);
  const re = /<[A-Za-z.]+(?=[\s>])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const tag = openingTag(src, m.index);
    if (!/\bdata-ui=["']nav["']/.test(tag)) continue;
    if (!call.test(classAttr(tag))) out.push(`${file}:${src.slice(0, m.index).split('\n').length}`);
  }
  return out;
}

/** G7: the characters that must be a lucide icon, never JSX text (UIUX F1). */
export const ICON_GLYPHS = '\u2191\u2193\u25C9\u25CC\u29C9\u2715\u22EE\u25BC\u25C0\u25B6\u21B6\u21B7';

/** G7: `file:line` of every JSX text run (text, mixed text + `{label}`, or a string literal inside `{...}`) holding one of `ICON_GLYPHS`. Comments and attribute strings are ignored. */
export function iconGlyphIssues(file: string, src: string): string[] {
  const code = stripComments(src);
  const out: string[] = [];
  const has = new RegExp(`[${ICON_GLYPHS}]`);
  const run = />([^<>]*)(?=<)/g;
  let m: RegExpExecArray | null;
  while ((m = run.exec(code))) {
    const at = (m[1] ?? '').search(has);
    if (at >= 0) out.push(`${file}:${code.slice(0, m.index + 1 + at).split('\n').length}`);
  }
  return out;
}

/** The files whose current count is above their baseline, or absent from it: a baseline may only shrink, never grow or gain a file. */
export function baselineViolations(current: Readonly<Record<string, number>>, baseline: Readonly<Record<string, number>>): string[] {
  return Object.entries(current).filter(([f, n]) => n > (baseline[f] ?? 0)).map(([f, n]) => `${f}: ${n} > ${baseline[f] ?? 0}`);
}
