/**
 * Studio: the coast's vegetation (G4): the big olive, the leaning Aleppo pine, the promontory's
 * pines and maquis, phrygana, dry grass and the shoreline scrub, alone and in place.
 */
import type { StudioSection } from '../../studio/types';
import { coastRegion } from './land.studio';

const IN_PLACE = ['far', 'sea', 'rock', 'shore', 'land', 'trees', 'near'];

const section: StudioSection = {
  id: 'coast-veg',
  title: 'Scenery · coast vegetation',
  order: 157,
  entries: [
    coastRegion('veg', 'the vegetation alone: maquis, the promontory pines, phrygana, grass, scrub, the olive and the pine', { x: 0, y: 140, w: 1620, h: 880 }, ['trees']),
    coastRegion('olive', 'the big olive on the top terrace: the olive species’ tree at scenery scale, its crown in masses, two weathered hollows, its foot in dug earth, its shadow on the gravel', { x: 1040, y: 100, w: 500, h: 480 }, IN_PLACE, 600),
    coastRegion('pine', 'the leaning Aleppo pine, its own painting (ADR 0389): an opaque trunk of flaking grey and rust bark lit on the left, bare limbs and stubs, an umbrella crown of needle clumps lit on top and dark beneath; roots on its rock, its shadow on the beach', { x: -80, y: 230, w: 380, h: 590 }, IN_PLACE, 400),
    coastRegion('maquis', 'the promontory’s back: small far Aleppo pines of varied size and lean, thickets of dark maquis along the cliff’s rim, the soil pocket of the cliff-top tree slot', { x: 860, y: 200, w: 760, h: 340 }, IN_PLACE),
  ],
};

export default section;
