/**
 * Studio: the oasis's land (O4, AO1): the far ranges and dunes, the terraces and their pisé walls,
 * the worked plots, the yard with its mat, baskets and jar, a wall close up, and the whole land.
 */
import { paperTexture } from '../../paint';
import { WORLD_H, WORLD_W, type Rect } from '../../render/viewport';
import { paintSceneSync } from '../../scene/background';
import type { StudioEntry, StudioSection } from '../../studio/types';
import { OASIS } from '.';

function region(id: string, label: string, rect: Rect, only: readonly string[] | undefined, w = 800): StudioEntry {
  return {
    id,
    label,
    w,
    h: Math.round((w * rect.h) / rect.w),
    render(canvas, { seed }) {
      const scale = canvas.width / rect.w;
      const res = paintSceneSync({ ...OASIS.art, seed }, { rect, scale }, { only, sprites: false });
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(res.canvas as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(paperTexture(canvas.width, canvas.height, 1) as CanvasImageSource, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

const LAND = ['far', 'ground', 'walls', 'near'];
const IN_PLACE = ['far', 'ground', 'rock', 'walls', 'water', 'near'];

const section: StudioSection = {
  id: 'oasis-land',
  title: 'Scenery · oasis land',
  order: 145,
  entries: [
    region('land', 'the land alone: ranges, dunes, sand, terraces, walls, plots, footpath, foreground', { x: 0, y: 0, w: WORLD_W, h: WORLD_H }, LAND),
    region('far', 'the far flat-topped ranges and the golden dunes behind the grove', { x: 780, y: 280, w: 840, h: 220 }, ['far']),
    region('terraces', 'the terraces under the bluff: small plots between earth ridges, the pisé walls with their lifts, putlog holes and rubble footing', { x: 0, y: 440, w: 560, h: 240 }, IN_PLACE),
    region('near', 'the near ground: the plots (wet, green, stubble, tilled), their bunds, the stone channel at the seguia, the footpath, dry grass', { x: 200, y: 700, w: 1100, h: 320 }, IN_PLACE),
    region('wall', 'the lower pisé wall close up: joints, putlog holes, rain streaks, footing stones, the worn coping', { x: 120, y: 566, w: 240, h: 80 }, IN_PLACE),
    region('yard', 'the yard by the basin: the reed mat with dates drying, two baskets, the water jar, the hoe on the bund', { x: 600, y: 650, w: 240, h: 160 }, IN_PLACE),
    region('beds', 'the irrigated beds behind the basin and their head ditch', { x: 480, y: 490, w: 520, h: 80 }, IN_PLACE),
    region('scene', 'the painting with the land in it', { x: 0, y: 0, w: WORLD_W, h: WORLD_H }, undefined),
  ],
};

export default section;
