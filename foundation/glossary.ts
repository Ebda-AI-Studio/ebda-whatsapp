/**
 * Copy glossary guard G8 (UIUX F4, design/copy-glossary.md): the "Never" variants of the auth + onboarding vocabulary.
 * A product's test calls `glossaryIssues(file, messages)` over each `messages/*.json`; strings outside `GLOSSARY_SCOPES` are not read.
 * Matching ignores Arabic diacritics, allows the clitic prefixes و/ب/ل/ال and needs Arabic word edges, so «الدخول» is whole-value only and never hits «تسجيل الدخول».
 */
export const GLOSSARY_SCOPES = ['login', 'signup', 'forgot', 'reset', 'onboarding.signup', 'onboarding.sent'] as const;

/** `exact`: the whole string (trimmed, no diacritics) must equal it. Otherwise: appears as whole Arabic words. */
export const GLOSSARY_BANNED: ReadonlyArray<{ phrase: string; exact?: true }> = [
  { phrase: 'كلمة المرور' },
  { phrase: 'الباسورد' },
  { phrase: 'البريد الإلكتروني' },
  { phrase: 'عنوان البريد الإلكتروني' },
  { phrase: 'رقم الهاتف' },
  { phrase: 'الجوال' },
  { phrase: 'سجّل الدخول' },
  { phrase: 'الدخول', exact: true },
  { phrase: 'أنشئ متجرك' },
  { phrase: 'إنشاء حسابي' },
  { phrase: 'العودة لتسجيل الدخول' },
  { phrase: 'رجوع لتسجيل الدخول' },
  { phrase: 'لديك حساب بالفعل؟' },
  { phrase: 'رابط الاسترجاع' },
  { phrase: 'رابط' },
  { phrase: 'جارٍ' },
  { phrase: 'أدخل' },
  { phrase: 'يرجى' },
  { phrase: 'كلمتا السر غير متطابقتين' },
  { phrase: 'تذكّر بريدي الإلكتروني' },
  { phrase: 'أدخل كلمة المرور' },
  { phrase: 'أنشئ كلمة مرور' },
];

const MARKS = /[ً-ٰٟـ]/g;
const norm = (s: string) => s.replace(MARKS, '').replace(/\s+/g, ' ').trim();
const AR = '\\u0600-\\u06FF';
/** Optional clitic prefixes: و / ب / ل (up to two) then ال, so «الرابط» and «بكلمة المرور» match while «الرابطة» (a longer word) does not. */
const CLITIC = '(?:[\\u0648\\u0628\\u0644]{0,2})(?:\\u0627\\u0644)?';
const ESC = /[.*+?^${}()|[\]\\]/g;

const MATCHERS = GLOSSARY_BANNED.map((b) => {
  const p = norm(b.phrase);
  return { phrase: b.phrase, test: b.exact ? (s: string) => s === p : (s: string) => new RegExp(`(?<![${AR}])${CLITIC}${p.replace(ESC, '\\$&')}(?![${AR}])`).test(s) };
});

function walk(node: unknown, path: string[], out: Array<[string, string]>): void {
  if (typeof node === 'string') out.push([path.join('.'), node]);
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, [...path, k], out);
}

/** G8: `file:key.path: "phrase"` for every banned variant found in the scoped namespaces of a parsed messages object (`scopes: []` reads the whole file, e.g. for accounts copy). */
export function glossaryIssues(file: string, messages: unknown, scopes: readonly string[] = GLOSSARY_SCOPES): string[] {
  const strings: Array<[string, string]> = [];
  walk(messages, [], strings);
  const out: string[] = [];
  for (const [path, value] of strings) {
    if (scopes.length && !scopes.some((s) => path === s || path.startsWith(`${s}.`))) continue;
    const v = norm(value);
    for (const m of MATCHERS) if (m.test(v)) out.push(`${file}:${path}: "${m.phrase}"`);
  }
  return out;
}
