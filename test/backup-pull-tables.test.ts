// The Mac pull kept 4 of the backed-up tables, so its copy could not be restored. Its list must be the schema's list.
import { runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import script from '../scripts/backup-pull.sh?raw';
import { BACKUP_TABLES } from '../src/core/backup';
import { workspace } from './helpers/workspace';

/** Deliberately not backed up (derived or operational state). A new table must be added here or to BACKUP_TABLES: someone has to decide. */
const NOT_BACKED_UP = [
  '_migrations', 'agent_handoffs', 'agent_turns', 'bot_funnel_daily', 'bot_funnel_markers', 'bot_funnel_salt', 'bot_sessions', 'catalog_dirty', 'catalog_items', 'catalog_vectors',
  'credit_holds', 'entitlements', 'entity_versions', 'erased_keys', 'events', 'kb_chunks', 'number_funding', 'number_health_events', 'number_health_log', 'number_health_signal',
  'number_limits', 'pricing_fx', 'pricing_overrides', 'pricing_rates', 'pricing_settings', 'processed_events', 'r2_pending_deletes', 'scheduled_tasks', 'seats', 'sl_applied',
  'sl_approvals', 'sl_audit', 'sl_cache', 'sl_counters', 'sl_decisions', 'sl_previews', 'sl_turns', 'store_orders_after_erase', 'template_edits', 'tier_slots', 'wallet_waits', 'workspace_meta',
];

it('the Mac pull fetches every backed-up table', () => {
  const list = /^TABLES=\(([^)]*)\)/m.exec(script)?.[1]?.split(/\s+/).filter(Boolean);
  expect(list).toEqual([...BACKUP_TABLES]);
});

it('the Mac copy is owner-only and left out of Time Machine', () => {
  for (const line of ['umask 077', 'chmod 700 "$(dirname "$DEST")"', 'tmutil addexclusion "$(dirname "$DEST")"']) expect(script).toContain(line);
  expect(script.indexOf('umask 077')).toBeLessThan(script.indexOf('mkdir -p "$DEST"'));
});

it('every workspace table is either backed up or listed as not', async () => {
  const tables = await runInDurableObject(workspace('ws-schema'), (_i, s) =>
    s.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => r.name),
  );
  const own = tables.filter((t) => !t.startsWith('sqlite_') && !t.startsWith('_cf_') && !t.includes('_fts')); // the search indexes are rebuilt on restore
  expect(own.filter((t) => !NOT_BACKED_UP.includes(t)).sort()).toEqual([...BACKUP_TABLES].sort());
});
