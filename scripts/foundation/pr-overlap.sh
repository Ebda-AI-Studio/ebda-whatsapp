#!/usr/bin/env bash
# pr-overlap.sh - before building or pushing: which OPEN pull requests (merge-queue entries included) already touch these files? (LEARN-1222)
#   pr-overlap.sh [--repo OWNER/NAME] --branch [REF]     files this branch changes since it left origin/main (REF default HEAD)
#   pr-overlap.sh [--repo OWNER/NAME] <file>...          these files
# Read-only. It warns, it never blocks: callers ignore the exit code.
# Exit 0 = no overlap, 1 = overlap (one line per PR, queued PRs first), 2 = not known (never read as "no overlap"), 64 = usage.
set -uo pipefail
GH="${GH_BIN:-gh}"
repo=""; branch=""; self=""; head=""; files=()
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) repo="${2:?}"; shift 2 ;;
    --branch) if [ $# -gt 1 ] && [ "${2#--}" = "$2" ]; then branch="$2"; shift 2; else branch=HEAD; shift; fi ;;
    --*) echo "pr-overlap: unknown option $1" >&2; exit 64 ;;
    *) files+=("$1"); shift ;;
  esac
done
unknown() { echo "pr-overlap: not known ($1); search the open PRs and the merge queue by hand" >&2; exit 2; }
if [ -n "$branch" ]; then
  base="$(git merge-base origin/main "$branch" 2>/dev/null)" || unknown "no merge base with origin/main"
  while IFS= read -r f; do [ -n "$f" ] && files+=("$f"); done < <(git diff --name-only "$base" "$branch" 2>/dev/null)
  self="$(git rev-parse --abbrev-ref "$branch" 2>/dev/null || true)"
  head="$(git rev-parse "$branch" 2>/dev/null || true)" # the same commit is also "our own PR" (detached HEAD, other local name)
fi
[ "${#files[@]}" -gt 0 ] || { echo "pr-overlap: no changed files to compare"; exit 0; }
if [ -z "$repo" ]; then
  repo="$(git remote get-url origin 2>/dev/null | sed -nE 's#^.*github\.com[:/]([^/]+/[^/]+)$#\1#p' | sed -E 's#/+$##; s#\.git$##')"
fi
[ -n "$repo" ] || unknown "no GitHub repo"
query='query($owner:String!,$name:String!,$endCursor:String){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:50,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{number headRefName headRefOid mergeQueueEntry{position} files(first:100){pageInfo{hasNextPage} nodes{path}}}}}}'
# bounded: it runs inside the pre-push gate, and a hanging network must not hold a push
pages="$(perl -e 'alarm shift; exec @ARGV' "${PR_OVERLAP_MAX_S:-30}" "$GH" api graphql --paginate -f query="$query" -f owner="${repo%%/*}" -f name="${repo#*/}" 2>/dev/null)" || unknown "GitHub did not answer"
wanted="$(printf '%s\n' ${files[@]+"${files[@]}"} | jq -R . | jq -s .)"
out="$(printf '%s' "$pages" | jq -rs --argjson want "$wanted" --arg self "$self" --arg head "$head" '
  [.[].data.repository.pullRequests.nodes[] | select(.headRefName != $self and ($head == "" or .headRefOid != $head))] as $prs
  | ($prs | map(. as $p | ([$p.files.nodes[].path] | map(select(. as $f | $want | index($f)))) as $hit | select(($hit | length) > 0)
        | {q: ($p.mergeQueueEntry != null), n: $p.number, hit: $hit})
     | sort_by([(.q | not), .n])
     | .[] | "overlap: #\(.n)\(if .q then " (IN THE MERGE QUEUE)" else "" end) also changes \(.hit[:5] | join(", "))\(if (.hit | length) > 5 then " and \((.hit | length) - 5) more" else "" end)"),
    ($prs[] | select(.files.pageInfo.hasNextPage) | "partial: #\(.number) has more than 100 files; only the first 100 were compared")' 2>/dev/null)" \
  || unknown "unreadable answer"
[ -n "$out" ] && printf '%s\n' "$out"
if grep -q '^overlap:' <<< "$out"; then exit 1; fi
grep -q '^partial:' <<< "$out" && exit 2
echo "pr-overlap: no open PR in $repo touches these ${#files[@]} file(s)"
