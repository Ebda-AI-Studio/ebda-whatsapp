import { expect, it } from 'vitest';
import { explainTools, type ExplainData } from '../../src/core/smart-layer/tools/explain.tools';

// CARD-OFF-WORDS-1223: the assistant offers the card only while card payment is on
const data: ExplainData = {
  'wallet.instapay-auto-confirm': { titleAr: 'ت', titleEn: 't', steps: ['upload a correct receipt'], edgeCases: [], helpArticle: null },
};
const steps = async (cardOn: boolean) => {
  const [tool] = explainTools(data, ['wallet.instapay-auto-confirm'], cardOn);
  const out = (await (tool as unknown as { read: (c: { locale: string }) => Promise<{ howItWorks: string[] }> }).read({ locale: 'en' })).howItWorks;
  return out.join(' | ');
};

it('names the card only when card payment is on', async () => {
  expect(await steps(false)).not.toMatch(/card/i);
  expect(await steps(true)).toMatch(/pay by card/i);
});
