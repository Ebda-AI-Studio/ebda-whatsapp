// @repo-guard
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { findMatches } from './helpers/grep';

// Canon D09-027 / Decision 46: WhatsApp is not a login or reset channel for platform (Ebda) accounts (Meta charges per authentication message).
// The PlatformOtp entrypoint is gone; this fails if a platform-account code sender comes back in code, config or the capability registry.
const BANNED = /PlatformOtp|PLATFORM_OTP|platform-otp|otp\.platform|sendPlatformOtp/;

it('no platform-account WhatsApp code sender exists in src, web, wrangler config or the capability registry', () => {
  const hits = ['src', 'web/src', 'capabilities', 'docs/help'].flatMap((d) => findMatches(BANNED, d)).filter((m) => !/baselines\//.test(m));
  expect(hits).toEqual([]);
  expect(BANNED.test(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/\/\/.*$/gm, ''))).toBe(false);
});

it('the Worker entry exposes no sendCode RPC; the only OTP entrypoint is the store-customer WhatsAppOtp', () => {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  expect(index).not.toMatch(/sendCode\s*\(/);
  expect([...index.matchAll(/export class (\w+) extends WorkerEntrypoint/g)].map((m) => m[1]).filter((n) => /otp/i.test(n!))).toEqual(['WhatsAppOtp']);
});
