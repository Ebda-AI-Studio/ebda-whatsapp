# Ruling CHAT-HOST-1

**Decision:** `chat.ebda.app` is the canonical host for Ebda Chat's browser pages. `wa.ebda.app` keeps answering every machine endpoint with no redirect, and 301s only an allow-listed set of page paths to the same path on `chat.ebda.app`, once `CHAT_CANONICAL_HOST` and `CHAT_LEGACY_HOST` are set.

**Evidence:** Ahmad approved the move 2026-11-30. Webhooks (`/meta/*`, `/kashier/*`), `/api/v1/*`, `/internal/*`, `/health`, `/t/*` and `/proof/*` are called by services that do not follow a redirect on POST; the redirect is therefore an allow-list of pages (`src/core/canonical-host.ts`), not a deny-list of machine paths, and `test/canonical-host.test.ts` pins both halves. `/auth/callback` stays on the legacy host so a sign-in started there still lands.

**Cost if wrong:** if the flag is set before `chat.ebda.app` serves this Worker, the Store's old `chat` to `wa` redirect and this redirect loop; the plan orders the steps and the rollback is unsetting the two vars (redirects are cached for 5 minutes only).

Rollout order and rollback: the 2026-11-30 chat canonical host plan (kept with the Ebda business papers, not in this repo).
