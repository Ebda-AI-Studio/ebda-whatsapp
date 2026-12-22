import { isSuspended } from '../numbers/health';
/**
 * Ordering in chat: browse the Store's catalog, build a cart (or take one sent from Meta's catalog), pick COD, a payment
 * link or InstaPay, give an address, and place the order through the Store bridge. The Store owns orders, stock, prices
 * and payment state; this only asks.
 *
 * Rules (ported from the old bot's state machine, see docs/store-link.md): an image burst, then the list; pagination
 * is encoded in row ids (no server-side page state); there is no terminal state (any message, and the restart words,
 * always lead somewhere); names follow the customer's locale; 150 ms between sends; inside the 24 h window only.
 * A turn is replayable: sends have deterministic idempotency keys and the session is saved last, so a crash re-runs
 * the turn without sending anything twice.
 */
import { featureAllowed } from '../billing/entitlements';
import { z } from 'zod';
import { recordFunnel, type FunnelStep } from '../bot-funnel';
import { buyerKey } from '../buyer-key';
import { locationSchema } from '../meta/webhook-schema';
import type { InboundLocation, InboundMedia, InboundOrder, InboundReply } from '../meta/webhook-schema';
import { isE164 } from '../phone';
import type { SendJob } from '../send-queue';
import { MAX_RETAILER_ID, type Address, type Buyer, type NewAddress, type CatalogRow, type ChatPaymentMethod, type OrderLine, type StoreBridge, type StoreProfile } from '../store-bridge';
import { bridgeForWorkspace, storeLink } from '../store-link';
import { dropProfile, loadProfile } from '../ai/context';
import type { LinkHost } from '../store-link/host';
import { upsertOrder } from '../store-link/order-store';
import { recordOrderAfterErase } from '../store-link/orders';
import { isLinked, readSettings } from '../store-link/settings';
import { normaliseText } from '../text-normalise';
import type { Locale, OrderingCopy } from './copy';
import { parseMinor } from './money';
import { signProofUrl } from './proof-url';
import { alert } from '../observability';

export const BOT_PAGE = 9;
/** A customer has this long after placing an InstaPay order to send the receipt. */
export const PROOF_WINDOW_MS = 48 * 60 * 60 * 1000;
const MAX_CART_LINES = 20;
const MAX_LINE_QTY = 99;
const SCAN_PAGES = 10;
const MAX_ROW_ID = 190;

// ---- input and session ------------------------------------------------------------------------------------------------

export const botInputSchema = z.object({
  messageId: z.number().int(),
  wamid: z.string(),
  from: z.string().min(1),
  phoneNumberId: z.string().min(1),
  profileName: z.string().nullable(),
  type: z.string(),
  text: z.string().nullable(),
  reply: z.object({ kind: z.enum(['button', 'list']), id: z.string(), title: z.string() }).nullable(),
  /** A location pin (PII: kept only in the task and the session, never logged). Optional so tasks stored before this field still parse. */
  location: z.object({ latitude: z.number(), longitude: z.number(), name: z.string().optional(), address: z.string().optional() }).nullish(),
  /** An audio message Meta says is NOT a voice note (an audio file): the agent does not transcribe it. */
  nonVoice: z.boolean().optional(),
  order: z.object({ catalogId: z.string().optional(), note: z.string().optional(), items: z.array(z.object({ retailerId: z.string(), quantity: z.number().int(), price: z.string(), currency: z.string() })) }).nullable(),
});
export type BotInput = z.infer<typeof botInputSchema>;

/** The slice of an inbound message the bot needs, as stored on its scheduled task. */
export function botInputFrom(m: { wamid: string; from: string; type: string; text?: string; reply?: InboundReply; order?: InboundOrder; location?: InboundLocation; media?: InboundMedia; profileName?: string }, messageId: number, phoneNumberId: string): BotInput {
  const pin = m.location ? locationSchema.safeParse(m.location) : null;
  return { messageId, wamid: m.wamid, from: m.from, phoneNumberId, profileName: m.profileName ?? null, type: m.type, text: m.text ? m.text.slice(0, 1024) : null, reply: m.reply ?? null, order: m.order ?? null, ...(pin?.success ? { location: { latitude: pin.data.latitude, longitude: pin.data.longitude, ...(pin.data.name ? { name: pin.data.name.slice(0, 120) } : {}), ...(pin.data.address ? { address: pin.data.address.slice(0, 240) } : {}) } } : {}), ...(m.type === 'audio' && m.media?.voice === false ? { nonVoice: true } : {}) };
}

type Line = { variantId: string; title: string; priceMinor: number; currency: string; quantity: number };
type RowInfo = { title: string; priceMinor: number; currency: string; inStock: boolean };
const sessionData = z.object({
  cart: z.array(z.object({ variantId: z.string(), title: z.string(), priceMinor: z.number().int(), currency: z.string(), quantity: z.number().int() })).default([]),
  rows: z.record(z.string(), z.object({ title: z.string(), priceMinor: z.number().int(), currency: z.string(), inStock: z.boolean() })).default({}),
  pageCursor: z.string().nullable().default(null),
  selected: z.string().nullable().default(null),
  payment: z.enum(['cod', 'link', 'instapay']).nullable().default(null),
  orderKey: z.string().nullable().default(null),
  proofOrderId: z.string().nullable().default(null),
  lastMessageId: z.number().int().default(0),
  /** A delivery pin the customer sent without a label: kept (Chat side only, the Store contract has no coordinates) until the typed address arrives, dropped when the order is placed. */
  pin: z.object({ latitude: z.number(), longitude: z.number() }).nullable().default(null),
});
type Data = z.infer<typeof sessionData>;
const STATES = ['idle', 'browsing', 'choosing_qty', 'cart', 'choosing_payment', 'choosing_address', 'awaiting_address', 'awaiting_proof'] as const;
type State = (typeof STATES)[number];
type Session = { state: State; locale: Locale; data: Data; fresh: boolean };

// ---- outbound messages -------------------------------------------------------------------------------------------------

export type BotMsg =
  | { kind: 'text'; text: string }
  | { kind: 'image'; link: string; caption: string }
  | { kind: 'buttons'; body: string; buttons: { id: string; title: string }[] }
  | { kind: 'location'; latitude: number; longitude: number; name: string; address: string }
  | { kind: 'list'; body: string; button: string; rows: { id: string; title: string; description?: string }[] };

const cut = (s: string, n: number) => (Array.from(s).length <= n ? s : `${Array.from(s).slice(0, n - 1).join('')}…`);

export function toJob(host: LinkHost, to: string, pn: string, key: string, m: BotMsg): { job: SendJob; type: string; preview: string } {
  const base = { workspaceId: host.workspaceId, phoneNumberId: pn, to, idempotencyKey: key };
  switch (m.kind) {
    case 'text': return { job: { ...base, kind: 'text', text: cut(m.text, 4096) }, type: 'text', preview: m.text };
    case 'image': return { job: { ...base, kind: 'image_link', imageLink: { link: m.link, caption: cut(m.caption, 1024) } }, type: 'image', preview: m.caption };
    case 'location': return { job: { ...base, kind: 'location', location: { latitude: m.latitude, longitude: m.longitude, name: cut(m.name, 100), address: cut(m.address, 300) } }, type: 'location', preview: m.name };
    case 'buttons': return { job: { ...base, kind: 'interactive', interactive: { body: cut(m.body, 1024), buttons: m.buttons.slice(0, 3).map((b) => ({ id: b.id, title: cut(b.title, 20) })) } }, type: 'interactive', preview: m.body };
    case 'list': return { job: { ...base, kind: 'list', list: { body: cut(m.body, 1024), button: cut(m.button, 20), rows: m.rows.slice(0, 10).map((r) => ({ id: r.id, title: cut(r.title, 24), ...(r.description ? { description: cut(r.description, 72) } : {}) })) } }, type: 'interactive', preview: m.body };
  }
}

// ---- aborting a turn ---------------------------------------------------------------------------------------------------

class TurnAborted extends Error {}

/** The customer was erased while this turn was running: the inbound message is gone or its tombstone exists. */
function erasedOrGone(host: LinkHost, input: BotInput): boolean {
  return !host.sql.exec('SELECT 1 FROM messages WHERE id = ?', input.messageId).toArray().length
    || host.sql.exec('SELECT 1 FROM erased_keys WHERE key = ?', `reply:${input.wamid}`).toArray().length > 0;
}

/**
 * The customer said stop AFTER sending the message this turn answers: the pending answer is cancelled. (A customer who opted
 * out EARLIER and writes in again gets a plain service answer: Ruling in the ledger, 4.4 Final.)
 */
function optedOutSince(host: LinkHost, input: BotInput): boolean {
  const r = host.sql.exec<{ opted_out_at: number | null; created_at: number }>(
    'SELECT ct.opted_out_at, m.created_at FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN contacts ct ON ct.id = c.contact_id WHERE m.id = ?', input.messageId,
  ).toArray()[0];
  return !!r && r.opted_out_at !== null && r.opted_out_at >= r.created_at;
}

/** True when the customer was erased or said stop after sending this message: nothing more may be written or sent for it. */
export function turnGone(host: LinkHost, input: BotInput): boolean {
  return erasedOrGone(host, input) || optedOutSince(host, input);
}

/** Called after every await that precedes a write: stops the turn without writing when the customer is gone or opted out. */
function alive(t: Turn): void {
  if (turnGone(t.host, t.input)) throw new TurnAborted();
}

// ---- the turn ----------------------------------------------------------------------------------------------------------

type Turn = {
  host: LinkHost; copy: OrderingCopy; bridge: StoreBridge; ws: string; input: BotInput; now: number;
  session: Session; out: BotMsg[]; steps: Set<FunnelStep>; profile?: StoreProfile | null; buyer?: Buyer | null;
};

const loc = <T extends Record<Locale, string>>(t: Turn, l: T): string => l[t.session.locale];
const say = (t: Turn, text: string): void => {
  t.out.push({ kind: 'text', text });
};

const queues = new Map<string, Promise<unknown>>();
/** Turns of one customer (the ordering bot's and the AI agent's alike) run one at a time, in arrival order. */
export const serialisedTurn = <T>(host: Pick<LinkHost, 'workspaceId'>, from: string, run: () => Promise<T>): Promise<T> => serialised(`${host.workspaceId}:${from}`, run);
function serialised<T>(key: string, run: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(run);
  queues.set(key, next);
  void next.finally(() => { if (queues.get(key) === next) queues.delete(key); }).catch(() => undefined);
  return next;
}

/** The bot answers only while the Store link is on: a Store bound, copy registered, store linked and the switch on. */
export function orderingActive(host: Pick<LinkHost, 'sql' | 'env' | 'workspaceId'>): boolean {
  return !isSuspended(host.sql) && bridgeForWorkspace(host.env, host.workspaceId) !== null && storeLink().copy !== null && isLinked(host) && readSettings(host).orderingBot && featureAllowed(host.sql, 'order_in_chat');
}

function loadSession(host: LinkHost, waId: string): Session {
  const row = host.sql.exec<{ state: string; locale: string; data: string }>('SELECT state, locale, data FROM bot_sessions WHERE wa_id = ?', waId).toArray()[0];
  if (row) {
    const data = sessionData.safeParse(JSON.parse(row.data));
    if (data.success && (STATES as readonly string[]).includes(row.state)) return { state: row.state as State, locale: row.locale === 'en' ? 'en' : 'ar', data: data.data, fresh: false };
  }
  return { state: 'idle', locale: 'ar', data: sessionData.parse({}), fresh: true };
}

function saveSession(t: Turn): void {
  t.session.data.lastMessageId = t.input.messageId;
  t.host.sql.exec(
    'INSERT INTO bot_sessions (wa_id, state, locale, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(wa_id) DO UPDATE SET state = excluded.state, locale = excluded.locale, data = excluded.data, updated_at = excluded.updated_at',
    t.input.from, t.session.state, t.session.locale, JSON.stringify(t.session.data), t.now,
  );
}

export async function runBotTurn(host: LinkHost, input: BotInput, now: number): Promise<void> {
  await serialisedTurn(host, input.from, () => runBotTurnLocked(host, input, now));
}

/** A session this old is a forgotten browse, not a conversation in progress: the agent may answer instead. */
export const ORDERING_STALE_MS = 30 * 60_000;

/**
 * Does the ordering bot own this message? Yes while the customer is mid-order (a recent session that is not idle), for
 * everything that is not free text (list/button taps, a Meta cart, a payment picture) and for its keywords.
 */
/** Is this customer's recent bot session waiting for the delivery address? (A location pin is the answer only there.) */
export function awaitingAddress(host: Pick<LinkHost, 'sql'>, from: string, now: number): boolean {
  const row = host.sql.exec<{ state: string; updated_at: number }>('SELECT state, updated_at FROM bot_sessions WHERE wa_id = ?', from).toArray()[0];
  return !!row && row.state === 'awaiting_address' && now - row.updated_at < ORDERING_STALE_MS;
}

export function orderingEngaged(host: Pick<LinkHost, 'sql'>, input: BotInput, now: number): boolean {
  if (input.type !== 'text' || input.reply || input.order) return true;
  const row = host.sql.exec<{ state: string; updated_at: number }>('SELECT state, updated_at FROM bot_sessions WHERE wa_id = ?', input.from).toArray()[0];
  if (row && row.state !== 'idle' && now - row.updated_at < ORDERING_STALE_MS) return true;
  const copy = storeLink().copy;
  const word = input.text ? normaliseText(input.text) : '';
  if (!copy || !word) return false;
  return normIn(copy.restartWords).has(word) || normIn(copy.ordersWords).has(word) || (['ar', 'en'] as const).some((l) => normIn(copy.languageWords[l]).has(word));
}

/** The ordering turn itself; the caller holds the customer's turn lock (`serialisedTurn`). `restart` opens the catalog regardless of the message (the AI agent hands over with it). */
export async function runBotTurnLocked(host: LinkHost, input: BotInput, now: number, opts: { restart?: boolean } = {}): Promise<void> {
  const copy = storeLink().copy;
  const bridge = bridgeForWorkspace(host.env, host.workspaceId);
  if (!copy || !bridge || !orderingActive(host)) return;
  const session = loadSession(host, input.from);
  if (session.data.lastMessageId >= input.messageId) return; // already applied (a replayed task)
  const t: Turn = { host, copy, bridge, ws: host.workspaceId, input, now, session, out: [], steps: new Set() };
  try {
    alive(t);
    if (session.fresh) {
      const p = await profile(t);
      if (p) session.locale = p.locale;
    }
    await (opts.restart ? restart(t) : dispatch(t));
    alive(t);
    await flush(t);
    alive(t);
    // Before the session is saved: a turn that dies in between is replayed and the (day, step, customer) key makes the second record a no-op.
    for (const step of t.steps) await recordFunnel(host, { step, waId: input.from, now, skip: () => turnGone(host, input) });
    alive(t);
    saveSession(t);
  } catch (err) {
    if (!(err instanceof TurnAborted)) throw err;
    // erased or opted out meanwhile: nothing is written, nothing more is sent
  }
}

async function profile(t: Turn): Promise<StoreProfile | null> {
  if (t.profile !== undefined) return t.profile;
  const r = await t.bridge.getStoreProfile(t.ws);
  t.profile = r.ok ? r.value : null;
  return t.profile;
}

async function buyerOf(t: Turn): Promise<Buyer | null> {
  if (t.buyer !== undefined) return t.buyer;
  const secret = storeLink().buyerSecret(t.host.env);
  const e164 = `+${t.input.from}`;
  if (!secret || !isE164(e164)) {
    alert('bot_buyer_key_unavailable', { workspace: t.ws, why: secret ? 'bad_number' : 'no_secret' });
    t.buyer = null;
    return null;
  }
  t.buyer = { buyerKey: await buyerKey(secret, e164), phoneE164: e164, name: t.input.profileName ? cut(t.input.profileName, 60) : null, locale: t.session.locale };
  return t.buyer;
}

/** Stores and sends the turn's messages in order. A replayed turn skips what exists and re-delivers what never left. */
async function flush(t: Turn): Promise<void> {
  const { host } = t;
  for (let i = 0; i < t.out.length; i++) {
    const key = `bot:${t.input.messageId}:${i}`;
    const built = toJob(host, t.input.from, t.input.phoneNumberId, key, t.out[i]!);
    host.storage.transactionSync(() => {
      alive(t); // never re-create a contact that was erased since the last send
      if (host.sql.exec('SELECT 1 FROM messages WHERE idempotency_key = ?', key).toArray().length) return;
      const { conversationId } = host.ensureConversation(t.input.from, t.now);
      host.insertOutbound(conversationId, { type: built.type, preview: built.preview, body: built.preview, key, author: 'bot' }, t.now);
    });
    await host.deliver(built.job);
    if (i < t.out.length - 1 && host.sendGapMs > 0) await new Promise((r) => setTimeout(r, host.sendGapMs));
  }
}

// ---- routing -----------------------------------------------------------------------------------------------------------

const normIn = (words: readonly string[]) => new Set(words.map(normaliseText));

async function dispatch(t: Turn): Promise<void> {
  const { input: i, copy } = t;
  const word = i.type === 'text' && i.text ? normaliseText(i.text) : '';
  if (word) {
    if (normIn(copy.restartWords).has(word)) return restart(t);
    if (normIn(copy.ordersWords).has(word)) return showOrders(t);
    for (const l of ['ar', 'en'] as const) if (normIn(copy.languageWords[l]).has(word)) { t.session.locale = l; return restart(t); }
  }
  if (i.order) return receiveCart(t);
  if (i.type === 'location') return receivePin(t);
  if (i.type === 'image') return receiveImage(t);
  const id = i.reply?.id;
  if (id) {
    if (id.startsWith('v:')) return pick(t, id.slice(2));
    if (id.startsWith('more:')) return browse(t, id.slice(5), false);
    if (id.startsWith('q:') && t.session.state === 'choosing_qty') return quantity(t, Number(id.slice(2)));
    if (id === 'cart:checkout') return checkout(t);
    if (id === 'cart:more') return browse(t, null, false);
    if (id === 'cart:clear') { t.session.data.cart = []; t.session.data.orderKey = null; return browse(t, null, true); }
    if (id.startsWith('pay:') && t.session.state === 'choosing_payment') return choosePayment(t, id.slice(4));
    if (id.startsWith('addr:') && t.session.state === 'choosing_address') return chooseAddress(t, id.slice(5));
  }
  switch (t.session.state) {
    case 'choosing_qty': {
      const n = i.type === 'text' && i.text ? parseQty(i.text) : null;
      if (n) return quantity(t, n);
      break;
    }
    case 'awaiting_address':
      if (i.type === 'text' && i.text && i.text.trim().length >= 3) return placeWithText(t, i.text.trim());
      break;
    case 'idle':
    case 'browsing':
      return browse(t, null, t.session.state === 'idle');
    default:
  }
  say(t, loc(t, t.copy.t.useButtons));
  return reprompt(t);
}

/** The customer typed a number: accepted as a quantity. Arabic digits are normalised first. */
function parseQty(text: string): number | null {
  const n = Number(normaliseText(text));
  return Number.isInteger(n) && n >= 1 && n <= MAX_LINE_QTY ? n : null;
}

async function reprompt(t: Turn): Promise<void> {
  switch (t.session.state) {
    case 'choosing_qty': return askQuantity(t);
    case 'cart': return cartSummary(t);
    case 'choosing_payment': return askPayment(t);
    case 'choosing_address': return askAddress(t);
    case 'awaiting_address': return say(t, loc(t, t.copy.t.askAddress));
    case 'awaiting_proof': return say(t, loc(t, t.copy.t.awaitingReceipt));
    default: return browse(t, null, false);
  }
}

async function restart(t: Turn): Promise<void> {
  t.session.data.cart = [];
  t.session.data.selected = null;
  t.session.data.payment = null;
  t.session.data.orderKey = null;
  t.session.data.pin = null;
  return browse(t, null, true);
}

// ---- browsing ----------------------------------------------------------------------------------------------------------

const nameOf = (t: Turn, r: Pick<CatalogRow, 'title' | 'titleAr'>) => (t.session.locale === 'ar' && r.titleAr ? r.titleAr : r.title);
const money = (t: Turn, minor: number, currency: string) => t.copy.money(minor, currency, t.session.locale);

async function unavailable(t: Turn): Promise<void> {
  say(t, loc(t, t.copy.t.storeUnavailable));
}

/** An image per product, then the list. Row ids carry what the next tap needs (`v:<variant>`, `more:<cursor>`). */
async function browse(t: Turn, cursor: string | null, greet: boolean): Promise<void> {
  const res = await t.bridge.listCatalog(t.ws, cursor, BOT_PAGE);
  if (!res.ok) return unavailable(t);
  if (greet) {
    const p = await profile(t);
    t.out.push({ kind: 'text', text: t.copy.t.greeting(p?.name ?? '', t.session.locale) });
  }
  const items = res.value.items;
  if (!items.length) {
    say(t, loc(t, t.copy.t.emptyCatalog));
    t.session.state = 'idle';
    return;
  }
  const rows: Record<string, RowInfo> = {};
  for (const r of items) {
    const name = nameOf(t, r);
    rows[r.retailerId] = { title: name, priceMinor: r.priceMinor, currency: r.currency, inStock: r.availability === 'in_stock' };
    if (r.imageUrl && /^https:\/\/\S+$/.test(r.imageUrl)) t.out.push({ kind: 'image', link: r.imageUrl, caption: `${name}\n${money(t, r.priceMinor, r.currency)}` });
  }
  const listRows = items.map((r) => ({
    id: `v:${r.retailerId}`,
    title: nameOf(t, r),
    description: `${money(t, r.priceMinor, r.currency)}${r.availability === 'in_stock' ? '' : ` · ${loc(t, t.copy.t.outOfStockTag)}`}`,
  })).filter((r) => r.id.length <= MAX_ROW_ID);
  const next = res.value.nextCursor;
  if (next && `more:${next}`.length <= MAX_ROW_ID) listRows.push({ id: `more:${next}`, title: loc(t, t.copy.t.moreRow), description: '' });
  t.steps.add('browse');
  t.out.push({ kind: 'list', body: loc(t, t.copy.t.browseBody), button: loc(t, t.copy.t.browseButton), rows: listRows.map((r) => (r.description ? r : { id: r.id, title: r.title })) });
  t.session.data.rows = rows;
  t.session.data.pageCursor = cursor;
  t.session.state = 'browsing';
}

/** The row for a variant: from the page the customer is looking at, else found by walking the catalog (an older list). */
async function rowFor(t: Turn, variantId: string): Promise<RowInfo | null> {
  const known = t.session.data.rows[variantId] ?? t.session.data.cart.find((l) => l.variantId === variantId);
  if (known) return 'inStock' in known ? known : { title: known.title, priceMinor: known.priceMinor, currency: known.currency, inStock: true };
  let cursor: string | null = null;
  for (let p = 0; p < SCAN_PAGES; p++) {
    const res = await t.bridge.listCatalog(t.ws, cursor, 100);
    if (!res.ok) return null;
    const hit = res.value.items.find((r) => r.retailerId === variantId);
    if (hit) return { title: nameOf(t, hit), priceMinor: hit.priceMinor, currency: hit.currency, inStock: hit.availability === 'in_stock' };
    cursor = res.value.nextCursor;
    if (!cursor) break;
  }
  return null;
}

async function pick(t: Turn, variantId: string): Promise<void> {
  const row = await rowFor(t, variantId);
  if (!row) {
    say(t, loc(t, t.copy.t.useButtons));
    return browse(t, null, false);
  }
  if (!row.inStock) {
    t.out.push({ kind: 'text', text: t.copy.t.outOfStock([row.title], t.session.locale) });
    return browse(t, t.session.data.pageCursor, false);
  }
  t.session.data.rows[variantId] = row;
  t.session.data.selected = variantId;
  t.session.state = 'choosing_qty';
  return askQuantity(t);
}

function askQuantity(t: Turn): void {
  const id = t.session.data.selected;
  const row = id ? t.session.data.rows[id] : undefined;
  if (!id || !row) {
    t.session.state = 'idle';
    return;
  }
  t.out.push({ kind: 'buttons', body: t.copy.t.askQuantity(row.title, t.session.locale), buttons: [1, 2, 3].map((n) => ({ id: `q:${n}`, title: String(n) })) });
}

async function quantity(t: Turn, n: number): Promise<void> {
  const id = t.session.data.selected;
  const row = id ? t.session.data.rows[id] : undefined;
  if (!id || !row || !Number.isInteger(n) || n < 1 || n > MAX_LINE_QTY) return browse(t, null, false);
  const cart = t.session.data.cart;
  const have = cart.find((l) => l.variantId === id);
  if (have) have.quantity = Math.min(MAX_LINE_QTY, have.quantity + n);
  else if (cart.length < MAX_CART_LINES) cart.push({ variantId: id, title: row.title, priceMinor: row.priceMinor, currency: row.currency, quantity: n });
  t.session.data.selected = null;
  t.session.data.orderKey = null; // a changed cart is a new order attempt
  if (cart.length) t.steps.add('cart');
  return cartSummary(t);
}

// ---- cart --------------------------------------------------------------------------------------------------------------

const subtotal = (cart: Line[]) => cart.reduce((n, l) => n + l.priceMinor * l.quantity, 0);

function cartSummary(t: Turn): void {
  const cart = t.session.data.cart;
  if (!cart.length) {
    say(t, loc(t, t.copy.t.cartEmpty));
    t.session.state = 'idle';
    return;
  }
  t.out.push({
    kind: 'buttons',
    body: t.copy.t.cartSummary(cart.map((l) => ({ title: l.title, quantity: l.quantity })), money(t, subtotal(cart), cart[0]!.currency), t.session.locale),
    buttons: [{ id: 'cart:checkout', title: loc(t, t.copy.t.cartButtons.checkout) }, { id: 'cart:more', title: loc(t, t.copy.t.cartButtons.addMore) }, { id: 'cart:clear', title: loc(t, t.copy.t.cartButtons.clear) }],
  });
  t.session.state = 'cart';
}

/**
 * A cart sent from Meta's catalogue replaces ours. Nothing in it is trusted but the ids and quantities (Ruling WA-CAT-4): every line is read from the
 * Store just now, so the price, the stock and whether the product still exists are the Store's, never the cart's. Lines the Store no longer sells or
 * has sold out are dropped with a clear message; a cart whose prices were stale says so. The order key comes from the cart message's own id, so one cart
 * message can only ever become one order, however often the webhook is replayed.
 */
async function receiveCart(t: Turn): Promise<void> {
  const order = t.input.order!;
  const mine = readSettings(t.host).catalogId;
  const asked = new Map<string, { quantity: number; metaPriceMinor: number | null }>();
  // A cart from another catalogue (ids could collide with ours) is not ours to read.
  const foreign = Boolean(mine && order.catalogId && order.catalogId !== mine);
  if (!foreign) {
    for (const it of order.items) {
      if (!it.retailerId || asked.size >= MAX_CART_LINES && !asked.has(it.retailerId)) continue;
      const have = asked.get(it.retailerId);
      asked.set(it.retailerId, { quantity: Math.min(MAX_LINE_QTY, (have?.quantity ?? 0) + Math.max(1, Math.min(MAX_LINE_QTY, it.quantity))), metaPriceMinor: parseMinor(it.price) });
    }
  }
  // The Store refuses a whole call for one id over 64 characters: such a line cannot be ours, so it is dropped here (reported as unknown below), never allowed to fail the cart.
  const askable = [...asked.keys()].filter((id) => id.length <= MAX_RETAILER_ID);
  const res = askable.length ? await t.bridge.getProducts(t.ws, askable) : null;
  if (res && !res.ok) return unavailable(t);
  const live = new Map((res?.ok ? res.value.items : []).map((r) => [r.retailerId, r]));
  const cart: Line[] = [];
  const soldOut: string[] = [];
  const unknown: string[] = [];
  let repriced = false;
  for (const [id, want] of asked) {
    const row = live.get(id);
    const known = t.session.data.rows[id] ?? t.session.data.cart.find((l) => l.variantId === id);
    if (!row) { unknown.push(known?.title ?? loc(t, { ar: 'منتج', en: 'an item' })); continue; }
    const name = nameOf(t, row);
    if (row.availability !== 'in_stock') { soldOut.push(name); continue; }
    if (want.metaPriceMinor !== null && want.metaPriceMinor !== row.priceMinor) repriced = true;
    cart.push({ variantId: id, title: name, priceMinor: row.priceMinor, currency: row.currency, quantity: want.quantity });
  }
  if (soldOut.length) t.out.push({ kind: 'text', text: t.copy.t.outOfStock(soldOut, t.session.locale) });
  if (unknown.length) t.out.push({ kind: 'text', text: t.copy.t.cards.cartUnknown(unknown, t.session.locale) });
  t.session.data.cart = cart;
  t.session.data.selected = null;
  t.session.data.payment = null;
  t.session.data.orderKey = cart.length ? `cart:${t.input.wamid}` : null;
  if (!cart.length) {
    say(t, loc(t, foreign ? t.copy.t.cards.cartOtherCatalogue : t.copy.t.cards.cartAllGone));
    t.session.state = 'idle';
    return;
  }
  if (repriced) say(t, loc(t, t.copy.t.cards.cartRepriced));
  t.steps.add('cart');
  return cartSummary(t);
}

// ---- checkout ----------------------------------------------------------------------------------------------------------

async function checkout(t: Turn): Promise<void> {
  if (!t.session.data.cart.length) return cartSummary(t);
  t.steps.add('checkout');
  const p = await profile(t);
  if (!p) return unavailable(t);
  const methods = p.paymentMethods;
  if (!methods.length) {
    say(t, loc(t, t.copy.t.orderFailed));
    return;
  }
  t.session.data.orderKey ??= crypto.randomUUID();
  if (methods.length === 1) {
    t.session.data.payment = methods[0]!;
    return askAddress(t);
  }
  t.session.state = 'choosing_payment';
  return askPayment(t);
}

async function askPayment(t: Turn): Promise<void> {
  const p = await profile(t);
  const methods = p?.paymentMethods ?? [];
  t.out.push({ kind: 'buttons', body: loc(t, t.copy.t.choosePayment), buttons: methods.slice(0, 3).map((m) => ({ id: `pay:${m}`, title: loc(t, t.copy.t.paymentTitles[m]) })) });
}

async function choosePayment(t: Turn, id: string): Promise<void> {
  const p = await profile(t);
  const m = id as ChatPaymentMethod;
  if (!p || !p.paymentMethods.includes(m)) return askPayment(t);
  t.session.data.payment = m;
  return askAddress(t);
}

async function askAddress(t: Turn): Promise<void> {
  const buyer = await buyerOf(t);
  if (!buyer) return unavailable(t);
  const res = await t.bridge.getCustomerAddresses(t.ws, buyer.buyerKey, buyer.phoneE164);
  const saved: Address[] = res.ok ? res.value.items.slice(0, 9) : [];
  if (!saved.length) {
    say(t, loc(t, t.copy.t.askAddress));
    t.session.state = 'awaiting_address';
    return;
  }
  // A returning customer with a default address: one question, two buttons ("same address as last time?"); anything else (or no profile) shows the list.
  const { sameAddress, sameAddressYes, sameAddressNo } = t.copy.t;
  const def = sameAddress && sameAddressYes && sameAddressNo ? (await loadProfile(t.host, t.bridge, t.input.from, t.now))?.defaultAddress : null;
  const same = def ? saved.find((a) => a.id === def.id) : undefined;
  if (same && sameAddress && sameAddressYes && sameAddressNo) {
    t.out.push({ kind: 'buttons', body: sameAddress(`${same.street}, ${same.area}`, t.session.locale), buttons: [{ id: `addr:${same.id}`, title: loc(t, sameAddressYes) }, { id: 'addr:new', title: loc(t, sameAddressNo) }] });
    t.session.state = 'choosing_address';
    return;
  }
  const rows = saved.map((a) => ({ id: `addr:${a.id}`, title: a.label ?? `${a.area}`, description: `${a.street}, ${a.area}` }));
  rows.push({ id: 'addr:new', title: loc(t, t.copy.t.newAddressRow), description: '' });
  t.out.push({ kind: 'list', body: loc(t, t.copy.t.chooseAddress), button: loc(t, t.copy.t.addressesButton), rows: rows.map((r) => (r.description ? r : { id: r.id, title: r.title })) });
  t.session.state = 'choosing_address';
}

async function chooseAddress(t: Turn, id: string): Promise<void> {
  if (id === 'new') {
    say(t, loc(t, t.copy.t.askAddress));
    t.session.state = 'awaiting_address';
    return;
  }
  return placeOrder(t, { addressId: id });
}

async function placeWithText(t: Turn, text: string): Promise<void> {
  const parts = text.split(/[,،]/).map((s) => s.trim()).filter(Boolean);
  const area = cut(parts[0] ?? text, 120);
  const street = cut(parts.slice(1).join(', ') || area, 240);
  return placeAddress(t, { area, street });
}

/** Saves the address in the Store's address book (best effort) and orders to it; a failed save still orders with the address inline. */
async function placeAddress(t: Turn, address: NewAddress): Promise<void> {
  const buyer = await buyerOf(t);
  if (buyer) {
    alive(t);
    const saved = await t.bridge.saveCustomerAddress(t.ws, buyer.buyerKey, address, buyer.phoneE164);
    if (saved.ok) {
      dropProfile(t.host, t.input.from); // the cached customer profile (default address) is stale now
      return placeOrder(t, { addressId: saved.value.address.id });
    }
  }
  return placeOrder(t, { address });
}

/**
 * A WhatsApp location pin in the address step is the delivery address. The Store contract (bridge v1) has no coordinates field, so only the pin's own
 * label/address text goes to the Store (as the address text) and the coordinates stay in this session (Chat side, dropped when the order is placed).
 * No reverse geocoding: nothing leaves for an outside service. A pin with no label asks for one line of text; the typed address then completes it.
 */
async function receivePin(t: Turn): Promise<void> {
  const pin = t.input.location;
  const { pinReceived, pinNeedsText } = t.copy.t;
  if (t.session.state !== 'awaiting_address' || !pin || !pinReceived || !pinNeedsText) return;
  t.session.data.pin = { latitude: pin.latitude, longitude: pin.longitude };
  const shown = pin.name ?? pin.address;
  if (!shown) return say(t, loc(t, pinNeedsText));
  say(t, pinReceived(cut(shown, 120), t.session.locale));
  if (!pin.name) return placeWithText(t, pin.address!);
  return placeAddress(t, { label: cut(pin.name, 40), area: cut(pin.name, 120), street: cut(pin.address ?? pin.name, 240) });
}

async function placeOrder(t: Turn, where: { addressId: string } | { address: { area: string; street: string } }): Promise<void> {
  const d = t.session.data;
  const method = d.payment;
  const buyer = await buyerOf(t);
  if (!method || !buyer || !d.cart.length) return cartSummary(t);
  const items: OrderLine[] = d.cart.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
  // One key per order attempt: a retry after a timeout reaches the same order instead of creating a second one.
  d.orderKey ??= crypto.randomUUID();
  alive(t); // never ask the Store to create an order for a customer who was erased or has just said stop
  const res = await t.bridge.createOrderFromChat(t.ws, { items, buyer, ...where, paymentMethod: method, idempotencyKey: `bot:${t.ws}:${d.orderKey}` });
  if (!res.ok) {
    if ((res.reason === 'out_of_stock' || res.reason === 'not_found') && res.outOfStock?.length) {
      const gone = new Set(res.outOfStock);
      const names = d.cart.filter((l) => gone.has(l.variantId)).map((l) => l.title);
      d.cart = d.cart.filter((l) => !gone.has(l.variantId));
      d.orderKey = null;
      t.out.push({ kind: 'text', text: t.copy.t.outOfStock(names.length ? names : [...gone], t.session.locale) });
      return cartSummary(t);
    }
    // The bridge cannot carry a shopper's own text, so asking to try again would never work: say where the product can be ordered.
    if (res.code === 'PERSONALISATION_REQUIRED') {
      // The Store's message is for people and can be reworded at any time, so it is never read. One line needs no id.
      const named = d.cart.length === 1 ? d.cart : d.cart.filter((l) => res.needsText?.includes(l.variantId));
      d.cart = d.cart.filter((l) => !named.includes(l));
      d.orderKey = null;
      say(t, t.copy.t.needsOwnText(named.map((l) => l.title), t.session.locale));
      return cartSummary(t);
    }
    // The same key with different lines: this attempt can never succeed, so the next one starts a fresh order key.
    if (res.code === 'IDEMPOTENCY_CONFLICT') d.orderKey = null;
    if (res.reason === 'payment_method_disabled') {
      t.session.state = 'choosing_payment';
      return askPayment(t);
    }
    say(t, loc(t, res.reason === 'unavailable' || res.reason === 'not_linked' ? t.copy.t.storeUnavailable : t.copy.t.orderFailed));
    return;
  }
  const o = res.value;
  if (erasedOrGone(t.host, t.input)) {
    // The Store created an order for a customer erased while the call was in flight: keep only the order id and the hashed key
    // so the Store can be told to erase or cancel it, and never drop it silently.
    t.host.storage.transactionSync(() => recordOrderAfterErase(t.host, { orderId: o.orderId, buyerKey: buyer.buyerKey }, t.now));
    await t.host.arm();
    throw new TurnAborted();
  }
  const total = o.totalMinor ?? subtotal(d.cart);
  const currency = o.currency ?? d.cart[0]!.currency;
  dropProfile(t.host, t.input.from); // a new order changes the customer's recent orders and default address
  upsertOrder(t.host, { orderId: o.orderId, orderNumber: o.orderNumber, waId: t.input.from, buyerKey: buyer.buyerKey, paymentMethod: method, status: 'created', totalMinor: total, currency, locale: t.session.locale }, t.now);
  t.steps.add('order');
  const L = t.session.locale;
  d.cart = [];
  d.selected = null;
  d.orderKey = null;
  d.payment = null;
  d.pin = null; // the coordinates were never sent anywhere; they go with the order
  t.session.state = 'idle'; // never terminal: the next message starts a new order
  if (method === 'cod') {
    t.out.push({ kind: 'text', text: t.copy.t.codPlaced(o.orderNumber, money(t, total, currency), L) });
  } else if (method === 'link') {
    const url = await paymentUrl(t, o);
    t.out.push({ kind: 'text', text: url ? t.copy.t.linkPlaced(o.orderNumber, url, L) : loc(t, t.copy.t.storeUnavailable) });
  } else if (o.instapay) {
    t.host.sql.exec('UPDATE store_orders SET proof_deadline_at = ? WHERE order_id = ?', t.now + PROOF_WINDOW_MS, o.orderId);
    t.out.push({ kind: 'text', text: t.copy.t.instapayPlaced(o.orderNumber, o.instapay.ipa, money(t, o.instapay.amountMinor, currency), o.instapay.reference, L) });
    t.session.state = 'awaiting_proof';
    d.proofOrderId = o.orderId;
  } else {
    say(t, loc(t, t.copy.t.orderFailed));
  }
}

/** The payment page for a "pay online" order: the order's own link, else the Store's, else a checkout link for the same cart. */
async function paymentUrl(t: Turn, o: { orderId: string; paymentUrl: string | null }): Promise<string | null> {
  if (o.paymentUrl) return o.paymentUrl;
  const buyer = await buyerOf(t); // the verified sender's key travels as the order proof
  const link = await t.bridge.getPaymentLink(t.ws, o.orderId, buyer?.buyerKey);
  if (link.ok) return link.value.url;
  if (!buyer) return null;
  const checkout = await t.bridge.createCheckoutLink(t.ws, { items: t.session.data.cart.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), buyer });
  return checkout.ok ? checkout.value.checkoutUrl : null;
}

// ---- payment receipt ---------------------------------------------------------------------------------------------------

/**
 * A picture while an InstaPay order waits for its transfer: forwarded to the Store once (the order stays
 * pending_payment until the Store itself confirms the money). Pictures at any other time are ignored.
 */
/** The ONE query for "this customer's latest InstaPay order" (the proof step reads it; the router and `receiveImage` both go through it, so they cannot disagree). */
type ProofOrder = { order_id: string; order_number: string | null; status: string | null; proof_wamid: string | null; proof_deadline_at: number | null };
function latestInstapayOrder(host: Pick<LinkHost, 'sql'>, from: string): ProofOrder | undefined {
  return host.sql.exec<ProofOrder>(
    "SELECT order_id, order_number, status, proof_wamid, proof_deadline_at FROM store_orders WHERE wa_id = ? AND payment_method = 'instapay' ORDER BY updated_at DESC LIMIT 1", from,
  ).toArray()[0];
}
/** The order is over: a picture means nothing for it. */
const proofClosed = (status: string | null): boolean => ['cancelled', 'refunded', 'returned'].includes(status ?? '');
/** The money is in (or the goods are): the order no longer waits for a proof. */
const proofSettled = (status: string | null): boolean => status === 'paid' || status === 'delivered';
/**
 * Is this customer's latest InstaPay order waiting for a payment proof? Yes while it is open and not yet paid/delivered; then the ordering bot owns the picture (`receiveImage`).
 * Anywhere else a picture goes to the agent's throttled media note (one per 10 minutes), never to an unthrottled "proof already received" reply (audit row 25, m2).
 */
export function proofExpected(host: Pick<LinkHost, 'sql'>, from: string): boolean {
  const order = latestInstapayOrder(host, from);
  return !!order && !proofClosed(order.status) && !proofSettled(order.status);
}

/** One "proof already received" reply per customer per this long (10 minutes); a customer who resends the screenshot gets nothing more until the gap has passed. */
export const PROOF_ALREADY_GAP_MS = 10 * 60_000;
/** The reply is answered once, then quiet: measured from the stored reply itself (same text, same customer), so erasure/retention cover it and there is no new state. */
function sayProofAlready(t: Turn): void {
  const text = loc(t, t.copy.t.proofAlready);
  const recent = t.host.sql.exec<{ n: number }>(
    `SELECT count(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN contacts ct ON ct.id = c.contact_id
     WHERE ct.wa_id = ? AND m.direction = 'out' AND m.body = ? AND m.created_at > ? AND m.idempotency_key NOT LIKE ?`, // not this turn's own reply: a replayed turn must still re-deliver it
    t.input.from, text, t.now - PROOF_ALREADY_GAP_MS, `bot:${t.input.messageId}:%`,
  ).one().n > 0;
  if (!recent) say(t, text);
}

async function receiveImage(t: Turn): Promise<void> {
  const { host, input: i } = t;
  const order = latestInstapayOrder(host, i.from);
  if (!order || proofClosed(order.status)) return;
  // Reached with a settled order only when the agent is off (the router sends those pictures to the agent's media note otherwise): the old one-line answer stays for that case.
  if (order.proof_wamid || proofSettled(order.status)) {
    sayProofAlready(t);
    return;
  }
  if (order.proof_deadline_at !== null && order.proof_deadline_at < t.now) {
    say(t, loc(t, t.copy.t.proofExpired));
    return;
  }
  const media = host.sql.exec<{ media_r2_key: string | null; media_mime: string | null }>('SELECT media_r2_key, media_mime FROM messages WHERE id = ?', i.messageId).toArray()[0];
  if (!media?.media_r2_key) throw new Error('payment screenshot is not stored yet'); // the media download task is still running: retry
  if (!media.media_mime?.startsWith('image/')) {
    say(t, loc(t, t.copy.t.awaitingReceipt));
    return;
  }
  alive(t);
  const claimed = host.sql.exec('UPDATE store_orders SET proof_wamid = ?, proof_at = ? WHERE order_id = ? AND proof_wamid IS NULL', i.wamid, t.now, order.order_id).rowsWritten > 0;
  if (!claimed) {
    sayProofAlready(t);
    return;
  }
  const release = () => host.sql.exec('UPDATE store_orders SET proof_wamid = NULL, proof_at = NULL WHERE order_id = ? AND proof_wamid = ?', order.order_id, i.wamid);
  const proof = storeLink().proof(host.env);
  if (!proof) {
    release();
    alert('proof_url_not_configured', { workspace: t.ws });
    throw new Error('payment screenshot links are not configured');
  }
  const url = await signProofUrl({ baseUrl: proof.baseUrl, secret: proof.secret, workspaceId: t.ws, messageId: i.messageId, now: t.now });
  try {
    alive(t);
  } catch (e) {
    release();
    throw e;
  }
  const res = await t.bridge.attachPaymentProof(t.ws, order.order_id, url, (await buyerOf(t))?.buyerKey);
  if (!res.ok) {
    release();
    if (res.reason === 'unavailable') throw new Error('store unavailable');
    say(t, loc(t, t.copy.t.orderFailed));
    return;
  }
  say(t, loc(t, t.copy.t.proofReceived));
  t.session.state = 'idle';
  t.session.data.proofOrderId = null;
}

// ---- "my orders" -------------------------------------------------------------------------------------------------------

async function showOrders(t: Turn): Promise<void> {
  const buyer = await buyerOf(t);
  if (!buyer) return unavailable(t);
  const res = await t.bridge.listCustomerOrders(t.ws, buyer.buyerKey, 5, buyer.phoneE164);
  if (!res.ok) return unavailable(t);
  if (!res.value.items.length) return say(t, loc(t, t.copy.t.noOrders));
  const lines = res.value.items.map((o) => t.copy.t.orderLine(o.orderNumber, t.copy.t.orderStatusNames[o.status]?.[t.session.locale] ?? o.status, t.session.locale));
  say(t, `${loc(t, t.copy.t.ordersHeader)}\n${lines.join('\n')}`);
}
