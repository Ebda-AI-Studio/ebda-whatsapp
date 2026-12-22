#!/usr/bin/env bash
# The light pre-push gate every Ebda repo runs (vendored as scripts/foundation/pre-push-gate.sh; a repo's scripts/ci/pre-push-gate.sh is a thin wrapper).
# Fast checks only (a few seconds): the action-pin check, gitleaks on the push range, prettier on the files this push changed.
# Lint, typecheck, prisma generate, package builds and the full suite run in CI, not here. Run from the repo root (the git hook does).
#
# Product-specific steps are NOT here: when PRE_PUSH_EXTRA (default scripts/ci/pre-push-extra.sh) exists, it runs LAST with BASE (the merge base
# with origin/main) exported, under the same `set -euo pipefail`; its failure fails the gate. The Store keeps its related-test and scanner steps there.
#   PRE_PUSH_ACTION_PINS  script that proves every `uses:` is pinned to a 40-hex SHA (default scripts/check-action-pins.sh). It is REQUIRED: a
#                         missing script fails the gate (a declared gate must not fail open). Set it to the empty string to opt out explicitly.
#   PRE_PUSH_EXTRA        the product hook above; set to the empty string for none.
# Per-repo switch (Ruling FDN-GATE-PRETTIER-1): an optional repo-root `.ebda-gate.json` with {"prettier": "changed-only" | "off"}. Default (file or
# key absent) is changed-only, the behaviour below. "off" skips the prettier step for a repo that has no prettier config and must not be mass-reformatted;
# it is committed config, so every push honours it (no per-push env opt-out). An unknown value or invalid JSON fails the gate. PRE_PUSH_CONFIG overrides the path.
set -euo pipefail

# Mirrors CI's client-secret-scan job: every `uses:` pinned to a 40-hex SHA.
PINS="${PRE_PUSH_ACTION_PINS-scripts/check-action-pins.sh}"
if [ -n "$PINS" ]; then bash "$PINS"; fi

CONFIG="${PRE_PUSH_CONFIG-.ebda-gate.json}"
PRETTIER=changed-only
if [ -n "$CONFIG" ] && [ -f "$CONFIG" ]; then
  PRETTIER=$(node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=c.prettier??"changed-only";if(!["changed-only","off"].includes(v)){console.error("pre-push: "+process.argv[1]+": prettier must be changed-only or off, got "+JSON.stringify(v));process.exit(2)}console.log(v)' "$CONFIG")
fi

BASE=$(git merge-base origin/main HEAD 2>/dev/null || true)
if [ -z "$BASE" ]; then
  echo "! pre-push: no merge base with origin/main; secret scan and format check left to CI"
  exit 0
fi

# gitleaks on the push range only (same config as CI's gitleaks workflow)
if command -v gitleaks >/dev/null 2>&1; then
  bash "$(dirname "${BASH_SOURCE[0]}")/gitleaks-scan.sh" "${BASE}..HEAD" --config .gitleaks.toml
else
  echo "! gitleaks not installed; CI scans this range"
fi

# prettier on the changed files only (skipped when the repo's .ebda-gate.json says prettier: off)
FILES=$(git diff --name-only --diff-filter=ACMR "$BASE"..HEAD | grep -E '\.(ts|tsx|js|jsx|json|md)$' | while read -r f; do [ -f "$f" ] && echo "$f"; done || true)
if [ "$PRETTIER" = off ]; then echo "- pre-push: prettier off for this repo (.ebda-gate.json)"; FILES=""; fi
if [ -n "$FILES" ]; then printf '%s\n' "$FILES" | xargs npx prettier --check; fi

# LEARN-1222, warnings only (never fail the push): the same files in another open PR or in the merge queue; a data step with no test on existing rows.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$HERE/pr-overlap.sh" ]; then bash "$HERE/pr-overlap.sh" --branch || true; fi
if [ -f "$HERE/backfill-test-guard.mjs" ]; then node "$HERE/backfill-test-guard.mjs" --base "$BASE" || true; fi

EXTRA="${PRE_PUSH_EXTRA-scripts/ci/pre-push-extra.sh}"
if [ -n "$EXTRA" ] && [ -f "$EXTRA" ]; then
  export BASE
  bash "$EXTRA"
fi

echo "OK light pre-push gate passed (lint/typecheck/full suite run in CI)"
