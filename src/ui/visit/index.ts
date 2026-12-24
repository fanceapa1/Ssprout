import './visit.css';
import type { SceneryId } from '../../core/sceneries';
import type { AccountShell, VisitHandler } from '../account/shell';
import type { GuestGarden } from '../context';
import type { DockSection } from '../dock';
import { h, setText } from '../dom';
import { createGardensSection, type GardensSection } from '../gardens-section';
import { accountButton, createAvatar } from '../kit';
import type { VisitDriver } from './driver';
import { arrivedText, bloomedText, EMPTY_TEXT, finishedText, gardenIn, gardenTitle, HOME_LABEL, HOME_TEXT, loadProblem, plantCount, type VisitFriend } from './model';

/**
 * Visiting a friend's garden (docs/systems/ui.md › Visits, ADR 0419): the bar, the ways home, their
 * gardens in the dock, and what of your own page steps aside. The garden itself is the driver's.
 */

const SECTION = 'visit';
const POP_WAIT_MS = 1_000;

export function attachVisit(shell: AccountShell, driver: VisitDriver): VisitHandler {
  const { ctx, root, dock } = shell.host;
  const { store, bus, clock, getSpecies } = ctx.deps;
  let friend: VisitFriend | null = null;
  /** a newer visit, or going home, drops the answer of an older one */
  let turn = 0;
  let gardens: GardensSection | null = null;
  let aside: DockSection[] = [];
  let ownLabels: Array<[Element, string | null]> = [];
  /** settles once the browser has dropped the visit's history entry */
  let popped: Promise<void> = Promise.resolve();
  let expectPop: (() => void) | null = null;

  // ── the bar ──────────────────────────────────────────────────────────────────────────────
  const avatar = createAvatar({ size: 32 });
  const name = h('span.visit-bar-name');
  const home = h('button.seal.visit-home', { type: 'button', onclick: () => void leave() }, HOME_LABEL);
  const bar = h(
    'div.visit-bar',
    { role: 'region', 'aria-label': 'Visiting', 'data-ui': 'visit-bar', tabindex: -1, hidden: true },
    avatar.el,
    h('p.visit-bar-text', {}, h('span.visit-bar-lead', {}, "You're visiting "), name),
    home,
  );
  root.prepend(bar);

  const guest: GuestGarden = {
    state: () => driver.state(),
    facts: (plant) => (plant.completedAt === null ? [] : [bloomedText(plant.completedAt, clock.now())]),
    goHome: () => leave(),
  };

  // ── the page around the garden ───────────────────────────────────────────────────────────
  const syncStudy = (): void => dock.get('session')?.setHidden(friend !== null && store.get().session === null);
  store.subscribe(() => {
    if (friend) syncStudy();
  });

  function relabel(f: VisitFriend): void {
    const stage = root.querySelector('.stage');
    const canvas = stage?.querySelector('canvas');
    for (const [el, label] of [
      [stage, gardenTitle(f)],
      [canvas, `${gardenTitle(f)}. Click a plant to read about it. Plus and minus zoom, 0 shows the whole garden, the arrow keys look around, Enter opens the plant in the middle.`],
    ] as const) {
      if (!el) continue;
      if (!ownLabels.some(([x]) => x === el)) ownLabels.push([el, el.getAttribute('aria-label')]);
      el.setAttribute('aria-label', label);
    }
  }

  function dropGardens(): void {
    gardens?.dispose();
    gardens = null;
    if (dock.get(SECTION)) dock.removeSection(SECTION);
  }

  function showGardens(f: VisitFriend): void {
    dropGardens();
    const planted = driver.gardens();
    const choices = planted.flatMap(({ sceneryId, plants }) => {
      const known = ctx.deps.sceneries?.find((s) => s.id === sceneryId);
      return known ? [{ ...known, blurb: plantCount(plants) }] : [];
    });
    const list = choices.length > 0 ? createGardensSection(ctx, choices, { viewed: () => driver.state().scenery, choose, draw: (target) => driver.draw(target) }) : null;
    gardens = list;
    dock.addSection({ id: SECTION, title: gardenTitle(f), order: 5, span: 'full', mount: (body) => void body.append(list?.el ?? h('p.visit-empty', {}, EMPTY_TEXT)) });
    list?.start();
  }

  function choose(id: SceneryId): void {
    ctx.setGuest(guest); // closes a card about a plant of the garden left
    void driver.show(id);
    const garden = ctx.deps.sceneries?.find((s) => s.id === id)?.name;
    if (garden) ctx.announce(`${garden}.`);
  }

  function setPage(f: VisitFriend | null): void {
    if (f) {
      root.dataset.visiting = f.id;
      document.documentElement.style.scrollPaddingTop = 'var(--visit-bar-h)';
      for (const s of dock.sections()) {
        if (!s.visible || s.id === 'session' || s.id === SECTION) continue;
        const section = dock.get(s.id)!;
        section.setHidden(true);
        aside.push(section);
      }
      avatar.set({ name: f.displayName, seed: f.id });
      setText(name, gardenIn(f));
      relabel(f);
    } else {
      delete root.dataset.visiting;
      document.documentElement.style.scrollPaddingTop = '';
      for (const section of aside.splice(0)) section.setHidden(false);
      for (const [el, label] of ownLabels.splice(0)) if (label !== null) el.setAttribute('aria-label', label);
      dropGardens();
    }
    bar.hidden = f === null;
    syncStudy();
    window.scrollTo(0, 0);
  }

  /** Closes what is open; resolves once it has left and given its focus back. */
  function closeDialogs(): Promise<unknown> {
    const open = [...root.querySelectorAll<HTMLDialogElement>('dialog[open]')];
    return Promise.all(
      open.map((d) => {
        const closed = new Promise((done) => d.addEventListener('close', done, { once: true }));
        ctx.closeDialog(d);
        return closed;
      }),
    );
  }

  // ── there and back ───────────────────────────────────────────────────────────────────────
  async function visit(f: VisitFriend): ReturnType<VisitHandler['visit']> {
    const mine = ++turn;
    const asked = ctx.openDialogs();
    const answer = await driver.load(f.id);
    if (answer.kind !== 'ok') return { ok: false, text: loadProblem(f, answer) };
    await popped;
    // asked for something else since, or closed the list: they no longer want to go
    const wanted = mine === turn && (asked.length === 0 || asked.some((d) => ctx.openDialogs().includes(d)));
    if (!wanted) return { ok: false, text: '' };
    const arriving = friend === null;
    friend = f;
    const closed = closeDialogs();
    ctx.setGuest(guest);
    void driver.enter(answer.value, gardenTitle(f));
    setPage(f);
    showGardens(f);
    if (arriving) history.pushState({ visit: true }, '');
    void closed.then(() => {
      if (friend !== f) return;
      bar.focus({ preventScroll: true });
      ctx.announce(arrivedText(f));
    });
    return { ok: true };
  }

  async function leave(): Promise<void> {
    turn++;
    if (!friend) return;
    friend = null;
    if ((history.state as { visit?: boolean } | null)?.visit) {
      popped = new Promise((done) => {
        const timer = setTimeout(() => expectPop?.(), POP_WAIT_MS);
        expectPop = () => {
          clearTimeout(timer);
          expectPop = null;
          done();
        };
      });
      history.back();
    }
    const ready = driver.leave();
    setPage(null);
    ctx.setGuest(null);
    // Settings › Data comes home first and then goes on: its dialog keeps the focus
    if (ctx.openDialogs().length === 0) accountButton(root)?.focus({ preventScroll: true });
    ctx.announce(HOME_TEXT);
    await ready;
  }

  // a reload opens your own garden: its history entry is an ordinary one
  if ((history.state as { visit?: boolean } | null)?.visit) history.replaceState(null, '');
  window.addEventListener('popstate', () => {
    if (expectPop) return expectPop();
    if (friend) void leave();
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.repeat || e.isComposing || !friend) return;
      // whatever is open takes this one; what it does with it is known once the event is over
      if (ctx.mode() !== 'garden' || root.classList.contains('has-plant-story') || document.querySelector('dialog[open], [popover]:popover-open')) return;
      setTimeout(() => {
        if (!e.defaultPrevented) void leave();
      });
    },
    true,
  );

  bus.on('session:complete', ({ plant, pressed, unplaced }) => {
    const done = plant ?? pressed;
    if (!friend || !done) return;
    const species = getSpecies(done.speciesId)?.name ?? 'plant';
    shell.toast({ text: finishedText(species, plant === null && unplaced === true), action: { label: HOME_LABEL, run: () => void leave() } });
  });
  driver.onChange((visiting) => {
    if (!friend) return;
    if (visiting) gardens?.refresh();
    else void leave();
  });
  shell.onUser(() => {
    if (friend && !shell.user().signedIn) void leave();
  });

  const handler: VisitHandler = { visit, active: () => friend !== null, leave };
  shell.visit.register(handler);
  return handler;
}
