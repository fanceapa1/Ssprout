import { describe, expect, it } from 'vitest';
import { gradeAt, gradeFor, NAMED_HOURS, PHASE_GRADES, weightsAtHour } from '../ambience/timeofday';
import { COAST_GRADES } from '../scenery/coast/daylight';
import { OASIS_GRADES } from '../scenery/oasis/layout';
import { applyUiLight, lightLuminance, toneFor, uiLight } from './ambient-light';

describe('uiLight', () => {
  it('leaves the paper almost untouched at noon', () => {
    const l = uiLight(gradeAt(NAMED_HOURS.noon));
    expect(l.dim).toBeGreaterThan(0.95);
    expect(l.dab.r).toBeGreaterThan(225);
  });

  it('dims slips and darkens dabs toward the night wash, but keeps slips readable', () => {
    const noon = uiLight(gradeAt(NAMED_HOURS.noon));
    const night = uiLight(gradeAt(NAMED_HOURS.night));
    expect(night.dim).toBeLessThan(noon.dim);
    expect(night.dim).toBeGreaterThanOrEqual(0.8);
    expect(night.dab.r + night.dab.g + night.dab.b).toBeLessThan(noon.dab.r + noon.dab.g + noon.dab.b - 60);
    // indigo night: blue keeps more than red
    expect(night.dab.b / night.dab.r).toBeGreaterThan(noon.dab.b / noon.dab.r);
  });
});

describe('the tone', () => {
  it.each([
    ['shared', PHASE_GRADES],
    ['oasis', OASIS_GRADES],
    ['coast', COAST_GRADES],
  ])('is night only at night (%s grades)', (_name, grades) => {
    expect(lightLuminance(grades.night)).toBeLessThan(0.45);
    for (const phase of ['sunrise', 'midday', 'sunset'] as const) expect(lightLuminance(grades[phase]), phase).toBeGreaterThan(0.55);
  });

  it('keeps what it was between the two limits', () => {
    expect(toneFor(0.5, 'day')).toBe('day');
    expect(toneFor(0.5, 'night')).toBe('night');
    expect(toneFor(0.44, 'day')).toBe('night');
    expect(toneFor(0.56, 'night')).toBe('day');
  });

  it.each([
    ['shared', PHASE_GRADES],
    ['oasis', OASIS_GRADES],
    ['coast', COAST_GRADES],
  ])('changes twice in a day (%s grades)', (_name, grades) => {
    const root = { dataset: {} as Record<string, string>, style: { setProperty: () => undefined } };
    let changes = 0;
    for (let hour = 12; hour <= 36; hour += 0.05) {
      const was = root.dataset.tone ?? 'day';
      applyUiLight(root as unknown as HTMLElement, gradeFor(weightsAtHour(hour), grades));
      if (root.dataset.tone !== was) changes++;
    }
    expect(changes).toBe(2);
    expect(root.dataset.tone).toBe('day');
  });
});
