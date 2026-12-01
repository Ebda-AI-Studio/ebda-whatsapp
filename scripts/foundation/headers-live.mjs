#!/usr/bin/env node
// Live security-header check per HOST CLASS (canon D09-045 strict CSP everywhere but never break a third party; D07-011 verify every host class after a deploy).
//   node headers-live.mjs [--policy ops/headers-live.policy.json] --url slug-host=https://dahab.myebda.com/ --url admin=https://store.ebda.app/ ... [--schedules file.json]
// For each url, the final response (up to 3 redirect hops) must carry: an ENFORCED strict CSP (report-only is accepted only for a class marked "report-only-ok", i.e. embeds),
// HSTS with the class's max-age, a frame-ancestors inside the class allowlist, the required headers, and a CSP that does NOT block any third party the class uses
// (the allowlist lives in the policy file: PostHog, Meta Pixel, Sentry, Cloudflare Insights, fonts, maps, 3D viewer, payments).
// "Strict" = default-src or script-src present; no 'unsafe-eval'; no 'unsafe-inline' in script-src unless a nonce/hash/'strict-dynamic' is present; no * / https: / http: / data: source in
// script-src; object-src 'none'; base-uri and frame-ancestors present. Every enforced policy (a header may carry several) must pass.
// Also exports checkCronSchedules(): Cloudflare cron weekday 1 = SUNDAY and 0 is REJECTED (see cron-lint.mjs); the live schedule list must be non-empty, lint-clean and equal to the expected one.
// Exit 0 = every check passed, 1 = a check failed, 2 = usage. Read-only GETs. Plain Node >= 20, no dependencies.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintCron } from './cron-lint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Parse ONE policy string into Map(directive -> source tokens). */
export function parseCsp(policy) {
  const out = new Map();
  for (const part of String(policy).split(';')) {
    const toks = part.trim().split(/\s+/).filter(Boolean);
    if (!toks.length) continue;
    const name = toks[0].toLowerCase();
    if (!out.has(name)) out.set(name, toks.slice(1));
  }
  return out;
}

/** A header value may hold several policies separated by commas. */
export const splitPolicies = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(parseCsp);

const FALLBACK = {
  'script-src': ['default-src'], 'script-src-elem': ['script-src', 'default-src'], 'script-src-attr': ['script-src', 'default-src'], 'style-src': ['default-src'], 'img-src': ['default-src'], 'font-src': ['default-src'], 'connect-src': ['default-src'],
  'frame-src': ['child-src', 'default-src'], 'worker-src': ['child-src', 'script-src', 'default-src'], 'object-src': ['default-src'], 'manifest-src': ['default-src'], 'child-src': ['default-src'],
};

/** Sources governing a directive after fallback, or undefined when nothing restricts it (form-action, base-uri, frame-ancestors never fall back). */
export function effective(csp, directive) {
  for (const d of [directive, ...(FALLBACK[directive] ?? [])]) if (csp.has(d)) return csp.get(d);
  return undefined;
}

const hostOf = (s) => { const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/:]+)/i.exec(s); return m ? m[1].toLowerCase() : ''; };
const schemeOf = (s) => (/^([a-z][a-z0-9+.-]*):/i.exec(s)?.[1] ?? 'https').toLowerCase();

/** Does a CSP source list admit the origin pattern `need` (an origin, `https://*.x.com`, `'self'`, or a scheme such as blob:)? A wildcard need is admitted by a concrete host that matches it;
 *  a path-restricted source (https://www.facebook.com/tr) counts as its origin (the path narrows WHERE on the origin, not WHICH origin; the live probe proves the path). */
export function admits(sources, need) {
  if (sources === undefined) return true;
  const n = need.toLowerCase();
  const nh = hostOf(n);
  for (const raw of sources) {
    const s = raw.toLowerCase();
    if (s === "'none'") continue;
    if (s === n) return true;
    if (n.endsWith(':') && !n.includes('//')) continue; // scheme need (blob:, data:): exact token only
    if (n === "'self'") continue;
    if (s === '*') { if (/^https?:/.test(n)) return true; continue; }
    if (/^[a-z][a-z0-9+.-]*:$/.test(s)) { if (schemeOf(n) === s.slice(0, -1)) return true; continue; }
    if (s.startsWith("'")) continue;
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(s) && schemeOf(s) !== schemeOf(n) && !(schemeOf(s) === 'http' && schemeOf(n) === 'https')) continue;
    const sh = hostOf(s);
    if (sh === nh) return true;
    if (sh.startsWith('*.')) {
      const base = sh.slice(2);
      if (nh.startsWith('*.') ? nh.slice(2) === base || nh.slice(2).endsWith(`.${base}`) : nh.endsWith(`.${base}`)) return true;
    } else if (nh.startsWith('*.') && sh.endsWith(`.${nh.slice(2)}`)) return true;
  }
  return false;
}

const TRUST = /^'(?:nonce-|sha(?:256|384|512)-)/;
const TLD_WILDCARD = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\*\.(?:[a-z0-9-]+|co\.uk|com\.eg|org\.eg|gov\.eg|edu\.eg|com\.sa|com\.kw)(?::\d+)?$/;

/** Strictness problems of one enforced policy (strings; empty = strict). Checks script-src and, when present, script-src-elem and script-src-attr (each after its own fallback). */
export function strictCspProblems(csp) {
  const p = [];
  if (!csp.has('default-src') && !csp.has('script-src')) p.push('no default-src or script-src');
  for (const dir of ['script-src', 'script-src-elem', 'script-src-attr']) {
    if (dir !== 'script-src' && !csp.has(dir)) continue;
    const low = (effective(csp, dir) ?? []).map((x) => x.toLowerCase());
    if (low.includes("'unsafe-eval'")) p.push(`${dir} has 'unsafe-eval'`);
    const hasTrust = low.some((x) => TRUST.test(x));
    const trust = hasTrust || low.includes("'strict-dynamic'");
    // CSP3 browsers ignore 'unsafe-inline', host sources, * and scheme sources once a nonce/hash/'strict-dynamic' is present; they stay as the CSP2 fallback (`'nonce-x' 'strict-dynamic' https: 'unsafe-inline'`).
    if (low.includes("'unsafe-inline'") && !trust) p.push(`${dir} has 'unsafe-inline' without a nonce/hash/'strict-dynamic'`);
    if (!trust) for (const wild of ['*', 'https:', 'http:', 'data:']) if (low.includes(wild)) p.push(`${dir} allows ${wild}`);
    if (!trust) for (const src of low) if (TLD_WILDCARD.test(src)) p.push(`${dir} allows the TLD wildcard ${src}`);
    if (low.includes("'strict-dynamic'") && !hasTrust) p.push(`${dir} has 'strict-dynamic' with no nonce/hash: it trusts nothing`);
  }
  const obj = effective(csp, 'object-src');
  if (!obj || !obj.map((x) => x.toLowerCase()).includes("'none'")) p.push("object-src is not 'none'");
  for (const d of ['base-uri', 'frame-ancestors']) if (!csp.has(d)) p.push(`no ${d}`);
  return p;
}

/** script-src with a nonce/hash AND 'strict-dynamic': host sources are ignored, trust flows from the nonce'd script. */
function trustsDynamically(sources) {
  const low = (sources ?? []).map((x) => x.toLowerCase());
  return low.includes("'strict-dynamic'") && low.some((x) => /^'(?:nonce-|sha(?:256|384|512)-)/.test(x));
}

/** Third-party needs the policy does not admit: strings like "posthog: connect-src blocks https://us.i.posthog.com". */
export function thirdPartyProblems(policies, uses, thirdParties) {
  const out = [];
  for (const name of uses) {
    const tp = thirdParties[name];
    if (!tp) { out.push(`${name}: not in the third-party allowlist (policy file)`); continue; }
    for (const need of tp.needs) {
      // 'strict-dynamic' + nonce/hash: browsers ignore host sources in script-src, so a script need is met by the nonce'd bootstrap, never by a host listed beside it.
      // external <script src> is governed by script-src-elem (falling back to script-src, then default-src)
      const dir = need.directive === 'script-src' ? 'script-src-elem' : need.directive;
      const dynamic = (csp) => need.directive === 'script-src' && (effective(csp, dir) ?? []).some((x) => x.toLowerCase() === "'strict-dynamic'");
      const blockedBy = policies.filter((csp) => (dynamic(csp) ? !trustsDynamically(effective(csp, dir)) : !need.anyOf.some((o) => admits(effective(csp, dir), o))));
      if (blockedBy.length) out.push(`${name}: ${need.directive} blocks ${need.anyOf[0]}${need.anyOf.length > 1 ? ` (or ${need.anyOf.length - 1} alternative(s))` : ''}`);
    }
  }
  return out;
}

/** Is this CSP source token first party? Keywords and data:/blob: are; an EXPLICIT ebda.app host (ebda.app, accounts.ebda.app) is; a wildcard (`*.ebda.app`), a bare
 *  scheme (https:, wss:), `*`, localhost, an IP or any other host is not. */
export function isFirstPartySource(tok) {
  const t = tok.toLowerCase();
  if (/^'[a-z-]+'$/.test(t) || /^'(?:nonce-|sha(?:256|384|512)-)[^']*'$/.test(t)) return true; // 'self' 'none' 'unsafe-*' 'strict-dynamic' nonce/hash
  if (t === 'data:' || t === 'blob:' || t === 'filesystem:') return true;
  if (t === '*' || /^[a-z][a-z0-9+.-]*:$/.test(t)) return false; // *, https:, http:, wss:, ws:
  const host = hostOf(t);
  if (!host || host.includes('*')) return false;
  return host === 'ebda.app' || /^[a-z0-9-]+\.ebda\.app$/.test(host);
}

/** Directives a first-party-only class is checked on: every one that can pull in or send to a third party. Each is resolved through its CSP fallback (effective()), so a
 *  `default-src https://cdn.x.com` or `default-src *` is caught under the directive it governs; form-action and base-uri do not fall back. */
export const FIRST_PARTY_DIRECTIVES = ['script-src', 'script-src-elem', 'connect-src', 'font-src', 'frame-src', 'child-src', 'img-src', 'style-src', 'worker-src', 'manifest-src', 'form-action'];

/** external sources a first-party-only class's CSP admits, per directive after fallback */
export function externalSourceProblems(policies) {
  const out = [];
  for (const csp of policies) for (const d of FIRST_PARTY_DIRECTIVES) {
    const srcs = d === 'form-action' ? csp.get(d) : effective(csp, d);
    const ext = (srcs ?? []).filter((x) => !isFirstPartySource(x));
    if (ext.length) out.push(`first-party-only class admits external source(s) in ${d}: ${ext.join(' ')}`);
  }
  return [...new Set(out)];
}

const HOPS = 3;
async function fetchFinal(url, fetchImpl) {
  let cur = url;
  for (let i = 0; i <= HOPS; i++) {
    const res = await fetchImpl(cur, { method: 'GET', redirect: 'manual', headers: { 'user-agent': 'ebda-headers-live' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur).href; continue; }
    return { res, url: cur };
  }
  throw new Error(`more than ${HOPS} redirects`);
}

/** @returns {Promise<{ cls: string; url: string; name: string; ok: boolean; detail: string }[]>} */
export async function checkHeaders({ targets, policy, fetchImpl = fetch }) {
  const out = [];
  for (const { cls, url } of targets) {
    const add = (name, ok, detail) => out.push({ cls, url, name, ok, detail });
    const c = policy.classes[cls];
    if (!c) { add('host class', false, `unknown class "${cls}" (policy knows ${Object.keys(policy.classes).join(', ')})`); continue; }
    let res, finalUrl;
    try { ({ res, url: finalUrl } = await fetchFinal(url, fetchImpl)); } catch (e) { add('reachable', false, `unreachable: ${e.message}`); continue; }
    if (res.status >= 500 || res.status === 0) add('status', false, `HTTP ${res.status}`);
    const h = (n) => res.headers.get(n);

    const enforced = h('content-security-policy');
    const reportOnly = h('content-security-policy-report-only');
    let policies = [];
    if (enforced) {
      policies = splitPolicies(enforced);
      const probs = policies.flatMap(strictCspProblems);
      add('strict CSP', probs.length === 0, probs.length ? probs.join('; ') : `${policies.length} enforced policy(ies), strict`);
    } else if (reportOnly && c.csp === 'report-only-ok') add('strict CSP', true, 'report-only accepted for this class (embed)');
    else add('strict CSP', false, reportOnly ? 'only Content-Security-Policy-Report-Only: not enforced' : 'no Content-Security-Policy header');

    if (policies.length) {
      const tp = thirdPartyProblems(policies, c.uses ?? [], policy.thirdParties);
      if (c.firstPartyOnly === true) {
        // a first-party-only class declares NO third party and its CSP must not admit one (script, connect, font, frame sources)
        if (Array.isArray(c.uses) && c.uses.length) tp.push(`host class "${cls}" is firstPartyOnly but lists uses (${c.uses.join(', ')})`);
        tp.push(...externalSourceProblems(policies));
        add('third parties not blocked', tp.length === 0, tp.length ? tp.join('; ') : 'first-party only: no third party declared, none admitted');
      } else {
        if (!Array.isArray(c.uses) || c.uses.length === 0) tp.push(`host class "${cls}" declares no third parties (uses is empty or missing): declare them so a blocked one is caught`);
        add('third parties not blocked', tp.length === 0, tp.length ? tp.join('; ') : `${c.uses.length} listed third party(ies) admitted`);
      }
      const fa = [...new Set(policies.flatMap((p) => p.get('frame-ancestors') ?? []))];
      const allow = c.frameAncestorsAllow ?? [];
      const bad = allow.includes('*') ? [] : fa.filter((t) => !allow.includes(t));
      add('frame-ancestors', fa.length > 0 && bad.length === 0, fa.length === 0 ? 'missing' : bad.length ? `${bad.join(' ')} not in the class allowlist (${allow.join(' ')})` : fa.join(' '));
    }

    const hsts = h('strict-transport-security');
    const age = Number(/max-age=(\d+)/i.exec(hsts ?? '')?.[1] ?? -1);
    const hp = [];
    if (!hsts) hp.push('no Strict-Transport-Security');
    else {
      if (age < (c.hsts?.minAge ?? 31536000)) hp.push(`max-age ${age} < ${c.hsts?.minAge ?? 31536000}`);
      if (c.hsts?.includeSubDomains && !/includesubdomains/i.test(hsts)) hp.push('missing includeSubDomains');
    }
    add('HSTS', hp.length === 0, hp.length ? hp.join('; ') : hsts);

    for (const [name, want] of Object.entries(policy.requiredHeaders ?? {})) {
      const v = h(name);
      add(name, !!v && (want === '*' || v.toLowerCase() === want), v ? v : 'missing');
    }
    void finalUrl;
  }
  return out;
}

/** Cloudflare cron weekday: 1 = SUNDAY, 0 is REJECTED. `live` = the schedules Cloudflare reports; `expected` = the crons the config declares (optional). Returns problem strings. */
export function checkCronSchedules(live, expected) {
  const list = (Array.isArray(live) ? live : live?.result?.schedules ?? []).map((s) => (typeof s === 'string' ? s : s?.cron)).filter((s) => typeof s === 'string');
  const out = [];
  if (list.length === 0 && (expected === undefined || expected.length > 0)) out.push('no live schedules: the code may have deployed while the schedules PUT failed');
  for (const c of list) for (const p of lintCron(c)) out.push(`"${c}": ${p}`);
  if (new Set(list).size !== list.length) out.push('duplicate live schedules');
  if (expected) {
    for (const e of expected) if (!list.includes(e)) out.push(`expected cron not live: "${e}"`);
    for (const l of list) if (!expected.includes(l)) out.push(`live cron not in config: "${l}"`);
  }
  return out;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const get = (f) => args.flatMap((a, i) => (a === f ? [args[i + 1]] : []));
  const policyPath = get('--policy')[0] ?? join(HERE, 'headers-live.policy.json');
  const targets = get('--url').map((u) => { const i = u.indexOf('='); return { cls: u.slice(0, i), url: u.slice(i + 1) }; });
  const sched = get('--schedules')[0];
  if ((!targets.length && !sched) || targets.some((t) => !t.cls || !/^https:\/\//.test(t.url))) {
    console.error('usage: headers-live.mjs [--policy file] --url <class>=https://host/ ... [--schedules live.json]');
    process.exit(2);
  }
  let failed = false;
  if (targets.length) {
    const results = await checkHeaders({ targets, policy: JSON.parse(readFileSync(policyPath, 'utf8')) });
    for (const r of results) { console.log(`${r.ok ? 'PASS' : 'FAIL'} [${r.cls}] ${r.url} ${r.name}: ${r.detail}`); if (!r.ok) failed = true; }
  }
  if (sched) {
    const probs = checkCronSchedules(JSON.parse(readFileSync(sched, 'utf8')));
    for (const p of probs) { console.log(`FAIL schedules ${p}`); failed = true; }
    if (!probs.length) console.log('PASS schedules: live list non-empty and clean');
  }
  process.exit(failed ? 1 : 0);
}
