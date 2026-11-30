#!/usr/bin/env node
// Expand-only migration guard (canon D07-021, register "Decision 8"). Scans the migration files a PR ADDS and fails on destructive SQL:
//   DROP TABLE / DROP COLUMN, RENAME (table or column), ALTER COLUMN ... TYPE, DELETE without WHERE, TRUNCATE, ADD COLUMN ... NOT NULL without DEFAULT, SET NOT NULL.
// A PR that really ships a removal carries the label `destructive-migration`; CI passes its labels in PR_LABELS (comma list or JSON array) and the guard then passes.
//   node migration-guard.mjs [--base origin/main] [--dir migrations ...] [--ext sql] [--files a.sql b.sql]
//   --base   diff base (default origin/main); only files ADDED since the merge base are scanned (editing an applied migration is its own bug, see the standard)
//   --dir    a path segment that marks a migrations directory (repeatable; default `migrations`); --ext comma list of extensions (default sql; DO migrations in ts: --ext sql,ts)
//   --files  scan exactly these files (no git); used by tests and local runs
// Exit 0 = clean (or labelled), 1 = destructive statements found, 2 = bad usage. Plain Node >= 20, no dependencies. Standard: docs/standard/expand-only-migrations.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LABEL = 'destructive-migration';

/** Is the escape-hatch label present in a PR_LABELS value (comma list or JSON array)? Exact, case-insensitive match; substrings do not count. */
export function hasLabel(raw, label = LABEL) {
  if (!raw) return false;
  let list;
  try {
    const j = JSON.parse(raw);
    list = Array.isArray(j) ? j.map((x) => (typeof x === 'string' ? x : x?.name)) : [raw];
  } catch {
    list = String(raw).split(',');
  }
  return list.some((l) => String(l ?? '').trim().toLowerCase() === label);
}

function clean(sql, stripStrings) {
  let s = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  if (stripStrings) s = s.replace(/'(?:[^']|'')*'/g, "''");
  return s;
}

const ID = '(?:"[^"]+"|`[^`]+`|\\[[^\\]]+\\]|[\\w.]+)';
const RULES = [
  [new RegExp(`\\bDROP\\s+TABLE\\b`, 'i'), 'DROP TABLE removes data and breaks the previous Worker version (ship it in a later deploy under the label)'],
  [new RegExp(`\\bALTER\\s+TABLE\\s+${ID}\\s+DROP\\b`, 'i'), 'ALTER TABLE ... DROP removes a column/constraint the previous Worker version may still read'],
  [new RegExp(`\\bALTER\\s+TABLE\\s+${ID}\\s+RENAME\\b`, 'i'), 'RENAME breaks the previous Worker version: add the new name, dual-write, move readers, drop later'],
  [new RegExp(`\\bALTER\\s+TABLE\\s+${ID}\\s+ALTER\\s+(?:COLUMN\\s+)?${ID}\\s+(?:SET\\s+DATA\\s+)?TYPE\\b`, 'i'), 'column type change: add a new column and backfill instead'],
  [new RegExp(`\\bALTER\\s+TABLE\\s+${ID}\\s+(?:ALTER|MODIFY)\\s+(?:COLUMN\\s+)?${ID}\\s+(?:SET\\s+NOT\\s+NULL|SET\\s+DATA)`, 'i'), 'tightening an existing column (SET NOT NULL / SET DATA) fails on old rows and old writers'],
  [/\bTRUNCATE\b/i, 'TRUNCATE deletes every row'],
];

/** Destructive statements in a SQL text: [{ line, statement, why }]. Statements are split on `;` after comments and string literals are blanked. */
export function scanSql(sql, { stripStrings = true } = {}) {
  const text = clean(sql, stripStrings);
  const out = [];
  let offset = 0;
  for (const raw of text.split(';')) {
    const stmt = raw.trim().replace(/\s+/g, ' ');
    const line = text.slice(0, offset + (raw.length - raw.trimStart().length)).split('\n').length;
    offset += raw.length + 1;
    if (!stmt) continue;
    const why = [];
    for (const [re, w] of RULES) if (re.test(stmt)) why.push(w);
    if (/^(?:CREATE\s+TRIGGER\b[\s\S]*?\bBEGIN\b\s*)?DELETE\s+FROM\b/i.test(stmt) && !/\bWHERE\b/i.test(stmt)) why.push('DELETE without WHERE deletes every row');
    const add = stmt.match(new RegExp(`\\bALTER\\s+TABLE\\s+${ID}\\s+ADD\\s+(?:COLUMN\\s+)?(.*)$`, 'i'));
    if (add && /\bNOT\s+NULL\b/i.test(add[1]) && !/\bDEFAULT\b/i.test(add[1])) why.push('NOT NULL column added without DEFAULT: old rows and the previous Worker version cannot satisfy it');
    for (const w of why) out.push({ line, statement: stmt.slice(0, 140), why: w });
  }
  return out;
}

/** Files ADDED between the merge base with `base` and HEAD that sit under a migrations dir with a scanned extension. */
export function addedMigrationFiles({ base = 'origin/main', dirs = ['migrations'], exts = ['sql'], cwd = process.cwd() } = {}) {
  const mb = execFileSync('git', ['merge-base', base, 'HEAD'], { cwd, encoding: 'utf8' }).trim();
  const names = execFileSync('git', ['diff', '--name-only', '--diff-filter=A', `${mb}..HEAD`], { cwd, encoding: 'utf8' }).split('\n').filter(Boolean);
  return names.filter((f) => f.split('/').some((seg) => dirs.includes(seg)) && exts.includes(f.split('.').pop() ?? ''));
}

export function scanFiles(files, read = (f) => readFileSync(f, 'utf8')) {
  return files.flatMap((f) => scanSql(read(f), { stripStrings: f.endsWith('.sql') }).map((x) => ({ file: f, ...x })));
}

function main(argv, env) {
  const a = { base: 'origin/main', dirs: [], exts: ['sql'], files: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--base') a.base = argv[++i];
    else if (k === '--dir') a.dirs.push(argv[++i]);
    else if (k === '--ext') a.exts = String(argv[++i]).split(',');
    else if (k === '--files') a.files = argv.slice(i + 1);
    else {
      console.error(`migration-guard: unknown argument ${k}`);
      return 2;
    }
    if (k === '--files') break;
  }
  if (!a.dirs.length) a.dirs = ['migrations'];
  let files;
  if (a.files) {
    const missing = a.files.filter((f) => !existsSync(f));
    if (missing.length) {
      console.error(`migration-guard: no such file: ${missing.join(', ')}`);
      return 2;
    }
    files = a.files;
  } else {
    try {
      files = addedMigrationFiles({ base: a.base, dirs: a.dirs, exts: a.exts });
    } catch (e) {
      console.error(`migration-guard: cannot diff against ${a.base} (checkout with fetch-depth: 0): ${e.message.split('\n')[0]}`);
      return 2;
    }
  }
  const found = scanFiles(files);
  const labelled = hasLabel(env.PR_LABELS);
  if (!found.length) {
    console.log(`migration-guard: ${files.length} new migration file(s) checked, expand-only`);
    return 0;
  }
  const report = found.map((f) => `${f.file}:${f.line}: ${f.why}\n    ${f.statement}`).join('\n');
  if (labelled) {
    console.log(`migration-guard: ${found.length} destructive statement(s) ALLOWED by the \`${LABEL}\` label:\n${report}`);
    return 0;
  }
  console.error(`${report}\n\nmigration-guard: ${found.length} destructive statement(s). Migrations are expand-only (D07-021). Split the removal into a later PR and give THAT PR the \`${LABEL}\` label.`);
  return 1;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2), process.env));
