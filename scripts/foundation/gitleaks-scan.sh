#!/usr/bin/env bash
# gitleaks-scan.sh <git-range>|--all [gitleaks args...] - the ONE way to scan git history for secrets. Run inside the repo.
# Vendored as scripts/foundation/gitleaks-scan.sh. Exit 0 only when every pass ran and found nothing.
#
# A plain `gitleaks detect` reads `git log -p`, which shows NO diff for a merge commit: a secret typed while resolving a
# conflict passes. So: the ordinary scan first, then the merge resolutions on their own (it only ever adds refusals).
# gitleaks also reports "no leaks" when git fails or warns, so git is tried first and anything it says is a refusal.
# It reads nothing out of coloured output, so colour is forced off, and "0 commits scanned" over added lines is a refusal.
set -uo pipefail
range="${1:?usage: gitleaks-scan.sh <git-range>|--all [gitleaks args...]}"; shift
args=("$@")
command -v gitleaks >/dev/null 2>&1 || { echo "gitleaks-scan: gitleaks is not installed" >&2; exit 127; }
# for this script and its children only, after whatever config the caller already passes this way
i="${GIT_CONFIG_COUNT:-0}"
for key in color.ui color.diff; do
  export "GIT_CONFIG_KEY_$i=$key" "GIT_CONFIG_VALUE_$i=false"
  i=$((i + 1))
done
export GIT_CONFIG_COUNT="$i"
errors="$(mktemp)" || exit 1
trap 'rm -f "$errors"' EXIT
walk="$range"
log_opts="$range"
[ "$range" = --all ] && { walk="--full-history --all"; log_opts=""; } # empty: gitleaks' own full-history walk
rc=0

# git log options that select commits, "" = the whole history
scan() {
  local added err out
  # shellcheck disable=SC2086 # the options are split into words, as gitleaks does
  if ! added="$(git log -p -U0 ${1:---full-history --all} -- 2>"$errors" | LC_ALL=C awk '/^\+/ && !/^\+\+\+ / { n = 1 } END { print n + 0 }')" || [ -s "$errors" ]; then
    err="$(cat "$errors")"
    echo "gitleaks-scan: git cannot read '${1:-the full history}': $err" >&2
    rc=1
    return
  fi
  out="$(gitleaks detect --source . ${1:+--log-opts="$1"} ${args[@]+"${args[@]}"} --redact --exit-code 1 2>&1)" || rc=1
  printf '%s\n' "$out" >&2
  # there is text to scan, so gitleaks must say it read at least one commit
  if [ "$added" = 1 ] && ! [[ "$out" =~ (^|[^0-9])[1-9][0-9]*\ commits\ scanned ]]; then
    echo "gitleaks-scan: gitleaks read none of the commits in '${1:-the full history}'" >&2
    rc=1
  fi
}

has() { # are there commits with at least $1 parents? A walk git refuses counts as a failure of the scan.
  local found
  # shellcheck disable=SC2086
  found="$(git rev-list --max-count=1 --min-parents="$1" $walk --)" || { rc=1; return 1; }
  [ -n "$found" ]
}

scan "$log_opts"
# what the merge changed on top of git's own automatic merge (needs git 2.36)
if has 2; then scan "--diff-merges=remerge --merges $walk"; fi
# git has no automatic merge to compare an octopus with: read it against its first parent
if has 3; then scan "--diff-merges=first-parent --min-parents=3 $walk"; fi
exit "$rc"
