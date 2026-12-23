import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

// The guides state the payment ways that exist today: no card provider is configured (Ruling WA-INSTAPAY-LAUNCH-1), so no guide
// may send an owner to pay by card. When card payment opens, restore the card steps and rewrite this test.
const dir = (lang: 'ar' | 'en') => new URL(`../docs/help/${lang}/`, import.meta.url);
const guides = (lang: 'ar' | 'en') => readdirSync(dir(lang)).filter((f) => f.endsWith('.md'));
const read = (lang: 'ar' | 'en', f: string) => readFileSync(new URL(f, dir(lang)), 'utf8');

const NO_CARD = { en: 'Card payment is not available yet.', ar: 'الدفع بالكارت لسه مش متاح.' };
const CARD = {
  en: /by card|with (a|your) card|card payments?|(bank|credit|debit) card|to your card|card page|card provider|Kashier page|Kashier confirms|card is charged|card fee \*\*added|any card refund/i,
  ar: /بالكارت|كارت بنكي|على الكارت|من الكارت|مزوّد الكارت|صفحة الدفع بالكارت|صفحة Kashier|Kashier يأكد|رسوم الكارت \*\*مضافة/,
};
// True mentions, allowed by name: "not available yet", Meta charging the merchant's own card, and the product card in the chat.
const TRUE_MENTIONS = {
  en: [NO_CARD.en, 'needs card payment.', 'While card payment is not switched on'],
  ar: [
    NO_CARD.ar,
    'محتاج الدفع بالكارت.',
    'لحد ما الدفع بالكارت يتفعّل',
    'كارت بنكي أو محفظة صالحة للدفع بالعملة اللي Meta',
    'خلّي ميتا تخصم من الكارت',
    'بتخصم من الكارت اللي على حسابك في Meta',
    'والسعر على الكارت',
  ],
};

it.each(['en', 'ar'] as const)('no %s guide offers card payment', (lang) => {
  const hits = guides(lang).flatMap((f) => {
    const rest = TRUE_MENTIONS[lang].reduce((s, t) => s.replaceAll(t, ''), read(lang, f));
    return rest.split('\n').filter((line) => CARD[lang].test(line)).map((line) => `${f}: ${line}`);
  });
  expect(hits).toEqual([]);
});

it.each(['en', 'ar'] as const)('every allowed %s card mention is still in a guide', (lang) => {
  const all = guides(lang).map((f) => read(lang, f)).join('\n');
  for (const t of TRUE_MENTIONS[lang]) expect(all, t).toContain(t);
});

// CHAT-WALLET-REFUND-1223: until card payment works, the guide promises refunds by bank transfer or InstaPay only.
const REFUND = {
  en: '- Refunds go by bank transfer or InstaPay after an identity check.',
  ar: '- الاسترداد بتحويل بنكي أو InstaPay بعد التحقق من الهوية.',
};

it.each(['en', 'ar'] as const)('the %s wallet guide promises refunds by bank transfer or InstaPay only', (lang) => {
  const s = read(lang, '09-wallet-top-ups-and-refunds.md');
  expect(s.split('\n')).toContain(REFUND[lang]);
  expect(s).not.toMatch(/through Kashier|original payment method|عن طريق Kashier|وسيلة الدفع الأصلية/i);
});

it.each(['en', 'ar'] as const)('the %s wallet guide says card payment is not available yet', (lang) => {
  expect(read(lang, '09-wallet-top-ups-and-refunds.md')).toContain(NO_CARD[lang]);
});

// The assistant answers from the capability entries too (their titles, steps and notes), not only from the guides.
it('no capability entry offers a card payment to the assistant', () => {
  const offers = /kashier|كاشير|by card|card page|بالكارت|بالبطاقة/i;
  const saysClosed = /not available yet|مش متاح/i;
  for (const f of readdirSync('capabilities').filter((n) => n.endsWith('.capability.json'))) {
    const c = JSON.parse(readFileSync(`capabilities/${f}`, 'utf8'));
    for (const text of [c.titleAr, c.titleEn, c.assistantNote, ...c.steps, ...c.edgeCases, ...c.gaps]) {
      if (typeof text === 'string' && !saysClosed.test(text)) expect(text, f).not.toMatch(offers);
    }
  }
});
