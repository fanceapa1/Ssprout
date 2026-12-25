import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_KEY } from '../account/account-store';
import { SENT_CODES_KEY } from '../account/friends';
import { LOCAL_ONLY_KEY } from '../account/index';
import { WANTED_KEY } from '../account/lifecycle';
import { BACKUP_PREFIX, type BackupStorage } from '../core/backup';
import { importState, STORAGE_KEY } from '../core/persistence';
import { createRng } from '../core/rng';
import { remainingMs } from '../core/session';
import { createDefaultState, type GardenState } from '../core/state';
import { makePlant, makePressed, makeSession, mergeWorld, MIN, T0 } from '../core/testing';
import { buildHistory } from '../dev/fill-history';
import { VIEW_KEY } from '../ui/calendar';
import { ARRIVED_KEY, bringsNews, planArrival, settle } from './arrive';
import { gardenFile } from './file';
import { departure, movedNote } from './leave';
import { ADDRESS_MAX, packParcel, parcelFromText, parcelToText, PLAIN_KEYS, readParcel, SECRET_KEYS } from './parcel';
import { answerTo, ARRIVING, isWord, newWord } from './protocol';
import { gardenWords, sessionWords, studyTime } from './words';

const NOW = T0 + 10 * MIN;
const opts = { now: NOW, world: mergeWorld };

function storage(initial: Record<string, string> = {}, room = Infinity): BackupStorage & { all(): Record<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem(k, v) {
      const size = [...map].reduce((n, [key, value]) => n + (key === k ? 0 : value.length), v.length);
      if (size > room) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    all: () => Object.fromEntries(map),
  };
}
const garden = (over: Partial<GardenState> = {}): GardenState => ({ ...createDefaultState(T0 - 90 * MIN), ...over });
const running = garden({ plants: [makePlant({ slotId: 'm1' })], session: makeSession({ id: 'session-9', slotId: 'm2' }), stats: { totalMinutes: 25, completed: 1, cancelled: 0 } });
const parcel = (g: GardenState, keys: Record<string, string> = {}) => ({ v: 1 as const, garden: JSON.stringify(g), keys });

describe('what travels', () => {
  it('the garden letter for letter and the known keys, the secret ones only when asked', () => {
    const text = JSON.stringify(running);
    const from = storage({ [STORAGE_KEY]: text, [ACCOUNT_KEY]: 'token', [VIEW_KEY]: 'week', [`${BACKUP_PREFIX}1`]: 'x', 'studysprout:corrupt:1': 'y' });
    expect(packParcel(from, { secrets: false })).toEqual({ v: 1, garden: text, keys: { [VIEW_KEY]: 'week' } });
    expect(packParcel(from, { secrets: true })!.keys).toEqual({ [VIEW_KEY]: 'week', [ACCOUNT_KEY]: 'token' });
    expect(packParcel(storage(), { secrets: true })).toBeNull();
  });

  it('names the keys the app really uses', () => {
    const timer = readFileSync(resolve('src/ui/session/timer.ts'), 'utf8');
    expect(timer).toContain(`'${PLAIN_KEYS[1]}'`);
    expect(PLAIN_KEYS).toEqual([VIEW_KEY, 'studysprout:running', LOCAL_ONLY_KEY, WANTED_KEY]);
    expect(SECRET_KEYS).toEqual([ACCOUNT_KEY, SENT_CODES_KEY]);
  });

  it('comes back from its text the same, zipped or not, with any letters in it', async () => {
    const p = parcel(garden({ log: [], plants: [makePlant({ taskName: 'Größe, 漢字, 🌱' })] }), { [VIEW_KEY]: 'month' });
    for (const gzip of [true, false]) {
      const text = await parcelToText(p, gzip);
      expect(text).toMatch(/^[zp][A-Za-z0-9_-]+$/);
      expect(await parcelFromText(text)).toEqual(p);
    }
  });

  it('refuses a text that was cut or changed, and another shape', async () => {
    const text = await parcelToText(parcel(running));
    for (const bad of [text.slice(0, -9), `p${text.slice(1)}`, 'z', '', 'x123', `${text.slice(0, 40)}AAAA${text.slice(44)}`]) expect(await parcelFromText(bad), bad.slice(0, 20)).toBeNull();
    for (const bad of [null, 'x', {}, { v: 2, garden: '', keys: {} }, { v: 1, garden: 3, keys: {} }, { v: 1, garden: '' }]) expect(readParcel(bad)).toBeNull();
    expect(readParcel({ v: 1, garden: 'g', keys: { 'studysprout:v1': 'evil', other: 'x', [VIEW_KEY]: 'day', [LOCAL_ONLY_KEY]: 1 } })).toEqual({ v: 1, garden: 'g', keys: { [VIEW_KEY]: 'day' } });
  });

  it('three years of heavy use fit an address many times over', async () => {
    const log = buildHistory(createRng(3), [{ id: 'violet', tier: 1 }], { now: T0, days: 3 * 365 });
    const p = parcel(garden({ log, plants: log.slice(0, 200).map((e, i) => makePlant({ id: e.id, slotId: `s${i}` })) }));
    const text = await parcelToText(p);
    expect(p.garden.length).toBeGreaterThan(400_000);
    expect(text.length).toBeLessThan(ADDRESS_MAX / 4);
    expect(await parcelFromText(text)).toEqual(p);
  });
});

describe('arriving', () => {
  it('an empty address takes the garden, the running session to the millisecond, and the notes it has none of', () => {
    const to = storage({ [VIEW_KEY]: 'day', [STORAGE_KEY]: JSON.stringify(garden({ tips: { widget: 'seen' } })) });
    const p = parcel(running, { [VIEW_KEY]: 'week', 'studysprout:running': 'session-9' });
    const a = planArrival(to, p, opts);
    expect(a.kind).toBe('take');
    if (a.kind !== 'take') return;
    expect(settle(to, p, a.theirs, NOW)).toBe(true);
    const kept = JSON.parse(to.getItem(STORAGE_KEY)!) as GardenState;
    expect(kept).toEqual(running);
    expect(remainingMs(kept.session!, NOW)).toBe(15 * MIN);
    expect(to.all()).toMatchObject({ [VIEW_KEY]: 'day', 'studysprout:running': 'session-9', [ARRIVED_KEY]: String(NOW) });
    expect(Object.keys(to.all()).some((k) => k.startsWith(BACKUP_PREFIX))).toBe(false);
  });

  it('a second time brings nothing, also after the session went on, ended or was renamed here', () => {
    const at = (here: GardenState) => planArrival(storage({ [STORAGE_KEY]: JSON.stringify(here), [ARRIVED_KEY]: String(NOW) }), parcel(running), opts).kind;
    const s = running.session!;
    expect(at(running)).toBe('same');
    expect(at({ ...running, session: { ...s, pausedAt: NOW, taskName: 'Other' } })).toBe('same');
    expect(at({ ...running, session: null, plants: [...running.plants, makePlant({ id: s.id, slotId: 'm2' })] })).toBe('same');
    expect(at({ ...running, plants: [], pressed: [makePressed({ id: 'p1-2' })] })).toBe('same');
  });

  it('news from the old address is asked about, together or not', () => {
    const later = { ...running, session: null, plants: [...running.plants, makePlant({ id: 'session-9', slotId: 'm2' }), makePlant({ id: 'new', slotId: 'm3' })] };
    const a = planArrival(storage({ [STORAGE_KEY]: JSON.stringify(running) }), parcel(later), opts);
    expect(a.kind === 'choose' && a.together?.plants.map((p) => p.id).sort()).toEqual(['new', 'p1', 'session-9']);
  });

  it('a garden of its own here is never replaced without asking; both together keep every plant and session', () => {
    const here = garden({ createdAt: T0, plants: [makePlant({ id: 'mine', slotId: 'm3' })], session: makeSession({ id: 'session-2', slotId: 'm3', startedAt: T0 + MIN }) });
    const to = storage({ [STORAGE_KEY]: JSON.stringify(here) });
    const a = planArrival(to, parcel(running), opts);
    expect(a.kind).toBe('choose');
    if (a.kind !== 'choose') return;
    expect([a.here.plants.length, a.theirs.plants.length]).toEqual([1, 1]);
    expect(a.together!.plants.map((p) => p.id).sort()).toEqual(['mine', 'p1']);
    expect([a.together!.session!.id, a.together!.waiting.map((s) => s.id)]).toEqual(['session-2', ['session-9']]);
    expect(JSON.parse(to.getItem(STORAGE_KEY)!)).toEqual(here); // planning writes nothing
    settle(to, parcel(running), a.together!, NOW);
    expect(JSON.parse(to.getItem(`${BACKUP_PREFIX}${NOW}`)!)).toEqual(here);
  });

  it('a plan deleted here does not come back; one made at the old address since does', () => {
    const plan = (id: string, createdAt: number) => ({ id, createdAt }) as GardenState['schedules'][number];
    expect(bringsNews(garden(), garden({ schedules: [plan('a', T0)] }), T0 + 1)).toBe(false);
    expect(bringsNews(garden(), garden({ schedules: [plan('a', T0 + 2)] }), T0 + 1)).toBe(true);
  });

  it('refuses a garden it cannot read and says why', () => {
    const kind = (text: string) => {
      const a = planArrival(storage(), { v: 1, garden: text, keys: {} }, opts);
      return a.kind === 'bad' && a.error.code;
    };
    expect([kind('{'), kind('[]'), kind(JSON.stringify({ ...running, version: 99 }))]).toEqual(['invalid-json', 'not-a-garden', 'unsupported-version']);
  });

  it('without room nothing changes here', () => {
    const here = JSON.stringify(garden({ plants: [makePlant()] }));
    const to = storage({ [STORAGE_KEY]: here }, here.length + 50);
    expect(settle(to, parcel(running), running, NOW)).toBe(false);
    expect(to.all()).toEqual({ [STORAGE_KEY]: here });
    const empty = storage({}, 100);
    expect(settle(empty, parcel(running), running, NOW)).toBe(false);
    expect(empty.all()).toEqual({});
  });
});

describe('leaving', () => {
  const raw = JSON.stringify(running);
  const ask = (text: string | null, moved: string | null = null, more = {}) => departure(text, moved, { now: NOW, again: false, asFile: false, ...more });

  it('without a garden the visitor goes straight on', () => {
    expect(ask(null).kind).toBe('go');
    expect(ask(null, null, { again: true }).kind).toBe('none');
    expect(ask(JSON.stringify(garden({ tips: { widget: 'seen' } }))).kind).toBe('go');
  });

  it('a garden is offered until all of it has moved, and again when asked or changed', () => {
    const note = movedNote(raw, NOW);
    expect(ask(raw).kind).toBe('offer');
    expect(ask(raw, note).kind).toBe('go');
    expect(ask(raw, note, { again: true }).kind).toBe('offer');
    expect(ask(raw.replace('Biology', 'Botany'), note).kind).toBe('offer');
    expect(ask(raw, 'nonsense').kind).toBe('offer');
  });

  it('a home-screen app gets the file, also after a move', () => {
    expect(ask(raw, movedNote(raw, NOW), { asFile: true })).toMatchObject({ kind: 'offer', asFile: true });
  });

  it('an unreadable garden is offered as it is', () => {
    expect(ask('{"half')).toEqual({ kind: 'offer', garden: null, asFile: false });
    expect(gardenFile('{"half', NOW).text).toBe('{"half');
  });

  it('the file is the one Bring one back reads', () => {
    const read = importState(gardenFile(raw, NOW).text, { now: NOW });
    expect(read.ok && read.state).toEqual(running);
  });
});

describe('the word between the two addresses', () => {
  it('lets only the answer to this tab in', () => {
    const word = newWord();
    expect(isWord(word)).toBe(true);
    expect(answerTo(word, `${word}.zabc`)).toBe('zabc');
    for (const [asked, body] of [[null, `${word}.z`], [word, `${newWord()}.z`], [word, 'z'], [word, ''], ['', '.z']] as const) expect(answerTo(asked, body)).toBeNull();
  });
  it('knows its own addresses from any other', () => {
    expect(['#move', '#move=here', '#garden=x'].every((h) => ARRIVING.test(h))).toBe(true);
    expect(['', '#', '#moved', '#more', '#gardens'].some((h) => ARRIVING.test(h))).toBe(false);
  });
});

describe('the words', () => {
  it('says what is in a garden', () => {
    expect(gardenWords(garden())).toBe('no plants yet');
    expect(gardenWords(garden({ plants: [makePlant()], pressed: [makePressed(), makePressed({ seed: 4 })], stats: { totalMinutes: 560, completed: 9, cancelled: 0 } }))).toBe('1 plant, 2 pressed flowers, 9 h 20 min of study');
    expect([studyTime(45), studyTime(120)]).toEqual(['45 min', '2 h']);
  });
  it('says what is under way', () => {
    expect(sessionWords(garden(), NOW)).toBeNull();
    expect(sessionWords(running, NOW)).toBe('A session is running, with 15 min left. It keeps its time.');
    expect(sessionWords(running, NOW + 60 * MIN)).toBe('A session has just ended, and its plant is waiting for you there.');
    expect(sessionWords({ ...running, session: { ...running.session!, pausedAt: NOW } }, NOW)).toBe('1 paused session comes along too.');
  });
});
