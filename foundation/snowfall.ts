/**
 * Snowfall (SNOW-EFFECT-1216, Ahmad): the seasonal falling-snow layer a merchant switches on for a storefront. Framework-free and pure,
 * so every product renders it the same way: this file decides HOW MANY flakes, WHERE and HOW BIG (deterministic, no Math.random, so a
 * server render and a client render agree), and WHEN it may show at all (`snowGate`). `snow.css` paints it with CSS transforms only
 * (no JS per frame, no canvas, no layout: a fixed layer that never takes a click).
 *
 * Rules it keeps (DESIGN.md "Snowfall"): off by default; never on checkout, cart or account pages; nothing when the visitor asked for
 * reduced motion; paused while the tab is hidden (the host sets `data-paused`); at most 40 flakes; ~25 px at most; RTL-safe (the start
 * edge is logical, the sideways drift is symmetric); aria-hidden. The host loads it after idle and not at all when the switch is off.
 */

export const SNOW_DENSITIES = ["low", "medium"] as const;
export type SnowDensity = (typeof SNOW_DENSITIES)[number];

/** Flakes per density; the hard cap holds whatever a caller asks for. */
export const SNOW_COUNT: Record<SnowDensity, number> = { low: 18, medium: 32 };
export const SNOW_MAX_FLAKES = 40;
/** The reference size (spaceideas.net): flakes are 14-25 px. */
export const SNOW_MAX_SIZE_PX = 25;
export const SNOW_MIN_SIZE_PX = 14;

/** Pages that never snow: money and personal screens must stay calm and readable. Matched on the first two path segments (`/en/checkout`, `/shop-slug/cart`). */
export const SNOW_EXCLUDED_SEGMENTS: ReadonlySet<string> = new Set([
  "checkout",
  "cart",
  "account",
  "auth",
  "login",
  "register",
  "orders",
  "order",
  // the guest order-status page (/o/<token>): order status, the total and the InstaPay transfer instructions
  "o",
  // order-linked and money screens: review of a bought product, guest returns, payment / invoice / tracking pages, affiliate earnings
  "review",
  "returns",
  "return",
  "pay",
  "payment",
  "payments",
  "invoice",
  "invoices",
  "track",
  "affiliate",
]);

/** A six-arm flake, 24 x 24 viewBox, stroke only (one path, so every flake reuses the same `<symbol>`). */
export const SNOWFLAKE_PATH =
  "M12 2v20M4.2 7l15.6 10M4.2 17L19.8 7M12 6l-2-2M12 6l2-2M12 18l-2 2M12 18l2 2M6.5 9.5L4 9.2M6.5 9.5L5.2 7.3M17.5 14.5l2.5.3M17.5 14.5l1.3 2.2M6.5 14.5L4 14.8M6.5 14.5l-1.3 2.2M17.5 9.5L20 9.2M17.5 9.5l1.3-2.2";

export interface Flake {
  /** Start edge, 0-100 (percent of the width, from the START edge so RTL mirrors it). */
  x: number;
  /** Size in px, SNOW_MIN_SIZE_PX..SNOW_MAX_SIZE_PX. */
  size: number;
  /** Seconds to fall the full height. */
  duration: number;
  /** Seconds before it first falls (negative = already mid-fall at load, so the sky is never empty at first paint). */
  delay: number;
  /** Sideways travel in px over the fall (symmetric: negative and positive). */
  drift: number;
  opacity: number;
}

/** mulberry32: a tiny seeded generator, so the same (density, seed) always gives the same flakes. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The flakes for a density: deterministic, never more than SNOW_MAX_FLAKES, never bigger than SNOW_MAX_SIZE_PX. */
export function snowflakes(density: SnowDensity, seed = 1216): Flake[] {
  const count = Math.min(
    SNOW_COUNT[density] ?? SNOW_COUNT.low,
    SNOW_MAX_FLAKES,
  );
  const r = rng(seed);
  return Array.from({ length: count }, () => {
    const duration = 9 + r() * 9; // 9-18 s: slow, calm
    return {
      x: Math.round(r() * 1000) / 10,
      size: Math.round(
        SNOW_MIN_SIZE_PX + r() * (SNOW_MAX_SIZE_PX - SNOW_MIN_SIZE_PX),
      ),
      duration: Math.round(duration * 10) / 10,
      delay: -Math.round(r() * duration * 10) / 10,
      drift: Math.round((r() - 0.5) * 120),
      opacity: Math.round((0.45 + r() * 0.4) * 100) / 100,
    };
  });
}

export interface SnowGateInput {
  /** The merchant's switch. Absent = off. */
  enabled: boolean | null | undefined;
  /** The current path (`usePathname()`). */
  pathname: string;
  /** `prefers-reduced-motion: reduce`. */
  reducedMotion: boolean;
  /** A phone-sized viewport (the host decides, e.g. width < 768). */
  isPhone: boolean;
  /** The merchant's "show on phones" choice. Absent = on (the reference shows on mobile). */
  onPhones: boolean | null | undefined;
}

/** Whether the snow may render right now. Every "no" is final: the host then mounts nothing. */
export function snowGate(i: SnowGateInput): boolean {
  if (i.enabled !== true) return false;
  if (i.reducedMotion) return false;
  if (i.isPhone && i.onPhones === false) return false;
  const segments = i.pathname.split("/").filter(Boolean).slice(0, 2);
  return !segments.some((s) => SNOW_EXCLUDED_SEGMENTS.has(s.toLowerCase()));
}

/** A merchant's stored density, anything unknown = low. */
export function normalizeSnowDensity(v: unknown): SnowDensity {
  return SNOW_DENSITIES.includes(v as SnowDensity) ? (v as SnowDensity) : "low";
}
