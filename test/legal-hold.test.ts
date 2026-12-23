// LEGAL-STOP-1223: what production does today. Every test here runs the real entry points, on rows that already exist, with nothing lifted.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROOF_RETENTION_MS, purgeInstapayProofs } from '../src/core/billing/instapay';
import { configurePayments } from '../src/core/billing/payments';
import { configureSessionCheck } from '../src/core/identity/session';
import { COOLING_OFF_MS, runDueOffboardings, runOffboarding } from '../src/core/ops/offboarding';
import { dailyBilling } from '../src/index';
import { OP1, apiFor, operatorCall, storeId as W0, useApiKey } from './helpers/api';
import { fund } from './helpers/billing';
import { testKashier } from './helpers/kashier';
import { openChat, own, rows } from './helpers/workspace';

useApiKey();
beforeEach(() => { configureSessionCheck(async () => false); configurePayments(() => testKashier()); });
afterEach(() => { configureSessionCheck(null); vi.restoreAllMocks(); });

const W = (n: number) => W0(9700 + n);
const DAY = 86_400_000;
const PREFIXES = ['media', 'uploads', 'imports', 'instapay-proof'];
const d1 = <T = Record<string, unknown>>(sql: string, ...p: unknown[]) => env.DB.prepare(sql).bind(...p).all<T>().then((r) => r.results);
const request = (ws: string) => d1<{ state: string; steps_done: string; attempts: number; last_error: string | null }>('SELECT state, steps_done, attempts, last_error FROM offboarding WHERE workspace_id = ?', ws).then((r) => r[0]);

/** A workspace with something in every place a deletion reaches: the Durable Object (chat and wallet ledger), R2, the backups and D1. */
async function populate(ws: string): Promise<void> {
  await own(ws, `pn-${ws}`); // the number apiFor uses, so there is one
  await openChat(ws, '201001234567');
  await fund(ws, 10_000);
  for (const p of PREFIXES) await env.MEDIA.put(`${p}/${ws}/f1`, 'data');
  await env.BACKUPS.put(`backups/${ws}/2026-12-01/manifest.json`, '{}');
}
async function untouched(ws: string): Promise<void> {
  expect(await rows(ws, 'SELECT 1 FROM contacts')).toHaveLength(1);
  expect(await rows(ws, "SELECT net_minor FROM wallet_ledger WHERE kind = 'topup'")).toEqual([{ net_minor: 10_000 }]);
  for (const p of PREFIXES) expect((await env.MEDIA.list({ prefix: `${p}/${ws}/` })).objects, p).toHaveLength(1);
  expect(await env.BACKUPS.head(`backups/${ws}/2026-12-01/manifest.json`)).not.toBeNull();
  expect(await d1('SELECT suspended_at FROM workspaces WHERE id = ?', ws)).toEqual([{ suspended_at: null }]);
  expect(await d1('SELECT 1 FROM phone_numbers WHERE workspace_id = ?', ws)).toHaveLength(1);
}

describe('no workspace deletion runs', () => {
  it('an owner request that is due stays pending, nothing is touched, the screen data says why, and the owner can still cancel', async () => {
    const ws = W(1);
    await populate(ws);
    const { call } = await apiFor(ws);
    expect(await (await call('GET', '/offboarding')).json()).toEqual({ state: 'none', legalHold: true });
    const asked = await call('POST', '/offboarding', { confirm: true, acceptWriteOff: true });
    expect(asked.status).toBe(202);
    expect(await asked.json()).toMatchObject({ state: 'pending', legalHold: true });
    const spy = vi.spyOn(console, 'error');
    for (const days of [1, 2]) await runDueOffboardings(env, Date.now() + COOLING_OFF_MS + days * DAY);
    expect(await request(ws)).toEqual({ state: 'pending', steps_done: '', attempts: 0, last_error: 'held:legal_hold' });
    expect(spy.mock.calls.filter((c) => String(c[0]).includes('offboarding_held') && String(c[0]).includes(ws))).toHaveLength(1); // told once, not every day
    await untouched(ws);
    expect((await call('DELETE', '/offboarding')).status).toBe(200);
    expect((await request(ws))!.state).toBe('cancelled');
  });

  it('"Delete now" by an operator, then "run now": still pending, nothing is touched', async () => {
    const ws = W(2);
    await populate(ws);
    const asked = await operatorCall(OP1, 'POST', `/workspaces/${ws}/offboarding`, { reason: 'written request from the owner', immediate: true, acceptWriteOff: true });
    expect(asked.status).toBe(202);
    const run = await operatorCall(OP1, 'POST', '/offboardings/run');
    expect(run.status).toBe(200);
    expect(await run.json()).toMatchObject({ processed: 0 });
    expect(await request(ws)).toEqual({ state: 'pending', steps_done: '', attempts: 0, last_error: 'held:legal_hold' });
    expect(await (await operatorCall(OP1, 'GET', `/workspaces/${ws}/offboarding`)).json()).toMatchObject({ legalHold: true, lastError: 'held:legal_hold' });
    await untouched(ws);
    expect((await operatorCall(OP1, 'DELETE', `/workspaces/${ws}/offboarding`, { reason: 'the owner changed their mind' })).status).toBe(200);
  });

  it.each([
    [3, ''], [4, 'suspend,unroute,shared'], [5, 'suspend,unroute,shared,wipe_do'], [6, 'suspend,unroute,shared,wipe_do,r2'], [7, 'suspend,unroute,shared,wipe_do,r2,backups'],
  ])('a run that had already started (%i: steps done "%s") does not go on', async (n, steps) => {
    const ws = W(n);
    await populate(ws);
    await env.DB.prepare("INSERT INTO offboarding (workspace_id, state, requested_by, requested_role, requested_at, execute_after, write_off_minor, started_at, steps_done, attempts, pseudonym) VALUES (?, 'running', 'u1', 'owner', 1, 2, 10000, 3, ?, 1, 'del_00000000000000000000000000000000')").bind(ws, steps).run();
    expect(await runOffboarding(env, ws)).toBe('held');
    expect(await request(ws)).toEqual({ state: 'running', steps_done: steps, attempts: 1, last_error: 'held:legal_hold' });
    await untouched(ws);
  });

  it('the daily job deletes no workspace', async () => {
    const ws = W(8);
    await populate(ws);
    await env.DB.prepare("INSERT INTO offboarding (workspace_id, state, requested_by, requested_role, requested_at, execute_after, write_off_minor) VALUES (?, 'pending', 'u1', 'owner', 1, 2, 10000)").bind(ws).run();
    await dailyBilling(env);
    expect(await request(ws)).toMatchObject({ state: 'pending', steps_done: '', last_error: 'held:legal_hold' });
    await untouched(ws);
  });
});

describe('a decided InstaPay proof is kept', () => {
  it.each(['confirmed', 'rejected'])('%s years ago: the picture and its reference are still there after the purge and after the daily job', async (state) => {
    const ws = W(state === 'confirmed' ? 9 : 10);
    await own(ws, `pn-${ws.slice(-8)}`);
    const id = `lh-${state}`;
    const key = `instapay-proof/${ws}/${id}.png`;
    await env.MEDIA.put(key, 'proof bytes');
    await env.DB.prepare("INSERT INTO instapay_requests (id, reference, workspace_id, kind, amount_minor, state, created_by, created_at, expires_at, proof_key, proof_mime, proof_bytes, proof_at, proof_sha256, decided_at, granted_at) VALUES (?, ?, ?, 'topup', 20000, ?, 'm', 1, 2, ?, 'image/png', 11, 1, ?, ?, ?)")
      .bind(id, `WA-LH${state.toUpperCase().slice(0, 6)}`, ws, state, key, id.padEnd(64, '0'), Date.now() - 4 * PROOF_RETENTION_MS, state === 'confirmed' ? 5 : null).run();
    expect(await purgeInstapayProofs(env)).toEqual({ deleted: 0, failed: 0 });
    await dailyBilling(env);
    expect(await (await env.MEDIA.get(key))?.text()).toBe('proof bytes');
    expect(await d1('SELECT proof_key, proof_mime FROM instapay_requests WHERE id = ?', id)).toEqual([{ proof_key: key, proof_mime: 'image/png' }]);
  });
});
