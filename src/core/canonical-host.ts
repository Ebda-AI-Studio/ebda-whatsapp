// Plan 2026-11-30-chat-canonical-host: browser PAGES live on the canonical host (CHAT_CANONICAL_HOST); the legacy host (CHAT_LEGACY_HOST) keeps
// answering every machine endpoint with no redirect (Meta and card-provider webhooks, API callers, OAuth callbacks, signed media/proof/tracked
// links already sent). The redirect is an ALLOW-LIST of page paths, never a deny-list of machine paths: a path nobody listed here can never be
// redirected, so a new webhook cannot be broken by this file.
import type { Env } from '../env';

/** Pages a person opens in a browser: the inbox at `/`, its typed alias, and every shell screen (src/index.ts SHELL_PATHS). */
export function isPagePath(pathname: string, shellPaths: readonly string[]): boolean {
  if (pathname === '/' || pathname === '/inbox') return true;
  return shellPaths.some((p) => (p.endsWith('/:id') ? new RegExp(`^${p.slice(0, -4)}/[^/]+$`).test(pathname) : p === pathname));
}

/**
 * The canonical URL for a request to the legacy host, or null when it must be served as is. Off until BOTH vars are set
 * (CHAT_CANONICAL_HOST + CHAT_LEGACY_HOST). GET/HEAD page paths only; `/auth/callback` stays on the legacy host so a sign-in started there still lands.
 */
export function canonicalPageRedirect(req: Request, env: Pick<Env, 'CHAT_CANONICAL_HOST' | 'CHAT_LEGACY_HOST'>, shellPaths: readonly string[]): string | null {
  const canonical = env.CHAT_CANONICAL_HOST?.trim().toLowerCase();
  const legacy = env.CHAT_LEGACY_HOST?.trim().toLowerCase();
  if (!canonical || !legacy || canonical === legacy) return null;
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  const url = new URL(req.url);
  if (url.hostname.toLowerCase() !== legacy) return null;
  if (!isPagePath(url.pathname, shellPaths)) return null;
  return `https://${canonical}${url.pathname}${url.search}`;
}
