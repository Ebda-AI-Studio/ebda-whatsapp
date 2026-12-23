#!/usr/bin/env bash
# The ONE way to merge a PR into an Ebda repo: ops/merge-gate.sh <pr> <expected-head-sha> [options]
#
# WHY. #223 was merged 6 s after creation with ZERO checks; `gh pr merge` happily merges when nothing has reported
# yet. This gate refuses unless, on THREE consecutive polls:
#   - the PR head is exactly <expected-head-sha> (a prefix of 7+ chars is fine): you merge what you reviewed, and
#     the final `gh pr merge` is pinned to that commit (--match-head-commit)
#   - mergeable == MERGEABLE (not UNKNOWN, not CONFLICTING)
#   - at least one check exists (zero checks is "CI has not started", never "green")
#   - every check is COMPLETED with SUCCESS / SKIPPED / NEUTRAL (queued, in progress, failed, cancelled, timed out: no)
#   - every REQUIRED check is an explicit SUCCESS. The required list is DERIVED from .github/workflows by
#     ops/merge-gate-required.mjs (jobs that always run on every PR), so it cannot drift from the workflows.
# "Every check" means the LATEST run of each check name. The rollup keeps superseded runs of the same name on the same
# head (cancelled by a concurrency group, then re-run green); an old run never decides the verdict, in either direction.
# A failed/cancelled check or a moved head ends the run at once (exit 1). Pending checks are waited on, up to
# --max-wait-min (default 180); running out of time exits 2 and merges nothing.
#
# options: --repo OWNER/NAME (default: this checkout's repo, via gh)  --workflows DIR (default <toplevel>/.github/workflows)
#          --polls N (3)  --interval S (30)  --max-wait-min M (180)
#          --dry-run (evaluate, never merge)
# CROSS-REPO: the required list comes from the TARGET repo's workflows. When --repo is not the repo that owns this script's
# checkout, pass --workflows <target checkout>/.github/workflows (or run from the target checkout via the installed gate);
# without it the gate refuses (exit 2) rather than demand this repo's checks from another repo's PR (2026-11-12: ebda-whatsapp
# #72 waited 90 min for ebda-foundation's "OS brain Worker" / "PR sanity").
# test seams: MERGE_GATE_VIEW_CMD (prints the `gh pr view --json state,headRefOid,mergeable,statusCheckRollup,changedFiles,isDraft` JSON),
#             MERGE_GATE_MERGE_CMD (replaces the final gh pr merge), MERGE_GATE_REQUIRED_JSON, MERGE_GATE_MAX_WAIT_S, MERGE_GATE_MAX_TICKS.
set -uo pipefail
pr="${1:?usage: merge-gate.sh <pr> <expected-head-sha> [--repo R] [--polls N] [--interval S] [--max-wait-min M] [--dry-run]}"
want="${2:?expected head sha required}"; shift 2
repo=""; wfdir=""; polls=3; interval=30; maxmin=180; dry=0; protected_review=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repo) repo="$2"; shift 2 ;; --workflows) wfdir="$2"; shift 2 ;; --polls) polls="$2"; shift 2 ;; --interval) interval="$2"; shift 2 ;;
    --max-wait-min) maxmin="$2"; shift 2 ;; --dry-run) dry=1; shift ;;
    --protected-review) protected_review=1; shift ;;
    *) echo "merge-gate: unknown option $1" >&2; exit 64 ;;
  esac
done
[ "${#want}" -ge 7 ] || { echo "merge-gate: expected sha must be at least 7 chars" >&2; exit 64; }
here="$(cd "$(dirname "$0")" && pwd)"
MERGE_GATE_APPROVAL_LOGINS="${MERGE_GATE_APPROVAL_LOGINS-voidengineer-911}"   # who may post the needs-ahmad Approval-Entry comment (canon D05-002)
root="$(env -u GIT_DIR -u GIT_WORK_TREE git -C "$here" rev-parse --show-toplevel)"   # works in this repo (ops/) and in a vendored copy (scripts/foundation/)
[ -n "$repo" ] || repo="$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null)" || true
[ -n "$repo" ] || { echo "merge-gate: could not tell which repo (pass --repo OWNER/NAME)" >&2; exit 64; }
if [ -n "${MERGE_GATE_REQUIRED_JSON:-}" ]; then required="$MERGE_GATE_REQUIRED_JSON"
else
  if [ -z "$wfdir" ]; then
    # no explicit dir: $root's workflows are only right when --repo IS the repo that owns $root; fail closed otherwise
    origin="$(env -u GIT_DIR -u GIT_WORK_TREE git -C "$root" remote get-url origin 2>/dev/null | sed -E 's#/+$##; s#^.*[:/]([^/:]+/[^/]+)$#\1#; s#\.git$##')"
    if [ -z "$origin" ] || [ "$(printf %s "$origin" | tr '[:upper:]' '[:lower:]')" != "$(printf %s "$repo" | tr '[:upper:]' '[:lower:]')" ]; then
      echo "merge-gate: --repo $repo is not the checkout at $root (origin: ${origin:-unknown}); its workflows would give the wrong required checks. Pass --workflows <$repo checkout>/.github/workflows; refusing" >&2; exit 2
    fi
    wfdir="$root/.github/workflows"
  fi
  [ -d "$wfdir" ] || { echo "merge-gate: no workflows dir at $wfdir (pass --workflows <checkout>/.github/workflows); refusing" >&2; exit 2; }
  required="$(node "$here/merge-gate-required.mjs" "$wfdir")"
fi
[ -n "$required" ] && [ "$(echo "$required" | jq 'length')" -gt 0 ] || { echo "merge-gate: could not derive the required checks; refusing" >&2; exit 2; }

# >>> canon-gate-checks (byte-identical in ops/merge-gate.sh and os/ops/merge-gate.sh; os/tests/os-config-parity.test.sh enforces it)
# Canon guards evaluated on every poll that is otherwise green: prints "" (pass), "refuse:<why>" or "wait:<why>".
#   M02 red main: the newest completed push run of workflow $MERGE_GATE_MAIN_WORKFLOW (default CI; "none" disables) on main failed or timed out
#       => only a PR labelled fixes-main-red (the ONE canonical name, same as the Store gate) may merge. An unreadable run list waits (fail closed),
#       an absent workflow passes. ALSO red: an OPEN issue labelled ci-main-red or titled "...red on main" (the scheduled full lane is not a push run; an erroring lookup refuses). The old name `fixes-main` is accepted nowhere.
#   D05-002 Ahmad-final: a PR touching money/auth paths or a DESTRUCTIVE migration needs (a) the `needs-ahmad` label AND (b) a PR comment from an
#       allowlisted login ($MERGE_GATE_APPROVAL_LOGINS, comma separated; default voidengineer-911 in ops/, OS_PERSONAL_OWNER from os.env in os/ops/) of the form
#       `Approval-Entry: <REG-, DEC-, RULING- or STAMP- id, e.g. STAMP-RULINGS-1> quote: "<Ahmad's words, 12+ chars>" head=<first 7 of the head sha>` on its own line, so a later push needs a fresh approval (the id names a register / DECISIONS entry that quotes him; the gate cannot read the
#       register, so WHO may post it is the control: Ahmad, or the Opus main session ONLY when such an entry covers the PR or class, constitution rule 11).
#       No bypass label waives either. Sensitive = MERGE_GATE_SENSITIVE_RE (default: auth, payments, billing, refunds, payouts, checkout, ledger, gateway,
#       login/mfa/oauth/password/rbac code, and the whole identity service apps/accounts: src, migrations, scripts, wrangler.jsonc) outside tests/, test/, docs/, fixtures/, __fixtures__ at the repo or package root (apps|packages|services|libs/<x>/), *.md and
#       *.test.* files; a migration (migrations/, drizzle/, *.sql) is sensitive when its added lines hold DROP, RENAME, TRUNCATE, DELETE FROM or UPDATE without WHERE,
#       when it only removes lines or is deleted/renamed, or when its diff cannot be read (additive ADD COLUMN / CREATE TABLE / CREATE
#       INDEX is covered by the migration guard). The refusal lists every file that triggered it.
#   D05-002 reviewer is never the author's session, FAIL CLOSED: the head commit's `Claude-Session:` trailer id must differ from the id in the review
#       artifact (commit status `controller/review` on the head sha, description `session=<id> ...`). EVERY PR needs it with state success: a missing or
#       pending status waits, any other state (a posted BLOCK) refuses, a status without `session=` refuses. An unposted BLOCK therefore cannot merge.
# test seams: MERGE_GATE_FILES_CMD (changed paths, one per line), MERGE_GATE_DIFF_CMD (the PR diff), MERGE_GATE_COMMENTS_CMD (JSON array of {login,body}),
#             MERGE_GATE_AUTHOR_SESSION_CMD (head commit message), MERGE_GATE_REVIEW_SESSION_CMD (the review artifact description); with MERGE_GATE_VIEW_CMD
#             set an unset seam reads as empty. MERGE_GATE_LABELS_CMD (PR label names, one per line), MERGE_GATE_MAIN_RUNS_CMD (the main run list JSON), MERGE_GATE_MAIN_ISSUES_CMD (open issues JSON: number,title,labels).
bounded() { # bounded <cmd...>: run with a wall-clock limit (timeout, else perl alarm, else unbounded); a timeout is a non-zero exit
  local s="${MERGE_GATE_LOOKUP_TIMEOUT_S:-30}"
  if command -v timeout >/dev/null 2>&1; then timeout "$s" "$@"
  elif command -v perl >/dev/null 2>&1; then perl -e 'alarm shift; exec @ARGV' "$s" "$@"
  else "$@"; fi
}
canon_labels() {
  if [ -n "${MERGE_GATE_LABELS_CMD:-}" ]; then eval "$MERGE_GATE_LABELS_CMD"
  else gh pr view "$pr" --repo "$repo" --json labels --jq '.labels[].name'; fi
}
pr_files() { # every changed path of the PR, both names of a rename. `gh pr view --json files` stops at 100 (store #1687: 100 of 162).
  local total rows n
  total="$(jq -r '.changedFiles // empty' <<<"$json" 2>/dev/null)"
  rows="$(gh api --paginate "repos/$repo/pulls/$pr/files?per_page=100" --jq '.[] | [.filename, (.previous_filename // "")] | @tsv')" || return 1
  n="$(grep -c . <<<"$rows")"
  if [ "$n" != "$total" ] || [ "$n" -ge 3000 ]; then
    echo "refuse:the file list of this PR may be short ($n read, changedFiles=${total:-unknown}; GitHub lists at most 3000), so money/auth paths cannot be ruled out (canon D05-002)"; return 1
  fi
  tr '\t' '\n' <<<"$rows" | sed '/^$/d'
}
canon_run() { # canon_run <seam var> <gh command...>: the seam if set, empty in test mode, else the real command
  local sv="$1"; shift
  if [ -n "${!sv:-}" ]; then eval "${!sv}"; elif [ -n "${MERGE_GATE_VIEW_CMD:-}" ]; then return 0; else "$@"; fi
}
# --protected-review enables this check only for a verified review verdict.
# Run the verifier only from the immutable protected base.
read_protected_review() (
  local base_branch encoded_branch base target_root snapshot result
  [[ "$repo" =~ ^[a-zA-Z0-9][a-zA-Z0-9-]*/[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || return 1
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || return 1
  base_branch="$(bounded gh api "repos/$repo" --jq .default_branch)" || return 1
  [ -n "$base_branch" ] || return 1
  encoded_branch="$(jq -nr --arg branch "$base_branch" '$branch | @uri')" || return 1
  base="$(bounded gh api "repos/$repo/branches/$encoded_branch" --jq .commit.sha)" || return 1
  [[ "$base" =~ ^[0-9a-f]{40}$ ]] || return 1
  # --workflows locates the consumer checkout even when the caller is in Foundation.
  target_root="$(git -C "$wfdir" rev-parse --show-toplevel)" || return 1
  if ! git -C "$target_root" cat-file -e "$base^{commit}" 2>/dev/null; then
    bounded git -C "$target_root" fetch --no-tags --no-recurse-submodules "https://github.com/$repo.git" "$base" >&2 || return 1
  fi
  git -C "$target_root" cat-file -e "$base:.github/protected-review-provenance.json" 2>/dev/null || return 1
  snapshot="$(mktemp -d)" || return 1
  trap 'rm -rf -- "$snapshot"' EXIT
  local files=(scripts/ci/protected-review.mjs scripts/ci/review-policy-github.mjs
    scripts/ci/review-provenance.mjs scripts/foundation/protected-provenance-policy.mjs)
  git -C "$target_root" archive "$base" "${files[@]}" | tar -xf - -C "$snapshot" || return 1
  result="$(bounded node "$snapshot/scripts/ci/protected-review.mjs" "$repo" "$pr" "$sha")" || return 1
  jq -e --arg base "$base" '.ok == true and .baseCommit == $base' <<<"$result" >/dev/null
)

canon_verdict() {
  local labels mwf runs last issues
  # test mode: a faked PR view (MERGE_GATE_VIEW_CMD) with neither canon seam has no gh to ask; production never sets MERGE_GATE_VIEW_CMD.
  [ -z "${MERGE_GATE_VIEW_CMD:-}" ] || [ -n "${MERGE_GATE_LABELS_CMD:-}" ] || return 0
  labels="$(canon_labels 2>/dev/null)" || { echo "wait:could not read the PR labels"; return 0; }
  mwf="${MERGE_GATE_MAIN_WORKFLOW:-CI}"
  if [ "$mwf" != none ] && ! grep -qx 'fixes-main-red' <<<"$labels"; then
    if [ -n "${MERGE_GATE_MAIN_RUNS_CMD:-}" ]; then runs="$(eval "$MERGE_GATE_MAIN_RUNS_CMD" 2>/dev/null)" || runs=""
    else runs="$(gh run list --repo "$repo" --branch main --event push --status completed --limit 30 --json workflowName,conclusion,headSha,createdAt 2>/dev/null)" || runs=""; fi
    [ -n "$runs" ] || { echo "wait:could not read the main CI runs (red-main check fails closed)"; return 0; }
    last="$(jq -r --arg wf "$mwf" '[.[] | select(.workflowName == $wf and (.conclusion | IN("success","failure","timed_out")))] | sort_by(.createdAt) | last // empty | "\(.conclusion) \(.headSha[0:9])"' <<<"$runs" 2>/dev/null)" \
      || { echo "wait:could not parse the main CI runs"; return 0; }
    case "$last" in
      failure*|timed_out*) echo "refuse:main is red ($mwf ${last%% *} at ${last#* }); only PRs labelled fixes-main-red may merge (canon M02)"; return 0 ;;
    esac
    # the scheduled full lane / nightly are not push runs: ci.yml notify-failure opens ONE issue labelled ci-main-red (title "CI full lane is red on main")
    # while main is red there, so an OPEN such issue also makes main red. A lookup that errors refuses (fail closed, never assume green).
    # time-bounded (MERGE_GATE_LOOKUP_TIMEOUT_S, default 30): a hung `gh` can never stall the gate; a timeout is an error, so it refuses (fail closed)
    if [ -n "${MERGE_GATE_MAIN_ISSUES_CMD:-}" ]; then issues="$(bounded bash -c "$MERGE_GATE_MAIN_ISSUES_CMD" 2>/dev/null)" || issues="__ERR__"
    elif [ -n "${MERGE_GATE_VIEW_CMD:-}" ]; then issues="[]"
    else issues="$(bounded gh issue list --repo "$repo" --state open --limit 100 --json number,title,labels 2>/dev/null)" || issues="__ERR__"; fi
    [ "$issues" != "__ERR__" ] || { echo "refuse:could not read the open main-red issues (lookup failed; fails closed); only PRs labelled fixes-main-red may merge (canon M02)"; return 0; }
    last="$(jq -r '[.[] | select(((.labels // []) | map(.name // .) | index("ci-main-red")) or ((.title // "") | test("red on main"; "i")))] | first // empty | "#\(.number)"' <<<"$issues" 2>/dev/null)" \
      || { echo "refuse:could not parse the open main-red issues (fails closed); only PRs labelled fixes-main-red may merge (canon M02)"; return 0; }
    [ -z "$last" ] || { echo "refuse:main is red (open main-red issue $last); only PRs labelled fixes-main-red may merge (canon M02). After the fix merges, a green full run closes the issue: gh workflow run ci.yml --repo $repo --ref main -f mutation=true"; return 0; }
  fi
  local protected_ok=0 review_description
  if [ "$protected_review" = 1 ]; then
    review_description="$(bounded gh api "repos/$repo/commits/$sha/status" \
      --jq '[.statuses[] | select(.context == "AI review")][0].description // ""' 2>/dev/null)" ||
      { echo "wait:could not read exact-head protected review status"; return 0; }
    case "$review_description" in
      "Verified protected review: "*)
        if ! read_protected_review 2>/dev/null; then
          echo "refuse:protected review is no longer valid on this exact head"
          return 0
        fi
        protected_ok=1
        ;;
    esac
  fi
  # D05-002 Ahmad-final on money/auth paths and destructive migrations
  local files cand excl mig sens diff comments logins
  files="$(canon_run MERGE_GATE_FILES_CMD pr_files 2>/dev/null)" || { case "$files" in refuse:*) echo "$files" ;; *) echo "wait:could not read the PR files" ;; esac; return 0; }
  excl='^((apps|packages|services|libs?)/[^/]+/)?(tests?|__tests__|__fixtures__|fixtures|docs?)/|[.](md|mdx|txt)$|[.](test|spec)[.][A-Za-z]+$|[.](svg|png|webp|jpe?g|gif|ico|avif|woff2?|ttf|otf)$'
  files="$(grep -Eiv "$excl" <<<"$files")"
  # static assets: under a public/ dir only static extensions are excluded (allowlist; anything else there stays sensitive), and nothing under migrations/ drizzle/ db/ supabase/ is ever excluded
  files="$(printf '%s\n%s\n' "$(grep -Eiv '(^|/)public/' <<<"$files" || true)" "$(grep -Ei '(^|/)public/' <<<"$files" | grep -Eiv '(^|/)(migrations?|drizzle|db|supabase)/' | grep -Eiv '[.](svg|png|webp|jpe?g|gif|ico|avif|woff2?|ttf|otf|eot|html?|txt|map|webmanifest|xml|pdf|mp4|webm|mp3|json)$' || true; grep -Ei '(^|/)public/' <<<"$files" | grep -Ei '(^|/)(migrations?|drizzle|db|supabase)/' || true)")"
  cand="$(grep -Eis "${MERGE_GATE_SENSITIVE_RE:-(^|/)(auth|payments?|billing|refunds?|payouts?|checkout|ledger|paymob|kashier|fawry|instapay)([/.-]|$)|(^|/)(login|mfa|oauth|password|rbac)[^/]*[.](ts|tsx|js|mjs)$|(^|/)apps/accounts/(src|migrations|scripts)/|(^|/)apps/accounts/wrangler[.]jsonc$}" <<<"$files")"
  mig="$(grep -Eis '(^|/)(migrations?|drizzle)/|[.]sql$' <<<"$files")"
  sens="$cand"
  if [ -n "$mig" ]; then
    diff="$(canon_run MERGE_GATE_DIFF_CMD gh pr diff "$pr" --repo "$repo" 2>/dev/null)" || diff=""
    # a migration file is non-sensitive only when its diff section exists, ADDS lines, is not a delete/rename, and its added statements hold no DROP / RENAME /
    # TRUNCATE and no DELETE FROM / UPDATE ... SET without a WHERE (unreadable diff = sensitive)
    sens="$(printf '%s\n%s\n' "$cand" "$(while IFS= read -r m; do
      [ -n "$m" ] || continue
      grep -qF "b/$m" <<<"$diff" || { echo "$m"; continue; }
      all="$(awk -v f="$m" '/^diff --git /{on=($0 ~ (" b/" f "$"))} on{print}' <<<"$diff")"
      add="$(grep -E '^\+' <<<"$all" | grep -Ev '^\+\+\+')"
      stm="$(printf '%s' "$add" | sed 's/^+//' | tr '\n' ' ' | tr ';' '\n')"
      # DELETE FROM / UPDATE ... SET statements, then those without a WHERE (captured, not piped into grep -q: empty input must not count as a hit)
      dml="$(grep -Ei '\b(DELETE[[:space:]]+FROM|UPDATE[[:space:]]+[^[:space:]]+[[:space:]]+SET)\b' <<<"$stm" || true)"
      nowhere=""
      [ -z "$dml" ] || nowhere="$(grep -Eiv '\bWHERE\b' <<<"$dml" || true)"
      if [ -z "$add" ] || grep -Eq '^(deleted file mode|rename from|rename to)' <<<"$all" || grep -Eiq '\b(DROP|RENAME|TRUNCATE)\b' <<<"$add" \
         || [ -n "$nowhere" ]; then echo "$m"; fi
    done <<<"$mig")" | sed '/^$/d')"
  fi
  sens="$(sed '/^$/d' <<<"$sens" | sort -u | head -20 | tr '\n' ' ')"
  if [ -n "$sens" ]; then
    if ! grep -qx 'needs-ahmad' <<<"$labels"; then
      echo "refuse:PR touches money/auth paths or a destructive migration ($sens) and lacks the needs-ahmad label, Ahmad's stamp (canon D05-002)"; return 0
    fi
    logins="${MERGE_GATE_APPROVAL_LOGINS:-}"
    [ -n "$logins" ] || { echo "refuse:no approval login is configured (MERGE_GATE_APPROVAL_LOGINS empty), so needs-ahmad cannot be satisfied (fails closed)"; return 0; }
    comments="$(canon_run MERGE_GATE_COMMENTS_CMD gh pr view "$pr" --repo "$repo" --json comments --jq '[.comments[] | {login: .author.login, body: .body}]' 2>/dev/null)" \
      || { echo "wait:could not read the PR comments (approval check fails closed)"; return 0; }
    hd="$(printf '%s' "${sha:-$want}" | cut -c1-7)"
    if ! jq -e --arg l "$logins" --arg h "$hd" '[.[]? | select((.login as $u | ($l | split(",") | index($u))) and ([.body | split("\n")[] | select(test("^Approval-Entry: (REG|DEC|RULING|STAMP)-[A-Za-z0-9._-]+ quote: \"[^\"]{12,}\" head=" + $h + "[[:space:]]*$"))] | length > 0))] | length > 0' <<<"${comments:-[]}" >/dev/null 2>&1; then
      echo "refuse:needs-ahmad is on, but no comment from [$logins] has the line 'Approval-Entry: <REG|DEC-id> quote: \"<Ahmad's words, 12+ chars>\" head=$hd' for THIS head (files: $sens) (canon D05-002, rule 11)"; return 0
    fi
  fi
  # Fresh protected evidence already authenticated separate author and reviewer identities.
  [ "$protected_ok" = 1 ] && return 0
  # D05-002 reviewer session is never the author session (fail closed)
  # gh status is checked on the capture itself (a pipe to sed would hide a failing gh and read as "no session" = pass): fail closed.
  local araw rraw author reviewer
  araw="$(canon_run MERGE_GATE_AUTHOR_SESSION_CMD gh api "repos/$repo/commits/${sha:-$want}" --jq .commit.message 2>/dev/null)" \
    || { echo "wait:could not read the head commit (author session check fails closed)"; return 0; }
  rraw="$(canon_run MERGE_GATE_REVIEW_SESSION_CMD gh api --paginate "repos/$repo/commits/${sha:-$want}/statuses?per_page=100" 2>/dev/null)" \
    || { echo "wait:could not read the review artifact (reviewer separation check fails closed)"; return 0; }
  # WHO posted it decides: only `review.trusted` from the owner's global rules file counts, never a bot (the builder can post statuses). Other
  # accounts' statuses are ignored, so a newer one neither approves nor hides a trusted failure. No readable policy value = no approval.
  local trusted
  trusted="$(sed -n 's/^review\.trusted=\([^#]*\).*/\1/p' "$HOME/.claude/CLAUDE.md" 2>/dev/null | head -1 | tr -d '[:space:]')"
  [ -n "$trusted" ] || { echo "refuse:no review.trusted value in the global rules file, so no review can count (fails closed, canon D05-002)"; return 0; }
  if [ -n "$rraw" ]; then
    # -s: --paginate prints one list per page; the account filter runs over ALL pages before the newest is taken
    rraw="$(jq -rs --arg l "$trusted" 'if all(.[]; type == "array") | not then error("not a list") else
        [(add // [])[] | select(.context == "controller/review")
             | select((.creator.login // "") as $u | $u != "" and ($u | endswith("[bot]") | not) and (($l | split(",") | index($u)) != null))]
        | .[0] // empty | "state=\(.state) \(.description // "")" end' <<<"$rraw" 2>/dev/null)" \
      || { echo "wait:could not parse the review statuses (fails closed)"; return 0; }
  fi
  # EVERY PR needs a posted approval of THIS head: a BLOCK that was only printed leaves no artifact, so "no artifact" can never pass.
  if [ -z "$rraw" ]; then
    echo "wait:no controller/review status on the head sha: every PR needs a review with session=<id> posted on THIS head (canon D05-002)${sens:+; sensitive paths: $sens}"; return 0
  fi
  case "$rraw" in
    "state=success "*) ;;
    "state=pending "*) echo "wait:the review of this head is still pending (canon D05-002)"; return 0 ;;
    *) echo "refuse:the latest controller/review status on the head sha is not an approval (${rraw%% *}) (canon D05-002)"; return 0 ;;
  esac
  if ! grep -q 'session=[^ ]' <<<"$rraw"; then
    echo "refuse:the controller/review status on the head sha has no session=<id>, so reviewer != author cannot be checked (fails closed, canon D05-002)"; return 0
  fi
  author="$(sed -n 's/^Claude-Session:[[:space:]]*//p' <<<"$araw" | tail -1 | sed 's#.*/##; s/[[:space:]]*$//')"
  reviewer="$(sed -n 's/.*session=\([^ ]*\).*/\1/p' <<<"$rraw" | head -1 | sed 's#.*/##')"
  if [ -z "$author" ] && [ -n "$sens" ]; then
    echo "refuse:the head commit of a sensitive-path PR has no Claude-Session trailer, so reviewer != author cannot be proven (fails closed, files: $sens) (canon D05-002)"; return 0
  fi
  if [ -n "$author" ] && [ "$author" = "$reviewer" ]; then
    echo "refuse:the review artifact session ($reviewer) is the author session (Claude-Session trailer); the reviewer is never the author (canon D05-002)"; return 0
  fi
  return 0
}
# <<< canon-gate-checks

view() {
  if [ -n "${MERGE_GATE_VIEW_CMD:-}" ]; then eval "$MERGE_GATE_VIEW_CMD"
  else gh pr view "$pr" --repo "$repo" --json state,headRefOid,mergeable,statusCheckRollup,changedFiles,isDraft; fi
}

# one verdict word per poll: ok | wait:<why> | refuse:<why>
evaluate() {
  jq -r --arg want "$want" --argjson req "$required" '
    def nm: (.name // .context);
    def st: if .__typename == "StatusContext" then (if .state == "PENDING" or .state == "EXPECTED" then "IN_PROGRESS" else "COMPLETED" end) else .status end;
    def cc: if .__typename == "StatusContext" then (if .state == "SUCCESS" then "SUCCESS" else .state end) else (.conclusion // "") end;
    # latest run per check name: startedAt // createdAt // completedAt, a tie keeps rollup order (the later entry wins).
    # gh prints a null timestamp as the year-1 zero time (= missing); an unfinished run with no start time is the newest.
    def ts: ([.startedAt, .createdAt, .completedAt] | map(select(. != null and . != "" and (startswith("0001-") | not))) | first)
            // (if st == "COMPLETED" then "" else "~" end);
    . as $p
    | ([($p.statusCheckRollup // [])[]] | to_entries | map(.value + {__i: .key}) | group_by(nm) | map(sort_by([ts, .__i]) | last) | sort_by(.__i)) as $c
    | if ($p.headRefOid | startswith($want) | not) then "refuse:head moved to \($p.headRefOid[0:9]) (expected \($want))"
      elif ($p.isDraft == true) then "refuse:PR is a draft: mark it ready first (gh pr ready)"
      elif [$c[] | select(st == "COMPLETED" and (cc | IN("SUCCESS","SKIPPED","NEUTRAL") | not)) | nm] | length > 0
        then "refuse:failing check(s): \([$c[] | select(st == "COMPLETED" and (cc | IN("SUCCESS","SKIPPED","NEUTRAL") | not)) | nm] | join(", "))"
      elif ($c | length) == 0 then "wait:no checks have reported yet"
      elif [$c[] | select(st != "COMPLETED") | nm] | length > 0 then "wait:not finished: \([$c[] | select(st != "COMPLETED") | nm] | join(", "))"
      elif ($p.mergeable != "MERGEABLE") then "wait:mergeable=\($p.mergeable)"
      elif ($req - [$c[] | select(cc == "SUCCESS") | nm]) | length > 0 then "wait:required check(s) without an explicit SUCCESS: \(($req - [$c[] | select(cc == "SUCCESS") | nm]) | join(", "))"
      else "ok" end'
}

# Merge. On a repo whose main has a merge_queue rule GitHub refuses --delete-branch and wants the FULL 40-char sha: enqueue without -d and
# exit 0 only when the PR is really queued (or already merged). No queue: today's behaviour. MERGE_GATE_MQ_ON (true|false) is the test seam.
merge_pr() { # merge_pr <method>
  local m="$1" mq full q=""
  mq="${MERGE_GATE_MQ_ON:-$(gh api "repos/$repo/rules/branches/main" --jq 'any(.[]; .type=="merge_queue")' 2>/dev/null)}"
  if [ "$mq" != true ]; then gh pr merge "$pr" --repo "$repo" "--$m" --delete-branch --match-head-commit "$sha"; return $?; fi
  # Pin to the EVALUATED commit ($sha comes from the same PR read the checks were judged on, already the full oid). Never re-read the head
  # here: a push between the green polls and this call would be merged unreviewed (TOCTOU). A non-40-hex $sha refuses.
  full="$sha"
  [[ "$full" =~ ^[0-9a-f]{40}$ ]] || { echo "merge-gate: merge queue repo: the evaluated head sha of PR $pr is not a full 40-char oid; not merging" >&2; return 2; }
  gh pr merge "$pr" --repo "$repo" "--$m" --match-head-commit "$full" || return $?
  for _ in 1 2 3 4 5; do
    q="$(gh api graphql -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){isInMergeQueue state}}}' -f o="${repo%%/*}" -f r="${repo#*/}" -F n="$pr" --jq '.data.repository.pullRequest | "\(.isInMergeQueue) \(.state)"' 2>/dev/null)"
    case "$q" in "true "*) echo "merge-gate: PR $pr is in the merge queue"; return 0 ;; *" MERGED") echo "merge-gate: PR $pr already merged by the queue"; return 0 ;; esac
    sleep "${MERGE_GATE_MQ_SLEEP:-3}"
  done
  echo "merge-gate: PR $pr was NOT confirmed in the merge queue (last: ${q:-unreadable}); treat as not merged" >&2; return 2
}
# G56: a head sometimes gets no CI run at all and the gate would wait forever. After MERGE_GATE_NOCI_MIN minutes (default 10) with no checks,
# or with a required check that never appeared, close and reopen the PR ONCE so the workflows start. Never in a dry run.
noci_since=""; retriggered=0
retrigger_ci() { # retrigger_ci <verdict>
  case "$1" in "wait:no checks have reported yet"|"wait:required check(s) without an explicit SUCCESS:"*) ;; *) noci_since=""; return 0 ;; esac
  # "AI review" is a commit status that appears only when the review job gets a runner: with its request job green on this head it is queued, not missing.
  if [ "$1" = "wait:required check(s) without an explicit SUCCESS: AI review" ] \
    && jq -e 'any(.statusCheckRollup[]?; .name == "AI review request" and .conclusion == "SUCCESS")' <<<"$json" >/dev/null 2>&1; then noci_since=""; return 0; fi
  [ "$retriggered" = 0 ] && [ "$dry" = 0 ] && [ -n "$repo" ] || return 0
  [ -n "$noci_since" ] || noci_since=$SECONDS
  [ $((SECONDS - noci_since)) -ge $((${MERGE_GATE_NOCI_MIN:-10} * 60)) ] || return 0
  close_reopen
}
# The one repair of a gate run. It only makes GitHub start the workflows again: it marks no check and merges nothing.
close_reopen() {
  retriggered=1
  echo "merge-gate: no CI run for head ${sha:0:9} of PR $pr: closing and reopening it once to start the workflows"
  gh pr close "$pr" --repo "$repo" || return 0
  for _ in 1 2 3 4 5; do gh pr reopen "$pr" --repo "$repo" && return 0; sleep "${MERGE_GATE_MQ_SLEEP:-3}"; done
  echo "merge-gate: PR $pr was CLOSED and could not be reopened; run: gh pr reopen $pr --repo $repo" >&2; exit 2
}
# A head with no `pull_request` run of the CI workflow never gets its required checks, so a gate that is still waiting closes and
# reopens the PR once to start the run, and if there is still none it stops with that reason instead of waiting out --max-wait-min
# (a manual workflow_dispatch run is not such a run; a head whose required checks are all green is not looked at here). The clock starts at the first poll that sees it and no other kind of wait resets it. A repo
# without that workflow, an unknown workflows dir or an unreadable run list keeps waiting.
noci_first=""
no_pr_ci() { # 0 = stop
  local wf="${MERGE_GATE_CI_WORKFLOW:-CI}" count
  # no --workflows and no derived list: this checkout's workflows may belong to another repo than --repo
  [ -n "$wfdir" ] && grep -qsix "name: $wf" "$wfdir"/*.y*ml || return 1
  count="$(canon_run MERGE_GATE_CI_RUNS_CMD bounded gh api "repos/$repo/actions/runs?head_sha=$sha&event=pull_request&per_page=100" \
    --jq "[.workflow_runs[] | select((.name | ascii_downcase) == (\"$wf\" | ascii_downcase))] | length" 2>/dev/null)" || return 1
  [ "$count" = 0 ] || return 1
  [ -n "$noci_first" ] || noci_first=$SECONDS
  [ $((SECONDS - noci_first)) -ge "${MERGE_GATE_NOCI_GRACE_S:-180}" ]
}
deadline=$((SECONDS + ${MERGE_GATE_MAX_WAIT_S:-$((maxmin * 60))})); streak=0; sha=""; ticks=0
while :; do
  json="$(view 2>/dev/null)" || json=""
  # PR state first, on EVERY poll: a PR merged/closed by someone else must end the gate, not poll to the deadline.
  pstate="$(echo "$json" | jq -r '.state // empty' 2>/dev/null || true)"
  case "$pstate" in
    MERGED) echo "merge-gate: PR $pr already merged; nothing to do"; exit 0 ;;
    CLOSED) echo "merge-gate: REFUSED PR $pr: closed without merging" >&2; exit 1 ;;
  esac
  if [ -z "$json" ]; then v="wait:could not read the PR"; else v="$(echo "$json" | evaluate)"; sha="$(echo "$json" | jq -r .headRefOid)"; fi
  [ "$v" = ok ] && { cv="$(canon_verdict)"; [ -z "$cv" ] || v="$cv"; }   # canon guards (block above)
  case "$v" in
    ok) streak=$((streak + 1)); echo "merge-gate: PR $pr green poll $streak/$polls"
        if [ "$streak" -ge "$polls" ]; then
          if [ "$dry" = 1 ]; then echo "merge-gate: DRY RUN, would merge $pr at $sha"; exit 0; fi
          if [ -n "${MERGE_GATE_MERGE_CMD:-}" ]; then eval "$MERGE_GATE_MERGE_CMD"; exit $?; fi
          merge_pr squash; exit $?
        fi ;;
    refuse:*) echo "merge-gate: REFUSED PR $pr: ${v#refuse:}" >&2; exit 1 ;;
    *) streak=0
       if [ -n "$sha" ] && no_pr_ci; then
         next="close and reopen it (gh pr close $pr --repo $repo; gh pr reopen $pr --repo $repo)"
         [ "$retriggered" = 0 ] || next="closing and reopening it did not start one: check the CI workflow"
         # a conflicting PR gets no pull_request run at all: reopening cannot start one
         [ "$(jq -r '.mergeable // empty' <<<"$json" 2>/dev/null)" != CONFLICTING ] || next="merge conflict: resolve it"
         if [ "$retriggered" = 0 ] && [ "$dry" = 0 ] && [ -n "$repo" ] && [ "$next" != "merge conflict: resolve it" ]; then
           close_reopen; noci_first=""   # the new run gets its own grace
         else
           echo "merge-gate: REFUSED PR $pr: no pull_request CI run on this head ${sha:0:9}; $next, then run the gate again" >&2; exit 1
         fi
       else
         echo "merge-gate: waiting (${v#wait:})"; retrigger_ci "$v"
       fi ;;
  esac
  # MERGE_GATE_MAX_TICKS bounds the loop by poll COUNT (test seam). $SECONDS is whole seconds, so a 1-2 s wall-clock budget is
  # exceeded whenever a poll straddles a second boundary (CI flake, #23); a poll count does not depend on host load or the clock.
  ticks=$((ticks + 1))
  if [ "$SECONDS" -ge "$deadline" ] || [ "$ticks" -ge "${MERGE_GATE_MAX_TICKS:-2147483647}" ]; then echo "merge-gate: gave up after ${maxmin} min; nothing merged (last: ${v#*:})" >&2; exit 2; fi
  sleep "$interval"
done
