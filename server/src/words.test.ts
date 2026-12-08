import { describe, expect, it } from 'vitest';
import { WORDS } from './words.ts';

/** Pairs that sound alike or are spelled two ways; neither side may be in the list. */
const SOUND_ALIKE =
  'rose rows sea see dew due yew ewe beech beach thyme time leek leak pear pair flour flower fir fur pea bee root route sun son hare hair deer dear knot night sail sale tide tied wood buoy berry bury flea flee hay heal heel hole rain reign read reed wait way peak steak stake stile style tail tale toe tow waste whine wine witch write sow sew seed seam sole soul stair steel vane vein mist cell sell kernel currant ale bale ball bare bear bean beat beet blew blue boar brake bread chord cord coarse creak creek die dye doe fair fare feet flew flu foul fowl grate great groan hall heard herd hoarse horse hour idle inn key quay knead knew new nose lane lead loan made maid mail male main mane meat meet moan morning muscle mussel none oar ore one pail pale pain pane pause paws peace piece peel plain plane pole pore pour pray prey real reel ring road rode roe row scene seen sight site slay suite sweet tea tern turn throne toad told vale veil wail whale ware wear warn worn weak week wet yoke yolk cedar moat lynx maize maze carrot isle aisle loch lock weir lute loot bard barred boulder bolder medal meddle manor manner pedal peddle paw stork stalk moor more knit lea tor mere arbor arbour harbor harbour vapor vapour parlor parlour savanna savannah omelet omelette yogurt yoghurt cosy cozy'.split(
    ' ',
  );

/** Words that are unkind, frightening or rude in some sense; none may be in the list. */
const UNKIND =
  'kill dead die death grave gun drug weed pot rot blight mould mold hoe ho tit booby cock pansy fairy dyke faggot spunk nut nuts balls butt crack snatch gay queer screw rubber beaver bush muff hooker pecker dong shag hump fat ugly dumb stupid hate war bomb blood poison sick slave devil hell damn witch ghost skull bone coffin casket'.split(
    ' ',
  );

describe('the garden word list', () => {
  it('has 1,024 words, so six of them make 60 bits', () => {
    expect(WORDS).toHaveLength(1024);
  });

  it('holds lower-case a-z words of 3 to 7 letters, each once, in order', () => {
    for (const w of WORDS) expect(w).toMatch(/^[a-z]{3,7}$/);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    expect([...WORDS].sort()).toEqual(WORDS);
  });

  it('tells every word apart by its first four letters', () => {
    expect(new Set(WORDS.map((w) => w.slice(0, 4))).size).toBe(WORDS.length);
  });

  it('has no plural or -s twin of another word', () => {
    const set = new Set(WORDS);
    expect(WORDS.filter((w) => (w.endsWith('s') && set.has(w.slice(0, -1))) || (w.endsWith('es') && set.has(w.slice(0, -2))))).toEqual([]);
  });

  it('has no word that sounds like another or has two spellings', () => {
    expect(WORDS.filter((w) => SOUND_ALIKE.includes(w))).toEqual([]);
  });

  it('has no unkind word', () => {
    expect(WORDS.filter((w) => UNKIND.includes(w))).toEqual([]);
  });

  it('holds the words of the plan example', () => {
    for (const w of 'moss wren plum stone kite river'.split(' ')) expect(WORDS).toContain(w);
  });
});
