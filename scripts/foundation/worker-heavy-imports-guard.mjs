#!/usr/bin/env node
// Worker heavy-imports guard (LAZY-LOAD-COST-STANDARD-1221; standard: docs/standard/worker-startup-and-request-cost.md; constitution rule 2).
// A Worker's global scope loads only what every request needs. This follows the STATIC import graph of each Worker entry file and fails when
// it reaches a module on the heavy list: a heavy package (`pdf-lib`, ...) or a heavy local file (a glob). A dynamic `import()` is the allowed
// way (the module loads on the request that needs it); `import type` / `export type` is erased and not followed.
//   node worker-heavy-imports-guard.mjs [--root .] [--config worker-heavy-imports.config.json]
// Config (JSON, at the repo root; the default list ships next to this script as worker-heavy-imports.default.json and is always applied):
//   { "entries": ["apps/api/src/worker.ts"],                       // REQUIRED: the Worker entry files (zero entries is never green)
//     "aliases": { "@api/": "apps/api/src/" },                      // optional: path aliases to repo-relative prefixes
//     "heavy":   [ { "module": "x", "why": "..." }, { "file": "apps/api/src/lib/pdf/**", "why": "..." } ],   // optional: added to the default list
//     "allow":   [ { "module": "x", "reason": "..." } ] }          // optional: exemptions, each with a reason
// Exit 0 clean, 1 findings (`entry -> a -> b -> heavy: why`), 2 bad usage. Plain Node >= 20, no dependencies.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const norm = (p) => p.split('\\').join('/');

/** glob -> RegExp supporting `**`, `*`, `?`. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*'; // a trailing ** (src/pdf/**) matches everything below
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** The static module specifiers of a source text: `import ... from 'x'`, `import 'x'`, `export ... from 'x'`, `require('x')` at statement level. Type-only forms and dynamic import() are not returned. */
export function staticSpecifiers(src) {
  const text = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const out = [];
  const add = (spec) => spec && out.push(spec);
  for (const m of text.matchAll(/(?:^|[\n;])\s*import\s+(type\s+)?(?:[\w*${}\s,]+?\s+from\s+)?['"]([^'"]+)['"]/g)) if (!m[1]) add(m[2]);
  for (const m of text.matchAll(/(?:^|[\n;])\s*export\s+(type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s+from\s+['"]([^'"]+)['"]/g)) if (!m[1]) add(m[2]);
  for (const m of text.matchAll(/(?:^|[\n;])\s*(?:const|let|var)\s+[^=\n]+=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1]);
  return out;
}

function resolveLocal(root, fromFile, spec, aliases) {
  let base = null;
  for (const [prefix, target] of Object.entries(aliases)) if (spec.startsWith(prefix)) base = join(root, target, spec.slice(prefix.length));
  if (base === null && (spec.startsWith('./') || spec.startsWith('../'))) base = resolve(dirname(fromFile), spec);
  if (base === null) return null;
  const stripped = base.replace(/\.(?:m|c)?jsx?$/, '');
  for (const cand of [base, ...EXTS.map((e) => stripped + e), ...EXTS.map((e) => join(base, 'index' + e))]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  return null;
}

/** Walks the static graph of `entries` under `root`; returns { problems: [{entry, chain, why}], visited }. */
export function guardGraph(root, config, defaults = { heavy: [] }) {
  const aliases = config.aliases ?? {};
  const heavy = [...(defaults.heavy ?? []), ...(config.heavy ?? [])];
  const allowed = (config.allow ?? []).map((a) => a.module);
  const problems = [];
  if (!Array.isArray(config.entries) || config.entries.length === 0) {
    return { problems: [{ entry: '(config)', chain: [], why: 'no Worker entry is listed: zero entries is never green' }], visited: 0 };
  }
  let visited = 0;
  for (const entry of config.entries) {
    const abs = resolve(root, entry);
    if (!existsSync(abs)) {
      problems.push({ entry, chain: [], why: 'the entry file does not exist' });
      continue;
    }
    const seen = new Set();
    const walk = (file, chain) => {
      if (seen.has(file)) return;
      seen.add(file);
      visited++;
      const rel = norm(relative(root, file));
      const fileHit = heavy.find((h) => h.file && globToRegExp(h.file).test(rel));
      if (fileHit && chain.length > 0) problems.push({ entry, chain: [...chain, rel], why: fileHit.why ?? 'heavy file' });
      let src;
      try {
        src = readFileSync(file, 'utf8');
      } catch {
        return;
      }
      for (const spec of staticSpecifiers(src)) {
        const pkg = heavy.find((h) => h.module && (spec === h.module || spec.startsWith(h.module + '/')));
        if (pkg && !allowed.includes(pkg.module)) {
          problems.push({ entry, chain: [...chain, rel, spec], why: pkg.why ?? 'heavy module' });
          continue;
        }
        const next = resolveLocal(root, file, spec, aliases);
        if (next) walk(next, [...chain, rel]);
      }
    };
    walk(abs, []);
  }
  return { problems, visited };
}

export function loadConfig(root, configPath) {
  const p = resolve(root, configPath);
  if (!existsSync(p)) throw new Error(`config not found: ${configPath}`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

export function main(argv = process.argv.slice(2)) {
  const arg = (n, d) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : d);
  const root = resolve(arg('--root', '.'));
  let config;
  try {
    config = loadConfig(root, arg('--config', 'worker-heavy-imports.config.json'));
  } catch (err) {
    console.error(`worker-heavy-imports-guard: ${err.message}`);
    return 2;
  }
  const defaults = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'worker-heavy-imports.default.json'), 'utf8'));
  const { problems, visited } = guardGraph(root, config, defaults);
  for (const p of problems) console.log(`${p.entry}: ${p.chain.length ? p.chain.join(' -> ') + ' ' : ''}(${p.why}). Load it with a dynamic import() in the route that needs it.`);
  console.log(problems.length ? `FAIL: ${problems.length} static import(s) of a heavy module from a Worker entry` : `ok: ${visited} file(s) walked, no heavy module in the Worker's global scope`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && normalize(fileURLToPath(import.meta.url)) === normalize(process.argv[1])) process.exit(main());
