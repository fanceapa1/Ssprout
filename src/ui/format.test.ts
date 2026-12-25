import { describe, expect, it } from 'vitest';
import { completionLine, crossedMilestone, faunaArrivalLine, formatTimer, habitatPhrase, inGarden, inSentence, lineOfPlant, pickTips, placesPhrase, slotPlace, spokenMinutes, TIER_WORDS } from './format';

const MIN = 60_000;

describe('ui format helpers', () => {
  it('names every tier', () => {
    expect(Object.values(TIER_WORDS)).toEqual(['wildflower', 'perennial', 'flowering shrub', 'centrepiece']);
  });

  it('formats timers via the core clock format', () => {
    expect(formatTimer(25 * MIN)).toBe('25:00');
    expect(formatTimer(65 * MIN + 9_000)).toBe('1:05:09');
  });

  it('speaks durations', () => {
    expect(spokenMinutes(1)).toBe('1 minute');
    expect(spokenMinutes(25)).toBe('25 minutes');
    expect(spokenMinutes(60)).toBe('1 hour');
    expect(spokenMinutes(90)).toBe('1 hour 30 minutes');
    expect(spokenMinutes(180)).toBe('3 hours');
  });

  it('joins habitat words', () => {
    expect(habitatPhrase(['water', 'shore'])).toBe('on the water · at the pond’s edge');
  });

  describe('placesPhrase and slotPlace (ADR 0386)', () => {
    const words = { water: 'in the shallows', shore: 'on the beach', meadow: 'in the beds', path: 'along the path', back: 'in the scrub', rock: 'on the walls and rocks' };
    const slots = [
      { habitat: 'rock' as const, site: 'wall' as const },
      { habitat: 'rock' as const, site: 'ledge' as const },
      { habitat: 'rock' as const, site: 'sea-rock' as const },
      { habitat: 'shore' as const, site: 'beach' as const },
      { habitat: 'meadow' as const },
    ];
    it('names a habitat by the sites a species takes when it takes only some of them', () => {
      expect(placesPhrase({ habitats: ['rock'], sites: ['sea-rock'] }, slots, words)).toBe('on the splash rocks');
      expect(placesPhrase({ habitats: ['rock', 'shore'], sites: ['sea-rock', 'ledge', 'beach'] }, slots, words)).toBe('on the rock ledge · on the splash rocks · on the beach');
      expect(placesPhrase({ habitats: ['rock', 'meadow'], sites: ['wall'] }, slots, words)).toBe('on the walls · in the beds');
    });
    it('keeps the habitat word when the species takes every site, or the habitat has no sites', () => {
      expect(placesPhrase({ habitats: ['rock', 'path'], sites: ['wall', 'ledge', 'sea-rock'] }, slots, words)).toBe('on the walls and rocks');
      expect(placesPhrase({ habitats: ['meadow', 'shore'] }, slots, words)).toBe('in the beds');
      const garden = [{ habitat: 'water' as const }, { habitat: 'shore' as const }];
      expect(placesPhrase({ habitats: ['water', 'shore'] }, garden)).toBe(habitatPhrase(['water', 'shore']));
    });
    it('names one slot by its site, else by its habitat', () => {
      expect(slotPlace({ habitat: 'rock', site: 'sea-rock' }, words)).toBe('on the splash rocks');
      expect(slotPlace({ habitat: 'meadow' }, words)).toBe('in the beds');
    });
  });

  describe('crossedMilestone', () => {
    it('announces each threshold once, when crossed', () => {
      const goal = 50 * MIN;
      expect(crossedMilestone(31 * MIN, 30 * MIN, goal)).toBe('30 minutes left');
      expect(crossedMilestone(30 * MIN, 29 * MIN, goal)).toBeNull();
      expect(crossedMilestone(10 * MIN + 1, 10 * MIN, goal)).toBe('10 minutes left');
      expect(crossedMilestone(61_000, 59_000, goal)).toBe('1 minute left');
    });
    it('skips milestones at or above the goal', () => {
      expect(crossedMilestone(10 * MIN, 10 * MIN - 1000, 10 * MIN)).toBeNull();
      expect(crossedMilestone(31 * MIN, 29 * MIN, 30 * MIN)).toBeNull();
    });
    it('reports the largest milestone on a big jump', () => {
      expect(crossedMilestone(40 * MIN, 0, 60 * MIN)).toBe('30 minutes left');
    });
  });

  it('reads arrival lines from the core unlock table and skips silent creatures', () => {
    expect(faunaArrivalLine('japanese-garden', 'koi-1')).toBe('A koi has found your pond.');
    expect(faunaArrivalLine('japanese-garden', 'striders')).toBeNull();
    expect(faunaArrivalLine('japanese-garden', 'unicorn')).toBeNull();
    // each garden its own line for a shared creature
    expect(faunaArrivalLine('waterfall', 'dragonfly')).toBe('A red dragonfly hovers over the pool.');
    expect(faunaArrivalLine('waterfall', 'koi-1')).toBeNull();
    // a creature that perches in several places is not tied to one of them (devlog 227)
    expect(faunaArrivalLine('coast', 'cicada')).toBe('A cicada sings on the trunk of a tree.');
    expect(faunaArrivalLine('coast', 'scops-owl')).toBe('A scops owl calls after dark.');
  });

  it('writes species names in a sentence with proper adjectives kept', () => {
    expect(inSentence('Japanese Iris')).toBe('Japanese iris');
    expect(inSentence('Red Spider Lily')).toBe('red spider lily');
    expect(inSentence('Mediterranean Cypress')).toBe('Mediterranean cypress');
    expect(inSentence('Aleppo Pine')).toBe('Aleppo pine');
    expect(inSentence('Jerusalem Sage')).toBe('Jerusalem sage');
    expect(inSentence('Greek coast')).toBe('Greek coast');
  });

  it('does not say a plant’s name twice', () => {
    expect(lineOfPlant('Violet — small courage at the foot of stones.')).toBe('Small courage at the foot of stones.');
    expect(lineOfPlant('A small violet hush.')).toBe('A small violet hush.');
    expect(lineOfPlant('')).toBe('');
  });

  it('says on a coast and in the other gardens', () => {
    expect(inGarden('Greek coast')).toBe('on the Greek coast');
    expect(inGarden('Rocky waterfall')).toBe('in the rocky waterfall');
  });

  describe('pickTips', () => {
    const tip = (id: string) => ({ id, anchor: id });
    const all = ['sound', 'notifications', 'duration', 'task', 'plan', 'swap', 'placement', 'widget', 'mystery'].map(tip);
    it('shows one tip at a time, the most relevant first', () => {
      expect(pickTips(all, () => true)).toEqual(['placement']);
      // the browser's question comes at Begin: its note goes first, once a time is chosen
      expect(pickTips(['task', 'plan', 'notifications'].map(tip), () => true)).toEqual(['notifications']);
      const sheet = ['duration', 'plan', 'task', 'sound'].map(tip);
      expect(pickTips(sheet, () => true)).toEqual(['task']);
      // during a session: the floating window, then sound
      expect(pickTips(['sound', 'widget'].map(tip), () => true)).toEqual(['widget']);
    });
    it('skips tips whose anchor is not on screen', () => {
      const idle = ['notifications', 'sound', 'widget'].map(tip);
      expect(pickTips(idle, (a) => a !== 'notifications')).toEqual(['widget']);
      expect(pickTips(idle, (a) => a === 'sound')).toEqual(['sound']);
    });
    it('can show more (one per region) and ranks unknown ids last', () => {
      expect(pickTips(all, () => true, 2)).toEqual(['placement', 'notifications']);
      expect(pickTips([tip('mystery'), tip('sound')], () => true, 2)).toEqual(['sound', 'mystery']);
    });
  });
});

describe('completionLine', () => {
  it('blooms, or says the plant was pressed when the garden had no spot for it', () => {
    expect(completionLine('Japanese Iris', 'Biology ch. 4')).toBe('Your Japanese Iris for “Biology ch. 4” has bloomed.');
    expect(completionLine('Japanese Iris', '  ')).toBe('Your Japanese Iris has bloomed.');
    expect(completionLine('Japanese Iris', 'Biology ch. 4', true)).toBe('Your Japanese Iris for “Biology ch. 4” was pressed and kept.');
    expect(completionLine('Violet', undefined, true)).toBe('Your Violet was pressed and kept.');
  });
});
