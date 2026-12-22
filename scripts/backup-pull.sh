#!/usr/bin/env bash
# Mirrors last night's Ebda Chat backups (R2 ebda-wa-backups) and a D1 export to this Mac. Keeps 30 days.
# Keys are deterministic (backups/<workspace>/<date>/<table>.ndjson), so no bucket listing is needed:
# the workspace list comes from D1. Usage: scripts/backup-pull.sh [YYYY-MM-DD]   (default: today in Cairo)
set -euo pipefail
cd "$(dirname "$0")/.."
DATE="${1:-$(TZ=Africa/Cairo date +%F)}"
[[ "$DATE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "bad date: $DATE" >&2; exit 2; }
DEST="${EBDA_WA_BACKUP_DIR:-$HOME/Backups/ebda-whatsapp}/$DATE"
# Customer data: owner-only, and out of Time Machine, whose copies would outlive the 30 days the privacy policy states.
umask 077
mkdir -p "$DEST"
chmod 700 "$(dirname "$DEST")"
if command -v tmutil >/dev/null; then tmutil addexclusion "$(dirname "$DEST")" || echo "warn: could not exclude the backup folder from Time Machine" >&2; fi
# Every table of the snapshot (BACKUP_TABLES in src/core/backup.ts; test/backup-pull-tables.test.ts keeps the two equal).
TABLES=(contacts conversations messages message_status_events notes conversation_tags templates uploads store_orders store_state agent_state credit_ledger contact_tags imports import_rejects segments campaigns campaign_pages campaign_recipients campaign_links connectors wallet_ledger wallet_holds billable_sends ledger_outbox consent_proofs quick_replies)

# D1 first: it must not depend on every workspace snapshot being present.
npx wrangler d1 export ebda-wa-platform --remote --output "$DEST/d1-ebda-wa-platform.sql" >/dev/null

WORKSPACES=$(npx wrangler d1 execute ebda-wa-platform --remote --json --command "SELECT id FROM workspaces ORDER BY id" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const r of JSON.parse(s)[0].results)console.log(r.id)})')
count=0
failed=0
for ws in $WORKSPACES; do
  [[ "$ws" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "skip unsafe workspace id" >&2; failed=$((failed + 1)); continue; }
  mkdir -p "$DEST/$ws"
  ok=1
  for f in manifest.json "${TABLES[@]/%/.ndjson}"; do
    # A workspace that never received a message has no snapshot yet: warn and keep going.
    npx wrangler r2 object get "ebda-wa-backups/backups/$ws/$DATE/$f" --remote --file "$DEST/$ws/$f" >/dev/null 2>&1 || { echo "missing $ws/$DATE/$f" >&2; ok=0; break; }
  done
  if [[ $ok == 1 ]]; then
    # Row-count assert against the manifest (a backup that cannot be counted is not a backup).
    for t in "${TABLES[@]}"; do
      want=$(node -e "console.log(require(process.argv[1]).tables[process.argv[2]].rows)" "$DEST/$ws/manifest.json" "$t")
      got=$(grep -c '' "$DEST/$ws/$t.ndjson" || true)
      [[ "$want" == "$got" ]] || { echo "row count mismatch $ws/$t: manifest $want, file $got" >&2; ok=0; }
    done
  fi
  if [[ $ok == 1 ]]; then count=$((count + 1)); else failed=$((failed + 1)); fi
done
# Prune only our own dated folders (YYYY-MM-DD), never anything else under the backup root.
find "$(dirname "$DEST")" -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' -mtime +30 -exec rm -rf {} +
echo "backup-pull $DATE: $count workspace(s) ok, $failed failed, D1 exported → $DEST"
[[ $failed == 0 ]]
