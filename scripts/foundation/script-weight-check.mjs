#!/usr/bin/env node
// Script weight budget (register row 3701, OPTIMIZE-1221 "warn at 95 %"; standard: docs/standard/script-weight-budget.md).
// Adds up the gzip size of every .js / .mjs / .cjs file under an app's build output and compares it with the budget the product names:
// a warning from 95 % of the budget, a failure above 100 %. A folder that is missing or holds no script is a failure (zero is never green).
//   node script-weight-check.mjs --config script-weight.json [--app web]
//     script-weight.json: { "web": { "dir": "apps/web/.next/static", "budgetGzipBytes": 600000 } }   (dir is relative to the file)
//   node script-weight-check.mjs --measure apps/web/.next/static     (today's size and the budget to write down)
// Nothing runs until a product calls it, so vendoring this file changes no pull request. Exit 0 ok or warn, 1 over or not measured,
// 2 bad usage or config. Plain Node >= 20, no dependencies.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isMain } from './is-main.mjs';
import { gzipSync } from 'node:zlib';

export const WARN_AT = 0.95;
/** Room above today's size in a suggested budget: today then sits near 93 %, under the warning line. */
export const HEADROOM = 1.07;

const SCRIPT_RE = /\.(js|mjs|cjs)$/;

/** { files, gzipBytes } for the scripts under `dir`; a missing folder counts as nothing. */
export function measureScripts(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return { files: 0, gzipBytes: 0 };
  }
  let files = 0;
  let gzipBytes = 0;
  for (const e of entries) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      const sub = measureScripts(path);
      files += sub.files;
      gzipBytes += sub.gzipBytes;
    } else if (e.isFile() && SCRIPT_RE.test(e.name)) {
      files += 1;
      gzipBytes += gzipSync(readFileSync(path)).length;
    }
  }
  return { files, gzipBytes };
}

/** 'ok' | 'warn' | 'fail' */
export function judgeWeight(bytes, budget) {
  if (bytes > budget) return 'fail';
  return bytes >= budget * WARN_AT ? 'warn' : 'ok';
}

export const suggestedBudget = (bytes) => Math.ceil((bytes * HEADROOM) / 1000) * 1000;

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function report(level, line) {
  console.log(line);
  if (level !== 'ok') console.log(`::${level === 'warn' ? 'warning' : 'error'} title=Script weight::${line}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}

export function main(argv = process.argv.slice(2)) {
  const measure = arg(argv, '--measure');
  if (measure) {
    const m = measureScripts(measure);
    if (!m.files) {
      console.error(`script-weight: no script under ${measure}`);
      return 1;
    }
    console.log(`${m.gzipBytes} bytes gzip in ${m.files} scripts; budgetGzipBytes: ${suggestedBudget(m.gzipBytes)}`);
    return 0;
  }
  const file = arg(argv, '--config');
  const only = arg(argv, '--app');
  let apps;
  try {
    apps = Object.entries(JSON.parse(readFileSync(file, 'utf8'))).filter(([name]) => !only || name === only);
  } catch (err) {
    console.error(`script-weight: cannot read the config (--config): ${err.message}`);
    return 2;
  }
  const bad = apps.filter(([, a]) => typeof a?.dir !== 'string' || !(a.budgetGzipBytes > 0));
  if (!apps.length || bad.length) {
    console.error(`script-weight: ${apps.length ? `${bad.map(([n]) => n).join(', ')} needs "dir" and a positive "budgetGzipBytes"` : 'no such app in the config'}`);
    return 2;
  }
  let exit = 0;
  for (const [name, { dir, budgetGzipBytes }] of apps) {
    const m = measureScripts(resolve(dirname(file), dir));
    const state = m.files ? judgeWeight(m.gzipBytes, budgetGzipBytes) : 'fail';
    const shown = m.files ? `${m.gzipBytes} of ${budgetGzipBytes} bytes gzip (${Math.floor((m.gzipBytes / budgetGzipBytes) * 100)} %), ${m.files} scripts` : `no script under ${dir}: not measured`;
    report(state, `Script weight ${name}: ${shown} -> ${state}`);
    if (state === 'fail') exit = 1;
  }
  return exit;
}

if (isMain(import.meta.url)) process.exit(main());
