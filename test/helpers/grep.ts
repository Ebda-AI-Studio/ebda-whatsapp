import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SKIP_DIRS = new Set(['node_modules', '.git', '.wrangler', 'dist', 'coverage', '.superpowers']);
// Files that must name the banned strings in order to ban them.
// vendor/studio is the Store's shared studio-pages renderer + brand, byte-identical and sha-pinned (test/vendored-artifacts.test.ts): its text is the Store's, not ours to edit.
// scripts/foundation/merge-gate.sh is a sha-pinned foundation copy (foundation.lock.json); one comment in it contains a word the legacy-brand regex matches, and we cannot edit it.
// scripts/foundation/gitleaks-scan.sh: the same, one comment says how colour is switched off.
// scripts/foundation/headers-live.{mjs,policy.json} are sha-pinned foundation copies too; a CSP word in them matches the legacy-brand regex.
const ALLOW = [/^vendor\/studio\//, /^scripts\/foundation\/merge-gate\.sh$/, /^scripts\/foundation\/gitleaks-scan\.sh$/, /^scripts\/foundation\/headers-live\.(mjs|policy\.json)$/, /^test\/guards\.test\.ts$/, /^CLAUDE\.md$/, /^docs\/plans\//];

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
}

// A lockfile checksum is random base64: it can spell a banned word by chance (rolldown's 1.5.1 musl binary does). Only the checksum is
// dropped; a package name or URL on any line is still read.
export const withoutChecksums = (line: string): string => line.replace(/"integrity": "sha(?:1|256|384|512)-[A-Za-z0-9+/=]+"/g, '');

/** Returns `path:line` for every line under `sub` (repo-relative) that matches `re`. */
export function findMatches(re: RegExp, sub = '.'): string[] {
  const files: string[] = [];
  walk(join(ROOT, sub), files);
  const hits: string[] = [];
  for (const f of files) {
    const rel = relative(ROOT, f);
    if (ALLOW.some((a) => a.test(rel))) continue;
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (re.test(withoutChecksums(line))) hits.push(`${rel}:${i + 1}`);
    });
  }
  return hits;
}
