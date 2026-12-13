/**
 * Input rail 2: PII masking before any model sees buyer or merchant text (plan 4 Task A3). Moved from Ebda Chat
 * (`src/core/ai/mask.ts` + `maskPhones` in `src/core/observability.ts`) with identical behaviour; Chat re-exports this.
 * Phones, card-like numbers and e-mail addresses become placeholders; the stored message is untouched, only the copy sent to a model.
 */
const DIGIT = '[0-9\\u0660-\\u0669\\u06f0-\\u06f9]';
// A run of 8+ digits (ASCII, Arabic-Indic or Persian), optionally with +, spaces, dashes, dots or parentheses between them.
// Separators include Unicode format characters (\p{Cf}: bidi marks, zero-width joiners) so they cannot split a number past the mask.
const PHONE_LIKE = new RegExp(`\\+?${DIGIT}(?:[\\s\\-().\\p{Cf}]*${DIGIT}){7,}`, 'gu');
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
// 13 to 19 digits with at most one space or dash between digits (a card number, written plain or in groups of four).
const CARD = new RegExp(`(?<!${DIGIT})${DIGIT}(?:[ -]?${DIGIT}){12,18}(?!${DIGIT})`, 'gu');

// A complete UUID (8-4-4-4-12 hex, with the version digit 1-8 and the variant digit 8-b a real id carries) is a record id, never a phone or a card: it is set aside before masking and put back after.
// It counts as complete only when nothing hex-like, no '@', '_', '%', '+' or '-' touches it on either side: a longer or glued run
// (a phone stuck to it, an extra group, an e-mail local part) is not an id and is masked as before, so nothing new becomes visible.
const HEX = '0-9a-fA-F\\u0660-\\u0669\\u06f0-\\u06f9';
const UUID = new RegExp(`(?<![${HEX}@_%+-])[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}(?![${HEX}@_%+-])(?!\\.[\\p{L}\\p{N}])`, 'gu');
/** Where complete UUIDs sit in `text` (start, end). Other rails use it to leave a record id alone. */
export const uuidSpans = (text: string): Array<[number, number]> => [...text.matchAll(UUID)].map((m) => [m.index!, m.index! + m[0].length]);
const HOLD = '\uE000';

function keepUuids(text: string, mask: (s: string) => string): string {
  const ids: string[] = [];
  const held = text.replaceAll(HOLD, '\uFFFD').replace(UUID, (m) => { ids.push(m); return HOLD; });
  if (!ids.length) return mask(held);
  let i = 0;
  return mask(held).replaceAll(HOLD, () => ids[i++] ?? '');
}

export const maskPhones = (s: string): string => keepUuids(s, (t) => t.replace(PHONE_LIKE, '[phone]'));

export function maskForModel(text: string): string {
  return keepUuids(text, (t) => t.replace(EMAIL, '[email]').replace(CARD, '[card]').replace(PHONE_LIKE, '[phone]'));
}
