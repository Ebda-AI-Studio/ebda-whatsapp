import { runDueOffboardings } from './core/ops/offboarding';
import { offboardingRoutes } from './routes/offboarding';
import { membersRoutes } from './routes/members';
import { invitationsRoutes } from './routes/invitations';
import { auditWrites } from './core/audit';
import { eraseContactFlow } from './core/contact-erase';
import { purgeNewCapUsage } from './core/campaigns/new-cap';
import { reconcileRefundBounds } from './core/billing/refund-excess';
import * as Sentry from '@sentry/cloudflare';
import { env as workerEnv } from 'cloudflare:workers';
import { Hono } from 'hono';
import { brandPack } from './brand';
import type { Env } from './env';
import { selectVerifier } from './identity-select';
import { configureAgent } from './core/ai/config';
import { signupEnabled } from './core/numbers/numbers';
import { verifyMetaSignature } from './core/meta/signature';
import { parseSignedRequest, processRequest, recordRequest, requestStatus, statusPage, sweepDeletionRequests } from './core/meta/data-deletion';
import { extractAccountEvents, extractCoexistence, extractEvents, extractQualityEvents, extractNameUpdates, extractTemplateCategoryUpdates, extractTemplateQualityUpdates, extractTemplateStatuses, extractTierUpdates } from './core/meta/webhook-schema';
import { numberForDisplayPhone, workspaceForPhoneNumber, workspacesForWaba } from './core/routing';
import { mark } from './core/timing';
import { checkFxStale, fxHealth, runDailyFx } from './core/billing/fx-daily';
import { alert, bindAlerts, captureError, errClass, scrubEvent } from './core/observability';
import { consumeSendBatch, consumeSendDlq, type SendJob } from './core/send-queue';
import { requireStoreAccess, requireSuperAdmin, type AuthVars } from './core/identity/middleware';
import { operatorRoutes } from './routes/operator';
import { workspacesRoutes } from './routes/workspaces';
import { requirePerson } from './core/identity/person';
import { internalInstapayRoutes } from './routes/internal-instapay';
import type { IdentityVerifier } from './core/identity/verifier';
import { normaliseE164 } from './core/phone';
import { TIER_LIMITS } from './core/throttle';
import { buyerKey, buyerKeyProbe } from './core/buyer-key';
import { messagesRoutes } from './routes/messages';
import { conversationsRoutes } from './routes/conversations';
import { mediaRoutes } from './routes/media';
import { realtimeRoutes } from './routes/ws';
import { templatesRoutes } from './routes/templates';
import { assistantRoutes } from './routes/assistant';
import { assistantEnabled } from './core/smart-layer/controls';
import { registerStarterSet } from './core/starter-templates';
import { registerPerStoreTemplate } from './core/cod-v2';
import { configureStoreLink } from './core/store-link';
import { consumeStoreEvents } from './core/store-events';
import { sendOtp, type OtpResult } from './core/otp';
import { sendPlatformOtp, type PlatformOtpResult } from './core/platform-otp';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { bridgeForWorkspace } from './core/store-link';
import { isStandaloneId } from './core/workspace-kind';
import { ordersRoutes } from './routes/orders';
import { storeAssistRoutes } from './routes/store-assist';
import { proofRoutes } from './routes/proof';
import { agentRoutes } from './routes/agent';
import { connectorRoutes } from './routes/connectors';
import { contactsRoutes } from './routes/contacts';
import { retentionRoutes } from './routes/retention';
import { proactiveRecsRoutes } from './routes/proactive-recs';
import { importsRoutes } from './routes/imports';
import { quickRepliesRoutes } from './routes/quick-replies';
import { segmentsRoutes } from './routes/segments';
import { campaignsRoutes } from './routes/campaigns';
import { auditTrailRoutes } from './routes/audit-trail';
import { trackRoutes } from './routes/track';
import { numbersRoutes } from './routes/numbers';
import { reconcileEntitlements } from './core/billing/subscriptions';
import { repairPackageOrders } from './core/billing/package-orders';
import { reconcileCardRefunds, sweepAbandonedRefunds } from './core/billing/card-refunds';
import { checkAutoReadiness, instapayAutoReady, sweepAutoConfirm } from './core/billing/instapay-auto';
import { runInstapayDigest } from './core/billing/instapay-notify';
import { expireInstapay, overdueInstapay, purgeInstapayProofs, repairInstapay } from './core/billing/instapay';
import { paymentProvider } from './core/billing/payments';
import { handleProviderWebhook, reconfirmUnconfirmed, repairTopups } from './core/billing/topups';
import { repairCreditOrders } from './core/billing/credit-packs';
import { packageRoutes } from './routes/packages';
import { walletRoutes } from './routes/wallet';
import { instapayProofRoutes, instapayRoutes } from './routes/instapay';
import { sharedNumberRoutes } from './routes/shared-number';
import { handleSharedEvent, sharedEnabled, sharedNumberById, sweepShared } from './core/shared/shared-number';
import { bindingProblems, secretProblems } from './core/secrets-check';
import { apiContentTypes, requestGuards } from './core/request-guards';
import { applySharedTemplateEvent } from './core/shared/shared-templates';
import { applyAccountEvent, applyHealthEvent } from './core/numbers/health-events';

// The Store link: how to reach the Store, and the words customers see. Inert until STORE_BRIDGE is bound.
// The brand pack (BRAND var; unset = the suite brand) is chosen once per isolate, before any request: copy, templates, agent words,
// and the Store link when the brand has one. An unknown BRAND throws here, so a misconfigured deploy fails instead of showing another brand.
const PACK = brandPack((workerEnv as { BRAND?: string }).BRAND);
if (PACK.storeLink) configureStoreLink(PACK.storeLink);
// Without the copy the agent reports itself inactive for every workspace (agentActive), however its settings are.
configureAgent({ copy: PACK.agentCopy });
const STORE_EVENTS_QUEUE = 'ebda-wa-events';
const SEND_DLQ_QUEUE = 'ebda-wa-send-dlq';

import { canonicalPageRedirect } from './core/canonical-host';
import { pruneAgentHealth } from './core/ai/health';
import { pruneWorkspaceCreations } from './core/workspace-registry';
import { WorkspaceDO as WorkspaceDOBase } from './core/workspace-do';
/** The workspace Durable Object, wrapped so its fetch / alarm / RPC errors reach Sentry (iceberg E2). Same class name and methods for the bindings. */
export const WorkspaceDO = Sentry.instrumentDurableObjectWithSentry(
  (env: Env) => ({ dsn: env.SENTRY_DSN, release: env.COMMIT_SHA, beforeSend: scrubEvent, tracesSampleRate: 0 }),
  WorkspaceDOBase,
);
export { CampaignWorkflow, ImportWorkflow } from './core/campaigns/workflows';

/**
 * Internal RPC for the accounts service (bind it with `entrypoint: "WhatsAppOtp"`; never a public URL):
 * `sendOtp(storeId, phone, code)`. Off until the store switches `otpViaWhatsApp` on. No UI.
 */
export class WhatsAppOtp extends WorkerEntrypoint<Env> {
  async sendOtp(storeId: string, phone: string, code: string): Promise<OtpResult> {
    return sendOtp(this.env, { storeId, phone, code });
  }
}

/**
 * Internal RPC for the accounts service (bind it with `entrypoint: "PlatformOtp"`): `sendCode(phone, code)`, a sign-in code for a PLATFORM account,
 * sent from the platform number and never from a store's number (Ruling WA-OTP-SENDER-1). No store id, touches no workspace. `disabled` until the platform number is configured.
 */
export class PlatformOtp extends WorkerEntrypoint<Env> {
  async sendCode(phone: string, code: string): Promise<PlatformOtpResult> {
    return sendPlatformOtp(this.env, { phone, code });
  }
}

const app = new Hono<{ Bindings: Env }>();
// Every request tells alert() the secrets and how to outlive the response (iceberg E1).
app.use('*', async (c, next) => {
  let waitUntil: (p: Promise<unknown>) => void = () => undefined;
  try { const ctx = c.executionCtx; waitUntil = (p) => ctx.waitUntil(p); } catch { /* no execution context (a test calling app.fetch directly) */ }
  bindAlerts({ env: c.env, waitUntil });
  await next();
});
// A route that threw: Sentry sees the exception (iceberg E2), a human is paged once per route class, the caller gets a JSON 500 with nothing in it.
app.onError((err, c) => {
  captureError(err);
  const storeId = c.req.param('storeId');
  alert('unhandled_error', { severity: 'P1', ...(storeId ? { workspace: storeId } : {}), route: c.req.routePath, method: c.req.method, error: errClass(err) });
  return c.json({ error: 'internal' }, 500);
});
// Everything the Worker answers itself (API, webhook, health, tracked links) is JSON, text or a redirect: nothing may load or
// frame it. The page policy lives in web/brands/<brand>/public/_headers (served by static assets, one per brand).
const SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};
// Page paths on the legacy host 301 to the canonical host (off until the vars are set); machine endpoints are never touched (src/core/canonical-host.ts).
app.use('*', async (c, next) => {
  const to = canonicalPageRedirect(c.req.raw, c.env, SHELL_PATHS);
  if (to) {
    const res = c.redirect(to, 301);
    // Returns before the security-headers middleware below (it only wraps what runs after it), so the 301 gets the same baseline headers explicitly.
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
    res.headers.set('cache-control', 'public, max-age=300'); // short: a rollback must not wait on browsers' permanent-redirect cache
    return res;
  }
  await next();
});
// WA-404-1: the static assets no longer fall back to the inbox shell for every path (that answered 200 on any address). The one real
// deep link is the sign-in return (web/src/data/oidc.ts CALLBACK_PATH): the Worker hands it the shell; everything else unknown is a real 404.
app.get('/auth/callback', (c) => c.env.ASSETS.fetch(new Request(new URL('/', c.req.url), c.req.raw)));
// Each screen of the shell has its own address (web/src/lib/route.ts VIEW_PATHS): a refresh or a shared link to one gets the shell, not a 404.
// /api/*, /meta/*, /kashier/*, /health and /t/* are never listed here (they run Worker-first and own their paths); test/shell-routes.test.ts keeps both lists equal.
export const SHELL_PATHS = ['/campaigns', '/templates', '/contacts', '/agent', '/bot', '/numbers', '/integrations', '/wallet', '/team', '/ops', '/chat/:id'] as const;
// `/inbox` was never a path (the inbox lives at `/`), but people type and link it: send them there, query kept (?store= / ?viewAs=).
app.get('/inbox', (c) => c.redirect(`/${new URL(c.req.url).search}`, 301));
const shell = (c: { env: Env; req: { url: string; raw: Request } }) => c.env.ASSETS.fetch(new Request(new URL('/', c.req.url), c.req.raw));
for (const path of SHELL_PATHS) app.get(path, shell);
// `/` runs Worker-first (wrangler run_worker_first) so the legacy-host redirect above sees it; it then serves the same shell the assets layer would.
app.get('/', shell);
app.notFound((c) => PACK.notFound?.(c.req.raw) ?? c.json({ error: 'not_found' }, 404));
// Defaults only: a route that chose its own (tracked links: no-referrer; media: a sandboxing CSP) keeps it.
// A WebSocket upgrade answers 101 from the Durable Object with immutable headers; page headers mean nothing on a protocol switch.
app.use('*', async (c, next) => {
  await next();
  if (c.res.status === 101) return;
  const missing = Object.entries(SECURITY_HEADERS).filter(([k]) => !c.res.headers.has(k));
  if (!missing.length) return;
  // Response.redirect() and passed-through fetch() responses have immutable headers: copy before setting.
  try {
    for (const [k, v] of missing) c.res.headers.set(k, v);
  } catch {
    const res = new Response(c.res.body, c.res);
    for (const [k, v] of missing) res.headers.set(k, v);
    c.res = res;
  }
});

// Body-size cap, content-type allow-list and the public-route limits, before any route (src/core/request-guards.ts).
app.use('*', requestGuards());

// One verifier per isolate so the JWKS cache survives across requests.
let verifier: IdentityVerifier | undefined;
const getVerifier = (env: Env): IdentityVerifier => (verifier ??= selectVerifier(env).verifier);

const api = new Hono<{ Bindings: Env; Variables: AuthVars }>();
api.use('/stores/:storeId/*', requireStoreAccess(getVerifier));
api.use('/operator/*', requireSuperAdmin(getVerifier));
api.use('/workspaces', requirePerson(getVerifier)); // CHAT-SA-3: routes of a PERSON, not of one workspace
api.use('/workspaces/*', requirePerson(getVerifier));
api.use('*', auditWrites()); // every state-changing call: who, what, which ids (src/core/audit.ts)
api.use('*', apiContentTypes()); // after auth: 401/403 first, then 415 for a body type the route class does not take
api.route('/operator', operatorRoutes);
// ---- CHAT-SA-3: standalone workspace creation (its own block; PR-2 touches the store routes below)
api.route('/', workspacesRoutes);
api.get('/stores/:storeId/me', async (c) => {
  const p = c.get('principal');
  const storeId = c.req.param('storeId')!;
  // The picker lists only stores that have a Chat workspace (a store without one has nothing to open); the active store's own row also answers `workspace`.
  const memberships = p.stores.slice(0, 50);
  const ids = [...new Set([storeId, ...memberships.map((m) => m.id)])].slice(0, 51);
  const rows = (await c.env.DB.prepare(`SELECT id, name FROM workspaces WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ id: string; name: string }>()).results ?? [];
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const storeItems = memberships.filter((m) => names.has(m.id)).map((m) => ({ id: m.id, name: names.get(m.id)!, role: m.role, kind: 'store' as const }));
  // CHAT-SA-2: standalone memberships come from D1 (live), never from the token. The token's own list can never name an sw_ workspace here: only UUID-shaped ids are kept from it.
  // A failure here (or a Worker deployed before migration 0042) must never break a Store merchant's /me: log and show no standalone workspaces.
  const standaloneRows = await c.env.DB.prepare("SELECT w.id AS id, w.name AS name, m.role AS role FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? AND m.status = 'active' AND w.kind = 'standalone' ORDER BY w.created_at LIMIT 50").bind(p.userId).all<{ id: string; name: string; role: 'owner' | 'staff' }>().then((r) => r.results ?? [], (err) => { console.warn(JSON.stringify({ warn: 'me_standalone_picker_unavailable', error: errClass(err) })); return [] as { id: string; name: string; role: 'owner' | 'staff' }[]; });
  const stores = [...storeItems.filter((m) => !isStandaloneId(m.id)), ...standaloneRows.map((r) => ({ ...r, kind: 'standalone' as const }))].slice(0, 50);
  return c.json({ userId: p.userId, storeId, role: c.get('storeRole'), kind: isStandaloneId(storeId) ? 'standalone' : 'store', capabilities: { codOutcome: bridgeForWorkspace(c.env, storeId) !== null, store: bridgeForWorkspace(c.env, storeId) !== null, numbers: signupEnabled(c.env), sharedNumber: sharedEnabled(c.env), assistant: await assistantEnabled(c.env, storeId) }, workspace: names.has(storeId), stores });
});
api.delete('/stores/:storeId/contacts/:waId', async (c) => {
  // The member's own right to erase (STORE-ROUTES-OWNER-1): the owner, or a super admin who is a MEMBER of the store (requireStoreAccess already refused a non-member's write; that operator uses the operator route, which needs a stated reason).
  const role = c.get('storeRole');
  if (role !== 'owner' && role !== 'super_admin') return c.json({ error: 'forbidden' }, 403);
  // Hono has already percent-decoded the param; decoding again would turn a literal % into a 500.
  const r = await eraseContactFlow(c.env, { storeId: c.req.param('storeId'), waIdParam: c.req.param('waId'), actor: c.get('principal').userId });
  return c.json(r.body, r.status);
});
api.route('/', messagesRoutes);
api.route('/', conversationsRoutes);
api.route('/', realtimeRoutes);
api.route('/', mediaRoutes);
api.route('/', ordersRoutes);
api.route('/', storeAssistRoutes);
api.route('/', invitationsRoutes); // CHAT-SA-4: the invitee's own pending invitations; auth = requirePerson mounted on /workspaces/* above (identity/person.ts)
registerStarterSet(PACK.templates);
registerPerStoreTemplate(PACK.perStoreTemplate ?? null);
api.route('/', templatesRoutes(PACK.templates, PACK.seasonalTemplates ?? {}));
api.route('/', proofRoutes);
api.route('/', agentRoutes);
api.route('/', connectorRoutes);
api.route('/', contactsRoutes);
api.route('/', retentionRoutes);
api.route('/', proactiveRecsRoutes);
api.route('/', importsRoutes);
api.route('/', segmentsRoutes);
api.route('/', quickRepliesRoutes);
api.route('/', campaignsRoutes);
api.route('/', auditTrailRoutes);
api.route('/', numbersRoutes);
api.route('/', walletRoutes);
api.route('/', instapayRoutes);
api.route('/', instapayProofRoutes);
api.route('/', packageRoutes);
api.route('/', sharedNumberRoutes);
api.route('/', offboardingRoutes);
api.route('/', membersRoutes);
api.route('/', assistantRoutes(api));
app.route('/api/v1', api);
app.route('/internal', internalInstapayRoutes);
/** The /api/v1 routes, exported so a test can walk them (every store route needs a scope decision in core/identity/scopes.ts). */
export const apiRoutes = api;

function sameString(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}

app.route('/', trackRoutes);

// The card provider's webhook: public, authenticated by its HMAC over the raw body (never by anything in the payload).
app.post('/kashier/webhook', async (c) => {
  const out = await handleProviderWebhook(c.env, await c.req.text(), c.req.header('x-kashier-signature') ?? null);
  return c.text(out.body, out.status);
});

app.get('/health', async (c) => {
  const commit = c.env.COMMIT_SHA || 'dev';
  // A malformed or missing secret fails health (so verify-prod catches it at deploy); the key names go to the alert line only.
  const problems = secretProblems(c.env as unknown as Record<string, unknown>);
  if (problems.length) {
    alert('secret_misconfigured', { severity: 'P1', keys: problems });
    return c.json({ ok: false, status: 'misconfigured', service: PACK.service, commit }, 503);
  }
  const missing = bindingProblems(c.env as unknown as Record<string, unknown>);
  if (missing.length) {
    alert('binding_missing', { severity: 'P1', bindings: missing });
    return c.json({ ok: false, status: 'misconfigured', service: PACK.service, commit }, 503);
  }
  // D4: a value DERIVED from SUITE_BUYER_KEY_SECRET (16 hex of an HMAC over a fixed non-phone string, see buyer-key.ts), so scripts/verify-prod.mjs can prove it equals Ebda Store's
  // without the secret leaving either Worker. Absent when the secret is unset or shorter than MIN_PROBE_SECRET_LENGTH.
  const secret = c.env.SUITE_BUYER_KEY_SECRET;
  return c.json({ ok: true, status: 'ok', service: PACK.service, commit, instapayAuto: instapayAutoReady(c.env), ...(await fxHealth(c.env)), ...(await buyerKeyProbe(secret ?? '').then((buyerKeyVector) => ({ buyerKeyVector }), () => ({}))) });
});

// B9: Meta's data-deletion callback and its status page (public; the signed request is the authentication).
app.post('/meta/data-deletion', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const sr = form?.get('signed_request');
  const parsed = typeof sr === 'string' ? await parseSignedRequest(sr, c.env.META_APP_SECRET) : null;
  if (!parsed) return c.json({ error: 'invalid_request' }, 400);
  const recorded = await recordRequest(c.env, parsed, Date.now());
  if (!recorded) return c.json({ error: 'unavailable' }, 503); // no ERASURE_HMAC_KEY: nothing can be matched or kept; Meta retries
  const { code, created } = recorded;
  if (created) {
    // Fast path only: the row is already the durable task, and the daily sweep retries it if this never finishes (waitUntil is not a queue).
    const work = processRequest(c.env, code);
    try { c.executionCtx.waitUntil(work); } catch { await work; }
  }
  return c.json({ url: `${new URL(c.req.url).origin}/meta/data-deletion/status?code=${code}`, confirmation_code: code });
});
// The two deletion pages are HTML, and the edge adds the visit-count script to every HTML page on the zone: name its host, nothing else.
const DELETION_PAGE_CSP = "default-src 'none'; script-src https://static.cloudflareinsights.com; frame-ancestors 'none'";
const wantsHtml = (c: { req: { header(n: string): string | undefined } }) => (c.req.header('accept') ?? '').includes('text/html');
app.get('/meta/data-deletion', (c) => c.html(statusPage(c.env.SUPPORT_EMAIL ?? '', null), 200, { 'cache-control': 'no-store', 'content-security-policy': DELETION_PAGE_CSP }));
app.get('/meta/data-deletion/status', async (c) => {
  const s = await requestStatus(c.env, c.req.query('code') ?? '');
  if (!s) return c.json({ error: 'not_found' }, 404);
  const headers = { 'cache-control': 'no-store' };
  return wantsHtml(c) ? c.html(statusPage(c.env.SUPPORT_EMAIL ?? '', s), 200, { ...headers, 'content-security-policy': DELETION_PAGE_CSP }) : c.json(s, 200, headers);
});

app.get('/meta/webhook', (c) => {
  const mode = c.req.query('hub.mode');
  const token = c.req.query('hub.verify_token');
  const challenge = c.req.query('hub.challenge') ?? '';
  if (mode === 'subscribe' && token && c.env.META_VERIFY_TOKEN && sameString(token, c.env.META_VERIFY_TOKEN)) return c.text(challenge);
  return c.text('forbidden', 403);
});

app.post('/meta/webhook', async (c) => {
  const raw = await c.req.arrayBuffer();
  if (!(await verifyMetaSignature(raw, c.req.header('x-hub-signature-256') ?? null, c.env.META_APP_SECRET))) {
    return c.text('unauthorized', 401);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    console.warn('meta webhook: body is not JSON');
    return c.text('ok'); // a 5xx would make Meta retry a body that can never parse
  }
  for (const t of extractTemplateStatuses(payload)) {
    await applySharedTemplateEvent(c.env, t.wabaId, t.name, t.language, { status: t.status, reason: t.reason }); // the platform WABA's own catalog (no workspace owns it)
    for (const workspaceId of await workspacesForWaba(c.env.DB, t.wabaId)) {
      await c.env.WORKSPACE_DO.get(c.env.WORKSPACE_DO.idFromName(workspaceId)).applyTemplateStatus(t.name, t.language, t.status, t.reason, t.templateId);
    }
  }
  for (const t of extractTemplateCategoryUpdates(payload)) {
    await applySharedTemplateEvent(c.env, t.wabaId, t.name, t.language, { category: t.newCategory });
    for (const workspaceId of await workspacesForWaba(c.env.DB, t.wabaId)) {
      await c.env.WORKSPACE_DO.get(c.env.WORKSPACE_DO.idFromName(workspaceId)).applyTemplateCategory(t.name, t.language, t.newCategory);
    }
  }
  for (const t of extractTemplateQualityUpdates(payload)) {
    for (const workspaceId of await workspacesForWaba(c.env.DB, t.wabaId)) {
      await c.env.WORKSPACE_DO.get(c.env.WORKSPACE_DO.idFromName(workspaceId)).applyTemplateQuality(t.name, t.language, t.score);
    }
  }
  for (const u of extractTierUpdates(payload)) {
    const tier = TIER_LIMITS[u.currentLimit];
    const number = tier === undefined ? null : await numberForDisplayPhone(c.env.DB, u.wabaId, u.displayPhone);
    if (number && tier !== undefined) await c.env.WORKSPACE_DO.get(c.env.WORKSPACE_DO.idFromName(number.workspaceId)).setNumberLimits(number.phoneNumberId, { tier });
    if (number) await c.env.DB.prepare('UPDATE phone_numbers SET messaging_limit_tier = ? WHERE phone_number_id = ?').bind(u.currentLimit, number.phoneNumberId).run();
  }
  for (const q of extractQualityEvents(payload)) await applyHealthEvent(c.env, q.wabaId, q.displayPhone, { kind: 'quality', event: q.event }, q.at, (f) => c.executionCtx.waitUntil(f()));
  for (const a of extractAccountEvents(payload)) await applyAccountEvent(c.env, a.wabaId, a.restricted ? { kind: 'restricted' } : { kind: 'restriction_lifted' }, a.at, (f) => c.executionCtx.waitUntil(f()));
  for (const u of extractNameUpdates(payload)) {
    const number = await numberForDisplayPhone(c.env.DB, u.wabaId, u.displayPhone);
    if (!number) continue;
    // The name Meta approved becomes the verified name; a refusal or a wait only changes the status the merchant sees.
    await c.env.DB.prepare('UPDATE phone_numbers SET name_status = ?, verified_name = CASE WHEN ? = 1 THEN coalesce(?, verified_name) ELSE verified_name END WHERE phone_number_id = ?')
      .bind(u.decision, u.decision === 'APPROVED' ? 1 : 0, u.requestedName, number.phoneNumberId).run();
  }
  for (const co of extractCoexistence(payload)) {
    const workspaceId = await workspaceForPhoneNumber(c.env.DB, co.phoneNumberId);
    if (!workspaceId) {
      console.warn('meta webhook: unrouted phone_number_id');
      continue;
    }
    const res = await c.env.WORKSPACE_DO.get(c.env.WORKSPACE_DO.idFromName(workspaceId)).ingestCoexistence({ phoneNumberId: co.phoneNumberId, echoes: co.echoes, history: co.history, contacts: co.contacts });
    // What the merchant sees about the two one-time syncs. A declined history stays declined.
    if (co.historyDeclined) await c.env.DB.prepare("UPDATE phone_numbers SET history_sync = 'declined' WHERE phone_number_id = ?").bind(co.phoneNumberId).run();
    else if (co.history.length) await c.env.DB.prepare("UPDATE phone_numbers SET history_sync = 'received' WHERE phone_number_id = ? AND coalesce(history_sync, '') != 'declined'").bind(co.phoneNumberId).run();
    if (co.contacts.length) await c.env.DB.prepare("UPDATE phone_numbers SET contacts_sync = 'received' WHERE phone_number_id = ?").bind(co.phoneNumberId).run();
    console.log(JSON.stringify({ audit: 'coexistence_ingested', workspace: workspaceId, ...res, declined: co.historyDeclined }));
  }
  const events = extractEvents(payload);
  if (!events) {
    console.warn('meta webhook: unrecognised payload');
    return c.text('ok');
  }
  const receivedAt = Date.now();
  const replies: SendJob[] = [];
  let firstMetaTs = 0;
  for (const ev of events) {
    // The platform number belongs to no one store: routed by who last wrote to the customer. Off = it is an unknown number below.
    if (sharedEnabled(c.env) && (await sharedNumberById(c.env, ev.phoneNumberId))) {
      replies.push(...(await handleSharedEvent(c.env, ev, { receivedAt, copy: PACK.sharedNumber, config: { autoReplyText: PACK.autoReply, optInKeywords: [...PACK.optInKeywords] } })));
      mark(c.env, 'do_stored', 0, Date.now() - receivedAt);
      continue;
    }
    const workspaceId = await workspaceForPhoneNumber(c.env.DB, ev.phoneNumberId);
    if (!workspaceId) {
      console.warn('meta webhook: unrouted phone_number_id');
      mark(c.env, 'unrouted', 0, Date.now() - receivedAt);
      continue;
    }
    const stub = c.env.WORKSPACE_DO.get(c.env.WORKSPACE_DO.idFromName(workspaceId));
    // Awaited before the 200: if the DO write fails we answer 5xx and Meta redelivers (ingest is idempotent on wamid).
    const res = await stub.ingest({ ...ev, receivedAt }, { autoReplyText: PACK.autoReply, optInKeywords: [...PACK.optInKeywords] });
    const metaTs = Math.min(...ev.inbound.map((m) => m.ts * 1000));
    if (Number.isFinite(metaTs)) firstMetaTs ||= metaTs;
    mark(c.env, 'do_stored', Number.isFinite(metaTs) ? Date.now() - metaTs : 0, Date.now() - receivedAt, workspaceId);
    replies.push(...res.replies);
  }
  if (replies.length) {
    await c.env.SEND_QUEUE.sendBatch(replies.map((body) => ({ body })));
    mark(c.env, 'enqueued', firstMetaTs ? Date.now() - firstMetaTs : 0, Date.now() - receivedAt, replies[0]!.workspaceId);
  }
  mark(c.env, 'webhook_ack', firstMetaTs ? Date.now() - firstMetaTs : 0, Date.now() - receivedAt);
  return c.text('ok');
});

/** The daily control-plane pass. Each step is independent: one failing never skips the rest. */
export async function dailyBilling(env: Env): Promise<void> {
  // Independent of the fetch job (src/core/billing/fx-daily.ts): the staleness alarm must still fire when the fetch is what broke.
  await checkFxStale(env).catch((err) => alert('fx_fetch_failed', { error: err instanceof Error ? err.name : 'error' }));
  await reconcileEntitlements(env).catch((err) => alert('entitlement_reconcile_failed', { error: err instanceof Error ? err.name : 'error' }));
  await repairTopups(env).catch((err) => alert('topup_repair_failed', { error: err instanceof Error ? err.name : 'error' }));
  await repairCreditOrders(env).catch((err) => alert('credit_pack_repair_failed', { error: err instanceof Error ? err.name : 'error' }));
  await reconfirmUnconfirmed(env).catch((err) => alert('webhook_reconfirm_failed', { error: err instanceof Error ? err.name : 'error' }));
  await reconcileCardRefunds(env, paymentProvider(env)).catch((err) => alert('card_refund_reconcile_failed', { error: err instanceof Error ? err.name : 'error' }));
  await sweepAbandonedRefunds(env).catch((err) => alert('refund_abandon_sweep_failed', { error: err instanceof Error ? err.name : 'error' }));
  await expireInstapay(env).catch((err) => alert('instapay_expiry_failed', { error: err instanceof Error ? err.name : 'error' }));
  await purgeInstapayProofs(env).catch((err) => alert('instapay_proof_purge_failed', { error: err instanceof Error ? err.name : 'error' }));
  await repairInstapay(env).catch((err) => alert('instapay_repair_failed', { error: err instanceof Error ? err.name : 'error' }));
  await sweepAutoConfirm(env).catch((err) => alert('instapay_repair_failed', { error: err instanceof Error ? err.name : 'error', what: 'auto_confirm_sweep' }));
  await checkAutoReadiness(env).catch((err) => alert('instapay_repair_failed', { error: err instanceof Error ? err.name : 'error', what: 'auto_readiness' }));
  await runInstapayDigest(env).catch((err) => alert('instapay_repair_failed', { error: err instanceof Error ? err.name : 'error', what: 'auto_confirm_digest' }));
  await overdueInstapay(env).catch((err) => alert('instapay_overdue_check_failed', { error: err instanceof Error ? err.name : 'error' }));
  await repairPackageOrders(env).catch((err) => alert('package_repair_failed', { error: err instanceof Error ? err.name : 'error' }));
  await runDueOffboardings(env).catch((err) => alert('offboarding_failed', { error: err instanceof Error ? err.name : 'error' }));
  await reconcileRefundBounds(env).catch((err) => alert('refund_exceeds_charge', { error: err instanceof Error ? err.name : 'error', reconcileFailed: true }));
  await sweepShared(env).catch((err) => alert('shared_sweep_failed', { error: err instanceof Error ? err.name : 'error' }));
  await sweepDeletionRequests(env).catch((err) => alert('meta_deletion_needs_review', { reason: 'sweep_failed', error: err instanceof Error ? err.name : 'error' }));
  await purgeNewCapUsage(env).catch((err) => alert('shared_sweep_failed', { error: err instanceof Error ? err.name : 'error', what: 'new_cap_usage' }));
}

let warnedNoDsn = false;

export default Sentry.withSentry((env: Env) => {
  if (!env.SENTRY_DSN && !warnedNoDsn) {
    warnedNoDsn = true;
    console.warn('sentry: SENTRY_DSN not set, error tracking is off');
  }
  return env.SENTRY_DSN ? { dsn: env.SENTRY_DSN, release: env.COMMIT_SHA, beforeSend: scrubEvent, tracesSampleRate: 0 } : undefined;
}, {
  fetch: app.fetch,
  /** Daily (the only cron; no polling): re-send subscriptions so a lost push heals. Idempotent by construction. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    bindAlerts({ env, waitUntil: (p) => ctx.waitUntil(p) });
    // The log line is the proof of a real tick (the cron can't be waited on): see docs/runbooks/rollback.md.
    // The FX pull is its own task (not inside dailyBilling, which tests drive directly): a failure in either never skips the other.
    ctx.waitUntil(runDailyFx(env));
    ctx.waitUntil(pruneAgentHealth(env)); // AGENT-HEALTH-1 counters older than 8 days
    ctx.waitUntil(pruneWorkspaceCreations(env)); // CHAT-SA-3 creation-attempt log older than 2 days
    ctx.waitUntil(dailyBilling(env).then(() => console.log(JSON.stringify({ cron: 'daily_billing', done: true }))));
  },
  async queue(batch: MessageBatch<unknown>, env: Env, ctx: ExecutionContext): Promise<void> {
    bindAlerts({ env, waitUntil: (p) => ctx.waitUntil(p) });
    if (batch.queue === STORE_EVENTS_QUEUE) await consumeStoreEvents(batch, env);
    else if (batch.queue === SEND_DLQ_QUEUE) await consumeSendDlq(batch, env);
    else await consumeSendBatch(batch, env);
  },
} satisfies ExportedHandler<Env>);
