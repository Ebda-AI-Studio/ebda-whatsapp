#!/usr/bin/env node
// Runtime-tests guard (canon M11 / constitution rule 24, D01-009, D01-016): money and tenant tests run on the PRODUCTION runtime
// (workerd via @cloudflare/vitest-pool-workers + D1), never a node / pglite / sqlite look-alike. Given a product repo root it finds the tagged
// money/tenant test files and fails when one is not included by a workers-pool vitest config, or imports a look-alike database.
//   node runtime-tests-guard.mjs [--root .] [--config runtime-tests.config.json]
// Tag (either is enough): filename `*.money.test.ts` / `*.tenant.test.ts` / `*.two-store.test.ts`, or a first-line-block comment
// `// @runtime: workers` in the file. The tag is the author's claim that the file proves a money or tenant rule.
// Surface: the repo declares a money/tenant surface with `runtime-tests.config.json` {"surfaces":["money","tenant"]} or by having
// `tenant-isolation.config.json`. A declared surface with ZERO tagged tests fails (zero is never green).
// Workers config = any vitest*.config.* / vitest.workspace.* file that names `@cloudflare/vitest-pool-workers`; keep it a dedicated file
// (a mixed node+workers config is not understood: its `include` lists are all treated as workers includes).
// Exit 0 clean, 1 findings, 2 bad usage. Plain Node >= 20, no dependencies. Standard: docs/standard/runtime-tests.md.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '.wrangler', 'coverage']);
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const TAG_NAME = /\.(?:money|tenant|two-store)\.(?:test|spec)\.[cm]?[jt]sx?$/;
const TAG_COMMENT = /^\s*\/\/\s*@runtime:\s*workers\b/m;
const VITEST_CFG = /(?:^|\/)vitest[\w.-]*\.(?:config|workspace)\.[cm]?[jt]s$|(?:^|\/)vitest\.workspace\.[cm]?[jt]s$/;
const POOL_RE = /@cloudflare\/vitest-pool-workers/;
const LOOKALIKE_RE = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](@electric-sql\/pglite|pglite|better-sqlite3|node:sqlite|sqlite3|sql\.js|@libsql\/client|libsql)['"]/g;
const NODE_ENV_RE = /@vitest-environment\s+(node|jsdom|happy-dom)\b/;

const norm = (p) => p.split('\\').join('/').replace(/^\.\//, '');

function walk(root) {
  const out = [];
  const rec = (abs) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const p = join(abs, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) rec(p); } else out.push(norm(relative(root, p)));
    }
  };
  rec(root);
  return out;
}

/** glob -> RegExp supporting `**`, `*`, `?`, `{a,b}`. */
export function globToRegExp(glob) {
  let g = norm(glob), re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') { if (g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; } else re += '[^/]*'; }
    else if (c === '?') re += '[^/]';
    else if (c === '{') { const j = g.indexOf('}', i); re += `(?:${g.slice(i + 1, j).split(',').map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|')})`; i = j; }
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

const listOf = (text, key) => [...text.matchAll(new RegExp(`\\b${key}\\s*:\\s*\\[([^\\]]*)\\]`, 'g'))]
  .flatMap((m) => [...m[1].matchAll(/['"`]([^'"`]+)['"`]/g)].map((x) => x[1]));

/** Workers-pool vitest configs: [{ file, include: RegExp[], exclude: RegExp[] }]. */
export function workersConfigs(root, files) {
  return files.filter((f) => VITEST_CFG.test(f)).map((f) => ({ f, text: readFileSync(join(root, f), 'utf8') }))
    .filter(({ text }) => POOL_RE.test(text))
    .map(({ f, text }) => ({ file: f, include: listOf(text, 'include').map(globToRegExp), exclude: listOf(text, 'exclude').map(globToRegExp) }));
}

export function taggedTests(root, files) {
  return files.filter((f) => TEST_FILE.test(f) && (TAG_NAME.test(f) || TAG_COMMENT.test(readFileSync(join(root, f), 'utf8'))));
}

export function guardTree(root) {
  const files = walk(root);
  const cfgPath = join(root, 'runtime-tests.config.json');
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};
  const surfaces = Array.isArray(cfg.surfaces) ? cfg.surfaces : [];
  const declared = surfaces.length > 0 || existsSync(join(root, 'tenant-isolation.config.json'));
  const tagged = taggedTests(root, files);
  const configs = workersConfigs(root, files);
  const problems = [];
  if (declared && !tagged.length) problems.push({ file: '(repo)', why: 'a money/tenant surface is declared but no test is tagged (`*.money.test.ts`, `*.tenant.test.ts`, `*.two-store.test.ts` or `// @runtime: workers`): zero is never green' });
  if (tagged.length && !configs.length) problems.push({ file: '(repo)', why: 'tagged money/tenant tests exist but no vitest config names @cloudflare/vitest-pool-workers: they run on a look-alike runtime' });
  for (const f of tagged) {
    const covered = configs.some((c) => c.include.some((r) => r.test(f)) && !c.exclude.some((r) => r.test(f)));
    if (!covered) problems.push({ file: f, why: 'tagged money/tenant test is not included by any workers-pool (workerd) vitest config' });
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(LOOKALIKE_RE)) problems.push({ file: f, why: `imports look-alike database \`${m[1]}\`: money/tenant tests must use D1 on workerd` });
    const env = src.match(NODE_ENV_RE);
    if (env) problems.push({ file: f, why: `pins \`@vitest-environment ${env[1]}\`: money/tenant tests must run in the workers pool` });
  }
  return { tagged, configs: configs.map((c) => c.file), declared, problems };
}

function main(argv) {
  let root = '.';
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--root') root = argv[i + 1];
    else { console.error(`runtime-tests-guard: unknown argument ${argv[i]}`); return 2; }
  }
  if (!existsSync(root)) { console.error(`runtime-tests-guard: root not found: ${root}`); return 2; }
  const r = guardTree(root);
  if (!r.problems.length) { console.log(`runtime-tests-guard: ${r.tagged.length} tagged money/tenant test(s), all in workers-pool config(s) ${r.configs.join(', ') || '(none needed)'}`); return 0; }
  console.error(r.problems.map((p) => `${p.file}: ${p.why}`).join('\n') + `\n\nruntime-tests-guard: ${r.problems.length} problem(s) (M11).`);
  return 1;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
