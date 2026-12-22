import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without types
import { isRisky, riskyPaths } from '../.github/ai-review/risky-paths.mjs';
// @ts-expect-error plain .mjs without types
import { decide, findPr, verdict } from '../.github/ai-review/target.mjs';
// @ts-expect-error plain .mjs without types
import { parseVerdict } from '../.github/ai-review/verdict.mjs';

// Ruling WA-AI-REVIEW-1: every PR to ebda-whatsapp is reviewed by an independent AI gate (the Store's, Ruling PR-TARGET-1),
// because the review-gated merge rule needs a verdict that something other than the author sets. The gate runs from the DEFAULT
// branch (`workflow_run`); `pull_request_target` is blocked by GitHub on public repositories and must not come back.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const wf = read('.github/workflows/ai-review.yml');
const code = (text: string) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const job = (id: string, next?: string) => wf.slice(wf.indexOf(`\n  ${id}:\n`), next ? wf.indexOf(`\n  ${next}:\n`) : undefined);

describe('ai-review classifier (fail closed: only docs, markdown and NEWLY ADDED tests are exempt)', () => {
  it('exempts markdown and docs/ whatever the status', () => {
    for (const p of ['README.md', 'docs/plans/x.md', 'docs/img/a.png'])
      for (const st of ['A', 'M', 'D']) expect(isRisky(p, st), `${st} ${p}`).toBe(false);
  });
  it('exempts a newly ADDED test file', () => {
    for (const p of ['test/new-feature.test.ts', 'web/src/x.test.tsx']) expect(isRisky(p, 'A'), p).toBe(false);
  });
  it("a MODIFIED, DELETED or unknown-status test is risky: this repo's safety guards are test files", () => {
    for (const f of ['test/guards.test.ts', 'test/consent.test.ts', 'test/request-guards.test.ts', 'test/ai-mask-guard.test.ts'])
      for (const st of ['M', 'D', '?']) expect(isRisky(f, st), `${st} ${f}`).toBe(true);
  });
  it('requires review for the money, consent, auth and data paths of this repo', () => {
    for (const p of ['src/core/billing.ts', 'src/routes/webhook.ts', 'src/core/consent.ts', 'migrations/0021_x.sql', 'wrangler.jsonc', 'src/env.ts'])
      expect(isRisky(p, 'A'), p).toBe(true);
  });
  it('requires review for the gate itself and CI, so the gate cannot be edited to pass', () => {
    for (const p of ['.github/ai-review/review.mjs', '.github/ai-review/prompt.md', '.github/workflows/ai-review.yml', '.github/workflows/ci.yml', 'package.json'])
      expect(isRisky(p, 'A'), p).toBe(true);
  });
  it('does not let a docs/ or test-looking name smuggle code through', () => {
    for (const p of ['docs/build.mjs', 'src/core/contest.ts', 'src/core/test-utils.ts']) expect(isRisky(p, 'A'), p).toBe(true);
  });
  it('parses git --name-status lines', () => {
    expect(riskyPaths(['A\tREADME.md', 'A\ta.test.ts', ''])).toEqual([]);
    expect(riskyPaths(['M\ttest/guard.test.ts', 'A\ttest/new.test.ts', 'A\tsrc/x.ts'])).toEqual(['test/guard.test.ts', 'src/x.ts']);
  });
});

describe('the workflows', () => {
  it('no workflow uses pull_request_target', () => {
    const dir = new URL('../.github/workflows/', import.meta.url);
    for (const f of readdirSync(dir)) expect(code(readFileSync(new URL(f, dir), 'utf8')), f).not.toMatch(/pull_request_target/);
  });
  it('the request half has no rights, no secret and no checkout', () => {
    const request = code(read('.github/workflows/ai-review-request.yml'));
    expect(request).toMatch(/^permissions: \{\}$/m);
    expect(request).not.toMatch(/uses:|secrets\.|github\.token|^\s+permissions:\s*$/m);
    expect(request).toMatch(/^  pull_request:$/m);
  });
  it('the gate starts from the request by its exact name, and names each run the way target.mjs looks it up', () => {
    const name = /^name: (.*)$/m.exec(read('.github/workflows/ai-review-request.yml'))?.[1];
    expect(wf).toContain(`workflows: ['${name}']`);
    expect(wf).toContain('run-name: AI review ${{ github.event.workflow_run.head_repository.full_name }} ${{ github.event.workflow_run.head_sha }}');
    expect(read('.github/ai-review/target.mjs')).toContain('`AI review ${run.head_repository?.full_name} ${run.head_sha}`');
  });
  it('every checkout takes the default branch, and every job is on the light runners', () => {
    expect((wf.match(/uses: actions\/checkout@/g) ?? []).length).toBe(4);
    expect((wf.match(/ref: \$\{\{ github\.event\.repository\.default_branch \}\}/g) ?? []).length).toBe(4);
    const runs = wf.match(/^\s+runs-on: .*$/gm) ?? [];
    expect(runs.length).toBe(4);
    for (const r of runs) expect(r).toContain("fromJSON(vars.EBDA_LIGHT_RUNS_ON || vars.EBDA_RUNS_ON || '[\"ubuntu-24.04\"]')");
  });
  it('the credential is in the review job only, and that job excludes forks', () => {
    const review = job('review', 'verdict');
    expect(review).toMatch(/secrets\.CLAUDE_CODE_OAUTH_TOKEN/);
    expect(wf.replace(review, '')).not.toMatch(/secrets\./);
    expect(review).toMatch(/if: github\.event\.workflow_run\.head_repository\.full_name == github\.repository && /);
  });
  it('one run at a time per head, never cancelled', () => {
    expect(wf).toMatch(/group: ai-review-\$\{\{ github\.event\.workflow_run\.head_repository\.full_name \}\}-\$\{\{ github\.event\.workflow_run\.head_sha \}\}\n\s+cancel-in-progress: false/);
  });
  it('400 KB fails, and the diff is read by name-status', () => {
    expect(wf).not.toMatch(/head -c/);
    expect(wf).toMatch(/-ge 400000/);
    expect(wf).toMatch(/git diff --name-status --no-renames/);
  });
  it('Ruling AI-REVIEW-LABEL-1: only a real critical verdict (or a new fork head) may remove ai-review-passed', () => {
    expect(job('classify', 'review')).not.toMatch(/remove-label ai-review-passed/);
    const review = job('review', 'verdict');
    const step = review.slice(review.indexOf('- name: Drop ai-review-passed'), review.indexOf('- name: Label ai-review-passed'));
    expect(step).toMatch(/if: always\(\) && steps\.gate\.outputs\.verdict == 'critical'/);
    expect([...wf.matchAll(/--remove-label ai-review-passed/g)].length).toBe(2);
    expect(read('.github/ai-review/review.mjs')).toMatch(/verdict=critical/);
  });
  it('Ruling AI-REVIEW-HANG-1: the reviewer call is bounded and retried once, and two attempts fit inside the job timeout', () => {
    const step = wf.slice(wf.indexOf('- name: Review the diff'), wf.indexOf('- name: Post findings and gate'));
    expect(step).toMatch(/timeout (\d+) claude -p/);
    expect(step).toMatch(/for attempt in 1 2; do/);
    expect(step.trimEnd()).toMatch(/exit 1$/);
    const per = Number(/timeout (\d+) claude -p/.exec(step)?.[1]);
    const jobTimeout = Number(/timeout-minutes:\s*(\d+)/.exec(job('review', 'verdict'))?.[1]);
    expect(2 * per).toBeLessThan(jobTimeout * 60 - 120);
  });
});

const repo = 'Ebda-AI-Studio/ebda-whatsapp';
const sha = 'a'.repeat(40);
const run = (from = repo) => ({ event: 'pull_request', head_sha: sha, head_repository: { full_name: from } });
const pr = (over: Record<string, unknown> = {}, from = repo) => ({
  number: 7, state: 'open', draft: false, labels: [] as { name: string }[], base: { ref: 'main' }, head: { sha, repo: { full_name: from } }, ...over,
});
const labelled = { labels: [{ name: 'ai-review-passed' }] };
const byPerson = [{ event: 'labeled', label: { name: 'ai-review-passed' }, actor: { type: 'User' }, created_at: '2026-12-22T00:00:00Z' }];
const stamp = [{ context: 'controller/review', state: 'success', creator: { login: 'voidengineer-911' }, created_at: '2026-12-22T00:00:00Z' }];
const base = { repo, issueEvents: [], statuses: [], earlier: [], rerun: false };

describe('which verdict a head gets', () => {
  it('only the open PR into the default branch with exactly this head', () => {
    expect(findPr(run(), [pr()], 'main')?.number).toBe(7);
    expect(findPr(run(), [pr({ state: 'closed' }), pr({ base: { ref: 'other' } }), pr({}, 'x/fork')], 'main')).toBeNull();
    expect(decide({ ...base, run: run(), pr: null }).mode).toBe('none');
    expect(decide({ ...base, run: { ...run(), event: 'push' }, pr: pr() }).mode).toBe('none');
  });
  it('a ready PR of this repository is reviewed; a draft waits', () => {
    expect(decide({ ...base, run: run(), pr: pr() }).mode).toBe('review');
    expect(decide({ ...base, run: run(), pr: pr({ draft: true }) }).mode).toBe('none');
  });
  it('a fork is never reviewed with the credential: red, and the label is dropped', () => {
    const d = decide({ ...base, run: run('x/fork'), pr: pr({}, 'x/fork') });
    expect(d).toMatchObject({ mode: 'fail', dropLabel: true });
  });
  it('an approval by hand needs the stamp on this commit AND the label from a person', () => {
    const args = { ...base, run: run(), pr: pr(labelled) };
    expect(decide({ ...args, issueEvents: byPerson, statuses: stamp }).mode).toBe('pass');
    expect(decide({ ...args, issueEvents: byPerson }).mode).toBe('review');
    expect(decide({ ...args, statuses: stamp }).mode).toBe('review');
  });
  it('an earlier verdict on this head stands unless a person re-runs', () => {
    const earlier = [{ conclusion: 'failure', completed_at: '2026-12-22T00:00:00Z' }];
    expect(decide({ ...base, run: run(), pr: pr(), earlier }).mode).toBe('fail');
    expect(decide({ ...base, run: run(), pr: pr(), earlier, rerun: true }).mode).toBe('review');
  });
  it('only the complete paths are a success', () => {
    const state = (v: Record<string, string>) => verdict({ reason: 'r', ...v }).state;
    expect(state({ mode: 'pass' })).toBe('success');
    expect(state({ mode: 'review', classify: 'success', risky: 'false', review: 'skipped' })).toBe('success');
    expect(state({ mode: 'review', classify: 'success', risky: 'true', review: 'success' })).toBe('success');
    const failures: Record<string, string>[] = [
      { mode: 'fail' },
      { mode: 'review', classify: 'failure', risky: 'false', review: 'skipped' },
      { mode: 'review', classify: 'success', risky: 'true', review: 'skipped' },
      { mode: 'review', classify: 'success', risky: 'true', review: 'cancelled' },
      { mode: 'protected', classify: 'success' },
    ];
    for (const v of failures) expect(state(v), JSON.stringify(v)).toBe('failure');
  });
  it('the model answer counts only as a full verdict', () => {
    expect(parseVerdict({ structured_output: { summary: 'ok', findings: [] } }).ok).toBe(true);
    expect(parseVerdict({ result: '{"findings":[]}' }).ok).toBe(false);
    expect(parseVerdict({ is_error: true, structured_output: { summary: 'ok', findings: [] } }).ok).toBe(false);
    expect(parseVerdict({ result: 'no json' }).ok).toBe(false);
  });
});
