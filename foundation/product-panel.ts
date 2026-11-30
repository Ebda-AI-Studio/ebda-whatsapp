/**
 * Product panel (design language v2.1): explains one product with HTML/CSS only, never a screenshot. Name + one-line promise, exactly 3 capability lines with a small
 * line icon (`PANEL_ICONS`, no emoji, no icon-in-circle), ONE live micro-element (`orderTicketHtml` / `chatExchangeHtml`) and a text-link CTA. Two panels sit side by side
 * and stack at phone width. Styles: `components.css` (`.ebda-product-panel`). Docs: design/DESIGN.md "Product panel".
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const I = (d: string) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

/** The panel line-icon set (24x24, 1.6 stroke, currentColor). */
export const PANEL_ICONS = {
  template: I('<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9h17M9 9v11"/>'),
  payment: I('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>'),
  sparkle: I('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16v4M17 18h4"/>'),
  inbox: I('<path d="M4 13l2.5-7h11L20 13"/><path d="M4 13v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5h-5l-1 2h-4l-1-2z"/>'),
  megaphone: I('<path d="M4 10v4h3l7 4V6l-7 4z"/><path d="M18 9.5a4 4 0 0 1 0 5"/>'),
  link: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
} as const;
export type PanelIconId = keyof typeof PANEL_ICONS;

/** Live element 1: a tiny order ticket (number, item lines, total, one gold state). Numerals are Western digits. */
export function orderTicketHtml(t: { label: string; number: string; items: readonly { name: string; qty: string }[]; total: string; state: string }): string {
  const rows = t.items.map(i => `<li><span>${esc(i.name)}</span><span dir="ltr">× ${esc(i.qty)}</span></li>`).join('');
  return `<div class="ebda-ticket" role="group" aria-label="${esc(t.label)}"><p class="ebda-ticket-head"><span dir="ltr">${esc(t.number)}</span><span data-state>${esc(t.state)}</span></p><ul>${rows}</ul><p class="ebda-ticket-total">${esc(t.total)}</p></div>`;
}

/** Live element 2: a two-bubble exchange (customer question, then the AI answer) in the Ebda palette, never WhatsApp green. */
export function chatExchangeHtml(c: { label: string; customer: string; ai: string; aiTag: string }): string {
  return `<div class="ebda-chat" role="group" aria-label="${esc(c.label)}"><p class="ebda-chat-in">${esc(c.customer)}</p><p class="ebda-chat-out"><span class="ebda-chat-tag">${esc(c.aiTag)}</span>${esc(c.ai)}</p></div>`;
}

export interface ProductPanel {
  name: string;
  promise: string;
  capabilities: readonly { icon: PanelIconId; text: string }[];
  /** Trusted HTML from `orderTicketHtml` / `chatExchangeHtml`. */
  live: string;
  cta: { label: string; href: string };
}

export function productPanelHtml(p: ProductPanel): string {
  if (p.capabilities.length !== 3) throw new Error('a product panel takes exactly 3 capability lines');
  if (!p.cta.href || p.cta.href === '#') throw new Error('a product panel CTA needs a real href');
  const caps = p.capabilities.map(c => `<li>${PANEL_ICONS[c.icon]}<span>${esc(c.text)}</span></li>`).join('');
  return `<article class="ebda-product-panel"><h3>${esc(p.name)}</h3><p class="ebda-product-promise">${esc(p.promise)}</p><ul class="ebda-product-caps">${caps}</ul>${p.live}<a class="ebda-product-cta" href="${esc(p.cta.href)}">${esc(p.cta.label)}</a></article>`;
}

/** Two panels side by side (stacked at phone width). */
export function productPanelsHtml(panels: readonly [ProductPanel, ProductPanel]): string {
  return `<div class="ebda-product-panels">${panels.map(productPanelHtml).join('')}</div>`;
}
