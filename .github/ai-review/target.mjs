#!/usr/bin/env node
// Ruling PR-TARGET-1: which PR does this `workflow_run` review, and what is the verdict? Runs from the default branch only.
// Nothing the pull request wrote is trusted: no artifact, no log, no run title, no conclusion of the request run. The head sha, head
// repository and head branch come from GitHub's own event; everything else is read from the GitHub API.
//   node target.mjs target    outputs mode (review | pass | fail | none), pr, reason, drop_label
//   node target.mjs verdict   turns the job results into one commit status `AI review` on the head; exit 1 unless it is a success
// Fail closed: an API error throws (the run goes red, no success status is written).
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decide as stampOn } from './size-stamp.mjs';

export const PASS_LABEL = 'ai-review-passed';
export const CONTEXT = 'AI review';
export const VERDICT_JOB = 'AI review verdict';

/** The one open PR into the default branch whose head is exactly the commit (and repository) GitHub says was pushed; null if none. */
export function findPr(run, pulls, defaultBranch) {
  return (
    pulls.find(
      p =>
        p.state === 'open' &&
        p.base.ref === defaultBranch &&
        p.head.sha === run.head_sha &&
        p.head.repo?.full_name === run.head_repository?.full_name
    ) ?? null
  );
}

/** When this head first reached this branch: GitHub's earliest pull_request run for it (the request run itself is one of them). */
export function headFirstSeen(run, runs) {
  const times = runs
    .filter(
      r =>
        r.event === 'pull_request' &&
        r.head_sha === run.head_sha &&
        r.head_branch === run.head_branch &&
        r.head_repository?.full_name === run.head_repository?.full_name
    )
    .map(r => Date.parse(r.created_at));
  return Math.min(Date.parse(run.created_at), ...times);
}

/**
 * A person put `ai-review-passed` on the PR and it is still there. A bot's label (any workflow token) never counts. A label belongs to the PR, not
 * to a commit, so it is only the request: WHICH commit was approved is said by the controller stamp on that exact sha (size-stamp.mjs).
 */
export function labelledByPerson(pr, issueEvents) {
  if (!pr.labels.some(l => l.name === PASS_LABEL)) return false;
  const last = issueEvents
    .filter(e => (e.event === 'labeled' || e.event === 'unlabeled') && e.label?.name === PASS_LABEL)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .at(-1);
  return last?.event === 'labeled' && last.actor?.type === 'User';
}

/**
 * statuses: the commit statuses of exactly run.head_sha. openPulls: open PRs into the default branch (read for a fork only).
 * earlier: verdict jobs of earlier runs of THIS workflow on this head, [{conclusion, completed_at}].
 * rerun: a person re-ran the request or the review, so an earlier verdict does not stand.
 */
export function decide({ run, repo, pr, issueEvents, statuses, openPulls = [], earlier, rerun }) {
  if (run.event !== 'pull_request') return { mode: 'none', reason: 'unrecognized review request' };
  if (!pr) return { mode: 'none', reason: 'no open pull request into the default branch has this head' };
  const fork = run.head_repository?.full_name !== repo;
  // the status belongs to the commit, so a commit that is also the head of our own PR gets its verdict from that PR alone
  const ours = openPulls.find(p => p.head.sha === run.head_sha && p.head.repo?.full_name === repo);
  if (fork && ours) return { mode: 'none', reason: `#${ours.number} of this repository has the same head and decides` };
  if (labelledByPerson(pr, issueEvents) && stampOn(statuses).pass)
    return { mode: 'pass', reason: 'a maintainer approved exactly this commit (controller stamp + ai-review-passed)' };
  if (fork)
    return {
      mode: 'fail',
      reason: 'fork PR: a maintainer must review this commit, stamp it (controller/review), then add ai-review-passed',
      dropLabel: true,
    };
  if (pr.draft) return { mode: 'none', reason: 'draft: reviewed when it is marked ready' };
  const last = earlier
    .filter(j => j.conclusion === 'success' || j.conclusion === 'failure')
    .sort((a, b) => Date.parse(a.completed_at) - Date.parse(b.completed_at))
    .at(-1);
  if (last && !rerun)
    return last.conclusion === 'success'
      ? { mode: 'pass', reason: 'this head already passed the review' }
      : { mode: 'fail', reason: 'this head already failed the review; push a fix or re-run the review' };
  return { mode: 'review', reason: 'review this head' };
}

/** The final state from the job results. Only the two complete, successful paths are a success. */
export function verdict({ mode, reason, classify, risky, review }) {
  if (mode === 'pass') return { state: 'success', description: reason };
  if (mode === 'fail') return { state: 'failure', description: reason };
  if (mode === 'review' && classify === 'success') {
    if (risky === 'false' && review === 'skipped')
      return { state: 'success', description: 'docs, markdown or new tests only: no review needed' };
    if (risky === 'true' && review === 'success')
      return { state: 'success', description: 'no critical findings on this head' };
  }
  return {
    state: 'failure',
    description: `not passed (classify ${classify || 'missing'}, review ${review || 'missing'})`,
  };
}

const env = process.env;
async function api(path, init = {}) {
  const r = await fetch(`${env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> HTTP ${r.status}`);
  return r.json();
}
async function pages(path, pick = x => x) {
  const out = [];
  for (let page = 1; ; page++) {
    const items = pick(await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`));
    out.push(...items);
    if (items.length < 100) return out;
  }
}
const setStatus = (sha, state, description) =>
  api(`/statuses/${sha}`, {
    method: 'POST',
    body: JSON.stringify({
      state,
      context: CONTEXT,
      description: description.slice(0, 140),
      target_url: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
    }),
  });

async function target(event) {
  const run = event.workflow_run;
  if (run.event !== 'pull_request') {
    appendFileSync(env.GITHUB_OUTPUT, 'mode=none\n');
    return;
  }
  const head = `${run.head_repository?.owner?.login}:${run.head_branch}`;
  const pulls = await pages(`/pulls?state=open&head=${encodeURIComponent(head)}`);
  const pr = findPr(run, pulls, event.repository.default_branch);
  let issueEvents = [];
  let statuses = [];
  let openPulls = [];
  const earlier = [];
  if (pr) {
    issueEvents = await pages(`/issues/${pr.number}/events`);
    statuses = await pages(`/commits/${run.head_sha}/statuses`);
    if (run.head_repository?.full_name !== env.GITHUB_REPOSITORY)
      openPulls = await pages(`/pulls?state=open&base=${encodeURIComponent(event.repository.default_branch)}`);
    const runs = await pages(`/actions/runs?event=pull_request&head_sha=${run.head_sha}`, x => x.workflow_runs);
    const since = new Date(headFirstSeen(run, runs)).toISOString().slice(0, 19) + 'Z';
    // run-name of ai-review.yml is written by the default branch's file, so a PR cannot produce a run that matches here
    const own = await pages(
      `/actions/workflows/ai-review.yml/runs?event=workflow_run&created=${encodeURIComponent(`>=${since}`)}`,
      x => x.workflow_runs
    );
    for (const r of own.filter(
      r =>
        r.display_title === `AI review ${run.head_repository?.full_name} ${run.head_sha}` &&
        String(r.id) !== env.GITHUB_RUN_ID
    ))
      earlier.push(
        ...(await pages(`/actions/runs/${r.id}/jobs`, x => x.jobs)).filter(j => j.name === VERDICT_JOB)
      );
  }
  const rerun = Number(env.GITHUB_RUN_ATTEMPT) > 1 || run.run_attempt > 1;
  const d = decide({ run, repo: env.GITHUB_REPOSITORY, pr, issueEvents, statuses, openPulls, earlier, rerun });
  // pending at once: the merge gate waits for an unfinished status instead of not seeing one
  if (d.mode === 'review') await setStatus(run.head_sha, 'pending', 'review running');
  console.log(`${d.mode}: ${d.reason}${pr ? ` (#${pr.number})` : ''}`);
  appendFileSync(
    env.GITHUB_OUTPUT,
    `mode=${d.mode}\nreason=${d.reason}\npr=${pr?.number ?? ''}\nhead=${run.head_sha}\ndrop_label=${d.dropLabel === true}\n`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  if (process.argv[2] === 'target') await target(event);
  else if (process.argv[2] === 'verdict') {
    const head = env.HEAD ?? event.workflow_run?.head_sha;
    if (!/^[a-f0-9]{40}$/.test(head ?? '')) throw new Error('Missing exact review head');
    const v = verdict({
      mode: env.MODE,
      reason: env.REASON,
      classify: env.CLASSIFY,
      risky: env.RISKY,
      review: env.REVIEW,
    });
    await setStatus(head, v.state, v.description);
    console.log(`${v.state}: ${v.description}`);
    process.exit(v.state === 'success' ? 0 : 1);
  } else throw new Error('usage: target.mjs target|verdict');
}
