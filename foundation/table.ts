/**
 * TABLE-PINNED-ACTIONS-1222: the small script behind `.ebda-table-scroll` (components.css). CSS alone cannot say
 * "something is still hidden behind the pinned column", nor how wide that column is.
 *   data-more           on the box while columns are hidden behind the pinned one (draws the hairline)
 *   --ebda-pin-width    the pinned column's width, used as scroll padding so a focused control stops short of it
 * Call it on the box once its table is in the page; call the returned function when it leaves.
 */
export function watchPinnedTable(box: HTMLElement): () => void {
  const update = () => {
    const pin = box.querySelector<HTMLElement>('.ebda-pin-end');
    if (pin) box.style.setProperty('--ebda-pin-width', `${pin.offsetWidth}px`);
    // scrollLeft runs negative in a right-to-left box, so the distance travelled is its size.
    box.toggleAttribute('data-more', box.scrollWidth - box.clientWidth - Math.abs(box.scrollLeft) > 1);
  };
  const reveal = (e: Event) => {
    const el = e.target as HTMLElement;
    // Keyboard focus only: scrolling on a mouse or touch press moves the control from under the pointer and the click misses.
    if (el.matches(':focus-visible') && !el.closest('.ebda-pin-end')) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  box.addEventListener('scroll', update, { passive: true });
  box.addEventListener('focusin', reveal);
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
  sizes?.observe(box);
  const table = box.querySelector('table');
  if (table) sizes?.observe(table);
  update();
  return () => {
    box.removeEventListener('scroll', update);
    box.removeEventListener('focusin', reveal);
    sizes?.disconnect();
  };
}
