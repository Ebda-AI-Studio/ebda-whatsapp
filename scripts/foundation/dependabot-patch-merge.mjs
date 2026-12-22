#!/usr/bin/env node
// Patch updates from Dependabot, taken THROUGH the merge gate (canon D07-014, D09-058). It adds no permission and skips no check: it only picks the
// PRs and calls merge-gate.sh, which still wants green CI and the independent review on the head, and Ahmad's approval on sensitive paths.
//   node dependabot-patch-merge.mjs --gate <the repo's own merge-gate wrapper> [--repo OWNER/NAME] [--apply]
// --gate is required: a product's own wrapper can be stricter than the shared gate. Without --apply the gate runs with --dry-run (nothing is merged).
// Picked: open, not a draft, every commit by Dependabot, every listed update semver-patch, only dependency manifests and lockfiles changed.
// Anything unreadable is left alone (fail closed). Exit 0 = ran, 1 = a gate call did not pass, 2 = usage or the PRs could not be listed.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BOT = /^(app\/)?dependabot(\[bot\])?$/;
const DEPENDENCY_FILE = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Dockerfile(\.[\w-]+)?)$/;

/** null = a patch-only Dependabot PR; otherwise why it is left alone */
export function skipReason(pr) {
  if (pr.isDraft) return 'draft';
  const commits = pr.commits ?? [];
  if (!commits.length) return 'no commits listed';
  if (!commits.every((c) => c.authors?.length && c.authors.every((a) => BOT.test(a.login ?? '')))) return 'a commit is not by Dependabot';
  for (const c of commits) {
    const body = c.messageBody ?? '';
    const listed = body.match(/^- dependency-name:/gm)?.length ?? 0;
    const patch = body.match(/^\s+update-type: ['"]?version-update:semver-patch['"]?\s*$/gm)?.length ?? 0;
    if (!listed || listed !== patch) return 'not every update is a patch';
  }
  const files = pr.files ?? [];
  if (!files.length || files.length !== pr.changedFiles) return 'file list incomplete';
  if (!files.every((f) => DEPENDENCY_FILE.test(f.path))) return 'changes a file that is not a dependency manifest';
  return null;
}

function main(argv) {
  let repo = '';
  let apply = false;
  let gate = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo') repo = argv[++i];
    else if (argv[i] === '--gate') gate = argv[++i];
    else if (argv[i] === '--apply') apply = true;
    else {
      console.error(`dependabot-patch-merge: unknown argument ${argv[i]}`);
      return 2;
    }
  }
  if (!gate) {
    console.error('dependabot-patch-merge: --gate <merge-gate wrapper of this repo> is required');
    return 2;
  }
  const at = repo ? ['--repo', repo] : [];
  let prs;
  try {
    const fields = 'number,headRefOid,isDraft,commits,files,changedFiles';
    prs = JSON.parse(execFileSync('gh', ['pr', 'list', ...at, '--author', 'app/dependabot', '--state', 'open', '--limit', '50', '--json', fields], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  } catch (e) {
    console.error(`dependabot-patch-merge: could not list the PRs: ${e.message.split('\n')[0]}`);
    return 2;
  }
  let failed = 0;
  for (const pr of prs) {
    const why = skipReason(pr);
    if (why) {
      console.log(`#${pr.number} left alone: ${why}`);
      continue;
    }
    console.log(`#${pr.number} patch only: merge gate${apply ? '' : ' (dry run)'}`);
    const r = spawnSync('bash', [gate, String(pr.number), pr.headRefOid, ...at, '--max-wait-min', '1', ...(apply ? [] : ['--dry-run'])], { stdio: 'inherit' });
    if (r.status !== 0) failed++;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
