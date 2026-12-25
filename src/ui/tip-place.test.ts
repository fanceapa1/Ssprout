import { describe, expect, it } from 'vitest';
import { anchorOnScreen, placeMessage, placeTip, TIP_MARGIN, type Box } from './tip-place';

const box = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h });
const VP = { w: 1440, h: 900 };
const NOTE = { w: 220, h: 70 };

describe('tip placement (ADR 0181)', () => {
  it('puts the note on the first preferred side that fits, pointing at the control', () => {
    const a = box(600, 400, 120, 40);
    const s = placeTip(['below', 'left'], a, a, NOTE, VP)!;
    expect(s.side).toBe('below');
    expect(s.top).toBeGreaterThan(a.bottom);
    expect(s.point.y).toBe(s.top);
    expect(s.point.x).toBeCloseTo((a.left + a.right) / 2);
  });

  it('falls to the next side when the first does not fit on screen', () => {
    const a = box(600, 820, 120, 40); // near the bottom: no room below
    expect(placeTip(['below', 'above'], a, a, NOTE, VP)!.side).toBe('above');
  });

  it('never places a note off screen: no side fits → null (the tip waits)', () => {
    const a = box(10, 820, 120, 40); // bottom-left corner: no room below, none to the left
    expect(placeTip(['below', 'left'], a, a, NOTE, VP)).toBeNull();
  });

  it('waits while the control is not wholly on screen (scrolled half away)', () => {
    expect(placeTip(['below', 'above'], box(600, -20, 120, 40), box(600, -20, 120, 40), NOTE, VP)).toBeNull();
    expect(placeTip(['above', 'below'], box(600, 880, 120, 40), box(600, 880, 120, 40), NOTE, VP)).toBeNull();
    expect(anchorOnScreen(box(600, 0, 120, 40), VP.w, VP.h)).toBe(true);
    expect(anchorOnScreen(box(600, 870, 120, 40), VP.w, VP.h)).toBe(false);
  });

  it('keeps clear of other UI on the painting when another side fits', () => {
    const a = box(600, 400, 120, 40);
    const below = placeTip(['below', 'above'], a, a, NOTE, VP)!;
    const other = placeTip(['below', 'above'], a, a, NOTE, VP, [below])!;
    expect(other.side).toBe('above');
  });

  it('never covers other UI: with every side blocked the tip waits', () => {
    const a = box(600, 400, 120, 40);
    const heading = box(0, 0, 1440, 395); // e.g. the dock's heading right above, and more
    const below = placeTip(['below'], a, a, NOTE, VP)!;
    expect(placeTip(['below', 'above'], a, a, NOTE, VP, [below, heading])).toBeNull();
  });

  it('stays inside the margins horizontally', () => {
    const a = box(1400, 400, 30, 30);
    const s = placeTip(['below'], a, a, NOTE, VP)!;
    expect(s.right).toBeLessThanOrEqual(VP.w - TIP_MARGIN + 0.5);
    expect(s.left).toBeGreaterThanOrEqual(TIP_MARGIN - 0.5);
  });
});

describe('where a message stands', () => {
  const bars = { top: 16, bottom: 64 };
  const size = { w: 300, h: 38 };
  const place = (avoid: Box[], w = 1440) => placeMessage(size, { w, h: 900 }, bars, 690, avoid);

  it('level with the bars, in the middle, when nothing is there', () => {
    expect(place([box(16, 16, 160, 48), box(1040, 16, 384, 48)])).toMatchObject({ left: 570, top: 21 });
  });

  it('under the bars where they leave no room between them', () => {
    expect(place([box(16, 16, 140, 48), box(420, 16, 384, 48)], 820).top).toBeGreaterThan(bars.bottom);
  });

  it('to the side of a tall growing plant, never over it', () => {
    const cherry = box(520, 10, 500, 700);
    const at = place([box(16, 16, 160, 48), box(1040, 16, 384, 48), cherry]);
    expect(at.right <= cherry.left || at.left >= cherry.right).toBe(true);
  });

  it('above the timer when a plant fills the width of a phone', () => {
    const at = place([box(16, 16, 358, 48), box(0, 79, 390, 453)], 390);
    expect(at.bottom).toBeLessThan(690);
    expect(at.top).toBeGreaterThan(532);
  });

  it('above the pale area of the timer, which would lie over its words, while there is room', () => {
    const avoid = [box(16, 16, 358, 48), box(0, 79, 390, 353)];
    expect(placeMessage(size, { w: 390, h: 900 }, bars, 690, avoid, 610).bottom).toBeLessThanOrEqual(610);
    // the plant reaches further down: over the pale area rather than on the plant
    const tall = placeMessage(size, { w: 390, h: 900 }, bars, 690, [box(16, 16, 358, 48), box(0, 79, 390, 510)], 610);
    expect([tall.top >= 589, tall.bottom <= 690]).toEqual([true, true]);
  });

  it('at the left under the bars, beside a button that takes the right', () => {
    const wide = { w: 300, h: 40 };
    const at = placeMessage(wide, { w: 390, h: 844 }, { top: 16, bottom: 60 }, 600, [box(16, 16, 160, 44), box(330, 16, 44, 96)]);
    expect([at.left, at.top]).toEqual([16, 60 + TIP_MARGIN]);
  });
});
