import { COOKIE_BAR } from './tokens';

/**
 * Cookie consent bar markup (design language v2.1). Docked to the bottom edge via `components.css` (`.ebda-cookie-bar`); it is never a card in the
 * middle of the screen and never covers a CTA or form control: the page adds `padding-block-end: <bar height>` while it is visible, and a sticky mobile CTA
 * sits ABOVE it. Accept and reject are two equal buttons (`data-action="accept" | "reject"`, 44px, nowrap).
 * Labels are passed in so each product keeps its own copy and locale; `policyHref` must be a real page.
 */
export function cookieBarHtml(o: { text: string; policyLabel: string; policyHref: string; accept: string; reject: string }): string {
  if (!o.policyHref || o.policyHref === '#') throw new Error('cookie bar needs a real policy link');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return `<div class="ebda-cookie-bar" role="region" aria-label="${esc(o.policyLabel)}" data-dock="${COOKIE_BAR.dock}"><p>${esc(o.text)} <a href="${esc(o.policyHref)}">${esc(o.policyLabel)}</a></p><button type="button" data-action="reject">${esc(o.reject)}</button><button type="button" data-action="accept">${esc(o.accept)}</button></div>`;
}

/**
 * System journey hero markup (design/DESIGN.md "System journey hero"). An <ol> of 4-5 steps; `icon` is trusted inline SVG (the product's icon set), `text` one line of
 * Egyptian Arabic (or the locale's copy), `state` the small state label ("..." while working, "done"). Lines between cards are aria-hidden. Styles: components.css.
 */
export function journeyHtml(steps: readonly { icon: string; text: string; state: string }[], label: string): string {
  if (steps.length < 4 || steps.length > 5) throw new Error('journey takes 4-5 steps');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const li = steps.map((s, i) => `<li style="--i:${i}">${s.icon}<span>${esc(s.text)}</span><span data-state>${esc(s.state)}</span>${i < steps.length - 1 ? '<span class="ebda-journey-line" aria-hidden="true"></span>' : ''}</li>`).join('');
  return `<ol class="ebda-journey" aria-label="${esc(label)}">${li}</ol>`;
}
