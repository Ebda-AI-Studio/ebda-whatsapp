/** Tech language (rulings HERO-OK-1, SITES-TECH-ROLLOUT-1): values lifted unchanged from the approved ebda.app home (ebda-store #1323) and company site (#1345). `tech.css` is the CSS; a test pins both. */
export const TECH = {
  canvas: '#0A0B0C',
  panel: '#121415',
  raise: '#181B1C',
  line: '#2F3435',
  lineStrong: '#6F7775',
  fg: '#F3F5F4',
  muted: '#A9B1AF',
  soft: '#D5DAD8',
  lift: '#CBA873',
  /** day side (cream and tint bands), the company site */
  day: { ink: '#0A0B0C', inkMuted: '#57534B', hair: 'rgb(10 11 12 / 0.14)', tint: '#F2EEE5' },
  /** motion language, seconds (CSS custom properties --ebda-tech-*); ease = the home, easeCalm = the company site */
  motion: { step: 0.4, delay: 0.5, stagger: 0.8, snapPx: 8, ease: 'cubic-bezier(0.22, 1, 0.36, 1)', easeCalm: 'cubic-bezier(0.2, 0, 0, 1)' },
  /** notifications (NOTICE-ONE-LOOK-1): the light banner of a phone. Around the hero: three, 232px wide, 18px from the product, tops 16 / 44 / 70 percent */
  events: { widthPx: 232, gapPx: 18, count: 3, tops: [16, 44, 70] as const, bg: '#FAFAFA', ink: '#141414', muted: '#5B6160' },
  /** one after the other (.ebda-notices), seconds: a new one every beat, each in within enter */
  notices: { beat: 3.2, enter: 0.52 },
  /** brass light: closest-side radial, alpha at 0 / 58% / 74% */
  light: { rgb: '203 168 115', alpha: [0.12, 0.04, 0] as const, stops: [0, 58, 74] as const },
  /** the product's own screen on a night band: a light surface */
  screen: { ink: '#141414', muted: '#5B6160', line: '#D9DBD9', soft: '#F1F2F1', card: '#FFF', radiusPx: 10 },
  /** headline sizes, clamp(min, vw, max): home hero, very large type hero (company), section heading, large section heading */
  type: {
    hero: 'clamp(2.25rem, 6vw, 3.75rem)',
    heroType: 'clamp(3rem, 9.3vw, 10rem)',
    heroTypeAr: 'clamp(3rem, 10.4vw, 11rem)',
    /** Arabic very large type leading above 800px, the smallest value that keeps two lines of ink apart (1.20 touches, 1.22 leaves 2 px, 1.24 leaves 3 px) */
    heroTypeArLeading: 1.24,
    section: 'clamp(2rem, 5.2vw, 3.4rem)',
    sectionLarge: 'clamp(2.25rem, 5.4vw, 4.75rem)',
  },
} as const;
