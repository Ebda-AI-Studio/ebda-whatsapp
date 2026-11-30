/**
 * Marketing section markup (design language v2.1; styles in components.css): fact strip, hairline rows, comparison verdict + table, sticky mobile CTA.
 * Framework-neutral HTML strings, text escaped, links must be real (no "#", no empty). Lifted from the ebda-store marketing PRs (#1159 facts, #1160 compare/rows, #1162 sticky CTA).
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const real = (href: string): string => {
  if (!href || href.trim() === '#' || /^javascript:/i.test(href)) throw new Error(`dead link: "${href}"`);
  return esc(href);
};

/** Exactly 3 facts. `value` is a numeral shown big ("0%", "14"); omit it for a plain-text fact (never put a currency code here as a number). */
export function factStripHtml(facts: readonly { value?: string; label: string }[]): string {
  if (facts.length !== 3) throw new Error('fact strip takes exactly 3 facts');
  return `<dl class="ebda-facts">${facts.map((f) => `<div><dt${f.value ? '' : ' data-plain'}>${esc(f.value ?? f.label)}</dt>${f.value ? `<dd>${esc(f.label)}</dd>` : ''}</div>`).join('')}</dl>`;
}

/** Hairline rows. A row with `soon: true` has no link (coming soon is never linked as live). */
export function listRowsHtml(rows: readonly { title: string; text?: string; href?: string; linkLabel?: string; soon?: boolean }[]): string {
  const li = rows.map((r) => {
    if (r.soon && r.href) throw new Error(`coming-soon row "${r.title}" must not link`);
    const link = r.href ? `<a href="${real(r.href)}">${esc(r.linkLabel ?? r.title)}</a>` : '';
    return `<li${r.soon ? ' data-soon' : ''}><h3>${esc(r.title)}</h3>${r.text ? `<p>${esc(r.text)}</p>` : ''}${link}</li>`;
  });
  return `<ul class="ebda-rows">${li.join('')}</ul>`;
}

/** Verdict first: the Ebda card (ruled gold) and the other side's card. */
export function verdictHtml(o: { ebda: { title: string; text: string }; other: { title: string; text: string } }): string {
  const card = (c: { title: string; text: string }, ebda: boolean) => `<div${ebda ? ' data-ebda' : ''}><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p></div>`;
  return `<div class="ebda-verdict">${card(o.ebda, true)}${card(o.other, false)}</div>`;
}

export interface CompareRow { topic: string; ebda: string; other: string; updated: string; source?: { label: string; href: string } }

/**
 * Comparison table: Ebda column highlighted (second column, gold rule on its header), every row carries "last updated" (ISO date) and, when one exists, its source link.
 * A row WITHOUT a source still shows its date; it never shows a fake source. `labels` carries the locale words.
 */
export function compareTableHtml(o: { caption: string; ebdaName: string; otherName: string; topicLabel: string; updatedLabel: string; rows: readonly CompareRow[] }): string {
  const body = o.rows.map((r) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.updated)) throw new Error(`row "${r.topic}": updated must be YYYY-MM-DD`);
    const src = r.source ? ` · <a href="${real(r.source.href)}" rel="noopener">${esc(r.source.label)}</a>` : '';
    return `<tr><th scope="row">${esc(r.topic)}</th><td data-ebda data-label="${esc(o.ebdaName)}">${esc(r.ebda)}</td><td data-label="${esc(o.otherName)}">${esc(r.other)}<small>${esc(o.updatedLabel)} <time datetime="${r.updated}">${r.updated}</time>${src}</small></td></tr>`;
  });
  return `<table class="ebda-compare"><caption>${esc(o.caption)}</caption><thead><tr><th scope="col">${esc(o.topicLabel)}</th><th scope="col" data-ebda>${esc(o.ebdaName)}</th><th scope="col">${esc(o.otherName)}</th></tr></thead><tbody>${body.join('')}</tbody></table>`;
}

/** Sticky mobile CTA bar (phones only). The page toggles `data-show` and sets `--ebda-cookie-bar-h` while the cookie bar shows. */
export function stickyCtaHtml(o: { label: string; href: string }): string {
  return `<div class="ebda-sticky-cta" data-show="false"><a href="${real(o.href)}">${esc(o.label)}</a></div>`;
}
