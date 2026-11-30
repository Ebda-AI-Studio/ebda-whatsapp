/**
 * Reserved store slugs — the SINGLE source of truth for every Ebda product.
 *
 * A store lives at `<slug>.ebda.app`, so a slug that equals one of our own service labels (`app`, `api`, `orders`, …) would collide with a real
 * host or let a merchant impersonate the platform. Adding a label here is a one-line change that takes effect everywhere. The brand-impersonation
 * list (`protected-slugs`) stays in the Store.
 */
export const RESERVED_SLUGS = [
  'app',
  'api',
  'docs',
  'help',
  'status',
  'whatsapp',
  'www',
  'admin',
  'orders',
  'mail',
  'cdn',
  'assets',
  'static',
  'store',
  'dashboard',
  'billing',
  'support',
  'blog',
  // Ebda product family (PRODUCT-NAME-1): `store` also hosts cache revalidation.
  'crm',
  'erp',
  'hub',
  'id',
  'accounts',
  // The R2 public bucket's custom domain (media.ebda.app): a platform host, never a store.
  'media',
  // Ebda Chat (https://wa.ebda.app), a product host and an allow-listed identity origin.
  'wa',
] as const;

export type ReservedSlug = (typeof RESERVED_SLUGS)[number];

const RESERVED_SET: ReadonlySet<string> = new Set(RESERVED_SLUGS);

/** True when `slug` (case-insensitive, trimmed) is reserved and can never be a store. */
export function isReservedSlug(slug: string | null | undefined): boolean {
  if (typeof slug !== 'string') return false;
  return RESERVED_SET.has(slug.trim().toLowerCase());
}

/**
 * The demo showroom family (Ruling B2-17): `storedemo` and `storedemo-*`. Refused on signup / create / slug change but deliberately NOT in
 * RESERVED_SLUGS: a reserved label is a PLATFORM host, and `storedemo.ebda.app` must keep resolving as a store. `storedemonstration` is an ordinary slug.
 */
export function isDemoShowroomSlug(slug: string | null | undefined): boolean {
  if (typeof slug !== 'string') return false;
  const s = slug.trim().toLowerCase();
  return s === 'storedemo' || s.startsWith('storedemo-');
}

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 40;

export type SlugFormatError = 'SLUG_TOO_SHORT' | 'SLUG_TOO_LONG' | 'SLUG_INVALID_CHARS' | 'SLUG_INVALID_HYPHEN';

const SLUG_CHARS = /^[a-z0-9-]+$/;

/**
 * Format-only check (no reserved-list lookup): lowercase a-z0-9 and hyphen, 3-40 chars, no leading/trailing/double hyphen. Input is NOT
 * normalised: `Amelia` is invalid, not silently lowercased, so what is validated is exactly what gets stored and routed. Returns the first failing
 * code in a fixed order (chars, short, long, hyphen), or null when the slug is well-formed.
 */
export function slugFormatError(slug: string): SlugFormatError | null {
  if (!SLUG_CHARS.test(slug)) return 'SLUG_INVALID_CHARS';
  if (slug.length < SLUG_MIN_LENGTH) return 'SLUG_TOO_SHORT';
  if (slug.length > SLUG_MAX_LENGTH) return 'SLUG_TOO_LONG';
  if (slug.startsWith('-') || slug.endsWith('-') || slug.includes('--')) return 'SLUG_INVALID_HYPHEN';
  return null;
}

export interface SlugifyOptions {
  /** DNS/URL-safe: [a-z0-9-] only (store addresses, blog). Default keeps Arabic letters. */
  ascii?: boolean;
  /** Cut to this many characters; never ends on a hyphen after the cut. */
  max?: number;
  /** Live typing: keep one trailing hyphen so "a-" can become "a-b". Clean on submit. */
  keepTrailingHyphen?: boolean;
}

/**
 * THE slugifier (standard: docs/standard/slugs.md). Lower-case, drop characters outside the charset, fold whitespace/underscore/hyphen runs
 * into ONE hyphen, no leading hyphen. Can return '' (Arabic-only text with `ascii`): persisting callers use `slugifyWithFallback`.
 */
export function slugify(text: string, opts: SlugifyOptions = {}): string {
  const keep = opts.ascii ? /[a-z0-9]/ : /[a-z0-9؀-ۿ]/;
  // one linear pass: characters outside the charset vanish, separator runs fold into ONE hyphen, no leading hyphen (CodeQL js/polynomial-redos)
  let cut = '';
  let pending = false;
  for (const c of (text ?? '').toLowerCase().trim()) {
    if (keep.test(c)) {
      if (pending && cut) cut += '-';
      pending = false;
      cut += c;
    } else if (c === '-' || /\s/.test(c)) pending = true;
  }
  if (pending && cut) cut += '-';
  const sized = opts.max ? cut.slice(0, opts.max) : cut;
  if (opts.keepTrailingHyphen) return sized;
  let end = sized.length;
  while (end > 0 && sized[end - 1] === '-') end--;
  return sized.slice(0, end);
}

/** `slugify` that never returns '' (an empty slug makes an unreachable URL and '-1', '-2' duplicates). */
export function slugifyWithFallback(text: string, prefix = 'item', opts: SlugifyOptions = {}): string {
  return slugify(text, opts) || `${prefix}-${Date.now().toString(36)}`;
}

/** Arabic letter -> Latin (UIUX F7). Egyptian reading: ج g, ق q. ء ئ ؤ are dropped; every alef form is `a`. Digits and punctuation are not mapped (slugify drops them). */
const AR_LATIN: Readonly<Record<string, string>> = {
  ا: 'a', أ: 'a', إ: 'a', آ: 'a', ٱ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'g', ح: 'h', خ: 'kh', د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd',
  ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y', ة: 'a', ى: 'a', ء: '', ئ: '', ؤ: '',
};

/** Arabic text to Latin letters: diacritics and tatweel removed, «ال» + letter keeps `al` (the map already yields it), anything else passes through. */
export function transliterateArabic(text: string): string {
  const clean = (text ?? '').replace(/[ً-ٰٟـ]/g, '');
  let out = '';
  for (const ch of clean) out += AR_LATIN[ch] ?? ch;
  return out;
}

/**
 * Up to 3 store-address suggestions for a store name: base, base-eg, base-store (UIUX F7). `[]` when the base is shorter than 3 characters
 * (the field stays empty with its hint). Format only: reserved and taken checks stay with the product.
 */
export function suggestStoreSlugs(name: string): string[] {
  const base = slugify(transliterateArabic(name), { ascii: true, max: SLUG_MAX_LENGTH });
  if (base.length < SLUG_MIN_LENGTH) return [];
  const withSuffix = (s: string) => slugify(`${base.slice(0, SLUG_MAX_LENGTH - s.length - 1)}-${s}`, { ascii: true });
  return [base, withSuffix('eg'), withSuffix('store')];
}
