import { createExecutionContext, env as testEnv } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker, { SHELL_PATHS } from '../src/index';
import { canonicalPageRedirect } from '../src/core/canonical-host';

const shellFetch = async () => new Response('<html>shell</html>', { headers: { 'content-type': 'text/html' } });
const on = { ...testEnv, ASSETS: { fetch: shellFetch }, CHAT_CANONICAL_HOST: 'chat.ebda.app', CHAT_LEGACY_HOST: 'wa.ebda.app' } as never;
const off = { ...testEnv, CHAT_CANONICAL_HOST: undefined, CHAT_LEGACY_HOST: undefined, ASSETS: { fetch: shellFetch } } as never;
const run = (env: never, url: string, init?: RequestInit) => worker.fetch!(new Request(url, init), env, createExecutionContext());

describe('legacy host pages move to the canonical host', () => {
  it.each([
    ['/', 'https://chat.ebda.app/'],
    ['/?invite=abc&store=1', 'https://chat.ebda.app/?invite=abc&store=1'],
    ['/inbox?viewAs=x', 'https://chat.ebda.app/inbox?viewAs=x'],
    ['/wallet', 'https://chat.ebda.app/wallet'],
    ['/chat/42?x=1', 'https://chat.ebda.app/chat/42?x=1'],
    ...SHELL_PATHS.filter((p) => !p.includes(':')).map((p) => [p, `https://chat.ebda.app${p}`]),
  ])('GET wa %s -> 301 %s', async (path, to) => {
    const res = await run(on, `https://wa.ebda.app${path}`);
    expect([res.status, res.headers.get('location')]).toEqual([301, to]);
  });
});

describe('the legacy-host 301 carries the Worker baseline security headers', () => {
  it('has HSTS, nosniff, referrer-policy, keeps cache-control and location', async () => {
    const res = await run(on, 'https://wa.ebda.app/wallet?x=1');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://chat.ebda.app/wallet?x=1');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect(res.headers.get('strict-transport-security')).toBe('max-age=63072000; includeSubDomains');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    const health = await run(on, 'https://wa.ebda.app/health');
    expect(res.headers.get('strict-transport-security')).toBe(health.headers.get('strict-transport-security'));
  });
});

describe('machine endpoints on the legacy host are NEVER redirected', () => {
  it.each([
    ['POST', '/meta/webhook'],
    ['GET', '/meta/webhook?hub.mode=subscribe'],
    ['POST', '/meta/data-deletion'],
    ['POST', '/kashier/webhook'],
    ['GET', '/health'],
    ['GET', '/api/v1/anything'],
    ['POST', '/api/v1/anything'],
    ['GET', '/internal/anything'],
    ['GET', '/t/abc'],
    ['GET', '/proof/w/m'],
    ['GET', '/auth/callback?code=x&state=y'],
    ['GET', '/.well-known/security.txt'],
    ['GET', '/llms.txt'],
    ['GET', '/assets/index-abc.js'],
    ['GET', '/some/unknown/path'],
  ])('%s %s is answered by the Worker or assets, not a redirect', async (method, path) => {
    const res = await run(on, `https://wa.ebda.app${path}`, { method, body: method === 'POST' ? '{}' : undefined, headers: method === 'POST' ? { 'content-type': 'application/json' } : {} });
    expect(res.status).not.toBe(301);
    expect(res.headers.get('location')).toBeNull();
  });
  it('a POST to a page path is not redirected either', async () => {
    const res = await run(on, 'https://wa.ebda.app/wallet', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    expect(res.status).not.toBe(301);
  });
});

describe('the canonical host and the flag', () => {
  it('the deployed config (wrangler.jsonc vars, as the test env loads them) has the redirect on', async () => {
    const res = await run({ ...testEnv, ASSETS: { fetch: shellFetch } } as never, 'https://wa.ebda.app/wallet');
    expect([res.status, res.headers.get('location'), res.headers.get('cache-control')]).toEqual([301, 'https://chat.ebda.app/wallet', 'public, max-age=300']);
  });
  it('chat.ebda.app serves the shell itself, including /', async () => {
    for (const path of ['/', '/wallet', '/chat/42']) {
      const res = await run(on, `https://chat.ebda.app${path}`);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('shell');
    }
  });
  it('with the vars unset nothing redirects (the rollback state: comment both vars in wrangler.jsonc)', async () => {
    const res = await run(off, 'https://wa.ebda.app/wallet');
    expect(res.status).toBe(200);
    expect((await run(off, 'https://wa.ebda.app/')).status).toBe(200);
  });
  it('a lookalike host or the same canonical/legacy value never redirects', () => {
    const e = { CHAT_CANONICAL_HOST: 'chat.ebda.app', CHAT_LEGACY_HOST: 'wa.ebda.app' };
    expect(canonicalPageRedirect(new Request('https://wa.ebda.app.evil.com/'), e, SHELL_PATHS)).toBeNull();
    expect(canonicalPageRedirect(new Request('https://wa.ebda.app/'), { CHAT_CANONICAL_HOST: 'wa.ebda.app', CHAT_LEGACY_HOST: 'wa.ebda.app' }, SHELL_PATHS)).toBeNull();
    expect(canonicalPageRedirect(new Request('https://wa.ebda.app//evil.com'), e, SHELL_PATHS)).toBeNull();
  });
  it('the redirect target is always the fixed canonical host, whatever the path says', () => {
    const to = canonicalPageRedirect(new Request('https://wa.ebda.app/chat/%2F%2Fevil.com'), { CHAT_CANONICAL_HOST: 'chat.ebda.app', CHAT_LEGACY_HOST: 'wa.ebda.app' }, SHELL_PATHS);
    expect(to === null || new URL(to).host === 'chat.ebda.app').toBe(true);
  });
});
