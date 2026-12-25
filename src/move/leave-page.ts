import { APP_NAME } from '../core/app-name';
import { STORAGE_KEY } from '../core/persistence';
import { h } from '../ui/dom';
import { gardenFile, saveFile } from './file';
import { departure, MOVED_KEY, movedNote, type Departure } from './leave';
import { ADDRESS_MAX, packParcel, parcelToText } from './parcel';
import { AGAIN_HASH, GARDEN_HASH, isWord, MOVE_HASH, MOVE_HERE_HASH, readMessage, SEND_HASH, type Message } from './protocol';
import { gardenWords, sessionWords } from './words';

/**
 * The old address after the move (docs/systems/move.md › Leaving): hands the garden over and sends the
 * visitor on. It never changes or deletes the garden it keeps.
 */
const NEW_ORIGIN = new URL(__NEW_URL__).origin;
const NEW_NAME = new URL(__NEW_URL__).host;
const main = document.querySelector<HTMLElement>('main')!;

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const storage = browserStorage();
const garden = (): string | null => storage?.getItem(STORAGE_KEY) ?? null;

/** A home-screen or Dock app on Apple's systems: its storage is not the browser's. */
const appleApp = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true || (/^Apple/.test(navigator.vendor) && matchMedia('(display-mode: standalone)').matches);

function draw(heading: string, ...nodes: Array<Node | string | null>): void {
  const top = h('h1', { tabindex: -1 }, heading);
  main.replaceChildren(top, ...nodes.filter((n) => n !== null));
  top.focus({ preventScroll: true });
}

const go = (): void => location.replace(__NEW_URL__);
const save = (): void => {
  const raw = garden();
  if (raw !== null) void saveFile(gardenFile(raw, Date.now()), appleApp());
};
const saveRow = () =>
  h('div', {}, h('button.page-link', { type: 'button', 'data-act': 'save', onclick: save }, 'Save the garden to a file'), h('p.page-soft', {}, 'A copy to keep. At the new address, More › Garden data › Bring one back reads it.'));

function offer({ garden: state, asFile }: Extract<Departure, { kind: 'offer' }>): void {
  const now = Date.now();
  const under = state && sessionWords(state, now);
  const home = h('a', { href: __NEW_URL__ }, NEW_NAME);
  if (asFile) {
    draw(
      `${APP_NAME} has a new address`,
      h('p', {}, 'It now lives at ', home, '. Your garden comes with you', state ? `: ${gardenWords(state)}.` : '.', under ? ` ${under}` : ''),
      h('p', {}, 'An app on your home screen keeps a garden of its own, so this one travels as a file:'),
      h(
        'ol',
        {},
        h('li', {}, 'Save your garden. “Save to Files” is a good place.'),
        h('li', {}, `Open ${NEW_NAME} in Safari and add it to your home screen.`),
        h('li', {}, 'Open it from there, go to More › Garden data › Bring one back, and choose the file.'),
      ),
      h('button.page-seal', { type: 'button', 'data-act': 'save', onclick: save }, 'Save my garden'),
      h('p.page-soft', {}, 'The garden here stays as it is.'),
    );
    return;
  }
  draw(
    `${APP_NAME} has a new address`,
    state
      ? h('p', {}, 'It now lives at ', home, `. Your garden comes with you: ${gardenWords(state)}.`, under ? ` ${under}` : '')
      : h('p', {}, 'It now lives at ', home, '. The garden kept here could not be read, but you can save it to a file as it is.'),
    state ? h('button.page-seal', { type: 'button', 'data-act': 'move', onclick: openNew }, 'Take my garden along') : null,
    state ? h('p.page-soft', {}, 'It goes from this browser straight to the new page. Nothing is sent to a server, and the garden here stays as it is.') : null,
    saveRow(),
  );
}

/** Must run inside the click: the browser opens a window only then. */
function openNew(): void {
  if (!window.open(`${__NEW_URL__}${MOVE_HASH}`, '_blank')) return moveHere();
  draw(
    'Your garden is on its way',
    h('p', { role: 'status' }, 'The new address has opened in another tab. Please keep this one open for a moment.'),
    h('button.page-link', { type: 'button', 'data-act': 'here', onclick: moveHere }, 'Nothing there? Do it in this tab'),
    saveRow(),
  );
}

const moveHere = (): void => location.assign(`${__NEW_URL__}${MOVE_HERE_HASH}`);

/** The new address asked in this very tab: back at once, with the garden in the part of the address no server sees. */
async function sendBack(word: string): Promise<void> {
  const parcel = storage && packParcel(storage, { secrets: false });
  if (!parcel) return go();
  const text = await parcelToText(parcel);
  if (text.length <= ADDRESS_MAX) return location.replace(`${__NEW_URL__}${GARDEN_HASH}${word}.${text}`);
  draw('Your garden is a big one', h('p', {}, 'It does not fit through this way. Please take it along as a file.'), saveRow(), h('p', {}, h('a', { href: __NEW_URL__ }, `Open ${NEW_NAME}`)));
}

window.addEventListener('message', (e: MessageEvent) => {
  if (e.origin !== NEW_ORIGIN || !e.source) return;
  const m = readMessage(e.data);
  if (m?.sprout === 'ready') {
    const answer: Message = { sprout: 'garden', parcel: storage && packParcel(storage, { secrets: true }) };
    (e.source as Window).postMessage(answer, NEW_ORIGIN);
  } else if (m?.sprout === 'arrived') {
    const raw = garden();
    if (m.outcome === 'moved' && raw !== null) {
      try {
        storage?.setItem(MOVED_KEY, movedNote(raw, Date.now()));
      } catch {
        // full: this page is shown again next time, which harms nothing
      }
    }
    draw(
      m.outcome === 'moved' ? 'Your garden has moved' : 'Nothing was moved',
      h('p', {}, m.outcome === 'moved' ? 'It is open in the other tab. You can close this one.' : 'You kept the garden at the new address. This one is still here, and you can bring it another time.'),
      h('p', {}, h('a', { href: __NEW_URL__ }, `Open ${NEW_NAME}`)),
      h('p.page-soft', {}, 'If you had this page in your bookmarks, please save the new address instead.'),
    );
  }
});

// the new worker loads every old app again, and asks first which pages are this one (public/sw.js)
navigator.serviceWorker?.addEventListener('message', (e) => e.ports[0]?.postMessage(true));
navigator.serviceWorker?.startMessages();

function start(): void {
  const { hash } = location;
  if (hash) history.replaceState(null, '', location.pathname);
  if (hash.startsWith(SEND_HASH) && isWord(hash.slice(SEND_HASH.length))) return void sendBack(hash.slice(SEND_HASH.length));
  const d = departure(garden(), storage?.getItem(MOVED_KEY) ?? null, { now: Date.now(), again: hash === AGAIN_HASH, asFile: appleApp() });
  if (d.kind === 'go') return go();
  if (d.kind === 'none') return draw('There is no garden here', h('p', {}, 'This browser has none at the old address. If you studied in another browser, or from your home screen, open this page there.'), h('a.page-seal', { href: __NEW_URL__ }, `Open ${NEW_NAME}`));
  offer(d);
}
start();
addEventListener('hashchange', start);
