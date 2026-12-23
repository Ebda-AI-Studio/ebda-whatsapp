// isMain(import.meta.url): is this module the script node was started with? The ONE place that decides it.
// node resolves symlinks for import.meta.url but not for process.argv[1], so comparing the two by hand is false for a
// script started through a symlinked path: it does nothing and exits 0, and a check that did nothing reads as passed.
// ops/is-main.mjs is a byte-for-byte copy of os/ops/lib/is-main.mjs, so it travels with the scripts copied out of ops/ (no symlink: the
// upload tool cannot send one). test/is-main-copy.test.ts keeps the two equal.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function isMain(url) {
  const entry = process.argv[1];
  if (!entry) return false;
  let started;
  try {
    started = realpathSync(entry);
  } catch (e) {
    if (e.code === 'ENOENT') return false; // `node -e` or stdin: the argument is no script
    throw e; // any other failure must be loud, never "not the main file"
  }
  return started === realpathSync(fileURLToPath(url));
}
