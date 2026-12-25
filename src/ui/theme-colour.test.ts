// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { followPaper, PAPER } from './theme-colour';

it('the browser’s bars take the colour of the paper', () => {
  document.head.innerHTML = '<meta name="theme-color" content="#fff">';
  const root = document.createElement('div');
  const colour = () => document.querySelector('meta')!.content;
  followPaper(root);
  expect(colour()).toBe(PAPER.day);
  root.dataset.tone = 'night';
  followPaper(root);
  expect(colour()).toBe(PAPER.night);
});
