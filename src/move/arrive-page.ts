import '../site/page.css';
import { APP_NAME } from '../core/app-name';
import type { BackupStorage } from '../core/backup';
import type { GardenState } from '../core/state';
import { mergeWorld } from '../scenery/merge-world';
import { h } from '../ui/dom';
import { planArrival, settle, type Arrival, type Choice } from './arrive';
import { tellOtherTabs } from './channel';
import { gardenFile, saveFile } from './file';
import { parcelFromText, readParcel, type Parcel } from './parcel';
import { AGAIN_HASH, answerTo, GARDEN_HASH, MOVE_HASH, newWord, readMessage, SEND_HASH, type Message, type Outcome } from './protocol';
import { gardenWords, sessionWords } from './words';

/** This tab's question to the old address, kept while it is away there. */
const ASKED_KEY = 'studysprout:asked';
const ASK_EVERY_MS = 500;
const ASK_FOR_MS = 6000;
const OLD_ORIGIN = new URL(__OLD_URL__).origin;

/**
 * Takes in a garden from the old address before the app reads its storage (docs/systems/move.md ›
 * Arriving). Resolves when the app may start; never, when the tab is on its way to the old address.
 */
export async function receive(): Promise<void> {
  const hash = location.hash;
  // at once, so the garden is not in the history or in a copied address
  history.replaceState(null, '', location.pathname + location.search);
  const page = openPage();
  try {
    const parcel = hash.startsWith(GARDEN_HASH) ? await fromAddress(hash.slice(GARDEN_HASH.length)) : hash === MOVE_HASH ? await fromOpener() : null;
    if (parcel === 'none') return;
    if (parcel === 'bad') return await page.failed('It was cut short on the way.');
    if (parcel === null) return await fetchHere();
    await takeIn(parcel, page);
  } finally {
    page.close();
  }
}

// ── the two ways ──────────────────────────────────────────────────────────────────────────────────

const post = (message: Message): void => (window.opener as Window | null)?.postMessage(message, OLD_ORIGIN);

/** The window that opened this one is asked until it answers; null when there is none or it stays silent. */
function fromOpener(): Promise<Parcel | 'none' | 'bad' | null> {
  if (!window.opener) return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (value: Parcel | 'none' | 'bad' | null): void => {
      clearInterval(again);
      clearTimeout(stop);
      window.removeEventListener('message', hear);
      resolve(value);
    };
    const hear = (e: MessageEvent): void => {
      if (e.origin !== OLD_ORIGIN || e.source !== window.opener) return;
      const m = readMessage(e.data);
      if (m?.sprout === 'garden') done(m.parcel === null ? 'none' : (readParcel(m.parcel) ?? 'bad'));
    };
    window.addEventListener('message', hear);
    const ask = (): void => post({ sprout: 'ready' });
    const again = setInterval(ask, ASK_EVERY_MS);
    const stop = setTimeout(() => done(null), ASK_FOR_MS);
    ask();
  });
}

/** In this tab: to the old address and back, with a word only this tab knows. */
function fetchHere(): Promise<never> {
  const word = newWord();
  sessionStorage.setItem(ASKED_KEY, word);
  location.replace(`${__OLD_URL__}${SEND_HASH}${word}`);
  return new Promise(() => undefined);
}

async function fromAddress(body: string): Promise<Parcel | 'bad'> {
  const asked = sessionStorage.getItem(ASKED_KEY);
  sessionStorage.removeItem(ASKED_KEY);
  const text = answerTo(asked, body);
  return (text === null ? null : await parcelFromText(text)) ?? 'bad';
}

// ── taking it in ──────────────────────────────────────────────────────────────────────────────────

async function takeIn(parcel: Parcel, page: Page): Promise<void> {
  const storage: BackupStorage = window.localStorage;
  const arrival = planArrival(storage, parcel, { now: Date.now(), world: mergeWorld() });
  const tell = (outcome: Outcome): void => post({ sprout: 'arrived', outcome });
  if (arrival.kind === 'bad') return page.failed(arrival.error.code === 'unsupported-version' ? `It was kept by a newer version of ${APP_NAME} than this one.` : 'It could not be read.');
  if (arrival.kind === 'same') return tell('moved');
  let garden = arrival.theirs;
  if (arrival.kind === 'choose') {
    const choice = await page.choose(arrival);
    if (choice === 'here') return tell('kept');
    if (choice === 'together') garden = arrival.together!;
  }
  if (!settle(storage, parcel, garden, Date.now())) return page.failed('This browser has no room to keep it here.');
  tellOtherTabs();
  tell('moved');
}

// ── what the person sees meanwhile ────────────────────────────────────────────────────────────────

interface Page {
  choose(arrival: Extract<Arrival, { kind: 'choose' }>): Promise<Choice>;
  /** resolves when the person goes on without it */
  failed(why: string): Promise<void>;
  close(): void;
}

function openPage(): Page {
  const main = h('main.page.page-over', { id: 'move' }, h('p', { role: 'status' }, 'Bringing your garden over…'));
  document.body.append(main);
  const title = document.title;
  const draw = (heading: string, ...nodes: Array<Node | string>): void => {
    const top = h('h1', { tabindex: -1 }, heading);
    main.replaceChildren(h('div', {}, top, ...nodes)); // one column, as on the pages of their own
    document.title = `${heading} · ${APP_NAME}`;
    top.focus({ preventScroll: true });
  };
  return {
    choose: ({ here, theirs, together }) =>
      new Promise((resolve) => {
        const option = (choice: Choice, look: string, label: string, text: string, ...more: Node[]) =>
          h('div.page-choice', {}, h('button', { type: 'button', class: look, 'data-choice': choice, onclick: () => resolve(choice) }, label), h('p.page-soft', {}, text), ...more);
        const line = (g: GardenState) => [gardenWords(g), sessionWords(g, Date.now()) ? (g.session?.pausedAt === null ? 'a session running' : 'a session waiting') : null].filter(Boolean).join(', ');
        const copy = h('button.page-link', { type: 'button', onclick: () => void saveFile(gardenFile(JSON.stringify(here), Date.now()), true) }, 'Save the garden here to a file first');
        draw(
          'There are two gardens',
          h('p', {}, 'You already have a garden at this address. What should happen with the one from the old address?'),
          h('dl.page-gardens', {}, h('dt', {}, 'Here'), h('dd', {}, line(here)), h('dt', {}, 'Old address'), h('dd', {}, line(theirs))),
          together
            ? option('together', 'page-seal', 'Put them together', 'Keeps every plant and every session of both. If two plants share a spot, the older one goes to your pressed flowers. If two sessions are running, one of them waits, paused.')
            : '',
          option('here', 'page-link', 'Keep the garden here', 'The other one stays at the old address, and you can bring it another time.'),
          option('theirs', 'page-link', 'Use the one from the old address', 'It takes the place of the garden here.', copy),
        );
      }),
    failed: (why) =>
      new Promise((resolve) =>
        draw(
          "The garden didn't arrive",
          h('p', {}, `${why} Nothing has changed here, and your garden is still at the old address.`),
          h('a.page-seal', { href: `${__OLD_URL__}${AGAIN_HASH}` }, 'Try again'),
          h('p.page-soft', {}, 'You can also save it to a file there, and bring it back here under More, Garden data.'),
          h('button.page-link', { type: 'button', onclick: () => resolve() }, `Open ${APP_NAME} without it`),
        ),
      ),
    close() {
      main.remove();
      document.title = title;
    },
  };
}
