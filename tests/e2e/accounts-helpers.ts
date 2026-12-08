import type { Browser, BrowserContext, Page } from '@playwright/test';
import type { GardenState } from '../../src/core/state';
import type { ApiResult, GardenPull, GardenPush } from '../../src/account/api';
import type { Claimed, Me } from '../../src/account/wire';
import { expect, openDev, test as base } from './fixtures';
import { calmUiMotion } from './ui-helpers';

export { expect };

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: run account specs with npm run e2e:accounts`);
  return value;
};

/** The API's origin, as the account servers are started (playwright.config.ts). */
export const apiUrl = (): string => `http://127.0.0.1:${env('E2E_API_PORT')}`;

export interface User {
  name: string;
  password: string;
}

export interface GardenSummary {
  logIds: string[];
  plantIds: string[];
  focusedMinutes: number;
  completed: number;
}

/** What assertions compare: the log, the plants and the focused minutes of a garden document. */
export function summarise(state: GardenState): GardenSummary {
  return {
    logIds: state.log.map((e) => e.id),
    plantIds: state.plants.map((p) => p.id),
    focusedMinutes: state.stats.totalMinutes,
    completed: state.stats.completed,
  };
}

/** The value of a call that must have succeeded; the failure is printed when it did not. */
export function ok<T>(result: ApiResult<T>): T {
  if (result.kind !== 'ok') throw new Error(`expected an ok result, got ${JSON.stringify(result)}`);
  return result.value;
}

/** An unsigned 32-bit FNV-1a hash: stable names and addresses from a test id, no clock or random. */
function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** A fake client address per device, so each has its own rate-limit budget (the server trusts one proxy hop). */
const addressOf = (key: string): string => {
  const h = fnv(key);
  return `10.${(h >>> 16) & 255}.${(h >>> 8) & 255}.${h & 255}`;
};

/** One browser "device": its own context (storage) on the accounts site, with `sprout.account` ready. */
export class Device {
  constructor(
    readonly context: BrowserContext,
    readonly page: Page,
    readonly label: string,
  ) {}

  status() {
    return this.page.evaluate(() => window.sprout!.account!.status());
  }
  create(deviceName?: string) {
    return this.page.evaluate((n) => window.sprout!.account!.create(n), deviceName);
  }
  claim(user: User): Promise<ApiResult<Claimed>> {
    return this.page.evaluate((u) => window.sprout!.account!.claim(u.name, u.password), user);
  }
  signIn(user: User) {
    return this.page.evaluate((u) => window.sprout!.account!.signIn(u.name, u.password), user);
  }
  signOut() {
    return this.page.evaluate(() => window.sprout!.account!.signOut());
  }
  me(): Promise<ApiResult<Me>> {
    return this.page.evaluate(() => window.sprout!.account!.me());
  }
  pull(): Promise<ApiResult<GardenPull>> {
    return this.page.evaluate(() => window.sprout!.account!.pullGarden());
  }
  push(ifMatch?: number | '*'): Promise<ApiResult<GardenPush>> {
    return this.page.evaluate((m) => window.sprout!.account!.pushGarden(m), ifMatch);
  }
  /** Run the sync engine now and wait for it to finish; null when this device's engine is held off (`manual`). */
  sync() {
    return this.page.evaluate(() => window.sprout!.account!.sync());
  }
  syncStatus() {
    return this.page.evaluate(() => window.sprout!.account!.syncStatus());
  }
  /** Wait until no sync is running; the engine's status then */
  settled() {
    return this.page.evaluate(() => window.sprout!.account!.settled());
  }
  /** The first-run lifecycle's status (U11): silent creation, the held account of a sign-in */
  lifecycle() {
    return this.page.evaluate(() => window.sprout!.account!.lifecycle!.status());
  }
  /** Wait until no account is being created, then until no sync runs: the garden is where it goes */
  async backedUp() {
    await this.page.evaluate(() => window.sprout!.account!.lifecycle!.settled());
    return this.settled();
  }
  /** The sheet's "two gardens" part (ADR 0411) */
  meet() {
    return this.sheet().locator('[data-part="meet"]');
  }

  /** The "Garden & sign-in" sheet (ADR 0412): the Garden data dialog, grown when accounts are on. */
  sheet() {
    return accountSheet(this.page);
  }
  /** Open the sheet from the garden's corner tools, once the account layer has renamed the entry. */
  async openSheet() {
    await this.page.locator('.menu').getByRole('button', { name: ENTRY }).click();
    await expect(this.sheet()).toBeVisible();
    await expect(this.sheet().locator('.title')).toHaveText(ENTRY);
  }
  /** The sheet's status line, as the person reads it. */
  statusLine() {
    return this.sheet().locator('.acct-status-text');
  }

  /** Study one short session to the end on the dev clock (no waiting); returns its log id. */
  study(minutes = 25): Promise<string> {
    return this.page.evaluate((m) => {
      const s = window.sprout!;
      if (!s.start(m)) throw new Error('no session could start');
      const plant = s.completeSession();
      if (!plant) throw new Error('the session did not complete');
      return plant.id;
    }, minutes);
  }

  /** Replace this device's garden with a pulled document (what the sync engine will do with a merge). */
  adopt(doc: GardenState): Promise<boolean> {
    return this.page.evaluate((d) => window.sprout!.importState(JSON.stringify(d)).ok, doc);
  }

  /** Pull, require a changed garden and adopt it; returns its revision. */
  async pullAndAdopt(): Promise<number> {
    const pulled = ok(await this.pull());
    if (!pulled.changed) throw new Error('nothing to adopt: the garden was not changed');
    expect(await this.adopt(pulled.doc as GardenState), 'the pulled garden is valid here').toBe(true);
    return pulled.revision;
  }

  async garden(): Promise<GardenSummary> {
    return summarise(await this.page.evaluate(() => window.sprout!.state()));
  }

  /** The device token, read from storage: for proving what the server does with it, never shown. */
  token(): Promise<string | null> {
    return this.page.evaluate(() => {
      const raw = localStorage.getItem('studysprout:account');
      return raw === null ? null : ((JSON.parse(raw) as { token?: string }).token ?? null);
    });
  }
}

const SYNC_LOCK = 'studysprout-sync'; // src/account/sync.ts
const ENTRY = 'Garden & sign-in'; // src/ui/account-sheet.ts

export const accountSheet = (page: Page) => page.locator('dialog[data-dialog="data"]');

/** Hold the sync engine's Web Lock from another page of the context, so its engine never becomes leader. */
async function holdSyncLock(context: BrowserContext): Promise<void> {
  const holder = await context.newPage();
  await holder.goto('./sw.js');
  await holder.evaluate((name) => new Promise<void>((held) => void navigator.locks.request(name, () => (held(), new Promise<never>(() => {})))), SYNC_LOCK);
}

export interface DeviceOptions {
  label?: string;
  /** keep the sync engine from running, so only the test's own pull and push touch the server */
  manual?: boolean;
}

async function openDevice(browser: Browser, label: string, key: string, manual: boolean, problems: string[]): Promise<Device> {
  const context = await browser.newContext();
  const address = addressOf(key);
  await context.route(`${apiUrl()}/**`, (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': address } }));
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(`${label} pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(`${label} console: ${msg.text()}`);
  });
  if (manual) await holdSyncLock(context);
  await calmUiMotion(page);
  await openDev(page, 'fixtures&uitime=0.02&accounts');
  await page.waitForFunction(() => window.sprout!.account !== undefined);
  await expect(page.locator('.menu').getByRole('button', { name: ENTRY })).toHaveCount(1);
  await page.evaluate((seed) => window.sprout!.seed(seed), fnv(key) % 1_000_000);
  return new Device(context, page, label);
}

interface AccountFixtures {
  /** a fresh user: a sign-in name and a password the server accepts, unique to this test and attempt */
  newUser: () => User;
  /** open another device (a new browser context); closed after the test, which fails on a page error */
  device: (options?: DeviceOptions) => Promise<Device>;
}

/**
 * `test` for account specs. Names, passwords, device addresses and garden seeds all derive from
 * the test's id and retry number, so the one in-memory API serves every test without a reset.
 */
export const test = base.extend<AccountFixtures>({
  newUser: async ({}, use, info) => {
    let count = 0;
    const id = info.testId.replace(/[^a-z0-9]/g, '').slice(-10);
    await use(() => {
      const n = `${info.retry}${String.fromCharCode(97 + count++)}`;
      return { name: `e2e-${id}-${n}`, password: `lantern pond ${id} willow ${n}` };
    });
  },
  device: async ({ browser }, use, info) => {
    const opened: Device[] = [];
    const problems: string[] = [];
    await use(async ({ label = String.fromCharCode(65 + opened.length), manual = false } = {}) => {
      const d = await openDevice(browser, label, `${info.testId}:${info.retry}:${label}`, manual, problems);
      opened.push(d);
      return d;
    });
    await Promise.all(opened.map((d) => d.context.close()));
    expect(problems, 'devices logged errors').toEqual([]);
  },
});
