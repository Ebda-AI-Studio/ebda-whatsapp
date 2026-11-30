#!/usr/bin/env node
// Tenant isolation lint for D1 / Durable Object SQL (canon D09-033, register "Decision 10"). D1 has no row-level security, so isolation is by
// construction: ONE query layer injects the store scope and nothing else touches SQL. Two checks, each a CLI subcommand and an export:
//   lint      raw SQL (`.prepare(`, `sql.exec(` / `.exec("SELECT ...")`, sql`...` tags) outside the allowed query-layer dirs fails.
//   coverage  every table created by the migrations carries the tenant key column (default store_id) unless listed as exempt, and no source file
//             OUTSIDE the layer names a tenant table in SQL (FROM / JOIN / INTO / UPDATE / DELETE FROM).
//   node tenant-isolation.mjs lint|coverage [--config tenant-isolation.config.json] [--root .]
// Config (JSON, per consumer): { "layerDirs": ["src/db"], "sourceDirs": ["src"], "migrationDirs": ["migrations"], "tenantKey": "store_id",
//   "exemptTables": ["stores", "d1_migrations"], "ignoreGlobs": [] }. `layerDirs` is REQUIRED (there is no safe default).
// A single line can opt out with `// tenant-lint-ignore: <reason>` (the reason is mandatory; a bare marker still fails).
// Exit 0 clean, 1 findings, 2 bad usage. Plain Node >= 20, no dependencies. Standard: docs/standard/tenant-isolation.md.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_EXT = /\.(?:ts|tsx|js|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '.wrangler', 'coverage']);
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|test|tests|e2e)\//;
const SQL_WORD = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|REPLACE)\b/i;

export const DEFAULTS = { sourceDirs: ['src'], migrationDirs: ['migrations'], tenantKey: 'store_id', exemptTables: [], layerDirs: [] };

const norm = (p) => p.split('\\').join('/').replace(/^\.\//, '');
const inDir = (file, dirs) => dirs.some((d) => { const x = norm(d).replace(/\/$/, ''); return file === x || file.startsWith(`${x}/`); });

export function walk(root, dirs, pred) {
  const out = [];
  const rec = (abs) => {
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const p = join(abs, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) rec(p); } else if (pred(norm(relative(root, p)))) out.push(norm(relative(root, p)));
    }
  };
  for (const d of dirs) { const abs = join(root, d); if (existsSync(abs) && statSync(abs).isFile()) out.push(norm(d)); else rec(abs); }
  return [...new Set(out)];
}

/** Raw SQL call sites in one source file: [{ line, kind, text }]. Comment-only lines and `tenant-lint-ignore: <reason>` lines are skipped. */
export function rawSqlSites(source) {
  const sites = [];
  source.split('\n').forEach((text, i) => {
    const t = text.trim();
    if (/^(?:\/\/|\*|\/\*)/.test(t)) return;
    const ign = text.match(/tenant-lint-ignore(?::\s*(\S.*))?$/);
    if (ign?.[1]) return;
    let kind = null;
    if (/\.prepare\s*\(/.test(text)) kind = 'prepare(';
    else if (/\bsql\s*\.\s*exec\s*\(/.test(text)) kind = 'sql.exec(';
    else if (/\.exec\s*\(\s*(['"`])/.test(text) && SQL_WORD.test(text)) kind = 'exec(';
    else if (/\bsql\s*`/.test(text)) kind = 'sql`';
    if (kind) sites.push({ line: i + 1, kind, text: t.slice(0, 120) + (ign ? '  [bare tenant-lint-ignore: a reason is required]' : '') });
  });
  return sites;
}

export function resolveConfig(cfg = {}) {
  const c = { ...DEFAULTS, ...cfg };
  if (!Array.isArray(c.layerDirs) || !c.layerDirs.length) throw new Error('config.layerDirs is required: list the directories that make up the query layer');
  return c;
}

/** lint: raw SQL outside the layer. Test files are not scanned (their fixtures seed rows directly on purpose). */
export function lintTree(root, cfg) {
  const c = resolveConfig(cfg);
  const files = walk(root, c.sourceDirs, (f) => SRC_EXT.test(f) && !TEST_FILE.test(f)).filter((f) => !inDir(f, c.layerDirs));
  return files.flatMap((f) => rawSqlSites(readFileSync(join(root, f), 'utf8')).map((s) => ({ file: f, ...s })));
}

/** Tables created by migration SQL and whether their definition mentions the tenant key: [{ table, hasKey, file }]. */
export function tablesFromSql(sql, tenantKey) {
  const text = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  const out = [];
  const re = /\bCREATE\s+(?:VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([\w]+)["`\]]?\s*(?:USING\s+\w+\s*)?\(/gi;
  let m;
  while ((m = re.exec(text))) {
    let depth = 1, i = re.lastIndex;
    for (; i < text.length && depth; i++) depth += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0;
    out.push({ table: m[1], hasKey: new RegExp(`(?:^|[\\s,(\`"\\[])${tenantKey}(?=[\\s,)\`"\\]])`, 'i').test(text.slice(re.lastIndex, i)) });
  }
  return out;
}

export function coverageTree(root, cfg) {
  const c = resolveConfig(cfg);
  const exempt = new Set(c.exemptTables.map((t) => t.toLowerCase()));
  const tables = new Map();
  for (const f of walk(root, c.migrationDirs, (p) => p.endsWith('.sql')).sort()) {
    for (const t of tablesFromSql(readFileSync(join(root, f), 'utf8'), c.tenantKey)) tables.set(t.table.toLowerCase(), { ...t, file: f });
  }
  const problems = [];
  const tenantTables = [];
  for (const [name, t] of tables) {
    if (exempt.has(name)) continue;
    if (!t.hasKey) problems.push({ file: t.file, why: `table \`${t.table}\` has no \`${c.tenantKey}\` column: add it, or list it in exemptTables with a Ruling if it is global by design` });
    else tenantTables.push(name);
  }
  const files = walk(root, c.sourceDirs, (f) => SRC_EXT.test(f) && !TEST_FILE.test(f)).filter((f) => !inDir(f, c.layerDirs));
  for (const f of files) {
    const src = readFileSync(join(root, f), 'utf8');
    for (const t of tenantTables) {
      if (new RegExp(`\\b(?:FROM|JOIN|INTO|UPDATE)\\s+["\`]?${t}\\b`, 'i').test(src)) problems.push({ file: f, why: `names tenant table \`${t}\` in SQL outside the query layer` });
    }
  }
  return { tables: [...tables.keys()], tenantTables, problems };
}

function main(argv) {
  const [cmd, ...rest] = argv;
  let root = '.', cfgPath = 'tenant-isolation.config.json';
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] === '--root') root = rest[i + 1];
    else if (rest[i] === '--config') cfgPath = rest[i + 1];
    else { console.error(`tenant-isolation: unknown argument ${rest[i]}`); return 2; }
  }
  if (!['lint', 'coverage'].includes(cmd)) { console.error('usage: tenant-isolation.mjs lint|coverage [--config file] [--root dir]'); return 2; }
  const cfgFile = existsSync(cfgPath) ? cfgPath : join(root, cfgPath);
  if (!existsSync(cfgFile)) { console.error(`tenant-isolation: config not found: ${cfgPath}`); return 2; }
  let cfg;
  try { cfg = JSON.parse(readFileSync(cfgFile, 'utf8')); resolveConfig(cfg); } catch (e) { console.error(`tenant-isolation: ${e.message}`); return 2; }
  if (cmd === 'lint') {
    const f = lintTree(root, cfg);
    if (!f.length) { console.log('tenant-isolation lint: no raw SQL outside the query layer'); return 0; }
    console.error(f.map((x) => `${x.file}:${x.line}: raw SQL (${x.kind}) outside the query layer: ${x.text}`).join('\n') + `\n\ntenant-isolation lint: ${f.length} site(s). Route the query through the layer (D09-033).`);
    return 1;
  }
  const r = coverageTree(root, cfg);
  if (!r.problems.length) { console.log(`tenant-isolation coverage: ${r.tenantTables.length} tenant table(s) carry ${resolveConfig(cfg).tenantKey}, none named outside the layer`); return 0; }
  console.error(r.problems.map((p) => `${p.file}: ${p.why}`).join('\n') + `\n\ntenant-isolation coverage: ${r.problems.length} problem(s).`);
  return 1;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
