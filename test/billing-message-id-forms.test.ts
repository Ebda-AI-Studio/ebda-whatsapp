import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Billing } from '../src/core/billing/engine';
import { hashedMessageId, holdRefForms, messageIdForms } from '../src/core/billing/message-ref';
import { monthOf, usageFor } from '../src/core/billing/trueup';
import type { SendJob } from '../src/core/send-queue';
import { PIASTERS, chat, fund, holdOf, holds, jobOf, ledger, nowS, pn, pricing, queueTemplate, queueText, sendOut, setupBilling, status, wamidOf } from './helpers/billing';
import { seedTemplate } from './helpers/campaigns';
import { exec, openChat, rows, workspace } from './helpers/workspace';

// Money rows are found in BOTH forms of a message id; Meta's id is what is written. The hashed rows here are made by rewriting a fresh row.
const W = (n: number) => `00000000-0000-4000-8000-0000000079${String(n).padStart(2, '0')}`;
const sends = (ws: string) => rows<{ wamid: string; hold_ref: string | null; charged_ref: string | null }>(ws, 'SELECT wamid, hold_ref, charged_ref FROM billable_sends ORDER BY created_at, wamid');
const charges = async (ws: string) => (await ledger(ws)).filter((r) => r.kind === 'meta_charge');
const hashSend = (ws: string, metaId: string) => exec(ws, 'UPDATE billable_sends SET wamid = ? WHERE wamid = ?', hashedMessageId(metaId), metaId);
const inBilling = <R>(ws: string, f: (b: Billing) => R) => runInDurableObject(workspace(ws), (inst) => f((inst as unknown as { billing: Billing }).billing));

async function sent(n: number, category: 'MARKETING' | 'UTILITY' = 'UTILITY', id = wamidOf(`form${n}`)) {
  const ws = W(n);
  await setupBilling(ws);
  await fund(ws, 1000);
  const job = jobOf(await queueTemplate(ws, await chat(ws), category));
  expect(await sendOut(ws, job, id)).toBe('sent');
  return { ws, job, id };
}

describe('the two forms', () => {
  it('the hashed form is stable, does not contain the id, and is its own only form', () => {
    const h = hashedMessageId('wamid.x');
    expect(h).toMatch(/^h1:[0-9a-f]{64}$/);
    expect(hashedMessageId('wamid.x')).toBe(h);
    expect(hashedMessageId('wamid.y')).not.toBe(h);
    expect(hashedMessageId(h)).toBe(h);
    expect(messageIdForms('wamid.x')).toEqual([h, 'wamid.x']);
    expect(messageIdForms(h)).toEqual([h]);
  });

  it("only an auto reply's hold carries a message id; every other key has one ref", () => {
    expect(holdRefForms('reply:wamid.x')).toEqual([`msg:reply:${hashedMessageId('wamid.x')}`, 'msg:reply:wamid.x']);
    for (const k of ['ui:abc', 'camp:c1:p0:7', 'bot:1', 'cod:9']) expect(holdRefForms(k)).toEqual([`msg:${k}`]);
  });

  it("rows are written with Meta's id: send, charge and hold are unchanged", async () => {
    const { ws, job, id } = await sent(1);
    await status(ws, id, 'delivered', nowS(), pricing('utility'));
    expect(await sends(ws)).toEqual([{ wamid: id, hold_ref: `msg:${job.idempotencyKey}`, charged_ref: `meta:${id}` }]);
    expect((await charges(ws)).map((r) => r.ref)).toEqual([`meta:${id}`]);
  });
});

describe('a send stored in the hashed form', () => {
  it('is charged once under its own form, whatever order and however often the statuses come', async () => {
    const { ws, job, id } = await sent(2);
    await hashSend(ws, id);
    const t = nowS();
    await status(ws, id, 'read', t + 2, pricing('utility'));
    await status(ws, id, 'delivered', t + 1);
    await status(ws, id, 'sent', t, pricing('utility'));
    await status(ws, id, 'read', t + 9, pricing('utility'));
    expect(await charges(ws)).toEqual([expect.objectContaining({ ref: `meta:${hashedMessageId(id)}`, amount_minor: -PIASTERS.utility })]);
    expect(await holdOf(ws, job)).toMatchObject({ state: 'charged' });
    expect((await workspace(ws).walletView()).balanceMinor).toBe(1000 - PIASTERS.utility);
  });

  it('a later change of category posts the difference once', async () => {
    const { ws, id } = await sent(3);
    await hashSend(ws, id);
    const t = nowS();
    await status(ws, id, 'delivered', t, pricing('utility'));
    await status(ws, id, 'read', t + 1, pricing('marketing'));
    await status(ws, id, 'read', t + 2, pricing('marketing'));
    expect((await ledger(ws)).filter((r) => r.kind === 'meta_adjust')).toEqual([
      expect.objectContaining({ ref: `adj:${hashedMessageId(id)}:marketing`, amount_minor: PIASTERS.utility - PIASTERS.marketing }),
    ]);
    expect((await workspace(ws).walletView()).balanceMinor).toBe(1000 - PIASTERS.marketing);
  });

  it('a repeated accept makes no second row, before and after the charge', async () => {
    const { ws, job, id } = await sent(4);
    await hashSend(ws, id);
    await workspace(ws).recordOutbound(job.idempotencyKey, { ok: true, wamid: id });
    await status(ws, id, 'delivered', nowS(), pricing('utility'));
    await workspace(ws).recordOutbound(job.idempotencyKey, { ok: true, wamid: id });
    await status(ws, id, 'delivered', nowS() + 5, pricing('utility'));
    expect((await sends(ws)).map((s) => s.wamid)).toEqual([hashedMessageId(id)]);
    expect(await charges(ws)).toHaveLength(1);
  });

  it('a failed status gives the hold back', async () => {
    const { ws, job, id } = await sent(5);
    await hashSend(ws, id);
    await status(ws, id, 'failed', nowS(), undefined, 131026);
    expect(await holdOf(ws, job)).toMatchObject({ state: 'released' });
    expect(await charges(ws)).toEqual([]);
  });

  it('a charge already posted under the other form is seen: no second charge', async () => {
    const { ws, id } = await sent(6);
    await status(ws, id, 'delivered', nowS(), pricing('utility'));
    expect(await charges(ws)).toHaveLength(1);
    await exec(ws, 'UPDATE billable_sends SET wamid = ?, charged_ref = NULL, charged_category = NULL, charged_minor = NULL WHERE wamid = ?', hashedMessageId(id), id);
    await status(ws, id, 'read', nowS() + 1, pricing('utility'));
    expect(await charges(ws)).toHaveLength(1);
    expect((await workspace(ws).walletView()).balanceMinor).toBe(1000 - PIASTERS.utility);
  });
});

describe('a hashed send that waited for its rate (only the stored form is known then)', () => {
  async function waiting(n: number, waId: string, country: string) {
    const ws = W(n);
    const id = wamidOf(`form${n}`);
    await setupBilling(ws, { rates: [{ country, category: 'utility', usd: 100_000 }] });
    await fund(ws, 5000);
    const conv = await openChat(ws, waId);
    await seedTemplate(ws, { name: 'tpl-u', category: 'UTILITY', components: JSON.stringify([{ type: 'BODY', text: 'hi' }]) });
    await sendOut(ws, jobOf(await queueTemplate(ws, conv, 'UTILITY')), id);
    await hashSend(ws, id);
    await status(ws, id, 'delivered', nowS(), pricing('marketing')); // no marketing rate for this market yet
    expect(await charges(ws)).toEqual([]);
    expect(await rows(ws, 'SELECT pending_rate FROM billable_sends')).toEqual([{ pending_rate: 1 }]);
    return { ws, id };
  }

  it('is charged once when the rate arrives', async () => {
    const { ws, id } = await waiting(7, '966501234567', 'SA');
    await env.DB.prepare("INSERT INTO rate_cards (ver, effective_from, country, category, usd_micros, published_at, actor) VALUES (2, 0, 'SA', 'marketing', 200000, 0, 'op')").run();
    await workspace(ws).refreshPricing();
    await workspace(ws).refreshPricing();
    await status(ws, id, 'read', nowS() + 1, pricing('marketing'));
    expect(await charges(ws)).toEqual([expect.objectContaining({ ref: `meta:${hashedMessageId(id)}`, amount_minor: -1000 })]);
  });

  it('is charged its estimate once when no rate ever comes', async () => {
    const { ws, id } = await waiting(8, '96550000001', 'KW');
    await workspace(ws).runDueTasks(Date.now() + 8 * 86_400_000);
    await status(ws, id, 'read', nowS() + 1, pricing('marketing'));
    expect(await charges(ws)).toEqual([expect.objectContaining({ ref: `meta:${hashedMessageId(id)}`, amount_minor: -500 })]);
  });
});

describe('the hold of an auto reply', () => {
  const inbound = (n: number) => `wamid.in.form${n}`;
  const replyJob = (ws: string, n: number): SendJob => ({ workspaceId: ws, phoneNumberId: pn(ws), to: '201001234567', text: 'hi', idempotencyKey: `reply:${inbound(n)}` });
  async function ready(n: number) {
    const ws = W(n);
    await setupBilling(ws);
    await fund(ws, 1000);
    await chat(ws);
    return { ws, job: replyJob(ws, n), raw: `msg:reply:${inbound(n)}`, hashed: `msg:reply:${hashedMessageId(inbound(n))}` };
  }

  it("is written under Meta's id, as before", async () => {
    const { ws, job, raw } = await ready(20);
    expect(await workspace(ws).claimSend(job)).toBe('claimed');
    expect((await holds(ws)).map((h) => [h.ref, h.state])).toEqual([[raw, 'held']]);
  });

  it('stored hashed: the accept finds it, the delivery charges it, and no second hold is made', async () => {
    const { ws, job, raw, hashed } = await ready(21);
    const out = wamidOf('form21');
    expect(await workspace(ws).claimSend(job)).toBe('claimed');
    await exec(ws, 'UPDATE wallet_holds SET ref = ? WHERE ref = ?', hashed, raw);
    expect(await inBilling(ws, (b) => b.onClaim(job, { now: Date.now(), createdAt: Date.now(), windowEndsAt: null }))).toEqual({ kind: 'ok' });
    await workspace(ws).recordOutbound(job.idempotencyKey, { ok: true, wamid: out });
    expect((await sends(ws)).map((s) => s.hold_ref)).toEqual([hashed]);
    await status(ws, out, 'delivered', nowS(), pricing('service'));
    expect((await holds(ws)).map((h) => [h.ref, h.state])).toEqual([[hashed, 'charged']]);
    expect(await charges(ws)).toHaveLength(1);
    expect((await workspace(ws).walletView()).heldMinor).toBe(0);
  });

  it.each([['hashed', 22], ['raw', 23]] as const)('released and claimed again: a %s hold is reopened under its own ref, so the money is held once', async (form, n) => {
    const { ws, job, raw, hashed } = await ready(n);
    const now = Date.now();
    const claim = () => inBilling(ws, (b) => b.onClaim(job, { now, createdAt: now, windowEndsAt: null }));
    expect(await claim()).toEqual({ kind: 'ok' });
    if (form === 'hashed') await exec(ws, 'UPDATE wallet_holds SET ref = ? WHERE ref = ?', hashed, raw);
    const ref = form === 'hashed' ? hashed : raw;
    await inBilling(ws, (b) => b.settleHold(job.idempotencyKey, 'dropped', now));
    expect((await holds(ws)).map((h) => [h.ref, h.state])).toEqual([[ref, 'released']]);
    expect(await claim()).toEqual({ kind: 'ok' });
    expect((await holds(ws)).map((h) => [h.ref, h.state])).toEqual([[ref, 'held']]);
    expect((await workspace(ws).walletView()).heldMinor).toBe(PIASTERS.service);
  });
});

it('the month-end true-up counts sends of both forms', async () => {
  const ws = W(30);
  await setupBilling(ws);
  await fund(ws, 1000);
  const conv = await chat(ws);
  for (const k of ['a', 'b']) {
    const id = wamidOf(`form30${k}`);
    await sendOut(ws, jobOf(await queueText(ws, conv, k)), id);
    if (k === 'b') await hashSend(ws, id);
    await status(ws, id, 'delivered', nowS(), pricing('service', false));
  }
  expect((await charges(ws)).map((r) => r.ref)).toEqual([`meta:${wamidOf('form30a')}`, `meta:${hashedMessageId(wamidOf('form30b'))}`]);
  const usage = await runInDurableObject(workspace(ws), (_i, state) => usageFor(state.storage.sql, monthOf(Date.now())));
  expect(usage).toEqual([{ number_id: pn(ws), minor: 2 * PIASTERS.service, n: 2 }]);
});
