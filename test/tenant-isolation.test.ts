import { SELF, env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configureSessionCheck } from '../src/core/identity/session';
import { apiFor, apiKey, storeId as W, useApiKey } from './helpers/api';
import { mint } from './helpers/issuer';
import { rows, own, workspace } from './helpers/workspace';

// Canon D09-033 (tenant scope, two-store test): workspace A can never read or write workspace B's data, through the Durable Object routes or D1,
// and an unresolved workspace is refused, never served from a default. Both directions, with a vacuity guard (each side must really hold data).
// MUTATION CONTRACT (proof in the PR): remove the membership check in identity/middleware.ts, or make `workspaceStub` ignore the id, or drop `workspace_id`
// from getTopup's WHERE, and this file goes red.
useApiKey();
beforeEach(() => { configureSessionCheck(async () => false); });
afterEach(() => configureSessionCheck(null));

const A = W(9901);
const B = W(9902);
const MARK = { [A]: 'ALPHA-MARKER', [B]: 'BRAVO-MARKER' } as Record<string, string>;
const WA = { [A]: '201011110001', [B]: '201022220002' } as Record<string, string>;
const ORDER = { [A]: 'tenant-iso-order-A', [B]: 'tenant-iso-order-B' } as Record<string, string>;
const nowS = () => Math.floor(Date.now() / 1000);

async function seed(ws: string) {
  await own(ws);
  await workspace(ws).ingest({
    phoneNumberId: 'pn-x',
    inbound: [{ wamid: `wamid.iso.${ws}`, from: WA[ws]!, ts: nowS() - 50, type: 'text' as const, text: 'hello', profileName: MARK[ws]! }],
    statuses: [], receivedAt: Date.now(),
  });
  await env.DB.prepare("INSERT OR IGNORE INTO topups (order_id, workspace_id, amount_minor, fee_minor, total_minor, currency, state, created_by, created_at) VALUES (?, ?, 5000, 150, 5150, 'EGP', 'pending', 'u1', ?)").bind(ORDER[ws]!, ws, Date.now()).run();
}
const other = (ws: string) => (ws === A ? B : A);

describe('two workspaces, both directions', () => {
  beforeEach(async () => { await seed(A); await seed(B); });

  it.each([[A], [B]])('workspace %s lists only its own contacts and sees none of the other one\'s (vacuity: its own are there)', async (ws) => {
    const api = await apiFor(ws);
    const res = await api.call('GET', '/contacts');
    expect(res.status).toBe(200);
    const body = JSON.stringify(await res.json());
    expect(body, 'own contact present, else this proves nothing').toContain(MARK[ws]!);
    expect(body).not.toContain(MARK[other(ws)]!);
    expect(body).not.toContain(WA[other(ws)]!);
  });

  it.each([[A], [B]])('workspace %s\'s token on the OTHER workspace\'s routes is refused with no data (reads, the wallet, an order by id)', async (ws) => {
    const api = await apiFor(ws);
    const victim = other(ws);
    for (const path of ['/contacts', '/contacts/export', '/quick-replies', '/wallet', `/wallet/topups/${ORDER[victim]}`]) {
      const res = await fetchAs(api.token, victim, 'GET', path);
      expect(res.status, `${path} must be refused`).toBe(403);
      const text = await res.text();
      expect(text).not.toContain(MARK[victim]!);
      expect(text).not.toContain(ORDER[victim]!);
    }
  });

  it.each([[A], [B]])('workspace %s cannot WRITE into the other workspace (a quick reply POST is refused and the victim\'s database is unchanged)', async (ws) => {
    const api = await apiFor(ws);
    const victim = other(ws);
    const before = await rows(victim, 'SELECT COUNT(*) AS n FROM quick_replies');
    const res = await fetchAs(api.token, victim, 'POST', '/quick-replies', { text: `injected-by-${ws}` });
    expect(res.status).toBe(403);
    expect(await rows(victim, 'SELECT COUNT(*) AS n FROM quick_replies')).toEqual(before);
    expect(await rows(victim, "SELECT 1 FROM quick_replies WHERE text LIKE 'injected-by-%'")).toEqual([]);
  });

  it.each([[A], [B]])('D1 is scoped by workspace: workspace %s asking for the OTHER one\'s order id through its OWN path gets 404, its own order gets 200', async (ws) => {
    const api = await apiFor(ws);
    const own200 = await api.call('GET', `/wallet/topups/${ORDER[ws]}`);
    expect(own200.status).toBe(200);
    expect(JSON.stringify(await own200.json())).toContain(ORDER[ws]!);
    const cross = await api.call('GET', `/wallet/topups/${ORDER[other(ws)]}`);
    expect(cross.status).toBe(404);
    expect(await cross.text()).not.toContain(ORDER[other(ws)]!);
  });

  it('each workspace has its own Durable Object database: a write in one never shows in the other', async () => {
    const a = await apiFor(A);
    const made = await a.call('POST', '/quick-replies', { text: 'only-in-alpha' });
    expect(made.status).toBe(201);
    expect((await rows(A, "SELECT 1 FROM quick_replies WHERE text = 'only-in-alpha'")).length).toBe(1);
    expect(await rows(B, "SELECT 1 FROM quick_replies WHERE text = 'only-in-alpha'")).toEqual([]);
    const b = await apiFor(B);
    expect(JSON.stringify(await (await b.call('GET', '/quick-replies')).json())).not.toContain('only-in-alpha');
  });
});

describe('an unresolved workspace is refused, never served from a default', () => {
  it('a valid token naming a workspace that is not registered gets 404 on a read and no row is created', async () => {
    const ghost = W(9999);
    const token = await mint(apiKey(), { stores: [{ id: ghost, role: 'owner' }] });
    const res = await fetchAs(token, ghost, 'GET', '/contacts');
    expect(res.status).toBe(404);
    const reg = await env.DB.prepare('SELECT 1 FROM workspaces WHERE id = ?').bind(ghost).first();
    expect(reg).toBeNull();
  });
  it('a token with no stores claim and a malformed workspace id are refused', async () => {
    const empty = await mint(apiKey(), { stores: [] });
    expect((await fetchAs(empty, A, 'GET', '/contacts')).status).toBe(403);
    const api = await apiFor(A);
    expect((await fetchAs(api.token, 'not-a-workspace', 'GET', '/contacts')).status).toBe(404);
  });
});

async function fetchAs(token: string, storeId: string, method: string, path: string, body?: unknown) {
  return SELF.fetch(`https://x/api/v1/stores/${storeId}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
