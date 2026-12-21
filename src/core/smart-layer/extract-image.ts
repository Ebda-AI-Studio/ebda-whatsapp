/**
 * The Smart Layer's extraction path: ONE schema-constrained read of ONE image on Workers AI (Ruling INSTAPAY-AUTO-1.14).
 *
 * Deliberately narrow, so a caller cannot turn it into a general model call: the JSON schema is required, the temperature is fixed at 0, and there is no
 * way to pass tools, a system text or a conversation. The answer is untrusted data: the caller validates it and plain code decides. Nothing is logged
 * here (a JSON error quotes its input), and every failure is thrown to the caller.
 */
import type { Env } from '../../env';

export type ImageQuestion = { model: string; prompt: string; schema: object; maxTokens: number; mime: string; bytes: ArrayBuffer };

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** What Workers AI answered, as the JSON value (`{response}`, a chat completion, or the object itself). Throws on anything that is not JSON. */
function unwrapAnswer(out: unknown): unknown {
  const pick = (v: unknown): unknown => {
    if (typeof v !== 'string') return v;
    const m = /\{[\s\S]*\}/.exec(v);
    if (!m) throw new Error('no json');
    return JSON.parse(m[0]);
  };
  const o = out as Record<string, unknown> | null;
  if (o && typeof o === 'object') {
    if ('response' in o) return pick(o.response);
    const choices = o.choices as Array<{ message?: { content?: unknown } }> | undefined;
    if (Array.isArray(choices) && choices[0]?.message) return pick(choices[0].message.content);
  }
  return pick(out);
}

/** Is the vision model reachable at all (the binding exists)? */
export const imageExtractionAvailable = (env: Pick<Env, 'AI'>): boolean => !!env.AI;

/** The model's answer as an unvalidated JSON value. Throws when there is no binding, the model fails or the answer is not JSON. */
export async function extractFromImage(env: Pick<Env, 'AI'>, q: ImageQuestion): Promise<unknown> {
  if (!env.AI) throw new Error('no AI binding');
  const out = await env.AI.run(q.model as never, {
    messages: [{ role: 'user', content: [{ type: 'text', text: q.prompt }, { type: 'image_url', image_url: { url: `data:${q.mime};base64,${toBase64(new Uint8Array(q.bytes))}` } }] }],
    guided_json: q.schema,
    max_tokens: q.maxTokens,
    temperature: 0,
  } as never);
  return unwrapAnswer(out);
}
