import type { PressedFlower } from '../../core/state';
import { speciesWords } from '../../plants/types';
import type { UIContext } from '../context';
import { h } from '../dom';
import type { PanelView } from '../shell/panels';
import { spanTitle } from './model';
import { createPictures } from './pictures';

const SPECIMEN = { w: 132, h: 150 };

type BookContext = Pick<UIContext, 'previews'> & { deps: Pick<UIContext['deps'], 'store' | 'clock' | 'getSpecies' | 'sceneries' | 'controller'> };

/** The book as a view inside a panel (Progress, More): `panel.push(pressedView(ctx))`. */
export function pressedView(ctx: BookContext, o: { eager?: boolean } = {}): PanelView {
  const { store, clock, getSpecies, sceneries, controller } = ctx.deps;
  const pictures = createPictures(ctx.previews, o);
  const { pressed } = store.get();
  const several = new Set(pressed.map((p) => p.sceneryId)).size > 1;

  const flower = (p: PressedFlower): HTMLLIElement => {
    const def = getSpecies(p.speciesId);
    const words = def ? speciesWords(def, p.sceneryId) : null;
    const garden = several ? sceneries?.find((g) => g.id === p.sceneryId) : undefined;
    return h(
      'li.pressed-flower',
      { 'data-species-id': p.speciesId, 'data-scenery-id': p.sceneryId },
      h('span.picture.pressed-sheet', {}, pictures.add(p.speciesId, { ...SPECIMEN, seed: p.seed, pressed: true })),
      h('span.pressed-name', {}, def?.name ?? 'A plant'),
      words?.nativeName ? h('span.t-micro', { lang: words.nativeLang }, words.nativeName) : null,
      p.taskName ? h('span.t-small.pressed-task', {}, p.taskName) : null,
      h('span.t-small', {}, spanTitle({ from: p.plantedAt, to: Math.max(p.plantedAt, p.removedAt) + 1 }, clock.now()).replace(/(\d) (?=[A-Z])/g, '$1\u00a0')),
      garden ? h('span.t-small.pressed-garden', {}, garden.name) : null,
    );
  };

  controller.retireTip('pressed');
  return {
    id: 'pressed',
    title: 'Pressed flowers',
    body: h(
      'div.ui',
      {},
      pressed.length
        ? h('ul.pressed-flowers', { role: 'list' }, ...[...pressed].reverse().map(flower))
        : h('p.progress-empty', {}, 'Plants you replace are pressed and kept here.'),
    ),
    onBack: () => pictures.reset(),
  };
}
