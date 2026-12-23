// NAMES-AR-WHOLE-1223: inside Arabic text the company and product names are Arabic («ابدأ ستوديو للذكاء الاصطناعي», «ابدأ ستور», «ابدأ شات»).
// Allowed in English: web addresses, code and code blocks, the English half of a two-language value, comments, and other companies' products.
const ARABIC = /[\u0621-\u064A]/;
const ENGLISH_NAME = /\bEbda\b|\bAI Studio\b|(?<!\bApp |\bPlay )\b(?:Chat|Store)\b/;
// Code spans are stripped in guides only: in source files a backtick string is shown text.
const CODE_SPAN = /`[^`]*`/g;
const ALLOWED: RegExp[] = [
  /\]\([^)]*\)/g, // link target
  /https?:\/\/\S+/g, // web address
  /\b(?:en|[a-z]+En)\s*:\s*(['"])(?:(?!\1).)*\1/g, // English field
  /\b(?:x-ebda|ebda)[-_.][\w.-]+/gi, // header, host and file names
];

/** Line numbers (from 1) that carry an English name in Arabic text. `prose`: every line is Arabic text (an Arabic guide). */
export function englishNames(text: string, prose: boolean): number[] {
  const found: number[] = [];
  let fence = false;
  text.split('\n').forEach((line, i) => {
    if (line.trimStart().startsWith('```')) fence = !fence;
    if (fence || /^\s*(\/\/|\/\*|\*\s|<!--)/.test(line) && !prose) return;
    if (!prose && !ARABIC.test(line)) return;
    let shown = ALLOWED.reduce((s, re) => s.replace(re, ' '), (prose ? line.replace(CODE_SPAN, ' ') : line).replace(/\s\/\/ .*$/, ''));
    // `name` is the English half where the same object also has `nameAr`.
    if (/\bnameAr\s*:/.test(line)) shown = shown.replace(/\bname\s*:\s*'[^']*'/g, ' ');
    if (ENGLISH_NAME.test(shown)) found.push(i + 1);
  });
  return found;
}

/** The company name is always written in full (NAME-AR-FINAL-1223). The registered name and «للتسعير» are other names. */
export const SHORT_COMPANY_NAME =
  /ابدأ\s+(?:AI\s+Studio|(?:ستوديو|استوديو)(?!\s+(?:للذكاء الاصطناعي|لتكنولوجيا المعلومات|للتسعير)))|ابدأ\s+استوديو\s+للذكاء/g;
