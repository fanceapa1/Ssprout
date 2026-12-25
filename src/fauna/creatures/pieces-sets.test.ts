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
  ['thrush', () => paintThrushParts(4, 3910), '750d2c10'],
  ['gull', () => paintGullParts(4, 4100), '975ec0cb'],
  ['tortoise', () => paintTortoiseParts(4, 5300), '09d74fcc'],
  ['crab', () => paintRockCrabParts(4, 6120), '25075c0b'],
  ['damselfish', () => paintDamselfishParts(4, 6230), 'dc5c4b70'],
  ['cicada', () => paintCicadaParts(4, 7210), '400d54e1'],
  ['owl', () => paintOwlParts(4, 4210), '91180066'],
  ['dipper', () => paintDipperParts(4, 1700), '116dab78'],
  ['martin', () => paintMartinParts(4, 2500), '396a5acb'],
  ['cups', () => paintCupsParts(4, 2600), '886df5fe'],
  ['bunting-m', () => paintBuntingParts(4, 2810, 'male'), 'd5d955e5'],
  ['bunting-f', () => paintBuntingParts(4, 2830, 'female'), 'd51b8aa8'],
  ['yamasemi', () => paintYamasemiParts(4, 2300), '802b8514'],
  ['heron', () => paintHeronParts(4, 1400), 'c3ded8fc'],
  ['dove', () => paintDoveParts(4, 2900), '4cf44652'],
  ['kajika', () => paintKajikaParts(4, 2600), 'e68e89b5'],
  ['wagtail', () => paintBirdParts(4, 800, 'wagtail'), '801550d2'],
  ['sahara', () => paintSaharaFrogParts(4, 3300, 'green'), 'fdce059d'],
  ['damselfly', () => paintDamselflyParts(4, 2100, 'male'), '65231d97'],
  ['firefly', () => paintFireflyParts(4, 2500), '2158e58f'],
  ['swallow', () => paintSwallowsParts(4, 1300), '6864e961'],
  ['octopus', () => paintOctopusParts(5, 6230), '28cb450e'],
  ['dropwing', () => paintDropwingParts(4, 3110, 'male'), '1d10c9fc'],
  ['sawagani', () => paintSawaganiParts(4, 2300, 'red'), 'ee1e8889'],
  ['iwana', () => paintIwanaParts(4, 2400, 'iwana', 48), 'b32175db'],
  ['yamame', () => paintIwanaParts(4, 2405, 'yamame', 42), '18a72f05'],
  ['koi', () => paintKoiParts(4, 2700, 'sanke', 66), 'e2ddb028'],
  ['koi-asagi', () => paintKoiParts(4, 2710, 'asagi', 66), '05b6262b'],
  ['butterfly', () => paintButterflyParts(4, 500, 'white'), '3b86c5f5'],
  ['swallowtail', () => paintButterflyParts(4, 505, 'swallowtail'), 'baf881cf'],
  ['dragonfly', () => paintDragonflyParts(4, 400, 0), 'e9b86465'],
  ['bee', oneGo(() => paintBee(4, 600)), '945fb818'],
  ['frog', () => paintFrogParts(4, 1200), '6fbe3568'],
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
