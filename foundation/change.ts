/**
 * Small-base rule for change figures (UIUX F6, design/DESIGN.md "Change figures").
 * A percentage is shown only when the previous period's base is >= 10 and the change is <= 999%; otherwise the two real numbers in words.
 * A rate is shown only when its denominator is >= 30; otherwise the raw counts. Signs follow SIGN-1: U+2212 minus, bidi-isolated, zero is plain.
 */
export const CHANGE_MIN_BASE = 10;
export const CHANGE_MAX_PERCENT = 999;
export const RATE_MIN_DENOMINATOR = 30;

type Lang = 'ar' | 'en';
const lang = (locale: string): Lang => (locale.toLowerCase().startsWith('ar') ? 'ar' : 'en');
const isolate = (s: string) => `⁦${s}⁩`;

/** "+50%" / "−20%" / "0%" for a previous base >= 10 and |change| <= 999%, else "from 1 to 3" / «من 1 لـ 3». */
export function formatChange(prev: number, curr: number, locale: string): string {
  const l = lang(locale);
  if (Number.isFinite(prev) && Number.isFinite(curr) && prev >= CHANGE_MIN_BASE) {
    const pct = Math.round(((curr - prev) / prev) * 100);
    if (Math.abs(pct) <= CHANGE_MAX_PERCENT) return pct === 0 ? '0%' : isolate(`${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`);
  }
  return l === 'ar' ? `من ${isolate(String(prev))} لـ ${isolate(String(curr))}` : `from ${prev} to ${curr}`;
}

/** "25%" when the denominator is >= 30, else the raw counts: "3 of 20" / «3 من 20». */
export function formatRate(numerator: number, denominator: number, locale: string): string {
  if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator >= RATE_MIN_DENOMINATOR) {
    return `${Math.round((numerator / denominator) * 100)}%`;
  }
  return lang(locale) === 'ar' ? `${isolate(String(numerator))} من ${isolate(String(denominator))}` : `${numerator} of ${denominator}`;
}
