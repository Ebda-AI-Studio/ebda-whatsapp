#!/usr/bin/env node
// logpush-clean.mjs - the rewriting step of the Logpush job `ebda-workers-trace` (a Cloudflare Logpush Transformer: one SQL query that
// runs on every record before it is stored). It keeps what the log reader and the alerts need and drops the rest of the request:
//   kept     method, address without its query string, status, ray id, RPC method, cron / queue / alarm fields, and every other job field
//   dropped  all request headers, the query string, and anything in `Event` that is not named here (an unknown record keeps no Event detail)
//   masked   codes that travel in the path of an address
//
// OFF unless named. `logpush-setup.sh` alone never attaches it; run it through that script:
//   bash logpush-setup.sh --clean=preview   Cloudflare runs the made-up SAMPLES through the SQL; nothing is written
//   bash logpush-setup.sh --clean=attach    preview first, then save the transformer and attach it to the job (needs the owner's word)
//   bash logpush-setup.sh --clean=detach    put the job's own filter back; records are stored as before from then on
// Offline: `node logpush-clean.mjs check` (the same samples through the JS twin) and `node logpush-clean.mjs sql`.
//
// The rules live once, below: the SQL and its JS twin are both built from them, and `preview` / `attach` refuse when Cloudflare's own
// engine answers differently from the twin. A transformer that fails stores nothing for that batch, so the SQL avoids every cast that
// can fail. Docs: developers.cloudflare.com/logs/logpush/transformers/
import { isDeepStrictEqual } from 'node:util';
import { isMain } from './is-main.mjs';

export const TRANSFORMER_NAME = 'ebda-workers-clean';
export const DATASET = 'workers_trace_events';
const JOB_NAME = 'ebda-workers-trace';

/** [pattern, replacement, flags], applied in this order to an address. No capture groups and no look-around, so the SQL engine and
 *  JavaScript read them the same way. */
export const URL_RULES = [
  ['[?#].*$', '', 'i'],
  // Sets `//` aside, so that no path rule below can take the host name for a path segment; the last rule puts it back.
  ['://', '::', 'i'],
  ['/shipping/bosta/.*$', '/shipping/bosta/:code', 'gi'],
  ['/order-status/[^/]+', '/order-status/:code', 'gi'],
  ['/o/[^/]+', '/o/:code', 'gi'],
  ['/instapay-proof/[^/]+', '/instapay-proof/:code', 'gi'],
  // Any other long opaque segment. The reader shortens these to `:id` anyway; a uuid (36 characters, with dashes) stays readable.
  ['/[a-z0-9_.~=-]{40,}[^/]*', '/:long', 'gi'],
  ['/[a-z0-9_]{24,}[^/]*', '/:long', 'gi'],
  ['::', '://', 'i'],
];
const STATUS_RE = '^[0-9]{1,3}$';
/** Event keys kept as text, with no other part of the event. */
const EVENT_TEXT = ['RayID', 'RPCMethod', 'Cron', 'ScheduledTimeMs', 'ScheduledTime', 'Queue', 'BatchSize'];
/** Job fields passed through untouched, when the job ships them. */
const PASS = ['EventTimestampMs', 'Outcome', 'Exceptions', 'Logs', 'ScriptName', 'ScriptVersion', 'DispatchNamespace', 'CPUTimeMs', 'WallTimeMs', 'Entrypoint', 'EventType'];

const q = (s) => `'${String(s).replaceAll("'", "''")}'`;

/** The SQL for these Workers. A job has a filter OR a transformer, so the filter's Worker list moves into WHERE. */
export function buildSql(workers) {
  if (!Array.isArray(workers) || !workers.length || !workers.every((w) => /^[a-z0-9-]+$/.test(w))) throw new Error('buildSql: a non-empty list of Worker names is required');
  const url = URL_RULES.reduce((expr, [re, to, flags]) => `regexp_replace(${expr}, ${q(re)}, ${q(to)}, ${q(flags)})`, "Event -> 'Request' ->> 'URL'");
  const method = "Event -> 'Request' ->> 'Method'";
  const status = "Event -> 'Response' ->> 'Status'";
  return [
    'SELECT',
    '  named_struct(',
    `    'Request', CASE WHEN coalesce(Event -> 'Request' ->> 'URL', ${method}) IS NOT NULL THEN named_struct('URL', ${url}, 'Method', ${method}) END,`,
    `    'Response', CASE WHEN regexp_like(${status}, ${q(STATUS_RE)}) THEN named_struct('Status', CAST(${status} AS BIGINT)) END,`,
    EVENT_TEXT.map((k) => `    ${q(k)}, Event ->> ${q(k)}`).join(',\n'),
    '  ) AS Event,',
    `  ${PASS.join(', ')}`,
    `FROM ${DATASET}`,
    `WHERE ScriptName IN (${workers.map(q).join(', ')})`,
  ].join('\n');
}

const text = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function cleanUrl(url) {
  return URL_RULES.reduce((s, [re, to, flags]) => s.replace(new RegExp(re, flags), to), url);
}

/** What the SQL makes of one record (null = the record is not stored). */
export function cleanRecord(record, workers) {
  if (!workers.includes(record?.ScriptName)) return null;
  const e = isObj(record.Event) ? record.Event : {};
  const req = isObj(e.Request) ? e.Request : {};
  const url = text(req.URL);
  const method = text(req.Method);
  const status = text(isObj(e.Response) ? e.Response.Status : null);
  const out = {
    Event: {
      Request: url === null && method === null ? null : { URL: url === null ? null : cleanUrl(url), Method: method },
      Response: status !== null && new RegExp(STATUS_RE).test(status) ? { Status: Number(status) } : null,
      ...Object.fromEntries(EVENT_TEXT.map((k) => [k, text(e[k])])),
    },
  };
  for (const k of PASS) out[k] = record[k] ?? null;
  return out;
}

/** Drops nulls at any depth: whether an engine writes `"x": null` or leaves x out makes no difference to the reader. */
export function withoutNulls(v) {
  if (Array.isArray(v)) return v.map(withoutNulls);
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, withoutNulls(x)]));
}

// Made-up records. Every value that must not survive contains MADEUP, so one search proves it is gone.
const T = 1797940800000;
const CODE = 'MADEUPcode0123456789';
const LONG = `${CODE}_${CODE}_${CODE}`;
const base = (ScriptName, EventType, Event, o = {}) => ({ ScriptName, EventType, Event, EventTimestampMs: T, Outcome: 'ok', Exceptions: [], Logs: [], ScriptVersion: { id: '00000000-0000-4000-8000-000000000001' }, DispatchNamespace: '', Entrypoint: '', CPUTimeMs: 3, WallTimeMs: 40, ...o });
const visit = (script, url, status, o) =>
  base(script, 'fetch', { RayID: 'ray1', Request: { URL: url, Method: 'GET', Headers: { 'cf-connecting-ip': 'MADEUP-ip', referer: `https://shop.example/p?x=${CODE}`, 'x-search-query': 'MADEUP-term' }, CF: { city: 'MADEUP-city' } }, Response: { Status: status } }, o);
export const SAMPLES = {
  shop5xx: visit('ebda-web', `https://shop.example/products/linen-shirt?token=${CODE}#MADEUP`, 500, { Outcome: 'exception', Exceptions: [{ Name: 'Error', Message: 'boom', TimestampMs: T }], Logs: [{ Level: 'error', Message: ['failed'], TimestampMs: T }] }),
  api429: visit('ebda-api', 'https://api.example/api/v1/public/store/resolve?host=MADEUP', 429),
  uuidPath: visit('ebda-api', 'https://api.example/stores/0b9b8f8e-1111-4222-8333-444455556666/layout', 200),
  longHost: visit('ebda-web', 'https://averyverylongshopnamewithoutanydashatallinit.shops.example/cart', 200),
  orderPage: visit('ebda-web', `https://shop.example/o/${CODE}?a=1`, 200),
  orderApi: visit('ebda-api', `https://api.example/api/v1/public/Order-Status/${CODE}`, 200),
  courier: visit('ebda-api', `https://api.example/api/v1/webhooks/shipping/bosta/store-1/${CODE}`, 200),
  transferProof: visit('ebda-wa', `https://chat.example/instapay-proof/${CODE}`, 200),
  unknownLongCode: visit('ebda-api', `https://api.example/new-thing/${LONG}/x`, 200),
  noAnswer: base('ebda-web', 'fetch', { RayID: 'ray2', Request: { URL: 'https://shop.example/', Method: 'GET' } }, { Outcome: 'canceled' }),
  rpc: base('ebda-api', 'worker_rpc', { RPCMethod: 'apply' }),
  cron: base('ebda-status', 'scheduled', { Cron: '* * * * *', ScheduledTimeMs: T }),
  queue: base('ebda-api', 'queue', { Queue: 'jobs', BatchSize: 3 }),
  email: base('ebda-api', 'email', { MailFrom: 'MADEUP@example.com', RcptTo: 'MADEUP@example.com', RawSize: 10 }),
  unknownEvent: base('ebda-api', 'something_new', { Fresh: { Secret: CODE }, Response: { Status: 'MADEUP' } }),
  noEvent: base('ebda-api', 'fetch', null),
  otherWorker: visit('not-ours', 'https://other.example/', 200),
};

/** Problems with what one sample became; [] = fine. `got` null = not stored. */
export function sampleProblems(name, got, workers) {
  const want = cleanRecord(SAMPLES[name], workers);
  const out = [];
  if (JSON.stringify(got ?? null).includes('MADEUP')) out.push(`${name}: a value that must not be stored is still there`);
  if (!isDeepStrictEqual(withoutNulls(got ?? null), withoutNulls(want))) out.push(`${name}: the result differs from the expected record`);
  return out;
}

export function checkOffline(workers) {
  buildSql(workers);
  return Object.keys(SAMPLES).flatMap((n) => sampleProblems(n, cleanRecord(SAMPLES[n], workers), workers));
}

/** One API call. Errors carry only Cloudflare's error list: a job's destination holds a key and is never printed. */
async function api(ctx, method, path, body) {
  const res = await ctx.fetch(`https://api.cloudflare.com/client/v4/accounts/${ctx.account}/logpush/${path}`, {
    method,
    headers: { authorization: `Bearer ${ctx.token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d?.success) throw new Error(`${method} ${path}: HTTP ${res.status} ${JSON.stringify((d?.errors ?? []).map((e) => `${e.code} ${e.message}`))}`);
  return d.result;
}

async function findJob(ctx) {
  const job = ((await api(ctx, 'GET', 'jobs')) ?? []).find((j) => j.name === JOB_NAME);
  if (!job) throw new Error(`job ${JOB_NAME} not found: run logpush-setup.sh first`);
  return job;
}

export async function preview(ctx) {
  const sql = buildSql(ctx.workers);
  const problems = [];
  for (const [name, input] of Object.entries(SAMPLES)) {
    const rows = (await api(ctx, 'POST', 'transformers/preview', { input, sql })) ?? [];
    if (rows.length > 1) problems.push(`${name}: ${rows.length} records came back for one`);
    problems.push(...sampleProblems(name, rows[0] ?? null, ctx.workers));
  }
  if (problems.length) throw new Error(`preview refused, nothing was changed:\n  ${problems.join('\n  ')}`);
  ctx.log(`  preview: ${Object.keys(SAMPLES).length} made-up records come back as expected`);
  return sql;
}

/** Every job field but `Event` passes through by name, so the job must ship exactly the fields the SQL selects. */
export async function attach(ctx) {
  const job = await findJob(ctx);
  if (job.dataset !== DATASET) throw new Error(`job ${job.id} ships ${job.dataset}, not ${DATASET}`);
  const oo = job.output_options ?? {};
  if ((oo.output_type ?? 'ndjson') !== 'ndjson') throw new Error(`job ${job.id} is not NDJSON: a transformer cannot be attached`);
  const missing = ['Event', ...PASS].filter((f) => !ctx.fields.includes(f));
  if (missing.length) throw new Error(`the setup script does not ship ${missing.join(', ')}, which the SQL selects`);
  const code = await preview(ctx);
  const body = { name: TRANSFORMER_NAME, description: 'Stores no request headers and no query strings; masks codes in paths.', code };
  const old = ((await api(ctx, 'GET', 'transformers')) ?? []).find((t) => t.name === TRANSFORMER_NAME);
  const saved = old ? await api(ctx, 'PUT', `transformers/${old.id}`, body) : await api(ctx, 'POST', 'transformers', body);
  const id = saved?.id ?? old?.id;
  if (!id) throw new Error('Cloudflare returned no transformer id: nothing was attached');
  await api(ctx, 'PUT', `jobs/${job.id}`, { enabled: true, filter: '', transformer_id: id, output_options: { ...oo, field_names: ctx.fields } });
  const now = await findJob(ctx);
  if (now.transformer_id !== id || !now.enabled) throw new Error(`job ${job.id} does not show transformer ${id} attached and enabled: look at it now`);
  ctx.log(`  attached: transformer ${id} on job ${job.id}. Files stored before now keep what they hold until their 30 days end.`);
  ctx.log('  next: within 15 minutes, check last_error of the job and that new files arrive; --clean=detach undoes this.');
}

export async function detach(ctx) {
  const job = await findJob(ctx);
  if (!job.transformer_id) return ctx.log(`  job ${job.id} has no transformer: nothing to do`);
  const filter = JSON.stringify({ where: { key: 'ScriptName', operator: 'in', value: ctx.workers } });
  await api(ctx, 'PUT', `jobs/${job.id}`, { enabled: true, transformer_id: null, filter, output_options: { ...job.output_options, field_names: ctx.fields } });
  const now = await findJob(ctx);
  if (now.transformer_id || !now.filter || !now.enabled) throw new Error(`job ${job.id} is not back to its filter: detach it in the dashboard (Logpush, Transformers)`);
  ctx.log(`  detached from job ${job.id}; its filter is back`);
}

export async function main(argv, env, deps = {}) {
  const log = deps.log ?? console.log;
  const list = (name) => {
    try {
      const v = JSON.parse(env[name] ?? '');
      if (Array.isArray(v)) return v;
    } catch { /* falls through to the error */ }
    throw new Error(`${name} must be a JSON list (logpush-setup.sh passes it)`);
  };
  const mode = argv[0];
  // Every Worker a sample names, for the two offline modes when no list is given.
  const workers = env.WORKERS || !['check', 'sql'].includes(mode) ? list('WORKERS') : ['ebda-api', 'ebda-web', 'ebda-status', 'ebda-wa'];
  if (mode === 'sql') return log(buildSql(workers));
  if (mode === 'check') {
    const problems = checkOffline(workers);
    if (problems.length) throw new Error(problems.join('\n'));
    return log(`logpush-clean: ${Object.keys(SAMPLES).length} made-up records OK`);
  }
  const run = { preview, attach, detach }[mode];
  if (!run) throw new Error('usage: logpush-clean.mjs check|sql|preview|attach|detach');
  if (!env.CF_API_TOKEN || !env.ACC) throw new Error('CF_API_TOKEN and ACC are required (logpush-setup.sh passes them)');
  await run({ token: env.CF_API_TOKEN, account: env.ACC, workers, fields: list('FIELDS'), fetch: deps.fetch ?? fetch, log });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2), process.env).catch((e) => {
    console.error(`logpush-clean: ${e.message}`);
    process.exit(1);
  });
}
