import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INSTAPAY_EXTRACT_JSON_SCHEMA, INSTAPAY_EXTRACT_PROMPT } from '../foundation/instapay-extract';
import { checkModelBypass } from '../foundation/smart-layer-bypass';
import { readProofForAutoConfirm } from '../src/core/billing/instapay-reader';
import type { Env } from '../src/env';

// INSTAPAY-AUTO-1.14: the proof reader's temporary Smart Layer exemption (1.11) is gone. No single file is exempt any more, so there is no expiry date to watch.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const cfg = JSON.parse(read('capabilities/guard.config.json')) as { smartLayerPaths: string[]; smartLayerExemptions?: unknown };
/** The Smart Layer itself (engine + adapter), the only place where a model call belongs. */
const SMART_LAYER_DIRS = ['foundation/smart-layer/', 'src/core/smart-layer/'];
const READER = 'src/core/billing/instapay-reader.ts';

describe('no file is exempt from the Smart Layer guard', () => {
  it('smartLayerPaths is exactly the two Smart Layer directories and no exemption record exists', () => {
    expect([...cfg.smartLayerPaths].sort()).toEqual([...SMART_LAYER_DIRS].sort());
    expect(cfg.smartLayerExemptions).toBeUndefined();
  });
  it('the payment proof reader holds no direct model call', () => {
    expect(checkModelBypass([{ path: READER, src: read(READER) }], { smartLayerPaths: SMART_LAYER_DIRS }).map((v) => v.message)).toEqual([]);
  });
  it('a model call put back into the reader is caught (positive control)', () => {
    const src = `${read(READER)}\nexport const back = (env: Env) => env.AI.run('m', {});\n`;
    expect(checkModelBypass([{ path: READER, src }], cfg)).not.toEqual([]);
  });
});

// The exact question the model is asked. Nothing here may loosen: a warmer temperature, a missing schema or a tool would change what a payment is matched on.
describe('the payment proof read is one fixed, schema-constrained question', () => {
  /** Synthetic answer and bytes, not a receipt. */
  const ANSWER = { amount: '200.00', recipientHandle: 'payee@example', date: '2026-01-02', time: '10:00', reference: '000000000001', looksEdited: false, confidence: 0.9 };
  const bytes = new Uint8Array([1, 2, 3]).buffer as ArrayBuffer;
  const fake = (out: unknown, extra: Record<string, unknown> = {}) => {
    const calls: unknown[][] = [];
    const env = { ...extra, AI: { run: async (...args: unknown[]) => { calls.push(args); if (out instanceof Error) throw out; return out; } } } as unknown as Env;
    return { env, calls };
  };

  it('sends the default model exactly the foundation prompt, the image and the foundation schema at temperature 0, and nothing else', async () => {
    const { env, calls } = fake({ response: JSON.stringify(ANSWER) });
    const parsed = await readProofForAutoConfirm(env, bytes, 'image/png');
    expect(parsed?.extract).toMatchObject({ amountMinor: 20_000, recipientHandle: 'payee@example', reference: '000000000001' });
    expect(calls).toEqual([['@cf/mistralai/mistral-small-3.1-24b-instruct', {
      messages: [{ role: 'user', content: [{ type: 'text', text: INSTAPAY_EXTRACT_PROMPT }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } }] }],
      guided_json: INSTAPAY_EXTRACT_JSON_SCHEMA,
      max_tokens: 300,
      temperature: 0,
    }]]);
  });
  it('the deployment override picks the model', async () => {
    const { env, calls } = fake({ response: JSON.stringify(ANSWER) }, { INSTAPAY_RECEIPT_AI_MODEL: ' @cf/other/model ' });
    await readProofForAutoConfirm(env, bytes, 'image/webp');
    expect(calls[0]?.[0]).toBe('@cf/other/model');
  });
  it('a PDF, an empty file or a missing binding never reaches the model and waits for a person', async () => {
    const { env, calls } = fake({ response: JSON.stringify(ANSWER) });
    expect(await readProofForAutoConfirm(env, bytes, 'application/pdf')).toBeNull();
    expect(await readProofForAutoConfirm(env, new ArrayBuffer(0), 'image/png')).toBeNull();
    expect(calls).toEqual([]);
    expect(await readProofForAutoConfirm({} as Env, bytes, 'image/png')).toBeNull();
  });
  it('a model failure or an answer that is not JSON is null (a person decides)', async () => {
    expect(await readProofForAutoConfirm(fake(new Error('model down')).env, bytes, 'image/png')).toBeNull();
    expect(await readProofForAutoConfirm(fake({ response: 'no object here' }).env, bytes, 'image/png')).toBeNull();
  });
});
