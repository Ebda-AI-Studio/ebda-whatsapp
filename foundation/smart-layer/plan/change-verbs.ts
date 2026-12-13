/**
 * Does a message ask for a CHANGE? One table, three languages. A noun that only matches a change tool ("the price of the second product")
 * is a question, not a request: it never starts a clean turn and never gets the strict sentence.
 *
 * The English and Franco lists run on the lower-cased text, the Arabic list on the folded text (alef forms folded, ى to ي, ة to ه).
 * A verb with a prefix or an object suffix still counts (اغير, هغيرها, بغير, غيرها).
 */
import { foldArabic } from '../../text';

export const CHANGE_VERBS = {
  en: ['rename', 'change', 'edit', 'update', 'set', 'delete', 'remove', 'add', 'create', 'apply', 'raise', 'lower', 'increase', 'decrease', 'reduce', 'hide', 'unhide', 'publish', 'unpublish', 'disable', 'enable', 'activate', 'deactivate', 'cancel', 'refund', 'archive', 'duplicate', 'turn on', 'turn off', 'mark', 'send', 'call it', 'name it', 'make', 'put', 'drop', 'reset', 'restore', 'revert', 'bring back', 'replace', 'move'],
  franco: ['5aly', '5ally', 'khaly', 'khally', 'e3mel', 'e3ml', 'el8y', 'nazzel', 'nazel', 'nazl', 'erfa3', 'irfa3', '7ot', '7ott', 'wa22af', 'rag3', 'rage3', 'aghayar', 'ghayar', 'ghayyar', 'gheyar', 'a8ayar', '8ayar', 'agayar', 'a3adel', '3adel', '3adl', 'emsa7', 'emsah', 'msa7', 'e7zef', 'a7zef', 'ah?zef', 'shil', 'sheel', 'ad?if', 'a3mel', 'a3ml', 'sammy', 'fa33al', 'fa3al', 'wa2af', 'elghy', 'elgha', 'ab3at', 'ba3at', 'zawed', 'a2allel', 'ekhfy', 'e5fy'],
  ar: ['غير', 'عدل', 'امسح', 'احذف', 'شيل', 'ضيف', 'اضف', 'اضيف', 'اعمل', 'انشي', 'سمي', 'خلي', 'فعل', 'الغي', 'زود', 'قلل', 'اخفي', 'انشر', 'ارسل', 'ابعت', 'اقفل', 'طبق', 'استبدل', 'انقل', 'بدل', 'ارفع', 'نزل', 'حط', 'وقف', 'رجع', 'ارجع'],
} as const;

const lead = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, (m) => (m === '?' ? '?' : `\\${m}`));
const EN = new RegExp(`(?<![a-z])(?:${CHANGE_VERBS.en.map((v) => lead(v).replace(/ /g, '\\s+')).join('|')})(?:e?s|e?d|ing)?(?![a-z])`);
const FRANCO = new RegExp(`(?<![a-z0-9])(?:${CHANGE_VERBS.franco.map(lead).join('|')})[a-z0-9]{0,3}(?![a-z0-9])`);
const AR = new RegExp(`(?<![ء-ي])(?:[اهبوسل]|هت|بت|ست|ال)?(?:${CHANGE_VERBS.ar.join('|')})[ء-ي]{0,3}(?![ء-ي])`);

// A how-to question ("how do I make a coupon", "ezay a3mel 5asm", "ازاي اعمل كوبون") asks for help, not for a change.
const HOW_EN = /(?<![a-z])how\s+(?:do|does|did|to|can|could|would|should|i|we)(?![a-z])/;
const HOW_FRANCO = /(?<![a-z0-9])(?:e?zz?ay|izay|ezai|keif|kayf)(?![a-z0-9])/;
const HOW_AR = /(?<![ء-ي])(?:ازاي|كيف)(?![ء-ي])/;

export function asksForChange(message: string): boolean {
  const plain = message.replace(/[\u064B-\u065F\u0670\u0640]/g, ''); // vowel marks and shadda never break a match
  const lower = plain.toLowerCase();
  const folded = foldArabic(plain);
  if (HOW_EN.test(lower) || HOW_FRANCO.test(lower) || HOW_AR.test(folded)) return false;
  return EN.test(lower) || FRANCO.test(lower) || AR.test(folded);
}
