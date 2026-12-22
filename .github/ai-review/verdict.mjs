// The verdict contract, shared by the CI retry loop and review.mjs: one parser, so what the loop accepts is what the gate reads.
// `claude -p --output-format json --json-schema` puts the validated verdict in `structured_output`; `result` is the fallback text.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function extractJson(s) {
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : s;
  return candidate.slice(candidate.indexOf('{'), candidate.lastIndexOf('}') + 1);
}

// Returns { ok: true, verdict, text } or { ok: false, reason, text }. Never throws.
export function parseVerdict(envelope) {
  if (envelope && typeof envelope === 'object' && envelope.is_error === true)
    return { ok: false, reason: 'Claude CLI reported is_error', text: '' };
  const so = envelope && typeof envelope === 'object' ? envelope.structured_output : undefined;
  const text = typeof envelope === 'string' ? envelope : envelope?.result;
  let verdict = so && typeof so === 'object' ? so : undefined;
  if (!verdict) {
    if (!text) return { ok: false, reason: 'Empty model result', text: '' };
    try {
      verdict = JSON.parse(extractJson(text));
    } catch {
      return { ok: false, reason: 'Model did not return valid JSON', text };
    }
  }
  // the full shape, from either source: a bare {"findings":[]} is not a clean pass
  if (
    !verdict ||
    typeof verdict.summary !== 'string' ||
    !verdict.summary.trim() ||
    !Array.isArray(verdict.findings)
  )
    return { ok: false, reason: 'Model JSON is not a full verdict (summary + findings)', text: text ?? '' };
  return { ok: true, verdict, text: text ?? '' };
}

export function readVerdict(file) {
  try {
    return parseVerdict(JSON.parse(readFileSync(file, 'utf8')));
  } catch (e) {
    return { ok: false, reason: `Could not read Claude CLI output: ${e.message}`, text: '' };
  }
}

// CLI for the workflow's retry loop: exit 0 when the output is a usable verdict, 1 otherwise (reason on stderr, no model text).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = readVerdict(process.argv[2]);
  if (!r.ok) console.error(`::warning::${r.reason}`);
  process.exit(r.ok ? 0 : 1);
}
