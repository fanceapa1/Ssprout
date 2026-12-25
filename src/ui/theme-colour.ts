/** The browser's own bars in the colour of the paper on screen: washi by day, indigo by night. */
export const PAPER = { day: '#f1e8d4', night: '#1d2535' } as const;

/** Call after the garden's light set `data-tone` on `root` (src/ui/ambient-light.ts). */
export function followPaper(root: HTMLElement, doc: Document = document): void {
  const colour = PAPER[root.dataset.tone === 'night' ? 'night' : 'day'];
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta && meta.getAttribute('content') !== colour) meta.setAttribute('content', colour);
}
