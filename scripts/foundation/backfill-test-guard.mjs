#!/usr/bin/env node
// A data step is tested on rows that existed before it (LEARN-1222). WARNING only: exit 0 unless --strict.
// A data step = a file this branch ADDS that is either a migration changing stored rows (UPDATE, DELETE, INSERT ... SELECT) or has "backfill" in its
// name. It needs a test, added or changed in the same branch, that seeds rows BEFORE running the step and says so with a line
//   EXISTING-ROWS: <file name without extension>
// The marker is a claim the reviewer reads; this check only makes sure somebody made it.
//   node backfill-test-guard.mjs [--base origin/main] [--strict]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = /\.(sql|[cm]?[jt]sx?)$/;
const TEST = /(^|\/)(__tests__|tests?|workers-test)\/|\.(test|spec)\.[cm]?[jt]sx?$|\.test\.sh$/;
const MIGRATION = /(^|\/)migrations\//;
const SELF = /(^|\/)backfill-test-guard\.mjs$/; // this check has the word in its own name

/** does this migration text change rows that are already stored? */
export function changesRows(text, file) {
  let s = text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  if (file.endsWith('.sql')) {
    s = s.replace(/'(?:[^']|'')*'/g, "''");
    // a trigger's body runs later, on new writes: it is not a change to stored rows
    s = s.replace(/\bCREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b[\s\S]*?\bEND\s*(?=;|$)/gi, '');
    return s.split(';').map((x) => x.trim()).some((x) => /^(?:WITH\b[\s\S]*?\)\s*)?(?:UPDATE\b|DELETE\s+FROM\b|(?:INSERT(?:\s+OR\s+\w+)?|REPLACE)\s+INTO\b[\s\S]*\bSELECT\b)/i.test(x));
  }
  return /\bUPDATE\s+["`\w.]+\s+SET\b|\bDELETE\s+FROM\b|\bINSERT\s+(?:OR\s+\w+\s+)?INTO\b[^;]*?\bSELECT\b/i.test(s);
}

/** `changes`: [{ status, file }] of the branch. Returns the data steps that have no test naming them. */
export function untestedDataSteps(changes, read) {
  const steps = changes.filter(({ status, file }) =>
    status === 'A' && CODE.test(file) && !TEST.test(file) && !SELF.test(file) && (/backfill/i.test(basename(file)) || (MIGRATION.test(file) && changesRows(read(file), file))));
  const tests = changes.filter(({ status, file }) => status !== 'D' && TEST.test(file)).map(({ file }) => read(file));
  return steps
    .map(({ file }) => file)
    .filter((file) => {
      const name = basename(file, extname(file)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return !tests.some((t) => new RegExp(`EXISTING-ROWS:\\s*${name}(?![\\w-])`).test(t));
    });
}

function main(argv) {
  let base = 'origin/main';
  let strict = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') base = argv[++i];
    else if (argv[i] === '--strict') strict = true;
    else {
      console.error(`backfill-test-guard: unknown argument ${argv[i]}`);
      return 2;
    }
  }
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
  let found;
  try {
    const mb = git('merge-base', base, 'HEAD');
    const changes = git('diff', '--name-status', '--no-renames', `${mb}..HEAD`).split('\n').filter(Boolean).map((l) => {
      const [status, file] = l.split('\t');
      return { status, file };
    });
    found = untestedDataSteps(changes, (f) => readFileSync(f, 'utf8'));
  } catch (e) {
    console.log(`::warning::backfill-test-guard: not checked (${e.message.split('\n')[0]})`);
    return strict ? 2 : 0;
  }
  for (const f of found) {
    console.log(`::warning file=${f}::data step with no test on existing rows: seed rows first, run the step, and put "EXISTING-ROWS: ${basename(f, extname(f))}" in that test (LEARN-1222)`);
  }
  if (!found.length) console.log('backfill-test-guard: no data step without a test');
  return strict && found.length ? 1 : 0;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
