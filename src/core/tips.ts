import { hasBreaks } from './plans';
import type { Action, GardenState } from './state';

/**
 * Onboarding hints (SPEC §7). A tip shows while it is relevant and not yet retired; it is retired
 * the first time the gardener uses that mechanism. Retired tips stay listed behind the ⓘ.
 */

export type TipId =
  | 'task'
  | 'duration'
  | 'plan'
  | 'placement'
  | 'swap'
  | 'notifications'
  | 'keep-open'
  | 'widget'
  | 'bell'
  | 'pressed'
  | 'sound'
  | 'switch'
  | 'schedule'
  | 'name-garden';

/** Facts the state alone cannot tell (supplied by the UI). */
export interface TipContext {
  /** Some compatible slot for the species being placed is occupied. Default: the garden has plants. */
  swapAvailable?: boolean;
  /** The floating widget (Document PiP) is supported. Default true. */
  widgetSupported?: boolean;
  /** The plan chosen for the next session has breaks. Default true. */
  breaks?: boolean;
  /** This browser can show notifications. Default true. */
  notificationsSupported?: boolean;
  /** The account layer is on: its tips exist (listed behind the ⓘ). Default false. */
  accounts?: boolean;
  /** The person has an account: the garden is not on this device alone. Default false. */
  signedUp?: boolean;
  /** The account layer offers naming this garden (unnamed, not "this device only"). Default false. */
  naming?: boolean;
}

interface ResolvedContext {
  swapAvailable: boolean;
  widgetSupported: boolean;
  breaks: boolean;
  notificationsSupported: boolean;
  accounts: boolean;
  naming: boolean;
}

/** The naming tip's threshold (plan §2.4): the third finished session or 60 focused minutes. */
export const NAME_TIP_SESSIONS = 3;
export const NAME_TIP_MINUTES = 60;

/** The garden has grown enough for the naming tip (stats count history from before the log too). */
export const grownEnoughToName = (s: GardenState): boolean => s.stats.completed >= NAME_TIP_SESSIONS || s.stats.totalMinutes >= NAME_TIP_MINUTES;

export interface TipDef {
  id: TipId;
  /** the control this tip sits next to (for the UI to anchor it) */
  anchor: string;
  copy: string;
  /** the one thing the note itself can do, in its own words (the UI does it) */
  action?: string;
  relevant(state: GardenState, ctx: ResolvedContext): boolean;
  /** only some builds have it (default: always) */
  exists?(ctx: ResolvedContext): boolean;
}

const idle = (s: GardenState) => s.session === null;

/** Registry order = the order of the start flow, then the session, then the garden. */
export const TIPS: readonly TipDef[] = [
  {
    id: 'task',
    anchor: 'task',
    copy: 'Your plant will carry this name.',
    relevant: idle,
  },
  {
    id: 'duration',
    anchor: 'duration',
    copy: 'Longer sessions can grow more kinds of plants.',
    relevant: idle,
  },
  {
    id: 'plan',
    anchor: 'plan',
    copy: 'Breaks start and end by themselves. Your plant is watered for you.',
    relevant: (s, ctx) => idle(s) && ctx.breaks,
  },
  {
    id: 'placement',
    anchor: 'garden',
    copy: 'Pick a circle. That is where your plant will grow.',
    relevant: idle,
  },
  {
    id: 'swap',
    anchor: 'garden',
    copy: 'You can replant a blue square. The old plant is pressed and kept.',
    relevant: (s, ctx) => idle(s) && ctx.swapAvailable,
  },
  {
    id: 'notifications',
    // `length` is there once a time is chosen: the browser asks at Begin, soon after (ADR 0455)
    anchor: 'length',
    copy: 'We will ask once if we may tell you about breaks and the end.',
    relevant: (s) => idle(s) && s.settings.notifications === 'unasked',
    exists: (ctx) => ctx.notificationsSupported,
  },
  {
    // an iPhone's Safari tab has no notifications: the note promises only what is true
    id: 'keep-open',
    anchor: 'length',
    copy: 'Keep this page open to see when it ends.',
    relevant: idle,
    exists: (ctx) => !ctx.notificationsSupported,
  },
  {
    id: 'widget',
    anchor: 'widget',
    copy: 'Keep the timer on top of your other windows.',
    relevant: (s, ctx) => s.session !== null && ctx.widgetSupported,
  },
  {
    // offered once: in the first session, while the bell is off
    id: 'bell',
    anchor: 'bell',
    copy: 'A soft bell can ring at breaks and at the end.',
    action: 'Turn it on',
    relevant: (s) => s.session !== null && s.log.length === 0 && s.waiting.length === 0 && !s.settings.bell,
  },
  {
    id: 'switch',
    anchor: 'switch',
    copy: 'Switch any time. The other plant waits for you.',
    relevant: (s) => s.waiting.length > 0,
  },
  {
    id: 'pressed',
    anchor: 'herbarium',
    copy: 'Plants you replaced are kept here.',
    relevant: (s) => s.pressed.length > 0,
  },
  {
    id: 'schedule',
    anchor: 'schedule-add',
    copy: 'Plan a time to study. It will wait for you in the garden.',
    // once the gardener knows a session (a first bloom), and only while nothing is planned
    relevant: (s) => s.schedules.length === 0 && s.log.some((e) => e.outcome === 'completed'),
  },
  {
    id: 'sound',
    anchor: 'sound',
    copy: 'Garden sounds are off at first.',
    // the first visit is about starting: nothing about sound until one session is done
    relevant: (s) => s.stats.completed > 0,
  },
  {
    // accounts only (ADR 0400): never during a session, retired once it has had its moment
    id: 'name-garden',
    anchor: 'account',
    copy: 'Sign up to save your garden and open it on any device.',
    relevant: (s, ctx) => ctx.naming && s.session === null && grownEnoughToName(s),
    exists: (ctx) => ctx.accounts,
  },
];

export const TIP_IDS: readonly TipId[] = TIPS.map((t) => t.id);

export function getTip(id: string): TipDef | undefined {
  return TIPS.find((t) => t.id === id);
}

export function isRetired(state: Pick<GardenState, 'tips'>, id: string): boolean {
  return state.tips[id] === 'seen';
}

const resolve = (state: GardenState, ctx: TipContext = {}): ResolvedContext => ({
  swapAvailable: ctx.swapAvailable ?? state.plants.length > 0,
  widgetSupported: ctx.widgetSupported ?? true,
  breaks: ctx.breaks ?? true,
  notificationsSupported: ctx.notificationsSupported ?? true,
  accounts: ctx.accounts ?? false,
  naming: (ctx.accounts ?? false) && (ctx.naming ?? false),
});

const exists = (t: TipDef, c: ResolvedContext): boolean => t.exists?.(c) ?? true;

/** Tips to show right now: relevant and not retired, in registry order. */
export function activeTips(state: GardenState, ctx?: TipContext): TipDef[] {
  const c = resolve(state, ctx);
  return TIPS.filter((t) => exists(t, c) && !isRetired(state, t.id) && t.relevant(state, c));
}

/** Every tip this build has, with its retired flag — the ⓘ list. */
export function allTips(state: GardenState, ctx?: TipContext): Array<TipDef & { retired: boolean }> {
  const c = resolve(state, ctx);
  return TIPS.filter((t) => exists(t, c)).map((t) => ({ ...t, retired: isRetired(state, t.id) }));
}

/**
 * Tips that an applied action proves the gardener has now used (and that are not yet retired).
 * The controller dispatches `tip/retire` for each. Tips for UI-only mechanisms (widget, pressed)
 * are retired by the UI via `controller.retireTip(id)`.
 */
export function tipsRetiredBy(action: Action, prev: GardenState, next: GardenState): TipId[] {
  if (next === prev) return [];
  const used: TipId[] = [];
  switch (action.type) {
    case 'session/start': {
      const s = next.session;
      if (!s || s.id === prev.session?.id) break;
      used.push('task', 'duration', 'placement');
      if (hasBreaks(s.plan)) used.push('plan');
      if (s.displacedPlantId !== null) used.push('swap');
      break;
    }
    case 'session/switch':
      used.push('switch');
      break;
    case 'schedule/add':
      used.push('schedule');
      break;
    case 'settings/update':
      if (next.settings.muted !== prev.settings.muted) used.push('sound');
      if (!!next.settings.bell !== !!prev.settings.bell) used.push('bell');
      if (prev.settings.notifications === 'unasked' && next.settings.notifications !== 'unasked') {
        used.push('notifications');
      }
      break;
    default:
      break;
  }
  return used.filter((id) => !isRetired(next, id));
}
