#!/usr/bin/env node
// Worker startup check (LAZY-LOAD-COST-STANDARD-1221, STARTUP-REAL-NUMBER-1221; standard: docs/standard/worker-startup-and-request-cost.md).
// Reads Cloudflare's REAL "Worker Startup Time" from the output of a deploy (`wrangler deploy` / `wrangler versions upload` print
// `Worker Startup Time: 288 ms`), prints it, records it for the job summary, warns at 400 ms and fails at 600 ms. No number in the output
// is a failure too (zero is never green): a deploy that cannot say how long its Worker takes to start is not measured.
//   node worker-startup-check.mjs --app <name> [--file <deploy-output.txt>] [--warn 400] [--fail 600] [--allow-missing]
//   wrangler deploy 2>&1 | tee deploy.log; node worker-startup-check.mjs --app api --file deploy.log
// With no --file the deploy output is read from stdin. Writes one line to $GITHUB_STEP_SUMMARY when it is set and a `::warning` /
// `::error` annotation on a breach. Exit 0 ok or warn, 1 fail / missing number, 2 bad usage. Plain Node >= 20, no dependencies.
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_WARN_MS = 400;
export const DEFAULT_FAIL_MS = 600;

const STARTUP_RE = /Worker\s+Startup\s+Time\s*:?\s*([0-9]+(?:\.[0-9]+)?)\s*ms/gi;

/** The startup time in ms from deploy output (the LAST one when several workers print one), or null when there is none. */
export function parseStartupMs(text) {
  let last = null;
  for (const m of String(text ?? '').matchAll(STARTUP_RE)) last = Number(m[1]);
  return last;
}

/** 'ok' | 'warn' | 'fail' | 'missing' for a startup time and its thresholds (warn at or over `warn`, fail at or over `fail`). */
export function judgeStartup(ms, { warn = DEFAULT_WARN_MS, fail = DEFAULT_FAIL_MS } = {}) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return 'missing';
  if (ms >= fail) return 'fail';
  if (ms >= warn) return 'warn';
  return 'ok';
}

/** The whole check on a text: { state, ms, line, exit }. `allowMissing` turns a missing number into a warning (an app with no Worker). */
export function checkStartup(text, { app = 'worker', warn = DEFAULT_WARN_MS, fail = DEFAULT_FAIL_MS, allowMissing = false } = {}) {
  const ms = parseStartupMs(text);
  const state = judgeStartup(ms, { warn, fail });
  const shown = ms === null ? 'no number in the deploy output' : `${ms} ms (warn ${warn}, fail ${fail})`;
  const line = `Worker startup ${app}: ${shown} -> ${state}`;
  const exit = state === 'fail' || (state === 'missing' && !allowMissing) ? 1 : 0;
  return { state, ms, line, exit };
}

function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
}

export function main(argv = process.argv.slice(2), readStdin = () => readFileSync(0, 'utf8')) {
  const app = arg(argv, '--app', 'worker');
  const fail = Number(arg(argv, '--fail', DEFAULT_FAIL_MS));
  // with only --fail given, the default warn follows it down (a fail line under the default warn would otherwise be a bad-usage error)
  const warn = Number(arg(argv, '--warn', Math.min(DEFAULT_WARN_MS, fail - 1)));
  if (!Number.isFinite(warn) || !Number.isFinite(fail) || warn >= fail) {
    console.error('worker-startup-check: --warn and --fail must be numbers with warn < fail');
    return 2;
  }
  const file = arg(argv, '--file', null);
  let text;
  try {
    text = file ? readFileSync(file, 'utf8') : readStdin();
  } catch (err) {
    console.error(`worker-startup-check: cannot read the deploy output: ${err.message}`);
    return 2;
  }
  const r = checkStartup(text, { app, warn, fail, allowMissing: argv.includes('--allow-missing') });
  console.log(r.line);
  if (r.state === 'warn') console.log(`::warning title=Worker startup::${r.line}`);
  if (r.state === 'fail' || (r.state === 'missing' && r.exit === 1)) console.log(`::error title=Worker startup::${r.line}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${r.line}\n`);
  return r.exit;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main());
