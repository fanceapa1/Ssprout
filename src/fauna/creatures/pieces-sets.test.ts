/**
 * Creature sprite sets painted a sprite at a time (GO5b, ADR 0392) paint what the one-call painters
 * painted. docs/TESTING.md > GO5b.
 */
import { describe, expect, it } from 'vitest';
import { PaintRecorder } from '../../scene/paint-record';
import { paintThrushParts } from './rock-thrush';
import { paintGullParts } from './gull';
import { paintTortoiseParts } from './tortoise';
import { paintRockCrabParts } from './rock-crab';
import { paintDamselfishParts } from './damselfish';
import { paintCicadaParts } from './cicada';
import { paintOwlParts } from './scops-owl';
import { paintDipperParts } from './dipper';
import { paintMartinParts, paintCupsParts } from './iwatsubame';
import { paintBuntingParts } from './bunting';
import { paintYamasemiParts } from './yamasemi';
import { paintHeronParts } from './heron';
import { paintDoveParts } from './dove';
import { paintKajikaParts } from './kajika';
import { paintBirdParts } from './bird';
import { paintSaharaFrogParts } from './sahara-frog';
import { paintDamselflyParts } from './damselfly';
import { paintFireflyParts } from './firefly';
import { paintSwallowsParts } from './swallow';
import { paintOctopusParts } from './octopus';
import { paintDropwingParts } from './dropwing';
import { paintSawaganiParts } from './sawagani';
import { paintIwanaParts } from './iwana';
import { paintKoiParts } from './koi';
import { paintButterflyParts } from './butterfly';
import { paintDragonflyParts } from './dragonfly';
import { paintFrogParts } from './frog';
import { paintDolphinParts } from './dolphin';
import { paintBee } from './bee';
import { striderSprites } from './strider';

/** Small sets still painted in one call: here because the recordings after them follow on theirs. */
const oneGo = (paint: () => unknown) =>
  function* () {
    yield;
    yield;
    paint();
  };

/**
 * Recording hashes from a fresh process, in this order (the engine's pooled canvases make a
 * recording depend on the ones before it), taken with the one-call painters before they paused.
 */
const CASES: [string, () => Generator<void, unknown, undefined>, string][] = [
  ['thrush', () => paintThrushParts(4, 3910), 'e54d77ab'],
  ['gull', () => paintGullParts(4, 4100), '975ec0cb'],
  ['tortoise', () => paintTortoiseParts(4, 5300), '09d74fcc'],
  ['crab', () => paintRockCrabParts(4, 6120), '25075c0b'],
  ['damselfish', () => paintDamselfishParts(4, 6230), '5bd3cac6'],
  ['cicada', () => paintCicadaParts(4, 7210), '400d54e1'],
  ['owl', () => paintOwlParts(4, 4210), '062c6033'],
  ['dipper', () => paintDipperParts(4, 1700), 'dfa2c736'],
  ['martin', () => paintMartinParts(4, 2500), '396a5acb'],
  ['cups', () => paintCupsParts(4, 2600), '886df5fe'],
  ['bunting-m', () => paintBuntingParts(4, 2810, 'male'), '4c91458b'],
  ['bunting-f', () => paintBuntingParts(4, 2830, 'female'), 'f95618af'],
  ['yamasemi', () => paintYamasemiParts(4, 2300), '802b8514'],
  ['heron', () => paintHeronParts(4, 1400), 'e3d0a95e'],
  ['dove', () => paintDoveParts(4, 2900), '4cf44652'],
  ['kajika', () => paintKajikaParts(4, 2600), '3163db4e'],
  ['wagtail', () => paintBirdParts(4, 800, 'wagtail'), 'b8919ac7'],
  ['sahara', () => paintSaharaFrogParts(4, 3300, 'green'), '3fa9c21e'],
  ['damselfly', () => paintDamselflyParts(4, 2100, 'male'), 'd8a0b1ea'],
  ['firefly', () => paintFireflyParts(4, 2500), '2158e58f'],
  ['swallow', () => paintSwallowsParts(4, 1300), '6864e961'],
  ['octopus', () => paintOctopusParts(5, 6230), '28cb450e'],
  ['dropwing', () => paintDropwingParts(4, 3110, 'male'), '180ce1dd'],
  ['sawagani', () => paintSawaganiParts(4, 2300, 'red'), '101354ff'],
  ['iwana', () => paintIwanaParts(4, 2400, 'iwana', 48), '2e395cf5'],
  ['yamame', () => paintIwanaParts(4, 2405, 'yamame', 42), '34465976'],
  ['koi', () => paintKoiParts(4, 2700, 'sanke', 66), 'a392c398'],
  ['koi-asagi', () => paintKoiParts(4, 2710, 'asagi', 66), '4d1ab99c'],
  ['butterfly', () => paintButterflyParts(4, 500, 'white'), '8dc99669'],
  ['swallowtail', () => paintButterflyParts(4, 505, 'swallowtail'), '5c61bd6b'],
  ['dragonfly', () => paintDragonflyParts(4, 400, 0), 'e9b86465'],
  ['bee', oneGo(() => paintBee(4, 600)), '5058d445'],
  ['frog', () => paintFrogParts(4, 1200), '62e9436d'],
  ['strider', oneGo(() => striderSprites(4, 300)), '090980fb'],
  ['dolphin', () => paintDolphinParts(6, 6100), '806f0590'],
];

/** Drain `parts`, counting its pauses. */
function count(parts: Generator<void, unknown, undefined>): number {
  let n = 0;
  while (!parts.next().done) n++;
  return n;
}

describe('creature sprite sets in pieces (GO5b, ADR 0392)', () => {
  it('each paints what the one call painted, pausing between its sprites', () => {
    const hashes: Record<string, string> = {};
    const pieces: Record<string, number> = {};
    for (const [name, make] of CASES) {
      const rec = new PaintRecorder();
      const uninstall = rec.install();
      try {
        pieces[name] = count(make());
        hashes[name] = rec.hash;
      } finally {
        uninstall();
      }
    }
    expect(hashes).toEqual(Object.fromEntries(CASES.map(([k, , h]) => [k, h])));
    expect(Object.entries(pieces).filter(([, n]) => n < 2)).toEqual([]);
  }, 180_000);
});
