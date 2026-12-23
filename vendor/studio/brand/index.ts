/**
 * Ebda brand identity — the single source of truth for every user-visible
 * brand string, colour, font, domain and sender address across apps/* and
 * packages/*. Import from `@ebda/shared` (the package scope is an internal
 * identifier and is intentionally unchanged).
 *
 * Pure data + pure helpers: no runtime imports, safe in Workers, middleware,
 * Next.js client bundles and Node alike. Do not re-hardcode these values
 * elsewhere; `tests/unit/no-force-branding.test.ts` guards against inherited third-party brand strings.
 */

/**
 * The studio's public profiles (Instagram, Facebook, TikTok, LinkedIn, YouTube). This file is a raw-TS entry with no imports
 * (shared-raw-ts-entries-self-contained; the Workers test runtime and wrangler alias `@ebda/shared` as a FILE, so a subpath
 * import cannot resolve there), so the list is mirrored from the foundation's `EBDA.social`, and
 * tests/unit/social-from-foundation.test.tsx fails on any drift from the vendored data. WhatsApp is a contact line, not a profile.
 */
const SOCIAL_PROFILES: readonly { id: string; label: string; url: string }[] = [
  { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/ebdaai.studio/' },
  { id: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/ebdaaistudio' },
  { id: 'tiktok', label: 'TikTok', url: 'https://www.tiktok.com/@ebdaaistudio' },
  { id: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/company/ebda-ai-studio/' },
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/@EbdaAIStudio' },
];
/**
 * The footer's social icons (24x24, drawn once, stroked in currentColor; `fill: true` paths are solid): one icon row, never a wrapping
 * list of words (G5, Ruling MKT-1130-NAV-1). The visible label is the link's accessible name (visually hidden), so a screen reader
 * still hears "Instagram". Marketing renders these paths in React, docs/help/status through `siteFooterHtml`.
 */
export const SITE_SOCIAL_ICONS: Record<string, readonly { d: string; fill?: boolean }[]> = {
  instagram: [
    {
      d: 'M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3Z',
    },
    { d: 'M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z' },
    { d: 'M17.3 6.7h.01' },
  ],
  facebook: [
    {
      d: 'M14.5 21v-7.5H17l.5-3.2h-3V8.5c0-1 .4-1.7 1.8-1.7h1.4V4.1A15 15 0 0 0 15.6 4c-2.2 0-3.7 1.4-3.7 3.8v2.4H9.5v3.2h2.4V21',
    },
  ],
  tiktok: [{ d: 'M14 3v11.2a3.7 3.7 0 1 1-3.7-3.7M14 3c.3 2.6 2 4.4 4.7 4.6' }],
  linkedin: [
    {
      d: 'M5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3Z',
    },
    { d: 'M8 10.5V17M8 7.5h.01M12 17v-6.5M12 13.2a2.7 2.7 0 0 1 5.4 0V17' },
  ],
  youtube: [
    {
      d: 'M7 5.5h10A4.5 4.5 0 0 1 21.5 10v4a4.5 4.5 0 0 1-4.5 4.5H7A4.5 4.5 0 0 1 2.5 14v-4A4.5 4.5 0 0 1 7 5.5Z',
    },
    { d: 'M10.2 9.4v5.2l4.4-2.6-4.4-2.6Z', fill: true },
  ],
};
const socialIconSvg = (id: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">${(
    SITE_SOCIAL_ICONS[id] ?? []
  )
    .map(p =>
      p.fill
        ? `<path d="${p.d}" fill="currentColor"/>`
        : `<path d="${p.d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
    )
    .join('')}</svg>`;
/** Organization JSON-LD `sameAs`: the same list, as URLs. */
export const SOCIAL_SAME_AS: string[] = SOCIAL_PROFILES.map(a => a.url);

/**
 * THE store zone (Rulings DOMAINS-1130-B, MYEBDA-LAYOUT-1): the DNS zone of merchant storefronts and customer pages,
 * `<slug>.myebda.com`. Defined ONCE, here; every list below (accepted suffixes, own zones for HSTS, cf-routes, CSP, CORS,
 * cache purges, the brand-host guard) derives from it. NOT trusted until `EBDA_STORE_ZONE_ENABLED=true`. `ebda.store` was
 * never bought and must never appear anywhere as a trusted host.
 */
const STORE_ZONE = 'myebda.com';
/** The pre-myebda free store suffix (the platform zone). Always served; the canonical suffix while the zone flag is off. */
const LEGACY_STORE_SUFFIX = '.ebda.app';

/**
 * The company's earlier Arabic name. Ruling NAME-SEARCH-1223: it stays for a few months as a second alternate name in the
 * hidden search data, so a search for it still finds the company. Nothing a person reads may use it. Delete it with that use.
 */
export const FORMER_COMPANY_NAME_AR = 'ابدأ ستوديو للذكاء الاصطناعي';

export const BRAND = {
  name: 'Ebda AI Studio',
  nameAr: 'ابدأ AI Studio',
  /**
   * The PRODUCT (the store builder). `name`/`nameAr` above name the company; anything naming the product or the Service
   * reads this (ruling PRODUCT-NAME-1). Future products: Ebda Chat / CRM / ERP.
   */
  product: {
    nameEn: 'Ebda Store',
    nameAr: 'ابدأ ستور',
  },
  /**
   * The WhatsApp PRODUCT (Ebda Chat, by Ebda AI Studio): always the full name, never a bare "Ebda" (BRAND-NAME-1).
   * Lives at `domains.whatsappApp`; its marketing page is /whatsapp on the marketing site.
   */
  productWhatsapp: {
    nameEn: 'Ebda Chat',
    nameAr: 'ابدأ شات',
  },
  /** The company behind Ebda (single source for every operator mention; ruling OPERATOR-1). */
  company: {
    legalNameAr: 'ابدأ ستوديو لتكنولوجيا المعلومات',
    /** COMPANY-REGISTER-1222: the English form printed on the commercial register; English text follows it with "trading as {shortNameEn}". */
    legalNameEn: 'Ebda Studio',
    /** The legal form exactly as the founding contract spells it (LEGAL-MATCH-CONTRACT-1): a one-person limited liability company. */
    legalFormAr: 'شركة شخص واحد محدودة المسئولية',
    legalFormEn: 'One-Person Limited Liability Company',
    /** The name where a legal identity is stated: name + form. */
    legalFullNameAr: 'ابدأ ستوديو لتكنولوجيا المعلومات شركة شخص واحد محدودة المسئولية',
    legalFullNameEn: 'Ebda Studio, One-Person Limited Liability Company',
    /** Commercial register (COMPANY-REGISTER-1222). The tax card is NOT issued yet: no tax number is stated anywhere. */
    registerNumber: '322004',
    registerOfficeAr: 'مكتب سجل تجاري استثمار القاهرة',
    registerOfficeEn: 'Cairo Investment commercial register office',
    registeredOn: '2026-12-22',
    /** Head office as the register prints it, in Western digits (DIGITS-1). The same text as `office` below. */
    headOfficeAr:
      'القاهرة، مصر الجديدة، الوحدة (U)، الكائنة في 2 شارع الماظة الرئيسي بالتقاطع مع شارع الثورة الرئيسي، الدور الثامن',
    headOfficeEn:
      'Unit (U), 2 Almaza Main Street, at the intersection with El Thawra Main Street, 8th floor, Heliopolis, Cairo, Egypt',
    seatCityAr: 'القاهرة',
    seatCityEn: 'Cairo',
    shortNameAr: 'ابدأ AI Studio',
    shortNameEn: 'Ebda AI Studio',
    /** Founding YEAR only, never a full date (COMPANY-INFO-1222): printed as is and sent as `foundingDate` in the JSON-LD. */
    foundedOn: '2026',
    url: 'https://ebda.app',
  },
  /**
   * The studio's office (Ahmad, 2026-11-03): a VIRTUAL office in Cairo. Meetings are online; in-person meetings only by
   * appointment, so no page may imply walk-in hours. Shown on /about, /contact and the legal notice and in the Organization
   * JSON-LD as a PostalAddress (`officePostalAddress`); never in the footer. One source: read these, never hardcode.
   * The address is the head office as the commercial register prints it (COMPANY-REGISTER-1222), in Western digits (DIGITS-1).
   */
  office: {
    addressAr:
      'القاهرة، مصر الجديدة، الوحدة (U)، الكائنة في 2 شارع الماظة الرئيسي بالتقاطع مع شارع الثورة الرئيسي، الدور الثامن',
    addressEn:
      'Unit (U), 2 Almaza Main Street, at the intersection with El Thawra Main Street, 8th floor, Heliopolis, Cairo, Egypt',
    mapUrl: 'https://www.google.com/maps?cid=1550519981777475697',
    meetingAr: 'الاجتماعات أونلاين، ولقاءات المكتب في القاهرة بميعاد سابق بس.',
    meetingEn: 'We meet online; in-person meetings in Cairo by appointment only.',
    locality: 'Cairo',
    region: 'Cairo',
    country: 'EG',
  },
  /**
   * What the studio does (Ahmad, 2026-11-09, STUDIO-CORE-1: Ebda is an AI and software company at the core): three
   * service categories, each with named sub-items. ONE source for the studio home, About, the contact-form topics, llms.txt and the Organization JSON-LD
   * (`knowsAbout` / `makesOffer`). Benefit lines only: no prices, no claims we cannot back, no client names.
   * Products (Ebda Store, Ebda Chat) are separate from services.
   * The studio sells no marketing, design or events services (Ahmad 2026-11-30, Ruling MKT-1130-SERVICES-1): they are gone from ebda.app.
   *
   * PENDING MATCH TO REGISTRATION PAPERS: Ahmad will share the company registration papers and every `ar` / `en`
   * name below (category and item) must then match the registered activity wording EXACTLY. The wording is a
   * one-file edit here; nothing else hard-codes a service name. A category `id` is also a contact-form topic id.
   */
  services: [
    {
      id: 'software',
      ar: 'البرمجيات',
      en: 'Software',
      benefitAr: 'بنبني برامج كاملة على قد شغلك، من الفكرة لحد ما تشتغل على الموبايل والكمبيوتر.',
      benefitEn:
        'Full software development, from the idea to a working product on phone and desktop.',
      items: [],
    },
    {
      id: 'ai',
      ar: 'الذكاء الاصطناعي',
      en: 'Artificial intelligence',
      benefitAr: 'مساعد بيكتب ويرد ويرتّب معاك، من غير ما تحتاج تفهم تقنية.',
      benefitEn:
        'An assistant that writes, replies and organises with you, no technical know-how needed.',
      items: [],
    },
    {
      id: 'training',
      ar: 'استشارات وتدريب',
      en: 'Consulting and training',
      benefitAr:
        'نساعد فريقك يستخدم الذكاء الاصطناعي والبرمجيات صح، بنصيحة تقنية وتدريب على الأدوات.',
      benefitEn:
        'We help your team use AI and software well, with technical advice and hands-on training.',
      items: [
        { id: 'ai-workshops', ar: 'ورش تبنّي الذكاء الاصطناعي', en: 'AI adoption workshops' },
        {
          id: 'team-training',
          ar: 'تدريب الفرق على أدوات الذكاء الاصطناعي والأتمتة',
          en: 'Training teams on AI tools and automation',
        },
        {
          id: 'tech-advisory',
          ar: 'استشارات تقنية ومعمارية',
          en: 'Technical and architecture advisory',
        },
      ],
    },
  ],
  /**
   * The software products still COMING SOON (only CRM and ERP, by Ahmad's public-copy rule 2026-11-11: nothing else is announced as coming). They are NOT live products
   * and no public navigation, footer or site map names them (Ahmad 2026-12-08, SITES-NO-CRM-ERP-1). This data only feeds their own
   * crm.ebda.app / erp.ebda.app pages (studio-pages).
   */
  comingProducts: [
    // CRM + ERP (Ahmad 2026-11-10, Ruling COMING-SOON-CRM-ERP-1): the names of the live crm.ebda.app / erp.ebda.app coming-soon pages
    {
      id: 'crm',
      nameAr: 'ابدأ CRM',
      nameEn: 'Ebda CRM',
      shortAr: 'عملاؤك ومتابعاتهم في مكان واحد',
      shortEn: 'Your customers and follow-ups in one place',
    },
    {
      id: 'erp',
      nameAr: 'ابدأ ERP',
      nameEn: 'Ebda ERP',
      shortAr: 'المخزون والمشتريات والحسابات والفروع',
      shortEn: 'Inventory, purchasing, accounts and branches',
    },
  ],
  tagline: 'Your store, live today.',
  taglineAr: 'متجرك أونلاين النهاردة.',
  colors: {
    night: '#0A0B0C',
    gold: '#B08D57',
    lift: '#CBA873',
  },
  fonts: {
    // DS-FONT-1: one family for every Ebda surface; sans and arabic are the same face.
    sans: 'IBM Plex Sans Arabic',
    mono: 'Geist Mono',
    arabic: 'IBM Plex Sans Arabic',
    stacks: {
      sans: '"IBM Plex Sans Arabic", ui-sans-serif, system-ui, sans-serif',
      mono: '"Geist Mono", ui-monospace, "SFMono-Regular", monospace',
      arabic: '"IBM Plex Sans Arabic", ui-sans-serif, system-ui, sans-serif',
    },
    googleFontsUrl:
      'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600&display=swap',
  },
  domains: {
    marketing: 'ebda.app',
    /**
     * The Ebda Store merchant app (sign-up, plan, payment, onboarding, dashboard).
     * `admin.ebda.app` is RETIRED (Ruling HOST-STORE-1): no surface, reserved slug, 404.
     * Future products follow the same pattern (`wa.`, `crm.`, one login at `accounts.`).
     */
    storeApp: 'store.ebda.app',
    api: 'api.ebda.app',
    orders: 'orders.ebda.app',
    /**
     * The LEGACY free-store suffix (`<slug>.ebda.app`), kept at '.ebda.app' (foundation parity). It is the canonical suffix only
     * while `EBDA_STORE_ZONE_ENABLED` is off; URL builders must call `canonicalStoreSuffix()` / `storeHost()`, never read this
     * for a link. Flag on: the canonical suffix becomes `BRAND.hosts.storeZone` and this one stays served (and 301s when
     * LEGACY_STORE_HOST_REDIRECT is set). Plan: business/ebda/plans/2026-11-30-domains-company-and-storefronts.md.
     */
    storeSuffix: LEGACY_STORE_SUFFIX,
    docs: 'docs.ebda.app',
    help: 'help.ebda.app',
    status: 'status.ebda.app',
    /** Reserved for the post-launch automated WhatsApp tier. */
    whatsapp: 'whatsapp.ebda.app',
    /** The Ebda Chat app (LAUNCH-SUITE-1; its Worker's custom domain). */
    whatsappApp: 'wa.ebda.app',
    /** The shared Ebda AI Studio sign-in (ID-1). */
    accounts: 'accounts.ebda.app',
  },
  /**
   * Host policy added by Ruling DOMAINS-1 (2026-11-30), kept OUT of `domains` because `domains` is parity-checked against the vendored
   * foundation `EBDA.domains` (tests/unit/foundation-brand-parity.test.ts, Ruling FDN-VENDOR-1).
   * Foundation-consumer follow-up: move these three into ebda-foundation `EBDA.domains`, re-vendor, then fold this object back into `domains`.
   */
  hosts: {
    /** The store zone host (`myebda.com`), the ONE definition. Trusted only while EBDA_STORE_ZONE_ENABLED=true. */
    storeZone: STORE_ZONE,
    /** Where the bare store zone (`myebda.com`) sends a visitor: it is not a store. The platform's Ebda Store page. ONE value. */
    storeZoneApexRedirect: 'https://ebda.app/',
    /** Every suffix tenant resolution may accept as a free store host: the legacy suffix and the store zone. Whether the zone is TRUSTED is `storeSuffixes()` (EBDA_STORE_ZONE_ENABLED). */
    acceptedStoreSuffixes: [LEGACY_STORE_SUFFIX, `.${STORE_ZONE}`],
    /** Cloudflare-for-SaaS fallback origin: the CNAME target of a merchant's custom domain. Stays in the ebda.app zone whatever `domains.storeSuffix` is. */
    customDomainTarget: 'cf.ebda.app',
    /**
     * Hostnames that are NOT ours and NOT trusted anywhere, but must never be claimable as a merchant custom domain either (a
     * third party who buys one could otherwise attach it to a store and look official). The `.store` zone was planned and never bought.
     */
    unclaimableCustomDomains: ['ebda.store'],
    /** The company home (Ebda AI Studio: who we are, services, links to the products). Its own zone; never serves a store. ONE definition. */
    company: 'ebdaaistudio.com',
    /** CHAT-HOST-1: the Ebda Chat host people open and every public link points at. `domains.whatsappApp` (wa) is the machine/legacy host. Parity-tested against FACTS.hosts.chat. */
    chat: 'chat.ebda.app',
  },
  /**
   * The ONE public contact address (footer, contact page). hello@, ahlan@, privacy@ and security@ all receive mail
   * (Cloudflare Email Routing, checked by Ahmad 2026-11-10, Ruling MKT-EMAIL-1; supersedes the hello@-only note of
   * EBDA-BILLFU-5). A new address needs its routing rule BEFORE any page shows it.
   */
  supportEmail: 'ahlan@ebda.app',
  noReplyEmail: 'no-reply@ebda.app',
  /**
   * Public WhatsApp line for pre-sales questions (the marketing site header, FAQ and close).
   * E.164 with the leading +; use `whatsappUrl()` / `whatsappDisplay()` to render it.
   */
  contact: {
    whatsapp: '+201514191411',
  },
  legalUrls: {
    terms: 'https://ebda.app/terms',
    privacy: 'https://ebda.app/privacy',
    refunds: 'https://ebda.app/refund/',
  },
} as const;

/** The Arabic `alternateName` of the company in structured data: today's name, then the earlier one (NAME-SEARCH-1223). */
export const COMPANY_ALTERNATE_NAMES_AR = [BRAND.company.shortNameAr, FORMER_COMPANY_NAME_AR];

export type Brand = typeof BRAND;

/** Brand name for a locale (`ar*` → Arabic wordmark, everything else Latin). */
export function brandName(locale?: string | null): string {
  return locale && locale.toLowerCase().startsWith('ar') ? BRAND.nameAr : BRAND.name;
}

/** The commercial register line for a locale (COMPANY-REGISTER-1222): the number and the office that issued it. */
export function registerLine(locale?: string | null): string {
  const c = BRAND.company;
  return locale && locale.toLowerCase().startsWith('ar')
    ? `سجل تجاري رقم ${c.registerNumber}، ${c.registerOfficeAr}`
    : `Commercial register no. ${c.registerNumber}, ${c.registerOfficeEn}`;
}

/**
 * The company's legal name as a surface prints it: Arabic text prints the Arabic legal name alone; English text prints the registered
 * English name followed by "trading as Ebda AI Studio" (COMPANY-REGISTER-1222). Never a tax number (none is issued).
 */
export function legalNameLine(locale?: string | null): string {
  return locale && locale.toLowerCase().startsWith('ar')
    ? BRAND.company.legalNameAr
    : `${BRAND.company.legalNameEn}, trading as ${BRAND.company.shortNameEn}`;
}

/** Tagline for a locale (`ar*` gets the Arabic line), so an Arabic page never carries the English meta description. */
export function brandTagline(locale?: string | null): string {
  return locale && locale.toLowerCase().startsWith('ar') ? BRAND.taglineAr : BRAND.tagline;
}

/** Product name for merchant/store surfaces, separate from the company identity. */
export function productName(locale?: string | null): string {
  return locale?.toLowerCase().startsWith('ar') ? BRAND.product.nameAr : BRAND.product.nameEn;
}

/** The office for a locale: address, map link and how we meet (BRAND.office). */
export function officeInfo(locale?: string | null) {
  const ar = !!locale && locale.toLowerCase().startsWith('ar');
  const o = BRAND.office;
  return {
    address: ar ? o.addressAr : o.addressEn,
    mapUrl: o.mapUrl,
    meeting: ar ? o.meetingAr : o.meetingEn,
  };
}

/** A service for a locale (name and one-line benefit). */
// pq-allow(unused-export): test seam, imported by tests/unit/studio-nav-footer.test.tsx
export function serviceInfo(locale?: string | null) {
  const ar = !!locale && locale.toLowerCase().startsWith('ar');
  return BRAND.services.map(s => ({
    id: s.id,
    name: ar ? s.ar : s.en,
    benefit: ar ? s.benefitAr : s.benefitEn,
    items: s.items.map(i => ({ id: i.id, name: ar ? i.ar : i.en })),
  }));
}

/** schema.org `knowsAbout` and `makesOffer` (Service, no price) for the Organization node, from BRAND.services. */
export function servicesJsonLd(locale?: string | null) {
  const list = serviceInfo(locale);
  return {
    knowsAbout: list.flatMap(s => [s.name, ...s.items.map(i => i.name)]),
    makesOffer: list.map(s => ({
      '@type': 'Offer',
      itemOffered: {
        '@type': 'Service',
        name: s.name,
        description: s.benefit,
        ...(s.items.length ? { serviceType: s.items.map(i => i.name) } : {}),
      },
    })),
  };
}

/** The Organization's schema.org PostalAddress (street line in English; locality, region and country are fixed codes). */
export function officePostalAddress() {
  const o = BRAND.office;
  return {
    '@type': 'PostalAddress',
    streetAddress: o.addressEn,
    addressLocality: o.locality,
    addressRegion: o.region,
    addressCountry: o.country,
  };
}

/** `https://<host>` for a bare hostname. */
export function brandUrl(host: string): string {
  return `https://${host}`;
}

/** Marketing site origin, e.g. `https://ebda.app`. */
export const BRAND_MARKETING_URL = brandUrl(BRAND.domains.marketing);
/** Ebda Store merchant app origin, e.g. `https://store.ebda.app`. */
export const BRAND_STORE_APP_URL = brandUrl(BRAND.domains.storeApp);
/** API origin, e.g. `https://api.ebda.app`. */
export const BRAND_API_URL = brandUrl(BRAND.domains.api);

/** `https://wa.me/<digits>` for the public WhatsApp line (digits only, no +), optional prefilled text. */
export function whatsappUrl(text?: string): string {
  const url = `https://wa.me/${BRAND.contact.whatsapp.replace(/\D/g, '')}`;
  return text ? `${url}?text=${encodeURIComponent(text)}` : url;
}

/**
 * Our WhatsApp with a ready question that names the site and page by its address, for a number or icon that stands on every page.
 * No link of ours to WhatsApp goes out without a text (tests/unit/whatsapp-links-carry-a-message.test.tsx).
 */
export function whatsappFromPage(lang: 'ar' | 'en', pageUrl: string): string {
  const page = pageUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return whatsappUrl(
    lang === 'ar' ? `أهلًا، عندي سؤال. (من صفحة ${page})` : `Hi, I have a question. (from ${page})`
  );
}

/** The ONE Organization node every site's JSON-LD points at: the company site. Parity-tested against FACTS.company.organizationId. */
export const ORGANIZATION_ID = `https://${BRAND.hosts.company}/#organization`;

/**
 * The studio's founder as structured data: identity only, under the Person @id his own site publishes, so the graphs join
 * (Ahmad, 2026-11-11). Never on the legal pages (operator without a personal name).
 */
export const FOUNDER = {
  '@type': 'Person',
  '@id': 'https://mypovonai.com/#person',
  name: 'Ahmad Sharaf',
  sameAs: ['https://mypovonai.com'],
} as const;

/** The founder in his own words, for the two about pages (Ahmad, 2026-12-08). Only facts on record. */
export const FOUNDER_TEXT = {
  ar: {
    name: 'أحمد شرف',
    role: `مؤسس ${BRAND.company.shortNameAr}`,
    text: `أسست الاستوديو وبديره من مصر، وببني ${BRAND.product.nameAr} و${BRAND.productWhatsapp.nameAr} بنفسي. لو عندك سؤال قبل ما تبدأ، ابعتلنا على واتساب.`,
    link: 'ابعت سؤالك على واتساب',
    alt: 'أحمد شرف مبتسم، لابس جاكيت كحلي وقميص أزرق فاتح',
  },
  en: {
    name: 'Ahmad Sharaf',
    role: `Founder of ${BRAND.company.shortNameEn}`,
    text: `I founded the studio and run it from Egypt, and I build ${BRAND.product.nameEn} and ${BRAND.productWhatsapp.nameEn} myself. If you have a question before you start, message us on WhatsApp.`,
    link: 'Ask your question on WhatsApp',
    alt: 'Ahmad Sharaf smiling, in a navy jacket and a light blue shirt',
  },
} as const;

/** The WhatsApp number for display, e.g. `+20 151 419 1411` (render left-to-right, selectable). */
export function whatsappDisplay(): string {
  return BRAND.contact.whatsapp.replace(/^\+20(\d{3})(\d{3})(\d{4})$/, '+20 $1 $2 $3');
}

/** Hosted PNG of the mark for transactional email (mail clients drop SVG). */
export const BRAND_EMAIL_LOGO_URL = `${BRAND_MARKETING_URL}/email-logo.png`;

/**
 * The approved Ebda mark (2026-10-22 logo pack: three gold faces forming a doorway) as an inline SVG
 * string, 78.3x149 viewBox (width = size x 0.526). Same geometry + gradients as brand/logo/svg/03d-symbol-gold.svg.
 * Gradient ids are fixed (`ebda-mark-*`): repeats of the mark on one page carry identical defs, which is valid.
 * Decorative by default; `size` is the rendered HEIGHT in px.
 */
const MARK_DEFS = `<defs><linearGradient id="ebda-mark-lint" gradientUnits="userSpaceOnUse" x1="47.04" y1="5.06" x2="58.87" y2="78.05"><stop offset="0.0" stop-color="#DAB27A"/><stop offset="0.056" stop-color="#DAB27A"/><stop offset="0.167" stop-color="#D2AA73"/><stop offset="0.278" stop-color="#CCA46E"/><stop offset="0.389" stop-color="#C8A06A"/><stop offset="0.5" stop-color="#C49C67"/><stop offset="0.611" stop-color="#BE9662"/><stop offset="0.722" stop-color="#B78E5C"/><stop offset="0.833" stop-color="#AE8656"/><stop offset="0.944" stop-color="#A57E52"/><stop offset="1.0" stop-color="#A57E52"/></linearGradient><linearGradient id="ebda-mark-col" gradientUnits="userSpaceOnUse" x1="54.53" y1="77.53" x2="89.44" y2="116.79"><stop offset="0.0" stop-color="#A27B4E"/><stop offset="0.056" stop-color="#A27B4E"/><stop offset="0.167" stop-color="#A17A4D"/><stop offset="0.278" stop-color="#9D774B"/><stop offset="0.389" stop-color="#987448"/><stop offset="0.5" stop-color="#946F44"/><stop offset="0.611" stop-color="#906C42"/><stop offset="0.722" stop-color="#8E6A40"/><stop offset="0.833" stop-color="#8B673F"/><stop offset="0.944" stop-color="#8A663E"/><stop offset="1.0" stop-color="#8A663E"/></linearGradient><linearGradient id="ebda-mark-left" gradientUnits="userSpaceOnUse" x1="-10.44" y1="99.88" x2="48.82" y2="87.05"><stop offset="0.0" stop-color="#B99160"/><stop offset="0.056" stop-color="#B99160"/><stop offset="0.167" stop-color="#B0895B"/><stop offset="0.278" stop-color="#A68156"/><stop offset="0.389" stop-color="#9F7B51"/><stop offset="0.5" stop-color="#9A774D"/><stop offset="0.611" stop-color="#957249"/><stop offset="0.722" stop-color="#906D45"/><stop offset="0.833" stop-color="#8C6A43"/><stop offset="0.944" stop-color="#8B6942"/><stop offset="1.0" stop-color="#8B6942"/></linearGradient></defs>`;
const MARK_PATHS =
  `<path d="M65.70 67.60 L78.30 73.90 L78.30 126.70 L65.70 120.50Z" fill="url(#ebda-mark-col)"/>` +
  `<path d="M0.00 35.80 L78.30 0.00 L78.30 74.90Z" fill="url(#ebda-mark-lint)"/>` +
  `<path d="M0.00 37.00 L42.60 58.30 L42.10 127.80 L0.20 149.00Z" fill="url(#ebda-mark-left)"/>`;

export function brandMarkSvg(opts: { size?: number; cls?: string } = {}): string {
  const h = opts.size ?? 28;
  const w = Math.round(h * 0.5255 * 100) / 100;
  const cls = opts.cls ? ` class="${opts.cls}"` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 78.3 149" width="${w}" height="${h}"${cls} aria-hidden="true" focusable="false">` +
    MARK_DEFS +
    MARK_PATHS +
    `</svg>`
  );
}

/**
 * The app-icon tile (night rounded square + the mark, as brand/logo/svg/05d-favicon-32.svg) as an inline SVG
 * string, for places that cannot link a file (the status page's data-URI favicon).
 */
export function brandAppIconSvg(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">` +
    `<rect width="1024" height="1024" rx="229.07" fill="${BRAND.colors.night}"/>` +
    `<g transform="translate(318.278 143.360) scale(4.94819)">${MARK_DEFS}${MARK_PATHS}</g></svg>`
  );
}

type EnvLike = Record<string, string | undefined>;

/**
 * The ONE reader of `EBDA_STORE_ZONE_ENABLED` (Ruling DOMAINS-1130-B). `true` exactly; anything else is off. Read per call
 * (Workers expose env at request time, never at module scope). `env` is the explicit Worker env (tests, route generation);
 * without it the ambient `process.env` is read with LITERAL property accesses so a Next build can inline them into the
 * admin browser bundle (`NEXT_PUBLIC_EBDA_STORE_ZONE_ENABLED`, set from the same repo variable by cf-admin-deploy).
 */
function storeZoneEnabled(env?: EnvLike): boolean {
  if (env) return env.EBDA_STORE_ZONE_ENABLED === 'true';
  if (typeof process === 'undefined') return false;
  return (
    process.env.EBDA_STORE_ZONE_ENABLED === 'true' ||
    process.env.NEXT_PUBLIC_EBDA_STORE_ZONE_ENABLED === 'true'
  );
}

/**
 * The suffix every GENERATED store link uses (emails, sitemaps, canonicals, QR, feeds, purge epochs): the store zone while
 * `EBDA_STORE_ZONE_ENABLED=true`, otherwise the legacy suffix. Flag off = nothing about the new zone is generated.
 */
export function canonicalStoreSuffix(env?: EnvLike): string {
  return storeZoneEnabled(env) ? `.${BRAND.hosts.storeZone}` : BRAND.domains.storeSuffix;
}

/**
 * Store suffixes this deployment TRUSTS (Rulings DOMAINS-1130-B, BASE-DOMAIN-HOLD-1): the canonical suffix first, then every
 * other accepted suffix that lives in a zone we already serve (`.ebda.app`, always), plus the store zone only while
 * `EBDA_STORE_ZONE_ENABLED=true`. With the flag off the store zone is not here, so the resolver, credentialed CORS, every
 * CSP source list, cache purges and the redirect all ignore it. EVERY call site that trusts a store suffix reads this; none
 * reads `acceptedStoreSuffixes` directly except the own-host guard below (deliberately wider, never narrower).
 */
export function storeSuffixes(env?: EnvLike): string[] {
  const enabled = storeZoneEnabled(env);
  const alwaysOn = BRAND.domains.storeSuffix;
  const trusted = BRAND.hosts.acceptedStoreSuffixes.filter(s => s === alwaysOn || enabled);
  const canonical = canonicalStoreSuffix(env);
  return [canonical, ...trusted.filter(s => s !== canonical)];
}

const normalizeHostForSuffix = (host: string) =>
  host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');

/** The TRUSTED store suffix `host` ends with (port stripped, case-insensitive), or null. */
export function matchStoreSuffix(host: string | null | undefined, env?: EnvLike): string | null {
  if (!host) return null;
  const h = normalizeHostForSuffix(host);
  return storeSuffixes(env).find(s => h.endsWith(s)) ?? null;
}

/**
 * True when `host` is the bare store zone or sits under an accepted suffix that is NOT trusted right now
 * (`<x>.myebda.com` while the zone flag is off). Such a host is never a store, never a custom domain: fail closed.
 */
export function isUntrustedStoreHost(host: string | null | undefined, env?: EnvLike): boolean {
  if (!host) return false;
  const h = normalizeHostForSuffix(host);
  const trusted = storeSuffixes(env);
  return BRAND.hosts.acceptedStoreSuffixes
    .filter(s => !trusted.includes(s))
    .some(s => h === s.slice(1) || h.endsWith(s));
}

/** True when `host` is a free store host under a trusted suffix that is NOT the canonical one (the legacy-redirect source). */
export function isLegacyStoreHost(host: string | null | undefined, env?: EnvLike): boolean {
  const m = matchStoreSuffix(host, env);
  return m !== null && m !== canonicalStoreSuffix(env);
}

/**
 * Every DNS zone Ebda owns, derived from the brand config (platform zone, every accepted store suffix's zone, the company
 * host). Independent of the zone flag: HSTS on a host we do not serve yet is harmless, and the list must not shrink when
 * the flag is unset. The ONE list for HSTS (`hosts/hsts.ts`).
 */
export function ownZones(): string[] {
  return [
    BRAND.domains.marketing,
    ...BRAND.hosts.acceptedStoreSuffixes.map(s => s.slice(1)),
    BRAND.hosts.company,
  ].filter((z, i, all) => all.indexOf(z) === i);
}

/**
 * True for hosts we own or reserve: the apex, the company home, any host under them, and every ACCEPTED store suffix
 * (trusted or not: this is an own-host guard, so it stays wide whatever the flag says). Used by the webhook SSRF guard and
 * to refuse brand hosts as merchant custom domains. Port stripped, case-insensitive, one trailing dot ignored.
 */
export function isBrandHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const h = normalizeHostForSuffix(host);
  return ownZones().some(zone => h === zone || h.endsWith(`.${zone}`));
}

/** True when `host` can never be a merchant custom domain: any brand host, or the explicitly unclaimable names (and their subdomains). */
export function isUnclaimableCustomDomain(host: string | null | undefined): boolean {
  if (!host) return false;
  if (isBrandHost(host)) return true;
  const h = normalizeHostForSuffix(host);
  return BRAND.hosts.unclaimableCustomDomains.some(z => h === z || h.endsWith(`.${z}`));
}

/** RFC 5322 `From:` value, e.g. `Ebda Store <no-reply@ebda.app>` (store mail) or `Ebda AI Studio <...>` (account mail). */
export function brandFrom(displayName: string = BRAND.product.nameEn): string {
  // BRAND-NAME-1: never the bare master name as a sender (an inbox shows "Ebda", not the product).
  if (displayName.trim().toLowerCase() === 'ebda') {
    throw new Error('brandFrom: the sender name must not be the bare brand, name the product');
  }
  return `${displayName} <${BRAND.noReplyEmail}>`;
}

/** Footer line for transactional email / storefront: "Powered by Ebda Store". */
export function poweredByBrand(locale?: string | null): string {
  return locale && locale.toLowerCase().startsWith('ar')
    ? `مدعوم من ${BRAND.product.nameAr}`
    : `Powered by ${BRAND.product.nameEn}`;
}

// ---- Ebda Chat packages (Ruling WA-PRICE-1 / WA-PRICE-1a, Ahmad 2026-10-26) ----
/**
 * The Ebda Chat packages, in ONE place: the marketing pricing section and its JSON-LD read it, and the WhatsApp app
 * seeds the same ids, prices, seats and credits. Money is EGP in minor units (piastres) for ONE period: `periodMonths`
 * is 1 (monthly) or 12 (a `-yearly` package, priced at 9 months for 12, the Store rule). A yearly package carries the
 * same features as its monthly one (AI credits are still granted monthly). `features` uses the entitlement keys the
 * app enforces (deny by default): a number is a limit (`members` = team seats, `ai_credits` = AI replies a month), a
 * boolean is a switch. `store-included` is the package a Store Business plan carries (price 0, no yearly twin). Meta's
 * message fees are NOT in these prices (own number: Meta bills the card; shared number: prepaid wallet, 0% margin at
 * the moment, WA-MARGIN-1).
 */
export const WHATSAPP_YEARLY_MONTHS_PAID = 9;
export type WhatsAppBasePackageId = 'store-included' | 'starter' | 'growth' | 'pro';
export type WhatsAppPackageId =
  | WhatsAppBasePackageId
  | 'starter-yearly'
  | 'growth-yearly'
  | 'pro-yearly';
export interface WhatsAppPackageFeatures {
  members: number;
  shared_inbox: boolean;
  order_confirmations: boolean;
  templates: boolean;
  campaigns: boolean;
  order_in_chat: boolean;
  api: boolean;
  priority_support: boolean;
  ai_credits: number;
}
export interface WhatsAppPackageDef {
  id: WhatsAppPackageId;
  /** 1 = monthly, 12 = yearly. */
  periodMonths: 1 | 12;
  /** EGP piastres for one period. */
  priceMinor: number;
  features: WhatsAppPackageFeatures;
}
const WA_BASE: Record<
  WhatsAppBasePackageId,
  { priceMinor: number; features: WhatsAppPackageFeatures }
> = {
  'store-included': {
    priceMinor: 0,
    features: {
      members: 2,
      shared_inbox: true,
      order_confirmations: true,
      templates: true,
      campaigns: false,
      order_in_chat: false,
      api: false,
      priority_support: false,
      ai_credits: 100,
    },
  },
  starter: {
    priceMinor: 69000,
    features: {
      members: 2,
      shared_inbox: true,
      order_confirmations: true,
      templates: true,
      campaigns: false,
      order_in_chat: false,
      api: false,
      priority_support: false,
      ai_credits: 300,
    },
  },
  growth: {
    priceMinor: 149000,
    features: {
      members: 5,
      shared_inbox: true,
      order_confirmations: true,
      templates: true,
      campaigns: true,
      order_in_chat: true,
      api: false,
      priority_support: false,
      ai_credits: 1500,
    },
  },
  pro: {
    priceMinor: 349000,
    features: {
      members: 15,
      shared_inbox: true,
      order_confirmations: true,
      templates: true,
      campaigns: true,
      order_in_chat: true,
      api: true,
      priority_support: true,
      ai_credits: 5000,
    },
  },
};
const WA_PAID = ['starter', 'growth', 'pro'] as const;
/** The seven packages: the four monthly ones, then the three yearly twins (9x the monthly price, 12 months). */
export const WHATSAPP_PACKAGES: readonly WhatsAppPackageDef[] = [
  ...(Object.keys(WA_BASE) as WhatsAppBasePackageId[]).map(id => ({
    id,
    periodMonths: 1 as const,
    ...WA_BASE[id],
  })),
  ...WA_PAID.map(id => ({
    id: `${id}-yearly` as const,
    periodMonths: 12 as const,
    priceMinor: WA_BASE[id].priceMinor * WHATSAPP_YEARLY_MONTHS_PAID,
    features: WA_BASE[id].features,
  })),
];
/**
 * A Chat package's display name, BY SIZE (Ahmad 2026-11-19): the size is what the package meters, its monthly AI replies. Starter / Growth / Pro are retired
 * as Chat package names because they collide with the Store's plan names. Mirrors ebda-whatsapp `src/core/billing/package-names.ts` (same strings, pinned by a
 * test on each side); ids and prices are unchanged internal codes. Arabic keeps Western digits (DIGITS-1), grouped only from 10,000. `store-included` is not a size.
 */
export function whatsappPackageName(
  id: Exclude<WhatsAppPackageId, 'store-included'>,
  locale: 'ar' | 'en'
): string {
  const p = whatsappPackage(id);
  const n = p.features.ai_credits;
  const yearly = p.periodMonths === 12;
  if (locale === 'en')
    return `Chat ${n.toLocaleString('en-US')} AI replies${yearly ? ' (yearly)' : ''}`;
  return `شات ${n >= 10_000 ? n.toLocaleString('en-US') : String(n)} رد ذكي${yearly ? ' سنوي' : ''}`;
}

/**
 * THE ONE SETTING for every "start with Ebda Chat" button (Ruling AUDITS-BUILD-ALL-1). false = Ebda Chat is not open to merchants yet
 * (CHAT-OPENS-SOON-1222), so the button opens the contact form on "tell me when it opens". Set it to true when they can: the buttons,
 * their labels and the closing line switch back to the Chat app together. Log-in links never depend on it.
 */
export const CHAT_SELF_START: boolean = false;

/** Where a "start with Ebda Chat" button leads, and what it says. `pkg` is the package of a price card. */
export function chatStart(
  lang: 'ar' | 'en',
  pkg?: Exclude<WhatsAppPackageId, 'store-included'>,
  selfStart: boolean = CHAT_SELF_START
): { href: string; label: string } {
  const ar = lang === 'ar';
  const name = pkg ? whatsappPackageName(pkg, lang) : '';
  if (selfStart) {
    const start = ar ? 'ابدأ دلوقتي' : 'Start now';
    const withPlan = ar ? `ابدأ بباقة ${name}` : `Start with ${name}`;
    return { href: `https://${BRAND.hosts.chat}`, label: pkg ? withPlan : start };
  }
  return {
    href: `${BRAND_MARKETING_URL}${ar ? '' : '/en'}/contact/?topic=want-chat`,
    label: ar ? 'عرّفني أول ما يفتح' : 'Tell me when it opens',
  };
}
/**
 * The line on top of every Ebda Chat guide while Ebda Chat is not open to merchants (same setting as `chatStart`).
 * null = the guide stands without the line. `_guide` (the page's title) was for the WhatsApp message; the callers still pass it.
 */
// pq-allow(unused-export): imported by .mjs builders (packages/site-kit/src/build/shell.mjs, apps/api/scripts/build-help-corpus.mjs)
export function chatGuideStart(
  lang: 'ar' | 'en',
  _guide: string,
  selfStart: boolean = CHAT_SELF_START
): { text: string; href: string; label: string } | null {
  if (selfStart) return null;
  return {
    text:
      lang === 'ar'
        ? 'ابدأ شات هيفتح قريب. سيب لنا بياناتك ونعرّفك أول ما يفتح.'
        : 'Ebda Chat opens soon. Leave us your details and we will tell you when it does.',
    ...chatStart(lang, undefined, false),
  };
}
/** The monthly packages, in card order. */
export const WHATSAPP_MONTHLY_PACKAGES = WHATSAPP_PACKAGES.filter(p => p.periodMonths === 1);
/** A package by id (throws on an unknown id: ids are a closed set). */
export function whatsappPackage(id: WhatsAppPackageId): WhatsAppPackageDef {
  const p = WHATSAPP_PACKAGES.find(x => x.id === id);
  if (!p) throw new Error(`unknown WhatsApp package ${id}`);
  return p;
}
/** The yearly twin of a monthly package; `store-included` has none (it stays 0 for the year). */
export function whatsappYearlyOf(id: WhatsAppBasePackageId): WhatsAppPackageDef {
  return id === 'store-included' ? whatsappPackage(id) : whatsappPackage(`${id}-yearly`);
}

// ---- ONE navigation and footer for every Ebda AI Studio surface (marketing, help, docs, status) ----
/**
 * The ONE navigation and footer data of the five Ebda AI Studio sites (ruling NAV-PRODUCT-OF-PAGE-1, NAV-CTA-1,
 * NAV-CHAT-SLUG-1; public sites audit 2026-11-03 section 4). Everything a header or footer shows (labels, hrefs, order,
 * groups, ar and en) is returned by the functions below, and two renderers draw it: the marketing site's React
 * `Header`/`Footer` and the string renderers here (`siteNavHtml`, `siteFooterHtml`) used by help, docs and status.
 * `tests/unit/studio-nav-footer.test.ts` compares the two so they cannot drift.
 *
 * The studio bar is on every page: wordmark (always the studio home), Products, Resources, About, Contact, Log in,
 * the studio CTA. A product bar (`productBar`) sits under it only on a product page. The footer is the same five
 * columns everywhere. Pure strings, no imports beyond this module (the status Worker may import nothing else, and the
 * docs and help builders load it as bare TypeScript through Node, which cannot resolve an extensionless sibling).
 */
export type NavLang = 'ar' | 'en';
/** The site a page belongs to: its Resources link gets `aria-current="page"`. `null` = none (a marketing page). */
export type NavSite = 'docs' | 'help' | 'status';
/** Which product a marketing page belongs to; `studio` shows no product bar. */
export type NavKind = 'studio' | 'store' | 'chat';

/** One link. `href` is absolute (support sites render it as is); `path` is the same-origin marketing path when the target is on ebda.app (the marketing site renders it through PageLink: a page routes client-side, a file such as security.txt is a plain anchor). */
export interface NavLink {
  id: string;
  label: string;
  href: string;
  path?: string;
}
type SiteNavProductId = 'store' | 'whatsapp';
export interface SiteNavProduct extends NavLink {
  id: SiteNavProductId;
  blurb: string;
}

/**
 * The Products menu icons (24x24, drawn once, stroked in the panel's gold on a night tile). `fill: true` paths are
 * solid. The marketing header renders the same paths in React, the support sites through `siteNavIconSvg`.
 */
const SITE_NAV_ICONS: Record<SiteNavProductId, readonly { d: string; fill?: boolean }[]> = {
  store: [
    {
      d: 'M4 9.5 5.5 4h13L20 9.5M4 9.5a2.67 2.67 0 0 0 5.33 0 2.67 2.67 0 0 0 5.34 0 2.67 2.67 0 0 0 5.33 0M5.5 12.6V20h13v-7.4M10 20v-4.6h4V20',
    },
  ],
  // Ebda Chat (Ruling MKT-HOME-APPROVED-1): two message cards, the customer's behind and the store's reply in front. A conversation, never
  // WhatsApp's circle bubble with a handset (Meta brand rules). Same grid, 1.7 stroke and round joins as the Store icon. It mirrors in Arabic.
  whatsapp: [
    {
      d: 'M17 10.5V6.8a2.3 2.3 0 0 0-2.3-2.3H6.8a2.3 2.3 0 0 0-2.3 2.3v6.4a2.3 2.3 0 0 0 2.3 2.3h1.1',
    },
    {
      d: 'M10.8 10.5h6.4a2.3 2.3 0 0 1 2.3 2.3v3.4a2.3 2.3 0 0 1-2.3 2.3h-4.4l-2.6 2.1v-2.1a2.3 2.3 0 0 1-2.3-2.3v-3.4a2.3 2.3 0 0 1 2.3-2.3Z',
    },
    { d: 'M11.9 14.5h4.8' },
  ],
};

const L = (lang: NavLang, ar: string, en: string) => (lang === 'ar' ? ar : en);
/** A marketing path for a locale: Arabic at the root, English under /en (`/` becomes `/en/`). */
const mpath = (lang: NavLang, p: string) => `${lang === 'ar' ? '' : '/en'}${p}`;
const mlink = (lang: NavLang, id: string, label: string, p: string): NavLink => ({
  id,
  label,
  path: mpath(lang, p),
  href: `${BRAND_MARKETING_URL}${mpath(lang, p)}`,
});
const studioName = (lang: NavLang) =>
  lang === 'ar' ? BRAND.company.shortNameAr : BRAND.company.shortNameEn;

/** The studio security mailbox (security.txt, the footer, the contact page). */
const BRAND_SECURITY_EMAIL = `security@${BRAND.domains.marketing}`;

/** The studio home of a language (the wordmark target everywhere). */
export function studioHomeLink(lang: NavLang): NavLink {
  return mlink(lang, 'studio', studioName(lang), '/');
}

/**
 * The Products menu: only live products (BRAND-ARCH-1), Ebda Store then Ebda Chat. Ebda Chat's page stays at
 * /whatsapp (NAV-CHAT-SLUG-1); /chat is a redirect alias. Product names never carry "WhatsApp".
 */
export function siteNavProducts(lang: NavLang): SiteNavProduct[] {
  return [
    {
      ...mlink(lang, 'store', lang === 'ar' ? BRAND.product.nameAr : BRAND.product.nameEn, '/'),
      id: 'store',
      blurb: L(lang, 'متجرك أونلاين من غير مبرمج', 'Your online store, no developer needed'),
    },
    {
      ...mlink(
        lang,
        'whatsapp',
        lang === 'ar' ? BRAND.productWhatsapp.nameAr : BRAND.productWhatsapp.nameEn,
        '/whatsapp/'
      ),
      id: 'whatsapp',
      blurb: L(
        lang,
        'صندوق واحد لرسايل عملائك على واتساب. هيفتح قريب',
        'One shared inbox for your WhatsApp messages. Opens soon'
      ),
    },
  ];
}

/** The Resources menu: Help centre, Docs, Service status, each in the page's language (docs: English at the root; help and status: Arabic at the root). */
export function siteNavResources(lang: NavLang): (NavLink & { id: NavSite })[] {
  const d = BRAND.domains;
  return [
    {
      id: 'help',
      href: `https://${d.help}/${lang === 'ar' ? '' : 'en/'}`,
      label: L(lang, 'مركز المساعدة', 'Help centre'),
    },
    {
      id: 'docs',
      href: `https://${d.docs}/${lang === 'ar' ? 'ar/' : ''}`,
      label: L(lang, 'الوثائق', 'Docs'),
    },
    {
      id: 'status',
      href: `https://${d.status}/${lang === 'ar' ? '' : 'en'}`,
      label: L(lang, 'حالة الخدمة', 'Service status'),
    },
  ];
}

/**
 * The bar's flat link row (Ruling MKT-1130-NAV-2, design brief v2.1 C2): Ebda Store, Ebda Chat, Pricing, Help. No mega-menu; the other
 * destinations (Resources, About, Contact) live in the Menu, the footer and the pages themselves.
 */
export function siteNavBar(lang: NavLang): NavLink[] {
  const [store, chat] = siteNavProducts(lang) as [SiteNavProduct, SiteNavProduct];
  const help = siteNavResources(lang)[0]!;
  return [
    store,
    chat,
    mlink(lang, 'pricing', L(lang, 'الأسعار', 'Pricing'), '/#pricing'),
    { ...help, label: L(lang, 'المساعدة', 'Help') },
  ];
}

/** The studio's own pages: About, Contact. */
export function siteNavStudio(lang: NavLang): NavLink[] {
  return [
    // the About page lives on the company site only (DOMAIN-SPLIT-CLEAN-1): an absolute link, no path on ebda.app
    {
      id: 'about',
      label: L(lang, 'عن الاستوديو', 'About the studio'),
      href: `https://${BRAND.hosts.company}${lang === 'ar' ? '' : '/en'}/about/`,
    },
    mlink(lang, 'contact', L(lang, 'تواصل معانا', 'Contact'), '/contact/'),
  ];
}

/** Every destination of the studio bar as one flat list (the 404 pages' site map): studio home, products, resources, About, Contact. */
export function siteNavMap(lang: NavLang): NavLink[] {
  return [
    studioHomeLink(lang),
    ...siteNavProducts(lang),
    ...siteNavResources(lang),
    ...siteNavStudio(lang),
  ];
}

/** Log in: one label, and one labelled entry per product until the shared accounts sign-in has its own page (audit P1-6). */
export function siteNavLogin(
  lang: NavLang,
  kind: NavKind = 'studio'
): { label: string; items: NavLink[] } {
  const items: NavLink[] = [
    {
      id: 'store',
      label: L(lang, 'دخول ابدأ ستور', 'Log in to Ebda Store'),
      href: `${BRAND_STORE_APP_URL}/login`,
    },
    {
      id: 'whatsapp',
      label: L(lang, 'دخول ابدأ شات', 'Log in to Ebda Chat'),
      href: brandUrl(BRAND.hosts.chat),
    },
  ];
  // a product page logs in to its own product only (MKT-WA-CHROME-1: a Chat page never sends a visitor to the Store app)
  return {
    label: L(lang, 'دخول', 'Log in'),
    items:
      kind === 'studio'
        ? items
        : items.filter(i => i.id === (kind === 'store' ? 'store' : 'whatsapp')),
  };
}

/** The studio CTA (Ruling MKT-1130-NAV-1, replaces NAV-CTA-1 "Choose a product"): ONE primary action, open a store. */
export function siteNavCta(lang: NavLang): NavLink {
  return {
    id: 'cta',
    label: L(lang, 'افتح متجرك', 'Open your store'),
    href: `${BRAND_STORE_APP_URL}/signup`,
  };
}

/** The labels of the groups, shared by both renderers. */
export const siteNavLabels = (lang: NavLang) => ({
  nav: L(lang, 'التنقل الرئيسي', 'Main navigation'),
  products: L(lang, 'المنتجات', 'Products'),
  resources: L(lang, 'المصادر', 'Resources'),
  studio: L(lang, 'الاستوديو', 'Studio'),
  menu: L(lang, 'القائمة', 'Menu'),
});

/**
 * The product bar under the studio bar, only on a product page: the product chip (links to the product's page), its own
 * sections and its own CTA. Store anchors are written `/#id` (the home is the Store page).
 */
export function productBar(
  kind: Exclude<NavKind, 'studio'>,
  lang: NavLang
): { chip: NavLink; links: NavLink[]; cta: NavLink } {
  if (kind === 'store') {
    return {
      chip: mlink(lang, 'store', lang === 'ar' ? BRAND.product.nameAr : BRAND.product.nameEn, '/'),
      links: [
        mlink(lang, 'story', L(lang, 'إزاي بيشتغل', 'How it works'), '/#journey'),
        mlink(lang, 'looks', L(lang, 'القوالب', 'Templates'), '/features/#looks'),
        mlink(lang, 'features', L(lang, 'المميزات', 'Features'), '/features/'),
        mlink(lang, 'pricing', L(lang, 'الأسعار', 'Pricing'), '/#pricing'),
        mlink(lang, 'faq', L(lang, 'أسئلة', 'FAQ'), '/#faq'),
      ],
      cta: {
        id: 'cta',
        label: L(lang, 'افتح متجرك', 'Open your store'),
        href: `${BRAND_STORE_APP_URL}/signup`,
      },
    };
  }
  return {
    chip: mlink(
      lang,
      'whatsapp',
      lang === 'ar' ? BRAND.productWhatsapp.nameAr : BRAND.productWhatsapp.nameEn,
      '/whatsapp/'
    ),
    links: [
      mlink(lang, 'features', L(lang, 'المميزات', 'Features'), '/whatsapp/#features'),
      mlink(lang, 'pricing', L(lang, 'الأسعار', 'Pricing'), '/whatsapp/#pricing'),
      mlink(lang, 'faq', L(lang, 'أسئلة', 'FAQ'), '/whatsapp/#faq'),
    ],
    cta: { id: 'cta', ...chatStart(lang) },
  };
}

export interface SiteFooterColumn {
  id: 'products' | 'resources' | 'studio' | 'legal';
  title: string;
  links: (NavLink & {
    action?: 'cookies';
    /** shown from 900px only: a phone gets the one "all legal pages" link instead (Ruling MKT-1130-NAV-2) */
    desktopOnly?: boolean;
    /** shown on a phone only */
    phoneOnly?: boolean;
  })[];
}
/**
 * The footer, identical on all five sites: the brand column (name, one-line mission, mailboxes, WhatsApp number) and
 * four link columns (Products with Ebda Store first, Resources, Studio, Legal). No competitor compare links in the footer (Ahmad
 * 2026-10-23, kept by Ruling DESIGN-LEAD-2 on 2026-11-30: it is on every page of five sites); the comparison and vertical pages are
 * linked from the end of /store (ExploreLinks). The legal entity's full name is not here: it lives on the legal pages only (AR-STUDIO-NAME-1).
 */
export function siteFooter(
  lang: NavLang,
  pageUrl: string = lang === 'ar' ? BRAND_MARKETING_URL : `${BRAND_MARKETING_URL}/en`
): {
  label: string;
  brand: {
    name: string;
    mission: string;
    contacts: { id: string; label: string; value: string; href: string }[];
    /** Official profiles, from the foundation's `EBDA.social` (never retyped here). */
    social: { id: string; label: string; href: string; ariaLabel: string }[];
  };
  columns: SiteFooterColumn[];
  copyright: (year: number) => string;
} {
  const products = siteNavProducts(lang);
  const [storeProduct, chatProduct] = products as [SiteNavProduct, SiteNavProduct];
  const resources = siteNavResources(lang);
  const about = siteNavStudio(lang);
  const m = (id: string, label: string, p: string) => mlink(lang, id, label, p);
  return {
    label: L(lang, 'روابط الموقع', 'Site links'),
    brand: {
      name: studioName(lang),
      mission: L(lang, 'بابك لبدء مشروعك.', 'Your doorway to starting your business.'),
      contacts: [
        {
          id: 'hello',
          label: L(lang, 'أسئلة واستفسارات', 'Questions and help'),
          value: BRAND.supportEmail,
          href: `mailto:${BRAND.supportEmail}`,
        },
        {
          id: 'security',
          label: L(lang, 'الإبلاغ عن ثغرة أمنية', 'Report a security issue'),
          value: BRAND_SECURITY_EMAIL,
          href: `mailto:${BRAND_SECURITY_EMAIL}`,
        },
        {
          id: 'whatsapp',
          label: L(lang, 'واتساب', 'WhatsApp'),
          value: whatsappDisplay(),
          href: whatsappFromPage(lang, pageUrl),
        },
      ],
      social: SOCIAL_PROFILES.map(a => ({
        id: a.id,
        label: a.label,
        href: a.url,
        ariaLabel: L(
          lang,
          `${BRAND.company.shortNameAr} على ${a.label}`,
          `Ebda AI Studio on ${a.label}`
        ),
      })),
    },
    columns: [
      {
        id: 'products',
        title: siteNavLabels(lang).products,
        links: [
          storeProduct,
          m('store-features', L(lang, 'مميزات ابدأ ستور', 'Ebda Store features'), '/features/'),
          m('store-pricing', L(lang, 'أسعار ابدأ ستور', 'Ebda Store pricing'), '/#pricing'),
          m(
            'store-templates',
            L(lang, 'قوالب ابدأ ستور', 'Ebda Store templates'),
            '/features/#looks'
          ),
          chatProduct,
          m('chat-pricing', L(lang, 'أسعار ابدأ شات', 'Ebda Chat pricing'), '/whatsapp/#pricing'),
        ],
      },
      {
        id: 'resources',
        title: siteNavLabels(lang).resources,
        links: [
          ...resources,
          m('support', L(lang, 'الدعم', 'Support'), '/support/'),
          m('credits', L(lang, 'حقوق الصور والموديلات', 'Credits'), '/credits/'),
        ],
      },
      {
        id: 'studio',
        title: siteNavLabels(lang).studio,
        links: [
          ...about,
          {
            id: 'company',
            label: studioName(lang),
            href: `https://${BRAND.hosts.company}${lang === 'ar' ? '' : '/en/'}`,
          },
        ],
      },
      {
        id: 'legal',
        title: L(lang, 'قانوني', 'Legal'),
        links: [
          ...[
            m('legal', L(lang, 'الإشعار القانوني', 'Legal notice'), '/legal/'),
            m('privacy', L(lang, 'الخصوصية', 'Privacy'), '/privacy/'),
            m('terms', L(lang, 'الشروط', 'Terms'), '/terms/'),
            m(
              'merchant',
              L(lang, 'اتفاقية التاجر لابدأ ستور', 'Ebda Store merchant agreement'),
              '/merchant-agreement/'
            ),
            m('acceptable-use', L(lang, 'الاستخدام المقبول', 'Acceptable use'), '/acceptable-use/'),
            m('refund', L(lang, 'استرداد ابدأ ستور', 'Ebda Store refunds'), '/refund/'),
            m('cookie-notice', L(lang, 'إشعار الكوكيز', 'Cookie notice'), '/cookies/'),
            m('data-deletion', L(lang, 'حذف البيانات', 'Data deletion'), '/legal/data-deletion/'),
            m('chat-terms', L(lang, 'شروط ابدأ شات', 'Ebda Chat terms'), '/legal/whatsapp-terms/'),
            m(
              'chat-privacy',
              L(lang, 'خصوصية ابدأ شات', 'Ebda Chat privacy'),
              '/legal/whatsapp-privacy/'
            ),
            m(
              'chat-dpa',
              L(lang, 'اتفاقية معالجة بيانات ابدأ شات', 'Ebda Chat DPA'),
              '/legal/whatsapp-dpa/'
            ),
          ].map(l => ({ ...l, desktopOnly: true as const })),
          {
            ...m('legal-all', L(lang, 'كل الصفحات القانونية', 'All legal pages'), '/legal/'),
            phoneOnly: true as const,
          },
          {
            ...m('cookies', L(lang, 'إعدادات الكوكيز', 'Cookie settings'), '/cookies/'),
            action: 'cookies',
          },
        ],
      },
    ],
    copyright: year =>
      L(
        lang,
        `© ${year} ${BRAND.company.shortNameAr}. كل الحقوق محفوظة.`,
        `© ${year} ${BRAND.company.shortNameEn}. All rights reserved.`
      ),
  };
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );

/** The studio lockup, the same as ebda.app: mark + the master brand name, linked to the studio home. `markHtml` is the caller's icon (an <img> or inline SVG). */
export function siteWordmarkHtml(lang: NavLang, markHtml: string): string {
  const home = studioHomeLink(lang);
  return `<a class="wordmark" href="${esc(home.href)}">${markHtml}<span>${esc(home.label)}</span></a>`;
}

/**
 * The second bar of help, docs and status, the twin of ebda.app's product bar: the site you are on (linked to its home), then the
 * other two. It sits under the sticky header and scrolls away, so an article keeps the height.
 */
export function siteBarHtml(lang: NavLang, active: NavSite): string {
  const all = siteNavResources(lang);
  const here = all.find(l => l.id === active)!;
  return (
    `<nav class="site-bar band-dark" aria-label="${esc(siteNavLabels(lang).resources)}"><div class="wrap site-bar-row">` +
    `<a class="site-chip" href="${esc(here.href)}">${esc(here.label)}</a><ul>` +
    all
      .filter(l => l.id !== active)
      .map(l => `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`)
      .join('') +
    `</ul></div></nav>`
  );
}

/** The magnifier of the header search field (decorative; the field has its own label). */
export const SITE_SEARCH_ICON =
  '<svg class="search-ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';

/** The icon as an inline <svg> string (decorative). */
export function siteNavIconSvg(id: SiteNavProductId, lang?: NavLang): string {
  const paths = SITE_NAV_ICONS[id]
    .map(p =>
      p.fill
        ? `<path d="${p.d}" fill="currentColor"/>`
        : `<path d="${p.d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
    )
    .join('');
  const mirror = lang === 'ar' && id === 'whatsapp' ? ' style="transform:scaleX(-1)"' : '';
  return `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"${mirror}>${paths}</svg>`;
}

/**
 * The studio bar's navigation for the support sites: the flat link row, the Log in disclosure and the one CTA (open your store),
 * and the mobile menu grouped Products / Resources / Studio / Log in (below 1200px the row collapses into the menu button, as on ebda.app).
 */
export function siteNavHtml(lang: NavLang, active: NavSite | null): string {
  const t = siteNavLabels(lang);
  const products = siteNavProducts(lang);
  const resources = siteNavResources(lang);
  const studio = siteNavStudio(lang);
  const bar = siteNavBar(lang);
  const login = siteNavLogin(lang);
  const cta = siteNavCta(lang);
  const a = (i: NavLink, cls = '') =>
    `<a href="${esc(i.href)}"${cls ? ` class="${cls}"` : ''}${i.id === active ? ' aria-current="page"' : ''}>${esc(i.label)}</a>`;
  const li = (i: NavLink) => `<li>${a(i)}</li>`;
  const menu = (title: string, items: string) =>
    `<li class="nav-products"><details><summary>${esc(title)}</summary><ul>${items}</ul></details></li>`;
  const group = (title: string, links: NavLink[]) =>
    `<li class="menu-group"><p>${esc(title)}</p><ul>${links.map(li).join('')}</ul></li>`;
  return (
    `<nav class="top-nav" aria-label="${esc(t.nav)}">` +
    `<ul class="nav-links">` +
    bar.map(li).join('') +
    `<li class="nav-end"></li>` +
    menu(login.label, login.items.map(li).join('')) +
    `<li>${a(cta, 'nav-cta')}</li>` +
    `</ul>` +
    `<details class="nav-menu"><summary><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path class="nm-bars" d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path class="nm-x" d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg><span>${esc(t.menu)}</span></summary>` +
    `<ul>${group(t.products, products)}${group(t.resources, resources)}${group(t.studio, studio)}${group(login.label, login.items)}<li class="menu-cta">${a(cta, 'nav-cta')}</li></ul></details>` +
    `</nav>`
  );
}

const socialHtml = (f: ReturnType<typeof siteFooter>) =>
  `<ul class="sf-social">${f.brand.social
    .map(
      a =>
        `<li><a href="${esc(a.href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(a.ariaLabel)}">${socialIconSvg(a.id)}<span>${esc(a.label)}</span></a></li>`
    )
    .join('')}</ul>`;

const colHtml = (c: SiteFooterColumn) =>
  `<nav class="sf-col sf-col-${c.id}" aria-labelledby="sf-${c.id}"><h2 id="sf-${c.id}">${esc(c.title)}</h2><ul>${c.links
    .map(
      l =>
        `<li${l.desktopOnly ? ' class="sf-d"' : l.phoneOnly ? ' class="sf-m"' : ''}><a href="${esc(l.href)}">${esc(l.label)}</a></li>`
    )
    .join('')}</ul></nav>`;

/** The footer for the support sites: the same data as the marketing React `Footer`. `markHtml` is the caller's icon. */
export function siteFooterHtml(
  lang: NavLang,
  markHtml: string,
  year: number,
  pageUrl?: string
): string {
  const f = siteFooter(lang, pageUrl);
  const contacts = f.brand.contacts
    .map(
      c =>
        `<div><dt>${esc(c.label)}</dt><dd><a href="${esc(c.href)}"${c.id === 'whatsapp' ? ' dir="ltr"' : ''}>${esc(c.value)}</a></dd></div>`
    )
    .join('');
  return (
    `<footer class="site-footer band-dark sf"><div class="wrap">` +
    `<div class="sf-grid"><div class="sf-brand"><p class="sf-name">${markHtml}<span>${esc(f.brand.name)}</span></p><p class="sf-mission">${esc(f.brand.mission)}</p><dl class="sf-contact">${contacts}</dl>${socialHtml(f)}</div>` +
    f.columns.map(colHtml).join('') +
    `</div><div class="sf-bottom"><p class="muted small">${esc(f.copyright(year))}</p></div></div></footer>`
  );
}

/**
 * The header's two disclosures, as CSS: the Log in panel (desktop), and the Menu under 1200px (Ruling SITES-MENU-1), one sheet as wide as
 * the screen that hangs from the 64px header row: it fills a phone, and on a tablet its groups stand side by side over a dimmed page that
 * does not scroll. Logical properties throughout (it mirrors in Arabic). It reads only tokens every Ebda site defines. The marketing site's globals.css carries
 * the same block between `nav-products:start` and `nav-products:end` (tests/unit/site-nav-shared.test.ts keeps them equal).
 */
export const SITE_NAV_PANEL_CSS = `
.nav-products{position:relative}
.nav-products>details>ul{position:absolute;inset-inline-start:-18px;top:100%;z-index:60;margin:8px 0 0;padding:8px;list-style:none;width:min(340px,calc(100vw - 32px));background:var(--panel);border:1px solid var(--line);border-radius:14px}
.nav-products li a{display:flex;align-items:center;gap:12px;padding:10px;min-height:44px;border-radius:10px;color:var(--fg);text-decoration:none}
.nav-products li a:hover,.nav-products li a:focus-visible{background:color-mix(in srgb,var(--fg) 7%,transparent);color:var(--fg)}
.np-ico{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:${BRAND.colors.night};color:${BRAND.colors.gold}}
.np-txt{display:grid;gap:2px;min-width:0}
.np-txt b{font-weight:600;line-height:1.35}
.np-txt span{color:var(--muted);font-size:.875rem;line-height:1.5}
.menu-group>p{margin:0;padding:6px var(--np-inset,10px);color:var(--muted);font-size:.8125rem;font-weight:600}
.nav-menu{position:static}
.nav-menu>summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;min-height:44px;margin-inline-end:-12px;padding:0 12px;color:var(--fg);white-space:nowrap}
.nav-menu .nm-x,.nav-menu[open] .nm-bars{display:none}
.nav-menu[open] .nm-x{display:inline}
.nav-menu>ul{position:absolute;inset-inline:0;top:100%;z-index:60;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;box-sizing:border-box;height:calc(100dvh - 64px - var(--ebda-consent-h,0px));margin:0;padding:0 16px 16px;overflow-y:auto;overscroll-behavior:contain;list-style:none;background:var(--canvas);border-top:1px solid var(--line)}
.nav-menu:not([open])>ul{display:none}
.nav-menu>ul>li{grid-column:1/-1;margin:0;padding:12px 0;border-bottom:1px solid var(--line)}
.nav-menu>ul>li:last-child{border-bottom:0}
.nav-menu>ul>.menu-group+.menu-group{grid-column:auto}
.nav-menu>ul>.menu-group+.menu-group+.menu-group+.menu-group{grid-column:1/-1}
.nav-menu .menu-group>p{padding:4px 0}
.nav-menu .menu-group>ul{list-style:none;margin:0;padding:0}
.nav-menu .menu-group a{display:flex;align-items:center;min-height:44px;padding:0;color:var(--fg);text-decoration:none}
.nav-menu .menu-group a:hover,.nav-menu .menu-group a[aria-current]{color:var(--accent-text)}
.nav-menu .menu-group:not(.menu-group~.menu-group) a{min-height:48px;font-size:1.25rem;font-weight:600}
.nav-menu>ul :focus-visible{outline-offset:-3px}
@media (min-width:640px){
.nav-menu>ul{display:flex;flex-wrap:wrap;column-gap:32px;height:auto;max-height:calc(100dvh - 64px - var(--ebda-consent-h,0px));padding-block:12px;border-bottom:1px solid var(--line)}
.nav-menu>ul>li{flex:1 0 100%}
.nav-menu>ul>.menu-group{flex:1 0 auto;border-bottom:0}
}
@media (max-width:1199px){
html:has(.nav-menu[open]){overflow:hidden;scrollbar-gutter:stable}
.site-header:has(.nav-menu[open])::after{content:'';position:absolute;inset-inline:0;top:64px;z-index:55;height:100vh;background:rgb(10 11 12/.64)}
}
@media (prefers-reduced-motion:no-preference){
.nav-menu[open]>ul{animation:nav-menu-in .2s cubic-bezier(.2,0,0,1)}
@keyframes nav-menu-in{from{opacity:0;transform:translateY(-8px)}}
}
`.replace(/\n/g, '');

/**
 * The keyboard and close behaviour of the header's two <details> menus (the Products panel and the mobile menu), as one
 * framework-free script, shared by marketing, docs, help and status. Every site serves it as a same-origin static file
 * (`/assets/site-nav.js`, marketing `/site-nav.js`); there is no inline code, so a strict CSP (`script-src 'self'`)
 * stays valid. The markup works without it (plain <details>); the script only adds:
 *   - Esc closes the open menu and returns focus to its trigger;
 *   - a pointer or focus outside an open menu closes it;
 *   - opening one menu closes the other;
 *   - a plain link click inside closes it (a ctrl/cmd/shift/middle click leaves the page where it is, so it stays);
 *   - aria-expanded on the trigger, kept in step with the open state.
 * The source is plain ES5 so no build step touches it. tests/unit/site-nav-behaviour.test.ts runs it in jsdom against
 * every site's real header and checks each site serves exactly this text.
 */
export const SITE_NAV_JS = `(function () {
  var header = document.querySelector('.site-header');
  if (!header) return;
  function menus() {
    return Array.prototype.slice.call(header.querySelectorAll('details'));
  }
  function trigger(d) {
    for (var i = 0; i < d.children.length; i++)
      if (d.children[i].tagName === 'SUMMARY') return d.children[i];
    return null;
  }
  function sync(d) {
    var t = trigger(d);
    if (t) t.setAttribute('aria-expanded', String(d.open));
  }
  function closeAll(except) {
    menus().forEach(function (d) {
      if (d !== except && d.open) d.open = false;
    });
  }
  function outside(e) {
    menus().forEach(function (d) {
      if (d.open && !d.contains(e.target)) d.open = false;
    });
  }
  menus().forEach(sync);
  header.addEventListener(
    'toggle',
    function (e) {
      var d = e.target;
      if (!d || d.tagName !== 'DETAILS') return;
      sync(d);
      if (d.open) closeAll(d);
    },
    true
  );
  header.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var a = e.target.closest ? e.target.closest('a') : null;
    var d = a && a.closest('details');
    if (d && header.contains(d)) d.open = false;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = menus().filter(function (d) {
      return d.open;
    })[0];
    if (!open) return;
    open.open = false;
    var t = trigger(open);
    if (t) t.focus();
  });
  document.addEventListener('pointerdown', outside);
  document.addEventListener('focusin', outside);
})();
`;

/**
 * Stylesheet of the whole support-site header: wordmark, nav, search field with its suggestions, language link and the site bar.
 * The header is ebda.app's (night, one 64px row, gold pill CTA); `.band-dark` on it re-points the neutrals, so every control reads
 * the night values. From 1200px the nav dissolves into the row, so the order is ebda.app's: links, search, language, log in, CTA.
 * On a phone the search field is a 44px magnifier that opens across the row when focused (no script needed).
 */
export const SITE_NAV_CSS =
  `
.site-header{position:sticky;top:0;z-index:50;background:var(--canvas);border-bottom:1px solid var(--line)}
.site-header .wrap,.site-bar .wrap{max-width:1280px}
.header-row{position:relative;display:flex;align-items:center;gap:12px;min-height:64px;padding-block:8px}
.wordmark{display:inline-flex;align-items:center;gap:8px;min-height:44px;flex:none;text-decoration:none;color:var(--fg);font-weight:600;font-size:1.1rem;white-space:nowrap}
.wordmark:hover{color:var(--fg)}
.top-nav{min-width:0}
.top-nav ul{list-style:none;margin:0;padding:0}
.top-nav a{color:var(--fg);text-decoration:none;padding:6px 2px;min-height:44px;display:inline-flex;align-items:center;white-space:nowrap}
.top-nav a:hover,.top-nav a[aria-current=page]{color:var(--accent-text,var(--lift))}
.top-nav a.nav-cta{background:var(--gold);color:var(--night);border-radius:999px;padding:8px 20px;font-weight:600;justify-content:center}
.top-nav a.nav-cta:hover{background:var(--lift);color:var(--night)}
.top-nav summary{cursor:pointer;list-style:none;color:var(--fg);padding:6px 2px;display:inline-flex;align-items:center;gap:6px;min-height:44px;min-width:44px;white-space:nowrap}
.top-nav summary::-webkit-details-marker{display:none}
.nav-products>details>summary::after{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin-block-start:-3px}
.nav-end~.nav-products>details>ul{inset-inline-start:auto;inset-inline-end:-18px}
.lang-switch{display:inline-flex;align-items:center;justify-content:center;flex:none;min-height:44px;min-width:44px;padding:6px 4px;color:var(--fg);text-decoration:none}
.lang-switch:hover{color:var(--accent-text)}
.site-header .search{position:relative;display:flex;align-items:center;gap:6px}
.site-header .search-ico{position:absolute;inset-inline-start:12px;top:12px;pointer-events:none;color:var(--fg)}
.site-header .search input{box-sizing:border-box;width:220px;min-width:0;height:44px;padding:8px 12px;padding-inline-start:40px;background:var(--panel);color:var(--fg);border:1px solid var(--line-strong);border-radius:12px;font:inherit}
.search input::placeholder{color:var(--muted);opacity:1}
.site-header .search button{display:none;min-height:44px;padding:8px 16px;background:var(--gold);color:var(--night);border:0;border-radius:999px;font:inherit;font-weight:600;cursor:pointer}
.ta-list,.ta-note{position:absolute;inset-inline-end:0;top:calc(100% + 6px);z-index:30;inline-size:min(420px,calc(100vw - 32px));margin:0;padding:6px;list-style:none;background:var(--panel);border:1px solid var(--line-strong);border-radius:12px;text-align:start}
.ta-note{padding:12px 14px;color:var(--muted)}
.ta-list[hidden],.ta-note[hidden]{display:none}
.ta-list a{display:flex;flex-direction:column;gap:2px;min-block-size:44px;justify-content:center;padding:8px 12px;border-radius:8px;color:var(--fg);text-decoration:none}
.ta-list a[aria-selected=true],.ta-list a:hover{background:var(--raise);outline:1px solid var(--gold)}
.ta-list mark{background:transparent;color:var(--accent-text);font-weight:600}
.ta-sec{color:var(--muted);font-size:.8125rem}
.ta-list .ta-all{color:var(--muted);font-size:.9rem}
@media (max-width:639px){.nav-menu .menu-cta a{display:flex}}
.site-bar{border-bottom:1px solid var(--line)}
.site-bar-row{display:flex;align-items:center;min-height:48px}
.site-bar a{display:inline-flex;align-items:center;min-height:44px;color:var(--fg);text-decoration:none;white-space:nowrap}
.site-bar a:hover{color:var(--accent-text)}
.site-bar .site-chip{font-weight:600;padding-inline-end:18px;border-inline-end:1px solid var(--line)}
.site-bar ul{display:flex;gap:20px;list-style:none;margin:0;padding:0;padding-inline-start:18px}
@media (min-width:1200px){.nav-menu{display:none}.header-row{reading-flow:flex-visual}.top-nav,.top-nav .nav-links{display:contents}.nav-links>li{order:1;margin-inline-start:6px}.nav-links>.nav-end{order:2;flex:1 1 0;margin:0}.header-row>.search{order:3}.header-row>.lang-switch{order:4}.nav-links>.nav-end~li{order:5}.nav-links>.nav-end~.nav-products~li{order:6}.site-header .search:focus-within button{display:block;position:absolute;inset-inline-end:4px;top:4px;min-height:36px;padding:4px 12px}.site-header .search:focus-within input{padding-inline-end:76px}}
@media (max-width:1199px){.header-row{reading-flow:flex-visual}.top-nav .nav-links{display:none}.top-nav{order:3}.header-row>.search{margin-inline-start:auto}.header-row>.wordmark+.top-nav{margin-inline-start:0}.header-row:not(:has(>.search))>.wordmark{margin-inline-end:auto}.site-header .search:focus-within button{display:block}}
@media (max-width:640px){.header-row{gap:4px}.wordmark{font-size:.9375rem}.nav-menu summary{justify-content:center}.nav-menu summary span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.site-header .search:not(:focus-within) input{width:44px;padding:0;border-color:transparent;background:transparent;color:transparent;cursor:pointer}.site-header .search:not(:focus-within) input::placeholder{color:transparent}.site-header .search:focus-within{position:absolute;inset-inline:16px;top:0;bottom:0;z-index:5;background:var(--canvas)}.site-header .search:focus-within .search-ico{top:22px}.site-header .search:focus-within input{flex:1 1 0;width:0}.ta-list,.ta-note{inset-inline:0;inline-size:auto}.site-bar ul{gap:16px;padding-inline-start:14px}.site-bar .site-chip{padding-inline-end:14px}}
@media (max-width:389px){.header-row>.top-nav,.header-row>.search{flex:none}.header-row>.wordmark{flex:0 1 auto;min-width:0;white-space:normal;line-height:1.25}.header-row>.wordmark svg{flex:none}}
@media (max-width:359px){.wordmark span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}}
`.replace(/\n/g, '') + SITE_NAV_PANEL_CSS;

/**
 * The footer's stylesheet, shared by marketing (inlined by its `Footer`) and docs, help and status (appended to their
 * site stylesheets). A deliberately dark band whatever the page's ground: it defines its own tokens. Brand + four link columns from
 * 900px, two columns on a phone (the legal column spans both, in two sub-columns); logical properties, so it mirrors in Arabic.
 */
export const SITE_FOOTER_CSS = `
.band-dark{--canvas:${BRAND.colors.night};--panel:#121415;--raise:#181b1c;--line:#2f3435;--line-strong:#6f7775;--fg:#f3f5f4;--muted:#a9b1af;--accent-text:${BRAND.colors.lift};background:${BRAND.colors.night};color:#f3f5f4}
.sf{margin-top:56px;padding-block:44px 24px;border-top:1px solid #2f3435}
.sf a{color:#f3f5f4;text-decoration:none}
.sf a:hover{color:${BRAND.colors.lift};text-decoration:underline;text-underline-offset:3px}
.sf-grid{display:grid;gap:8px 24px;grid-template-columns:repeat(2,minmax(0,1fr))}
.sf-brand{grid-column:1/-1;margin-bottom:16px}
.sf-col-legal{grid-column:1/-1}
.sf-d{display:none}
.sf-m{display:list-item}
@media (min-width:900px){.sf-grid{grid-template-columns:minmax(220px,1.4fr) repeat(4,minmax(0,1fr));gap:32px 24px}.sf-col-legal{grid-column:auto}.sf-d{display:list-item}.sf-m{display:none}.sf-brand{grid-column:auto;margin-bottom:0}}
.sf-name{display:flex;align-items:center;gap:10px;font-weight:600;margin:0 0 6px}
.sf-mission{color:#a9b1af;margin:0 0 16px}
.sf-contact{margin:0;display:grid;gap:10px}
.sf-contact dt{color:#a9b1af;font-size:.8125rem}
.sf-contact dd{margin:0}
.sf-contact a{display:inline-flex;align-items:center;min-height:44px}
.sf-social{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-wrap:nowrap;gap:4px}
.sf-social a{display:grid;place-items:center;width:44px;height:44px;color:#f3f5f4;border-radius:10px}
.sf-social a:hover{color:${BRAND.colors.lift};text-decoration:none;background:#181b1c}
.sf-social span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.sf-col h2{font-size:.8125rem;font-weight:600;color:${BRAND.colors.lift};margin:0 0 6px}
.sf-col ul{list-style:none;margin:0;padding:0;display:grid}
.sf-col a,.sf-col button{display:inline-flex;align-items:center;padding:6px 0;min-height:44px;min-width:44px;color:#f3f5f4;background:none;border:0;font:inherit;text-align:start;cursor:pointer}
.sf-col button:hover{color:${BRAND.colors.lift};text-decoration:underline;text-underline-offset:3px}
.sf-bottom{border-top:1px solid #2f3435;margin-top:32px;padding-top:16px}
.sf-bottom p{margin:0;color:#a9b1af}
`.replace(/\n/g, '');
