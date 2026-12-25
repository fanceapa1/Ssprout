import { copySoundscape, defaultSoundscape, SCENERIES, sceneryMix, selectedMix, silentLevels, SOUND_LAYERS, SOUND_PRESETS, STANDARD_LAYERS, type SoundLayer, type SoundLevels, type SoundSceneryId } from '../core/soundscape';
import type { UIContext } from './context';
import { fragment, h, setText } from './dom';
import { LINE_ICONS } from './icons';
import type { PanelDef } from './shell/panels';

const SOUNDS: Record<SoundLayer, { name: string; note: string }> = {
  water: { name: 'Pond water', note: 'Small ripples against the stones.' },
  wind: { name: 'Wind in the leaves', note: 'A slow breath through the trees.' },
  birds: { name: 'Distant birds', note: 'A little song, now and then.' },
  crickets: { name: 'Crickets', note: 'Soft trills from the grass.' },
  rain: { name: 'Soft rain', note: 'A steady patter, close by.' },
  waves: { name: 'Ocean waves', note: 'The shore breathing in and out.' },
  fire: { name: 'Fireplace', note: 'A low rustle and gentle crackle.' },
  cafe: { name: 'Café', note: 'A room murmur, a cup set down.' },
  lofi: { name: 'Lo-fi', note: 'Warm keys and a slow, soft beat.' },
  white: { name: 'White noise', note: 'An even veil of sound.' },
  brown: { name: 'Brown noise', note: 'A deeper, softer hush.' },
  falls: { name: 'The falls', note: 'Water pouring into the pool, a mist of spray.' },
  seguia: { name: 'The seguia', note: 'Water trickling over the walls into the basin.' },
  palms: { name: 'Wind in the palms', note: 'Dry fronds rustling in slow gusts.' },
  sea: { name: 'The sea on the pebbles', note: 'Waves washing up the shingle and rattling back.' },
  cicadas: { name: 'Cicadas', note: 'A dry chorus from the pines in the heat of the day.' },
};

/** A place's own words for a shared layer, shown while its scenery mix is on view. */
const PLACE_SOUNDS: Partial<Record<SoundSceneryId, Partial<Record<SoundLayer, { name: string; note: string }>>>> = {
  oasis: {
    birds: { name: 'Doves and buntings', note: 'A soft coo from the palms, a short song from the walls.' },
    crickets: { name: 'Insects and geckos', note: 'A midday shimmer; crickets and a gecko after dark.' },
  },
  coast: {
    wind: { name: 'Breeze in the pines', note: 'A soft hush through the pine and the olive.' },
    birds: { name: 'Gulls and goat bells', note: 'A gull far out, bells on the cliff, the chapel at sunset.' },
    crickets: { name: 'The owl and crickets', note: 'A Scops owl’s soft note after dark, a few crickets.' },
  },
};

/** Sound on or off, from any button: call it inside the click, which also wakes the audio. */
export function toggleSound({ deps }: Pick<UIContext, 'deps'>): void {
  const muted = !deps.store.get().settings.muted;
  deps.controller.updateSettings({ muted });
  deps.audio?.setMuted(muted);
  deps.audio?.unlock();
}

/** The session bell on or off, inside the click that lets it sound; turned on, it rings once to say what it is. */
export function toggleBell({ deps }: Pick<UIContext, 'deps'>): void {
  const bell = !deps.store.get().settings.bell;
  deps.controller.updateSettings({ bell });
  if (!bell) return;
  deps.audio?.unlock();
  deps.audio?.playCue?.('rest');
}

/** A phone's speaker button at the top right: one tap, no panel. The page places it on phones only. */
export function createSpeaker(ctx: UIContext): { el: HTMLButtonElement; render(): void } {
  const el = h('button.shell-bar.shell-square.sound-speaker', { type: 'button', 'data-anchor': 'sound', onclick: () => (toggleSound(ctx), render()) });
  let shown: boolean | null = null;
  function render(): void {
    const { muted } = ctx.deps.store.get().settings;
    if (muted === shown) return;
    shown = muted;
    el.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
    el.replaceChildren(fragment(LINE_ICONS[muted ? 'soundOff' : 'sound']));
  }
  render();
  return { el, render };
}

/** Phones with a motor; a laptop's browser may claim one it does not have. */
const canVibrate = (): boolean => typeof navigator.vibrate === 'function' && !!window.matchMedia?.('(pointer: coarse)').matches;

export interface SoundView {
  readonly el: HTMLElement;
  render(): void;
  dispose(): void;
}

/** The mixer: this garden's own mix, or one that sounds everywhere; neither overwrites the other. */
export function createSoundView(ctx: UIContext): SoundView {
  const { store, controller, audio } = ctx.deps;
  const settings = () => copySoundscape(store.get().settings.soundscape ?? defaultSoundscape());
  const scenery = () => audio?.getScenery?.() ?? 'pond';
  function save(next: ReturnType<typeof settings>): void {
    controller.updateSettings({ soundscape: next });
    render();
  }
  function setLevels(levels: SoundLevels): void {
    const next = settings();
    if (next.collection === 'standard') next.standard = { ...levels };
    else next.sceneries[scenery()] = { mode: 'custom', levels: { ...levels } };
    save(next);
  }

  const playIcon = h('span.sound-play-icon', { 'aria-hidden': 'true' });
  const playText = h('span');
  const play = h('button.btn.sound-play', { type: 'button', onclick: () => (toggleSound(ctx), render()) }, playIcon, playText);
  const status = h('p.sound-status', { role: 'status', 'aria-live': 'polite' });

  const bellWord = h('span', { 'aria-hidden': 'true' });
  const bellNote = h('p.sound-status', { id: 'sound-bell-note' }, `Rings even when the garden’s sounds are off.${canVibrate() ? ' Your phone vibrates too.' : ''}`);
  const bell = h(
    'button.toggle',
    { type: 'button', role: 'switch', 'aria-label': 'Bell at breaks and at the end', 'aria-describedby': bellNote.id, onclick: () => (toggleBell(ctx), render()) },
    h('span.toggle-track', { 'aria-hidden': 'true' }),
    bellWord,
  );
  const bellRow = h('div.sound-bell', {}, h('p.sound-name', { 'aria-hidden': 'true' }, 'Bell at breaks and at the end'), bell, bellNote);

  const collections = h('div.seg', { role: 'group', 'aria-label': 'Where this mix plays' });
  const collectionButtons = (['scenery', 'standard'] as const).map((id) => {
    const b = h('button', { type: 'button', 'data-collection': id }, id === 'scenery' ? 'This garden' : 'Everywhere');
    b.addEventListener('click', () => { const s = settings(); s.collection = id; save(s); });
    collections.append(b);
    return b;
  });

  const follow = h('button.choice', { type: 'button', 'aria-pressed': 'true' }, 'Follow the garden');
  follow.addEventListener('click', () => {
    const next = settings();
    const current = sceneryMix(next, scenery());
    next.sceneries[scenery()] = { ...current, mode: current.mode === 'garden' ? 'custom' : 'garden' };
    save(next);
  });
  const presetButtons = SOUND_PRESETS.map((preset) => ({
    preset,
    button: h('button.choice', { type: 'button', onclick: () => setLevels(preset.levels) }, preset.name),
  }));
  const presets = h('div.sound-presets', { role: 'group', 'aria-label': 'Starting mixes' }, follow, ...presetButtons.map((p) => p.button));

  const slider = (id: string, label: string, input: (value: number) => void): HTMLInputElement =>
    h('input.slider', { id, type: 'range', min: '0', max: '100', step: '1', 'aria-label': label, oninput: (e: Event) => input(Number((e.target as HTMLInputElement).value)) });
  const output = (id: string): HTMLOutputElement => h('output.sound-level', { for: id, 'aria-hidden': 'true' });
  const setSlider = (input: HTMLInputElement, value: number): void => {
    input.value = String(value);
    input.style.setProperty('--fill', String(value / 100));
  };

  const volume = slider('sound-volume', 'Volume', (value) => { const s = settings(); s.volume = value; save(s); });
  const volumeOutput = output('sound-volume');
  const rows = h('div.sound-layers');
  let paletteKey = '';
  const remembered = new Map<string, number>();
  const controls = SOUND_LAYERS.map((id) => {
    const input = slider(`sound-level-${id}`, '', (value) => setLevels({ ...selectedMix(settings(), scenery()).levels, [id]: value }));
    // the name turns its sound off, and on again at the level it had
    const toggle = h('button.sound-name', { type: 'button', 'aria-pressed': 'false' });
    toggle.addEventListener('click', () => {
      const s = settings(), levels = { ...selectedMix(s, scenery()).levels };
      const key = `${s.collection}:${s.collection === 'scenery' ? scenery() : ''}:${id}`;
      if (levels[id] > 0) { remembered.set(key, levels[id]); levels[id] = 0; }
      else levels[id] = remembered.get(key) ?? 50;
      setLevels(levels);
    });
    const level = output(input.id);
    return { id, row: h('div.sound-layer', { 'data-sound': id }, toggle, input, level), toggle, input, level };
  });
  const clear = h('button.btn.btn-bare.sound-clear', { type: 'button', onclick: () => setLevels(silentLevels()) }, 'Clear this mix');

  const el = h(
    'div.sound-view.ui',
    {},
    bellRow,
    h('div.sound-switch', {}, play, status),
    collections,
    presets,
    h('div.sound-layer', { 'data-sound': 'volume' }, h('label.sound-name', { for: 'sound-volume' }, 'Volume'), volume, volumeOutput),
    rows,
    clear,
  );

  function render(): void {
    const s = settings(), id = scenery(), isScenery = s.collection === 'scenery';
    const mix = selectedMix(s, id), automatic = isScenery && mix.mode === 'garden';
    el.dataset.collection = s.collection;
    const rings = !!store.get().settings.bell;
    bell.setAttribute('aria-checked', String(rings));
    setText(bellWord, rings ? 'On' : 'Off');
    for (const b of collectionButtons) b.setAttribute('aria-pressed', String(b.dataset.collection === s.collection));
    follow.setAttribute('aria-pressed', String(automatic));
    presets.hidden = !isScenery;
    for (const { preset, button } of presetButtons) {
      button.hidden = preset.scenery !== id;
      button.setAttribute('aria-pressed', String(!automatic && SOUND_LAYERS.every((key) => mix.levels[key] === preset.levels[key])));
    }
    const visibleLayers: readonly SoundLayer[] = isScenery ? SCENERIES[id].layers : STANDARD_LAYERS;
    if (paletteKey !== `${s.collection}:${id}`) {
      paletteKey = `${s.collection}:${id}`;
      // DOM, reading and keyboard order all follow the visible palette. Do not move nodes on edits.
      const ordered = [...visibleLayers, ...SOUND_LAYERS.filter((key) => !visibleLayers.includes(key))];
      rows.replaceChildren(...ordered.map((key) => controls.find((c) => c.id === key)!.row));
      for (const c of controls) {
        const words = { ...SOUNDS[c.id], ...(isScenery ? PLACE_SOUNDS[id]?.[c.id] : undefined) };
        setText(c.toggle, words.name);
        c.toggle.title = words.note;
        c.input.setAttribute('aria-label', `${words.name} volume`);
      }
    }
    for (const c of controls) {
      const value = mix.levels[c.id];
      c.row.hidden = !visibleLayers.includes(c.id);
      c.row.dataset.automatic = String(automatic);
      c.toggle.setAttribute('aria-pressed', String(!automatic && value > 0));
      setSlider(c.input, value);
      c.input.setAttribute('aria-valuetext', automatic ? `${value} percent in your own mix; now follows the garden` : `${value} percent`);
      setText(c.level, automatic ? 'Auto' : value === 0 ? 'Off' : String(value));
    }
    setSlider(volume, s.volume);
    setText(volumeOutput, s.volume === 0 ? 'Off' : String(s.volume));
    const muted = store.get().settings.muted;
    if (play.dataset.muted !== String(muted)) {
      play.dataset.muted = String(muted);
      play.classList.toggle('btn-main', muted);
      playIcon.replaceChildren(fragment(LINE_ICONS[muted ? 'sound' : 'soundOff']));
      setText(playText, muted ? 'Turn sound on' : 'Turn sound off');
    }
    const empty = !automatic && visibleLayers.every((key) => mix.levels[key] === 0);
    setText(status, muted ? 'Sound is off' : empty ? 'Every sound here is off' : s.volume === 0 ? 'The volume is off' : 'Sound is on');
  }
  const offScenery = audio?.onSceneryChange?.(() => render());
  render();
  return { el, render, dispose: () => offScenery?.() };
}

/** The Sound panel; on a phone More shows the same mixer as a view. */
export function soundPanel(view: SoundView): PanelDef {
  let body: HTMLElement;
  return {
    id: 'sound',
    title: 'Sound',
    size: 'narrow',
    mount: (el) => void (body = el),
    onOpen() {
      view.render();
      body.append(view.el);
    },
  };
}
