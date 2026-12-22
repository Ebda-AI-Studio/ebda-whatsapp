/**
 * Ebda AI Studio public facts (Ruling CONTENT-ONE-SOURCE-1, Ahmad 2026-12-01): the ONE place every public surface (marketing, help, docs, status,
 * the company site, storefront footers, the Chat site, llms.txt, JSON-LD) reads its non-money facts from: hosts, contact, support promise, trial,
 * products and their one-line blurbs, services, company identity, glossary. Pure data: no imports, safe in Workers, browsers and Node.
 *
 * Money is NOT here. Plan prices and limits stay in each product's plan catalogue (the Store's `LOCKED_PUBLIC_PLANS`); a product composes them with
 * these facts and hands the flat map to `renderFacts` for text that cannot import TypeScript (MDX, markdown, llms.txt).
 */
export const FACTS = {
  /** Every host, one definition. `probe`: the status page must watch it. `role`: who opens it. */
  hosts: {
    marketing: { host: 'ebda.app', role: 'people', probe: true },
    storeApp: { host: 'store.ebda.app', role: 'people', probe: true },
    accounts: { host: 'accounts.ebda.app', role: 'people', probe: true },
    orders: { host: 'orders.ebda.app', role: 'people', probe: true },
    help: { host: 'help.ebda.app', role: 'people', probe: true },
    docs: { host: 'docs.ebda.app', role: 'people', probe: true },
    status: { host: 'status.ebda.app', role: 'people', probe: false },
    /** CHAT-HOST-1: the Ebda Chat host people open. */
    chat: { host: 'chat.ebda.app', role: 'people', probe: true },
    /** Ebda Chat machine endpoints and the legacy host (its page paths 301 to `chat`). Never a link a person is asked to open. */
    chatApi: { host: 'wa.ebda.app', role: 'api', probe: true },
    api: { host: 'api.ebda.app', role: 'api', probe: true },
    /** The company site (DOMAINS-1130). Never serves a store. */
    company: { host: 'ebdaaistudio.com', role: 'people', probe: true },
    /** Cloudflare-for-SaaS fallback origin: the CNAME target of a merchant's custom domain. */
    customDomainTarget: { host: 'cf.ebda.app', role: 'api', probe: false },
  },
  /** The free store address. `legacySuffix` serves today; `zone` becomes canonical when the store zone flag turns on (the product reads the flag, never this). */
  store: {
    legacySuffix: '.ebda.app',
    zone: 'myebda.com',
    /** The ONE spelling used in prose, in both languages (a placeholder, never a real store). */
    exampleLabel: 'yourstore',
  },
  contact: {
    support: 'ahlan@ebda.app',
    privacy: 'privacy@ebda.app',
    security: 'security@ebda.app',
    /** E.164 with the leading +. */
    whatsapp: '+201514191411',
  },
  /**
   * The support promise (Ahmad via controller #21, 2026-12-01): ONE wording everywhere. A person on the team answers within one working
   * day; the AI assistant can be asked at any time. The Chat wallet refund review is a different, named SLA.
   */
  support: {
    humanReplyBusinessDays: 1,
    assistantAnytime: true,
    walletReview: { businessHours: 4, days: 'Sunday to Thursday', from: '09:00', to: '17:00', zone: 'Cairo' },
  },
  trial: { days: 14, planCode: 'growth' },
  /** A yearly plan is priced at this many months. */
  yearlyMonthsPaid: 9,
  company: {
    legalNameAr: 'ابدأ ستوديو لتكنولوجيا المعلومات',
    /** COMPANY-REGISTER-1222: the English form printed on the commercial register. A legal name only: brand copy says "Ebda AI Studio". */
    legalNameEn: 'Ebda Studio',
    /** The legal form exactly as the founding contract spells it (LEGAL-MATCH-CONTRACT-1): a one-person limited liability company. */
    legalFormAr: 'شركة شخص واحد محدودة المسئولية',
    legalFormEn: 'One-Person Limited Liability Company',
    /** The name where a legal identity is stated (terms, notices, invoices, structured data): name + form. Brand copy keeps the short names below. */
    legalFullNameAr: 'ابدأ ستوديو لتكنولوجيا المعلومات شركة شخص واحد محدودة المسئولية',
    legalFullNameEn: 'Ebda Studio, One-Person Limited Liability Company',
    /** From the company's register extract. The tax card is NOT issued yet: no tax number is stated anywhere. */
    registerNumber: '322004',
    registerOfficeAr: 'مكتب سجل تجاري استثمار القاهرة',
    registerOfficeEn: 'Cairo Investment commercial register office',
    registeredOn: '2026-12-22',
    /** Head office as the register prints it, in Western digits (DIGITS-1). */
    headOfficeAr: 'القاهرة، مصر الجديدة، الوحدة (U)، الكائنة في 2 شارع الماظة الرئيسي بالتقاطع مع شارع الثورة الرئيسي، الدور الثامن',
    headOfficeEn: 'Unit (U), 2 Almaza Main Street, at the intersection with El Thawra Main Street, 8th floor, Heliopolis, Cairo, Egypt',
    seatCityAr: 'القاهرة',
    seatCityEn: 'Cairo',
    shortNameAr: 'ابدأ ستوديو للذكاء الاصطناعي',
    shortNameEn: 'Ebda AI Studio',
    /** Founding YEAR only, never a full date (COMPANY-INFO-1222): every surface prints it as is. */
    foundedOn: '2026',
    /** The ONE Organization node every site's JSON-LD points at (decision D4): the company site. */
    organizationId: 'https://ebdaaistudio.com/#organization',
    url: 'https://ebdaaistudio.com',
  },
  /**
   * Products. `live` ones are sold today; `soon` ones are named only where `announce` is true (a product not announced stays out of every public
   * surface and every llms file). ONE blurb per product per locale.
   */
  products: [
    {
      id: 'store',
      status: 'live',
      nameEn: 'Ebda Store',
      nameAr: 'ابدأ ستور',
      blurbEn: 'Your online store in Arabic and in your own style, no developer needed.',
      blurbAr: 'متجرك أونلاين من غير مبرمج، بالعربي وبشكل يشبهك.',
      host: 'storeApp',
      announce: true,
    },
    {
      id: 'chat',
      status: 'live',
      nameEn: 'Ebda Chat',
      nameAr: 'ابدأ شات',
      // CHAT-OPENS-SOON-1222: no merchant can connect a number yet. `status` stays live (its page and prices are public); the words say it opens soon.
      blurbEn: 'One shared inbox for your WhatsApp messages. Opens soon.',
      blurbAr: 'صندوق واحد لرسايل عملائك على واتساب. هيفتح قريب.',
      host: 'chat',
      announce: true,
    },
    {
      id: 'crm',
      status: 'soon',
      nameEn: 'Ebda CRM',
      nameAr: 'ابدأ CRM',
      blurbEn: 'Your customers and follow-ups in one place',
      blurbAr: 'عملاؤك ومتابعاتهم في مكان واحد',
      announce: true,
    },
    {
      id: 'erp',
      status: 'soon',
      nameEn: 'Ebda ERP',
      nameAr: 'ابدأ ERP',
      blurbEn: 'Inventory, purchasing, accounts and branches',
      blurbAr: 'المخزون والمشتريات والحسابات والفروع',
      announce: true,
    },
    // The five coming-soon products (Ahmad 2026-11-11, register COMING-SOON-2; CLAUDE.md "Public copy"; DRAIN-NO-FEATURES-1: named, not built).
    {
      id: 'invites',
      status: 'soon',
      nameEn: 'Ebda Invites',
      nameAr: 'ابدأ إنفايتس',
      blurbEn: 'Digital invitations, sent and tracked in one place',
      blurbAr: 'دعوات رقمية بتبعتها وتتابعها من مكان واحد',
      announce: true,
    },
    {
      id: 'ads',
      status: 'soon',
      nameEn: 'Ebda Ads',
      nameAr: 'ابدأ أدز',
      blurbEn: 'Ad campaigns for merchants',
      blurbAr: 'حملات إعلانية للتجار',
      announce: true,
    },
    {
      id: 'quote-studio',
      status: 'soon',
      nameEn: 'Ebda Quote Studio',
      nameAr: 'ابدأ كوت ستوديو',
      blurbEn: 'Quotes and proposals, ready to send',
      blurbAr: 'عروض أسعار ومقترحات جاهزة للإرسال',
      announce: true,
    },
  ],
  /**
   * What the studio does, two tiers (decision D1). `core`: said everywhere (ebda.app, About, the company site). `lines`: the company site only
   * (Rulings MKT-1130-SERVICES-1 and DOMAINS-1130 moved them off ebda.app).
   */
  services: {
    core: [
      { id: 'software', ar: 'البرمجيات', en: 'Software' },
      { id: 'ai', ar: 'الذكاء الاصطناعي', en: 'Artificial intelligence' },
      { id: 'training', ar: 'استشارات وتدريب', en: 'Consulting and training' },
    ],
    lines: [
      { id: 'marketing', ar: 'التسويق', en: 'Marketing', nameAr: 'ابدأ ماركتنج', nameEn: 'Ebda Marketing', surfaces: ['company'] },
      { id: 'design', ar: 'التصميم', en: 'Design', nameAr: 'ابدأ ديزاين', nameEn: 'Ebda Design', surfaces: ['company'] },
      { id: 'events', ar: 'الفعاليات', en: 'Events', nameAr: 'ابدأ إيفنتس', nameEn: 'Ebda Events', surfaces: ['company'] },
    ],
  },
  /** Words that must be spelled one way in every language. */
  glossary: {
    planAr: 'باقة',
    planEn: 'plan',
  },
} as const;

export type Facts = typeof FACTS;
export type HostId = keyof Facts['hosts'];

/** `https://<host>` for a host id. */
export function hostUrl(id: HostId): string {
  return `https://${FACTS.hosts[id].host}`;
}

/** Hosts a status page must probe. */
export function probedHosts(): HostId[] {
  return (Object.keys(FACTS.hosts) as HostId[]).filter((k) => FACTS.hosts[k].probe);
}

/** Products a public surface may name: live ones, and coming-soon ones only when announced. */
export function publicProducts(): Facts['products'][number][] {
  return FACTS.products.filter((p) => p.status === 'live' || p.announce);
}

/** Flat `{{fact:...}}` map of every non-money fact, for text that cannot import TypeScript. A product adds its own money tokens. */
export function factTokens(): Record<string, string> {
  const t: Record<string, string> = {
    'contact.support': FACTS.contact.support,
    'contact.privacy': FACTS.contact.privacy,
    'contact.security': FACTS.contact.security,
    'contact.whatsapp': FACTS.contact.whatsapp,
    'trial.days': String(FACTS.trial.days),
    'support.humanReplyDays': String(FACTS.support.humanReplyBusinessDays),
    'store.legacySuffix': FACTS.store.legacySuffix,
    'store.zone': FACTS.store.zone,
    'store.example': `${FACTS.store.exampleLabel}${FACTS.store.legacySuffix}`,
    'company.legalNameAr': FACTS.company.legalNameAr,
    'company.legalNameEn': FACTS.company.legalNameEn,
    'company.legalFullNameAr': FACTS.company.legalFullNameAr,
    'company.legalFullNameEn': FACTS.company.legalFullNameEn,
    'plan.word.ar': FACTS.glossary.planAr,
  };
  for (const [k, v] of Object.entries(FACTS.hosts)) t[`host.${k}`] = v.host;
  for (const p of FACTS.products) {
    t[`product.${p.id}.nameEn`] = p.nameEn;
    t[`product.${p.id}.nameAr`] = p.nameAr;
  }
  return t;
}

/**
 * Replaces every `{{fact:key}}` in `text` from `tokens`. An unknown key THROWS (the build fails; a blank in public copy is worse than a red build).
 */
export function renderFacts(text: string, tokens: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{fact:([a-zA-Z0-9_.-]+)\}\}/g, (_m, key: string) => {
    const v = tokens[key];
    if (v === undefined) throw new Error(`renderFacts: unknown fact token "${key}"`);
    return v;
  });
}
