#!/usr/bin/env node
/**
 * deploy-change-label.mjs - a PR needs the `deploy-change` label only when it touches MONEY, AUTH, a DESTRUCTIVE MIGRATION or DELETES
 * INFRASTRUCTURE (Decision 7 / canon D07-008, Ruling DEPLOY-LABEL-1; it replaces the old "edits a deploy file" trigger of DEPLOY-PARITY-1 /
 * WA-DEPLOY-2). Everything else auto-deploys on green. The path list is ONE file: scripts/ci/deploy-change-paths.json.
 * Usage: node scripts/ci/deploy-change-label.mjs --base <sha> --labels '<json array>'
 * Exit 0 ok / not applicable, 1 = a protected change and the label is missing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LABEL = 'deploy-change';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG = JSON.parse(readFileSync(path.join(here, 'deploy-change-paths.json'), 'utf8'));
const re = list => (Array.isArray(list) ? list : [list]).map(x => new RegExp(x));
const any = (list, f) => re(list).some(r => r.test(f));

/**
 * A change: { file, status } (A/M/D). Returns [{ file, kind }] where kind is money | auth | destructive-migration | infra-delete.
 * readAdded(file) = the file's text (a NEW migration); addedLines(file) / removedLines(file) = the diff's + / - lines for that file.
 */
export function protectedChanges(changes, readAdded = () => '', removedLines = () => '', addedLines = () => '') {
  const out = [];
  const destructive = new RegExp(CONFIG.destructiveMigration.statement, 'i');
  for (const { file, status } of changes) {
    if (any(CONFIG.testFile, file)) continue;
    if (status === 'D') {
      if (any(CONFIG.infraDelete.deletedFiles, file)) out.push({ file, kind: 'infra-delete' });
      continue;
    }
    if (any(CONFIG.money, file)) out.push({ file, kind: 'money' });
    if (any(CONFIG.auth, file)) out.push({ file, kind: 'auth' });
    for (const r of CONFIG.authDiffLines ?? [])
      if (new RegExp(r.file).test(file) && new RegExp(r.lines, 'i').test(`${addedLines(file)}\n${removedLines(file)}`)) out.push({ file, kind: 'auth' });
    if (status === 'A' && any(CONFIG.destructiveMigration.paths, file) && destructive.test(readAdded(file)))
      out.push({ file, kind: 'destructive-migration' });
    // Durable Object migrations are an array in TypeScript: only the lines this PR ADDS count.
    if (any(CONFIG.destructiveMigration.doMigrationFiles, file) && destructive.test(addedLines(file)))
      out.push({ file, kind: 'destructive-migration' });
    if (
      status === 'M' &&
      /(^|\/)wrangler[^/]*\.(jsonc|json|toml)$/.test(file) &&
      new RegExp(CONFIG.infraDelete.removedWranglerLines).test(removedLines(file))
    )
      out.push({ file, kind: 'infra-delete' });
  }
  return out;
}

export function check(changes, labels, readAdded, removedLines, addedLines) {
  const changed = protectedChanges(changes, readAdded, removedLines, addedLines);
  if (changed.length === 0) return { ok: true, changed };
  return { ok: labels.includes(LABEL), changed };
}

// A git hook exports GIT_DIR, which would point these calls at the wrong repo.
const cleanEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));

/**
 * The PR's OWN changes. On pull_request CI, HEAD is a merge commit of the PR head into the CURRENT base, so diffing the event's (possibly
 * stale) base sha pulls main's later commits into the list. For a merge commit diff its parents (HEAD^1...HEAD^2 = merge-base..PR head);
 * otherwise (push/local) fall back to base...HEAD.
 */
export function diffRange(cwd, base) {
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv() });
  const parents =
    git(['rev-list', '--parents', '-n', '1', 'HEAD']).split('\n')[0]?.split(' ').slice(1) ?? [];
  return parents.length === 2 ? 'HEAD^1...HEAD^2' : `${base}...HEAD`;
}

/** Returns [{ file, status }] (status A/M/D; renames count as A + D). */
export function changedFiles(cwd, base) {
  const range = diffRange(cwd, base);
  const out = execFileSync('git', ['diff', '--name-status', '--no-renames', range], {
    cwd,
    encoding: 'utf8',
    env: cleanEnv(),
  });
  return out
    .split('\n')
    .filter(Boolean)
    .map(l => {
      const [status, ...f] = l.split('\t');
      return { file: f.join('\t'), status: status[0] };
    });
}

function main(argv) {
  const val = k => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : undefined);
  const base = val('base');
  const labels = JSON.parse(val('labels') || '[]');
  const root = path.resolve(here, '..', '..');
  const changes = changedFiles(root, base);
  const range = diffRange(root, base);
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: cleanEnv() });
  const readAdded = f => readFileSync(path.join(root, f), 'utf8');
  const diffLines = (f, sign) =>
    git(['diff', '-U0', range, '--', f])
      .split('\n')
      .filter(l => l.startsWith(sign) && !l.startsWith(sign.repeat(3)))
      .join('\n');
  const r = check(changes, labels, readAdded, f => diffLines(f, '-'), f => diffLines(f, '+'));
  if (!r.ok) {
    console.error(
      `::error::this PR touches ${[...new Set(r.changed.map(c => c.kind))].join(' / ')} (${r.changed.map(c => c.file).join(', ')}) and has no "${LABEL}" label. Add the label after a human has read the diff. Only money, auth, destructive migrations and infra deletes need it (scripts/ci/deploy-change-paths.json).`
    );
    return 1;
  }
  console.log(
    r.changed.length
      ? `protected change labelled "${LABEL}": ${r.changed.map(c => `${c.kind}:${c.file}`).join(', ')}`
      : 'no money / auth / destructive-migration / infra-delete change'
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)));
