/** The old look's chevrons, for the plant card until it takes the line icons. The calendar no longer uses this file. */
export const CHEVRON = {
  prev: 'M14.6 6.4c-2 1.8-3.9 3.7-5.6 5.7 1.8 1.9 3.7 3.8 5.6 5.6',
  next: 'M9.4 6.4c2 1.8 3.9 3.7 5.6 5.7-1.8 1.9-3.7 3.8-5.6 5.6',
  plus: 'M12 6.2c.1 3.9 0 7.8-.1 11.6M6.3 12.1c3.9-.1 7.7-.1 11.5 0',
  down: 'M6.4 9.6c1.8 2 3.7 3.9 5.7 5.6 1.9-1.8 3.8-3.7 5.6-5.6',
} as const;

export const chevronSvg = (d: string): string =>
  `<svg class="ink-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
