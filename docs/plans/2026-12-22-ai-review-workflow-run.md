# Plan: the AI review runs again, without `pull_request_target` (2026-12-22)

Status: built (2026-12-22), waiting for review and the owner's approval. One change from the table below: no `pull_request_review` trigger,
because the Store's protected-review mode that uses it is not ported (`docs/rulings/WA-AI-REVIEW-1.md`).

- **Must work:** every pull request gets an AI review verdict on its exact head.
- **Flows exercised:** same-repo PR, docs-only PR, fork PR, diff over 400 KB, approval by hand, new push during a review.
- **Must not change:** the reviewer's rules (`prompt.md`), what counts as risky (`risky-paths.mjs`), the runners, any product code.
- **Done:** a pull request opened after the merge carries the commit status `AI review`, written by a run on `main`.

## Why

GitHub blocks `pull_request_target` on public repositories by default. `ai-review.yml` uses only that event. Its last good run was on
2026-12-02; every run since 2026-12-07 ended at startup, which leaves no check on the pull request. `main` has no required status checks
in its GitHub rulesets, so nothing on GitHub's side stops a pull request that was never reviewed.

## Design (the Store's Ruling PR-TARGET-1)

| Part | Event | Rights | Job |
| --- | --- | --- | --- |
| `ai-review-request.yml` (new) | `pull_request`, `pull_request_review` | none, no checkout | only announces "this pull request changed" |
| `ai-review.yml` (rewritten) | `workflow_run` of the request | per job, smallest set | runs from `main`, finds the pull request through the API, reviews the diff as data |

1. The head sha, branch and repository come from GitHub's event, never from an artifact or a value the pull request wrote.
2. The job with `CLAUDE_CODE_OAUTH_TOKEN` runs only when the head repository is this repository. Pull request code is never checked out.
3. The result is a commit status `AI review` on the head, because a `workflow_run` run does not appear as a check on the pull request.
4. One run at a time per head, never cancelled.
5. The policy block in GitHub stays on. Allowing the event would remove a protection.

## Behaviour that changes for people

An approval by hand becomes valid for one commit only: first the `controller/review` or `controller/money-review` status on the exact
sha, then the label `ai-review-passed`. Today the label alone is enough.

## Files

- New: `.github/workflows/ai-review-request.yml`, `.github/ai-review/target.mjs`, `verdict.mjs`, `verdict.schema.json`.
- Rewritten: `.github/workflows/ai-review.yml`. `review.mjs` and `size-stamp.mjs` only where the Store's versions differ for this change.
- Kept: this repository's `risky-paths.mjs` and `prompt.md`, unless the comparison with the Store shows a needed fix.
- `test/ai-review-gate.test.ts`: it pins the old event today, so it changes first and must fail on the old workflow. New pins: no
  workflow uses `pull_request_target`; the request has empty permissions and no checkout; the secret appears in one job only, and that job
  excludes forks; every checkout uses the default branch.
- `docs/rulings/WA-AI-REVIEW-1.md`: records the new event and the changed approval by hand.

## Not in this change

Making a missing `AI review` status block a merge. First the workflow has to be seen working from `main`, as in the Store.

## Risks

- **It cannot be proven before the merge.** GitHub starts `workflow_run` only from the default branch, so this pull request gets no AI
  review itself. It needs an independent review, and the first pull request after it is the live proof.
- **It is the one workflow that holds the review credential.** A mistake in the fork condition would expose it, so that condition is
  pinned by a test.
- **If it is wrong** the status is missing, which is the situation today. Going back is a revert of one pull request.

## Open before the code

- Read the Store's `target.mjs` and compare the four shared scripts with this repository's copies.
- Confirm the credential still works: this repository can see the secret, but it was last used here on 2026-12-02.
