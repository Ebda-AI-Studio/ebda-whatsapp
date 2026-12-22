#!/usr/bin/env node
// Zone probe (canon M09, trust before ownership): a host enters config only after its zone is in OUR Cloudflare account.
//   node ops/zone-probe.mjs --brand <brand-config.(ts|json)> (--zones <file> | --cf-token-env <ENV_VAR>) [--key domains] [--grep <dir> ...] [--allow <path-substring> ...]
//   --zones     fixture/export (a zone with a `status` other than "active", e.g. pending, does not count as owned): ["ebda.app", ...] | {"result":[{"name":"ebda.app"}]} (the Cloudflare /zones response) | {"zones":[...]}
//   --cf-token-env  read the READ-ONLY Cloudflare API token (Zone:Read) from that env var and list /zones (paginated). The token is never printed.
//   --brand     the brand config; hosts are the string values inside its `domains` block (override with --key); a leading dot (a host SUFFIX) is stripped.
//   --grep      also fail on a hard-coded host under one of our zones in any source file of <dir> outside --allow (the brand config itself, tests, docs and fixtures are allowed by default):
//               the base domain is ONE setting (the brand config); everything else imports it.
// A host is covered when it equals a zone or is a subdomain of one. Exit 0 = every host covered (and no hard-coded host), 1 = a problem (one line each),
// 2 = unusable input (unreadable brand/zones, an EMPTY zone list: a probe that read nothing would flag everything or, worse, be skipped as noise).
// No live token is used by the tests: fixtures only. Plain Node >= 20, no dependencies.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** string literals inside the `{ ... }` that follows `key` (JSON `"domains": {` or TS `domains: {`), brace-matched; leading dots stripped; only valid hostnames */
export function extractBrandHosts(text, key = 'domains') {
  // the key is escaped (it comes from the command line) and must start at a word boundary: `subdomains: {` is not `domains: {`
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?<![A-Za-z0-9_$.-])["']?${esc}["']?\\s*:\\s*\\{`).exec(text);
  if (!m) throw new Error(`no "${key}" block in the brand config`);
  let depth = 1, i = m.index + m[0].length;
  const start = i;
  for (; i < text.length && depth > 0; i++) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; }
  if (depth !== 0) throw new Error(`unbalanced "${key}" block`);
  const block = text.slice(start, i - 1).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const hosts = [...block.matchAll(/(['"`])([^'"`\n]+)\1/g)].map((x) => x[2].trim().toLowerCase().replace(/^\./, '')).filter((h) => HOST.test(h));
  if (hosts.length === 0) throw new Error(`the "${key}" block holds no hostnames`);
  return [...new Set(hosts)];
}

export function parseZones(json) {
  const v = typeof json === 'string' ? JSON.parse(json) : json;
  const arr = Array.isArray(v) ? v : Array.isArray(v?.result) ? v.result : Array.isArray(v?.zones) ? v.zones : null;
  if (!arr) throw new Error('zones file: expected an array, {result:[...]} or {zones:[...]}');
  // a zone object with a status other than "active" (pending nameserver change, moved, deactivated) is NOT ours yet: trust before ownership
  const owned = arr.filter((z) => typeof z === 'string' || z?.status === undefined || z.status === 'active');
  const names = owned.map((z) => (typeof z === 'string' ? z : z?.name)).filter((n) => typeof n === 'string' && n).map((n) => n.toLowerCase().replace(/\.$/, ''));
  if (names.length === 0) throw new Error('the zone list has no active zones (empty, or all pending/moved): refusing to probe against nothing');
  return [...new Set(names)];
}

/** list zones via the Cloudflare API with a read-only token; `fetchImpl` is injectable for tests */
export async function fetchZones(token, fetchImpl = fetch, base = 'https://api.cloudflare.com/client/v4') {
  const names = []; // the zone OBJECTS: parseZones must see `status` (a pending or moved zone is not owned)
  for (let page = 1; page <= 50; page++) {
    const r = await fetchImpl(`${base}/zones?per_page=50&page=${page}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Cloudflare /zones answered HTTP ${r.status}`);
    const j = await r.json();
    if (j.success === false) throw new Error(`Cloudflare /zones: ${(j.errors ?? []).map((e) => e.message).join('; ') || 'success=false'}`);
    for (const z of j.result ?? []) names.push(z);
    const total = j.result_info?.total_pages ?? 1;
    if (page >= total) break;
  }
  return parseZones(names);
}

export const zoneOf = (host, zones) => zones.filter((z) => host === z || host.endsWith(`.${z}`)).sort((a, b) => b.length - a.length)[0] ?? null;

/** hosts of the brand config whose zone is not in `zones` */
export function uncovered(hosts, zones) {
  return hosts.filter((h) => !zoneOf(h, zones));
}

const DEFAULT_ALLOW = [/(^|\/)(brand|brand-config)\.[cm]?[jt]s$/, /\.test\.[cm]?[jt]sx?$/, /\.spec\.[cm]?[jt]sx?$/, /(^|\/)(__tests__|tests?|fixtures|docs|node_modules|\.git)\//, /\.md$/, /\.tmpl$/];
const SRC = /\.(?:[cm]?[jt]sx?|json|ya?ml|toml|html|css|sh)$/;

/** hard-coded host literals under one of `baseDomains` in `files` ([{path,text}]); `allow` = extra path substrings that are exempt */
export function findHardcodedHosts(files, baseDomains, allow = []) {
  const bases = baseDomains.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`(?<![A-Za-z0-9-])((?:[a-z0-9-]+\\.)*(?:${bases}))(?![A-Za-z0-9-])`, 'gi');
  const out = [];
  for (const { path, text } of files) {
    if (DEFAULT_ALLOW.some((r) => r.test(path)) || allow.some((a) => path.includes(a))) continue;
    text.split('\n').forEach((line, i) => { for (const m of line.matchAll(re)) out.push(`${path}:${i + 1}: hard-coded host "${m[1]}" (import it from the brand config)`); });
  }
  return out;
}

function walk(dir, root = dir) {
  return readdirSync(dir).flatMap((n) => {
    if (n === 'node_modules' || n === '.git') return [];
    const p = join(dir, n);
    const s = statSync(p);
    return s.isDirectory() ? walk(p, root) : SRC.test(n) ? [{ path: relative(root, p).split('\\').join('/'), text: readFileSync(p, 'utf8') }] : [];
  });
}

const arg = (a, k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const multi = (a, k) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));

export async function main(argv = process.argv.slice(2), env = process.env, fetchImpl = fetch) {
  const log = (m) => console.error(`zone-probe: ${m}`);
  const brandPath = arg(argv, '--brand');
  if (!brandPath) { log('usage: --brand <file> (--zones <file> | --cf-token-env <VAR>) [--key domains] [--grep <dir>] [--allow <substr>]'); return 2; }
  let hosts, zones;
  try { hosts = extractBrandHosts(readFileSync(brandPath, 'utf8'), arg(argv, '--key') ?? 'domains'); } catch (e) { log(`cannot read hosts from ${brandPath}: ${e.message}`); return 2; }
  try {
    const zf = arg(argv, '--zones'), tv = arg(argv, '--cf-token-env');
    if (zf) zones = parseZones(readFileSync(zf, 'utf8'));
    else if (tv) { if (!env[tv]) throw new Error(`env ${tv} is empty`); zones = await fetchZones(env[tv], fetchImpl); }
    else throw new Error('give --zones <file> or --cf-token-env <VAR>');
  } catch (e) { log(`cannot get the zone list: ${e.message}`); return 2; }
  const problems = uncovered(hosts, zones).map((h) => `host "${h}" is in the brand config but its zone is not in our Cloudflare account (trust before ownership, canon M09)`);
  for (const dir of multi(argv, '--grep')) {
    const bases = [...new Set(hosts.map((h) => zoneOf(h, zones)).filter(Boolean))];
    try { problems.push(...findHardcodedHosts(walk(dir), bases, multi(argv, '--allow')).map((p) => `${dir}/${p}`)); } catch (e) { log(`cannot scan ${dir}: ${e.message}`); return 2; }
  }
  for (const p of problems) log(p);
  if (!problems.length) console.log(`zone-probe: ok (${hosts.length} hosts, ${zones.length} zones)`);
  return problems.length ? 1 : 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await main());
