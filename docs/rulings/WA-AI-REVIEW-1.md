# Ruling WA-AI-REVIEW-1 - ebda-whatsapp gets the same independent AI review gate as ebda-store (2026-11-17, updated 2026-12-22)

Evidence: `ebda-whatsapp` had no AI review workflow, so a PR could merge on CI alone. The port of 2026-11-17 ran on `pull_request_target`. GitHub now blocks that event on public repositories: the last good run was on 2026-12-02 and every run since 2026-12-07 ended at startup.

Decision: port the Store's design (its Ruling PR-TARGET-1). The GitHub policy that blocks `pull_request_target` stays on.

- `ai-review-request.yml` (`pull_request`, no rights, no secret, no checkout) only announces a change. `ai-review.yml` (`workflow_run`) runs from the default branch, looks the PR up through the API and reads its diff as data.
- The verdict is the commit status `AI review` on the head. The credential is in one job, which excludes forks. One run at a time per head.
- An approval by hand counts for one commit: first the `controller/review` or `controller/money-review` status on that sha, then the label `ai-review-passed`. The label alone no longer approves.
- Classification stays fail-closed (`risky-paths.mjs`, unchanged). The size stamp over 400 KB is unchanged.
- The reviewer now answers through `--json-schema` (`verdict.mjs`, `verdict.schema.json`). `prompt.md` gains the Store's three lines about the answer's form; the review rules are unchanged.

Left out on purpose: the Store's protected-review mode and with it the `pull_request_review` trigger. It needs scripts and a policy this repository does not have, and whose approval counts is the owner's decision.

Pinned by `test/ai-review-gate.test.ts`.

Not verified until it is on `main`: GitHub starts `workflow_run` only from the default branch. The first pull request after the merge must show the `AI review` status. The credential was last used here on 2026-12-02. Cost if wrong: the status is missing or red, so a PR waits; nothing passes by itself. A missing status does not block a merge yet.
