/**
 * The one loading state (design/DESIGN.md "Loading"; styles in components.css). Markup as strings, so a Worker page, a React wrapper and a test
 * all draw the same thing. A placeholder has the same blocks, in the same order and columns, as what replaces it; pass the real height when it is known.
 */
export type SkeletonShape = 'row' | 'card' | 'panel';
export interface SkeletonBlock {
  shape?: SkeletonShape;
  /** px, only when the real block has a fixed height that is not the shape's own (row 56, card 96, panel 160) */
  height?: number;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function skeletonBlockHtml({ shape = 'row', height }: SkeletonBlock = {}): string {
  const size = height && height > 0 ? ` style="--ebda-skeleton-h:${Math.round(height)}px"` : '';
  return `<span class="ebda-skeleton" data-shape="${shape}"${size} aria-hidden="true"></span>`;
}

/** The region: announced once, by its label (in the page's language). */
const region = (className: string, label: string, inner: string): string => {
  if (!label.trim()) throw new Error('skeleton: a loading region needs a label');
  return `<div${className ? ` class="${className}"` : ''} role="status" aria-label="${esc(label)}">${inner}</div>`;
};

export const skeletonHtml = (label: string, blocks: SkeletonBlock[]): string => region('', label, blocks.map(skeletonBlockHtml).join(''));

/** n one-line rows at every width. */
export const skeletonRowsHtml = (label: string, rows: number, height?: number): string =>
  region('ebda-skeleton-rows', label, Array.from({ length: Math.max(1, rows) }, () => skeletonBlockHtml({ height })).join(''));

/** A detail page: the main column and a 20rem side column, each with its own blocks in page order. */
export const skeletonDetailHtml = (label: string, main: SkeletonBlock[], side: SkeletonBlock[]): string =>
  region('ebda-skeleton-detail', label, [main, side].map((column) => `<div>${column.map(skeletonBlockHtml).join('')}</div>`).join(''));
