/**
 * Ebda AI Studio brand identity shared by every Ebda product: company and product names (en/ar), the product list, domains, brand colours and the
 * two guard regexes that keep a bare "Ebda" out of user-facing copy. Pure data: no imports, safe in Workers, browsers and Node.
 *
 * Product-specific helpers (store hosts, "powered by", nav, packages, contact lines) stay in the product that owns them.
 */
export const EBDA = {
  /** The company (master brand). Products are always "Ebda <Product>", never a bare "Ebda" (BRAND-NAME-1). */
  name: 'Ebda AI Studio',
  /** NAME-AR-FINAL-1223: the Arabic company name, always written in full. The registered legal names below are other names and never change. */
  nameAr: 'ابدأ ستوديو للذكاء الاصطناعي',
  /** The company behind Ebda (single source for every operator mention; ruling OPERATOR-1). */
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
    url: 'https://ebda.app',
  },
  products: {
    store: { nameEn: 'Ebda Store', nameAr: 'ابدأ ستور' },
    whatsapp: { nameEn: 'Ebda Chat', nameAr: 'ابدأ شات' },
  },
  /** Brand colours. No orange anywhere in Ebda's own surfaces (merchants may choose their own). */
  colors: {
    night: '#0A0B0C',
    gold: '#B08D57',
    lift: '#CBA873',
  },
  domains: {
    marketing: 'ebda.app',
    storeApp: 'store.ebda.app',
    api: 'api.ebda.app',
    orders: 'orders.ebda.app',
    storeSuffix: '.ebda.app',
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
  /** Official Ebda AI Studio accounts, in display order (SOCIAL-1). Every site renders, and publishes as JSON-LD sameAs, exactly this list. */
  social: {
    handle: 'ebdaaistudio',
    accounts: [
      { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/ebdaai.studio/' },
      { id: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/ebdaaistudio' },
      { id: 'tiktok', label: 'TikTok', url: 'https://www.tiktok.com/@ebdaaistudio' },
      { id: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/company/ebda-ai-studio/' },
      { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/@EbdaAIStudio' },
      { id: 'whatsapp', label: 'WhatsApp', url: 'https://wa.me/201514191411' },
    ],
  },
} as const;

/** Brand name for a locale (`ar*` → Arabic wordmark, everything else Latin). */
export function brandName(locale?: string | null): string {
  return locale && locale.toLowerCase().startsWith('ar') ? EBDA.nameAr : EBDA.name;
}

/** A bare English "Ebda" (not Ebda AI Studio / Store / Chat / CRM / ERP). Header names (X-Ebda-…, Ebda-Webhooks) are not copy. */
export const BARE_EN = /(?<!X-)\bEbda\b(?!-Webhooks)(?! (?:Store|Chat|AI Studio|CRM|ERP|Invites|Ads|Quote Studio|Marketing|Design|Events)\b)/;
/** The Arabic brand spellings with hamza under alef; the plain ابدأ is the everyday verb "start" and stays allowed in copy. */
export const BARE_AR = /(?:إبدأ|إبدا)(?!\s*(?:ستور|ستوديو|استوديو|شات|Chat|CRM|ERP|Store)(?![ء-يٱ-ۓ]))/;
