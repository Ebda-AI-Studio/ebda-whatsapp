/** Design tokens of the Ebda brand, mirrored from `tokens.css` (a unit test keeps the two equal and rejects any orange hue). */
export const TOKENS = {
  night: '#0A0B0C',
  gold: '#B08D57',
  lift: '#CBA873',
  cream: '#FAF8F3',
  appIconRadius: '22.37%',
} as const;

/** Hue (degrees) and saturation (0-1) of a `#rrggbb` colour. */
export function hueSat(hex: string): { hue: number; sat: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { hue: 0, sat: 0 };
  const l = (max + min) / 2;
  const sat = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { hue: h, sat };
}

/** Orange = hue 20-40 degrees with high saturation (>0.8). Brass/antique gold (hue ~38, sat ~0.35) is metal, not orange (Ruling METAL-1). */
export function isOrange(hex: string): boolean {
  const { hue, sat } = hueSat(hex);
  return hue >= 20 && hue <= 40 && sat > 0.8;
}

/**
 * Design language v1 (ruling DS-FONT-1 + docs: design/DESIGN.md). One family for every Ebda surface; merchant storefront
 * looks keep their own fonts. Plex Sans Arabic carries Arabic AND Latin (same face, uniform tabular digits).
 */
export const FONT = {
  family: 'IBM Plex Sans Arabic',
  stack: '"IBM Plex Sans Arabic", "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
  weights: [400, 500, 600, 700],
  subsets: ['arabic', 'latin'],
} as const;

/** Type scale: px and the [latin, arabic] leading in px. Arabic needs more leading (marks and ascenders); never letter-spacing on Arabic. */
export const TYPE = {
  caption: { px: 12, leading: [16, 20] },
  ui: { px: 14, leading: [20, 24] },
  body: { px: 16, leading: [24, 28] },
  titleSm: { px: 18, leading: [24, 30] },
  title: { px: 20, leading: [28, 32] },
  kpi: { px: 24, leading: [32, 36] },
  display: { px: 30, leading: [36, 44] },
} as const;

/** FLUID-SIZING-1: fluid type and spacing as CSS values (also `--ebda-fluid-*` in tokens.css; a test keeps them equal). Min = the fixed token (rem), max near 1920px; never pure vw. */
export const FLUID = {
  text: {
    caption: '0.75rem',
    ui: 'clamp(0.875rem, 0.84rem + 0.12vw, 0.9375rem)',
    body: 'clamp(1rem, 0.95rem + 0.2vw, 1.125rem)',
    titleSm: 'clamp(1.125rem, 1.07rem + 0.25vw, 1.25rem)',
    title: 'clamp(1.25rem, 1.15rem + 0.4vw, 1.5rem)',
    kpi: 'clamp(1.5rem, 1.35rem + 0.6vw, 2rem)',
    display: 'clamp(1.875rem, 1.5rem + 1.5vw, 3rem)',
  },
  space: {
    gutter: 'clamp(1rem, 0.5rem + 2vw, 2.5rem)',
    gap: 'clamp(0.75rem, 0.55rem + 0.8vw, 1.5rem)',
    section: 'clamp(1.5rem, 1rem + 2vw, 3rem)',
    cardPad: 'clamp(1rem, 0.8rem + 0.5vw, 1.5rem)',
  },
  /** Page widths: full = no cap, reading = 56rem measure. */
  page: { full: 'none', reading: '56rem' },
} as const;

/** 4px base. */
export const SPACE = [4, 8, 12, 16, 24, 32, 48] as const;

/** Radii in px: control (buttons, inputs, nav items, tabs), surface (cards, popovers, modals), pill. */
export const RADIUS = { control: 12, surface: 14, pill: 9999 } as const;

/** Interactive control heights in px (Decision 40, D12-016: 44 everywhere, lg = 48 on one-handed merchant flows). */
export const CONTROL = { sm: 44, md: 44, mdPhone: 44, lg: 48, height: 44, radius: 12 } as const;
/** Navigation target heights in px: every one is at least 44 (Decision 40). */
export const NAV = {
  sidebar: 44,
  tab: 44,
  tabPhone: 44,
  rail: 44,
  bottom: 56,
} as const;

/** Elevation: 0 flat hairline (default), 1 cards, 2 menus and popovers, 3 modals and sheets. No coloured shadows. */
export const ELEVATION = [
  'none',
  '0 1px 2px 0 rgb(0 0 0 / 0.03)',
  '0 4px 6px -1px rgb(0 0 0 / 0.05), 0 2px 4px -2px rgb(0 0 0 / 0.03)',
  '0 20px 25px -5px rgb(0 0 0 / 0.06), 0 8px 10px -6px rgb(0 0 0 / 0.03)',
] as const;

/** Motion: ms and the one easing. Slides mirror in RTL; reduced-motion removes them. */
export const MOTION = {
  fast: 150,
  base: 200,
  slow: 250,
  ease: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;

/**
 * z-index ladder (LAYER-SCALE-1). Mirrored in tokens.css as `--ebda-layer-*`; a product reads the variable
 * (`z-[var(--ebda-layer-modal)]`), never a literal number. `modalTop` is for a dialog that opens FROM INSIDE
 * another modal (the confirm / unsaved-changes dialog): above every `modal` and the cookie bar, below toasts.
 */
export const Z = {
  sticky: 10,
  header: 20,
  bottomBar: 30,
  drawer: 40,
  modal: 50,
  cookieBar: 55,
  modalTop: 58,
  toast: 60,
} as const;

/**
 * Design language v2.1 colour roles (docs: design/DESIGN.md). New roles only; the four brand colours in TOKENS keep their values.
 * `night` roles are for auth pages, night bands and footers; `cream` roles for the reading canvas and merchant app. Mirrored in tokens.css.
 */
export const ROLES = {
  night: { ground: TOKENS.night, surface: '#121415', line: '#2B2D2F', text: '#F3F1EC', muted: '#A9A49B' },
  cream: { ground: TOKENS.cream, ink: '#121314', line: '#E6E1D6', lineStrong: '#CFC8B8', muted: '#6B645A' },
} as const;

/**
 * `info` status role (UIUX F2): steel, never blue. Solid + 10% tint + `-ink` text colour; the dark pair is for dark grounds.
 * Info is for messages only: identity and role chrome (who you are, which store) use neutral surfaces. Mirrored in tokens.css.
 * Measured `ink` on the 10% tint: 7.76:1 on cream, 8.20:1 on white; dark 11.12:1 on night (UIUX F2, tokens.test.ts).
 */
export const INFO = { solid: '#4A6076', tintAlpha: 0.1, ink: '#33485C', dark: { solid: '#8FA5B8', ink: '#C3D0DB' } } as const;

/** Self-hosted Plex files a product ships (fontsource file names). `fontFaceCss` is the ONE @font-face block every Ebda surface uses. */
export const FONT_FILES = [
  { family: 'IBM Plex Sans Arabic', subset: 'arabic', file: 'ibm-plex-sans-arabic-arabic', range: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC' },
  { family: 'IBM Plex Sans Arabic', subset: 'latin', file: 'ibm-plex-sans-arabic-latin', range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
] as const;

/** @font-face CSS for weights 400/500/600 (display=swap). `baseUrl` is where the product serves the woff2 files, e.g. "/fonts/". */
export function fontFaceCss(baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return FONT_FILES.flatMap((f) =>
    [400, 500, 600].map(
      (w) =>
        `@font-face{font-family:"${f.family}";font-style:normal;font-display:swap;font-weight:${w};src:url("${base}${f.file}-${w}-normal.woff2") format("woff2");unicode-range:${f.range};}`,
    ),
  ).join('\n');
}

/**
 * ONE CSS string for a surface that builds its HTML in code (accounts, status, a Worker page) and cannot `@import` tokens.css (SURFACE-CSS-1):
 * the colour roles + font variable (values read from TOKENS / ROLES / INFO, so they cannot drift from tokens.css), the self-hosted Plex `@font-face`
 * block, and the Arabic reset (no letter-spacing on Arabic: it breaks joining). Emit it once in the page `<style>`; serve the woff2 files at `fontBaseUrl`.
 */
export function surfaceCss(fontBaseUrl: string): string {
  const r = ROLES;
  const vars = [
    ['night', TOKENS.night], ['gold', TOKENS.gold], ['lift', TOKENS.lift], ['cream', TOKENS.cream],
    ['night-surface', r.night.surface], ['night-line', r.night.line], ['night-text', r.night.text], ['night-muted', r.night.muted],
    ['cream-app', TOKENS.cream], ['cream-ink', r.cream.ink], ['cream-line', r.cream.line], ['cream-line-strong', r.cream.lineStrong], ['cream-muted', r.cream.muted],
    ['info', INFO.solid], ['info-ink', INFO.ink], ['info-dark', INFO.dark.solid], ['info-ink-dark', INFO.dark.ink],
    ['font-ui', FONT.stack],
  ].map(([k, v]) => `--ebda-${k}:${v};`).join('');
  return `${fontFaceCss(fontBaseUrl)}\n:root{${vars}}\nhtml:lang(ar),html:lang(ar) :is(body,h1,h2,h3,h4,h5,h6,p,a,button,input,label){letter-spacing:0}`;
}

/** Cookie bar spec (design/DESIGN.md "Cookie bar"): docked bottom, full width, never mid-screen, never over a CTA or form control. */
export const COOKIE_BAR = { dock: 'bottom', maxLinesDesktop: 1, maxLinesPhone: 2, buttonMinHeight: 44, z: 55, maxHeightDesktop: 72, desktopMinWidth: 768 } as const;

/** Product screenshots: ship 2x-3x the displayed width, never upscale a smaller source. */
export const SCREENSHOT = { minDpr: 2, maxDpr: 3, frame: '1px hairline, radius surface, no device bezel' } as const;
