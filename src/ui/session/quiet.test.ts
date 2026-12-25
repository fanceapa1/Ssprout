// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuiet, type Quiet, type QuietDeps } from './quiet';

/** The table of docs/research/ui-revamp.md §7, on a fake clock. */
type Session = ReturnType<QuietDeps['session']>;
let quiet: Quiet | null = null;
let time = 0;

function setup(session: Session = { id: 'a', block: 'focus' }, over: Partial<QuietDeps> = {}) {
  document.body.innerHTML = '<div id="ui"><canvas></canvas><button id="pause">Pause</button><button id="end">End</button></div>';
  const root = document.querySelector<HTMLElement>('#ui')!;
  const box = { session };
  const q = createQuiet({ root, session: () => box.session, now: () => time, ...over });
  quiet = q;
  q.wake();
  return { q, root, box, canvas: root.querySelector('canvas')!, pause: root.querySelector<HTMLButtonElement>('#pause')!, end: root.querySelector<HTMLButtonElement>('#end')! };
}
/** past the longer wait after Begin, and faded */
function faded(session?: Session, over?: Partial<QuietDeps>) {
  const t = setup(session, over);
  wait(8000);
  expect(t.q.state()).toBe('faded');
  return t;
}
function wait(ms: number): void {
  time += ms;
  vi.advanceTimersByTime(ms);
}
const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}) => {
  const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', ...init });
  target.dispatchEvent(e);
  return e;
};
const key = (k: string, target: EventTarget = document.body, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

beforeEach(() => {
  vi.useFakeTimers();
  time = 0;
});
afterEach(() => {
  quiet?.dispose();
  quiet = null;
  vi.useRealTimers();
});

describe('when the controls fade', () => {
  it('6 s after Begin, then 4 s after the last input', () => {
    const { q, root } = setup();
    expect(root.dataset.quiet).toBe('shown');
    wait(5999);
    expect(q.state()).toBe('shown');
    wait(1);
    expect([q.state(), root.dataset.quiet]).toEqual(['faded', 'faded']);
    q.wake();
    wait(3999);
    expect(q.state()).toBe('shown');
    wait(1);
    expect(q.state()).toBe('faded');
  });

  it('input in the first seconds never makes it sooner than 6 s', () => {
    const { q } = setup();
    wait(500);
    key('a');
    wait(5400);
    expect(q.state()).toBe('shown');
    wait(100);
    expect(q.state()).toBe('faded');
  });

  it('8 s into a break; a break shows them again', () => {
    const { q, box } = faded();
    box.session = { id: 'a', block: 'break' };
    q.wake();
    expect(q.state()).toBe('shown');
    wait(7999);
    expect(q.state()).toBe('shown');
    wait(1);
    expect(q.state()).toBe('faded');
  });

  it('never while paused, asked, done, idle or due', () => {
    const { q, box } = faded();
    box.session = null;
    q.wake();
    wait(60_000);
    expect(q.state()).toBe('shown');
    // resuming is not a new Begin
    box.session = { id: 'a', block: 'focus' };
    q.wake();
    wait(4000);
    expect(q.state()).toBe('faded');
  });

  it('scales with the page’s own delays, and settle() does not wait', () => {
    const fast = setup(undefined, { delay: (ms) => ms / 10 });
    wait(600);
    expect(fast.q.state()).toBe('faded');
    fast.q.dispose();
    const { q } = setup();
    q.settle();
    expect(q.state()).toBe('faded');
  });
});

describe('what holds them', () => {
  it('anything opened, until the last one closes', () => {
    const { q } = faded();
    const panel = q.hold('panel');
    const menu = q.hold('menu');
    expect(q.state()).toBe('shown');
    panel();
    panel();
    q.settle();
    wait(60_000);
    expect(q.state()).toBe('shown');
    menu();
    wait(4000);
    expect(q.state()).toBe('faded');
  });

  it('the pointer resting on a control', () => {
    const { q, pause, canvas } = setup();
    pointer(pause, 'pointerover');
    wait(60_000);
    expect(q.state()).toBe('shown');
    pointer(canvas, 'pointerover');
    wait(4000);
    expect(q.state()).toBe('faded');
  });

  it('not a control the page puts under a mouse that lies still, until it moves there', () => {
    const { q, pause, end } = setup();
    pointer(end, 'pointermove', { clientX: 100, clientY: 100 });
    pointer(end, 'pointerdown', { clientX: 100, clientY: 100 });
    pointer(end, 'pointerup', { clientX: 100, clientY: 100 });
    end.remove();
    pointer(pause, 'pointerover', { clientX: 100, clientY: 100 });
    wait(6000);
    expect(q.state()).toBe('faded');
    pointer(pause, 'pointermove', { clientX: 110, clientY: 100 });
    wait(60_000);
    expect(q.state()).toBe('shown');
  });

  it('a control under the pointer that goes away lets go', () => {
    const { q, pause } = setup();
    pointer(pause, 'pointerover');
    pause.remove();
    q.wake();
    wait(6000);
    expect(q.state()).toBe('faded');
  });

  it('a drag or a pinch, until the last finger lifts', () => {
    const { q, canvas } = setup();
    pointer(canvas, 'pointerdown', { pointerType: 'touch', pointerId: 1 });
    pointer(canvas, 'pointerdown', { pointerType: 'touch', pointerId: 2 });
    pointer(canvas, 'pointerup', { pointerType: 'touch', pointerId: 1 });
    wait(60_000);
    expect(q.state()).toBe('shown');
    pointer(canvas, 'pointercancel', { pointerType: 'touch', pointerId: 2 });
    wait(4000);
    expect(q.state()).toBe('faded');
  });

  it('keyboard focus inside a control, but not the focus a click leaves', async () => {
    const { q, pause } = setup();
    const visible = vi.spyOn(pause, 'matches').mockReturnValue(true);
    pause.focus();
    wait(60_000);
    expect(q.state()).toBe('shown');
    pause.blur();
    await Promise.resolve();
    wait(4000);
    expect(q.state()).toBe('faded');
    visible.mockReturnValue(false);
    pause.focus();
    expect(q.state()).toBe('shown');
    wait(4000);
    expect(q.state()).toBe('faded');
  });
});

describe('what brings them back', () => {
  it('a mouse that moves 8 px within 300 ms', () => {
    const { q, canvas } = faded();
    pointer(canvas, 'pointermove', { clientX: 100, clientY: 100 });
    wait(100);
    pointer(canvas, 'pointermove', { clientX: 105, clientY: 100 });
    expect(q.state()).toBe('faded');
    wait(100);
    pointer(canvas, 'pointermove', { clientX: 108, clientY: 100 });
    expect(q.state()).toBe('shown');
  });

  it('not a bumped desk: small moves, or slow ones', () => {
    const { q, canvas } = faded();
    for (const x of [100, 103, 99, 102, 100, 104]) {
      pointer(canvas, 'pointermove', { clientX: x, clientY: 100 });
      wait(20);
    }
    for (let x = 100; x < 160; x += 3) {
      pointer(canvas, 'pointermove', { clientX: x, clientY: 100 });
      wait(200);
    }
    expect(q.state()).toBe('faded');
  });

  it('one quick jump counts, also after a long rest', () => {
    const { q, canvas } = faded();
    pointer(canvas, 'pointermove', { clientX: 100, clientY: 100 });
    wait(5000);
    pointer(canvas, 'pointermove', { clientX: 140, clientY: 100 });
    expect(q.state()).toBe('shown');
  });

  it.each(['click', 'wheel'])('a %s of the mouse', (kind) => {
    const { q, canvas } = faded();
    if (kind === 'click') pointer(canvas, 'pointerdown');
    else canvas.dispatchEvent(new Event('wheel', { bubbles: true }));
    expect(q.state()).toBe('shown');
  });

  it('a tap, which does nothing else; the next one works', () => {
    const { q, canvas, pause } = faded();
    const pressed = vi.fn();
    pause.addEventListener('click', pressed);
    const tap = (target: Element) => {
      const down = pointer(target, 'pointerdown', { pointerType: 'touch' });
      pointer(target, 'pointerup', { pointerType: 'touch' });
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      target.dispatchEvent(click);
      return [down.defaultPrevented, click.defaultPrevented];
    };
    expect(tap(pause)).toEqual([true, true]);
    expect([q.state(), pressed.mock.calls.length]).toEqual(['shown', 0]);
    expect(tap(pause)).toEqual([false, false]);
    expect(pressed).toHaveBeenCalledOnce();
    expect(tap(canvas)).toEqual([false, false]);
  });

  it('but a note’s own button answers the first tap: the note is there to be read in focus', () => {
    const { q, root } = faded();
    root.insertAdjacentHTML('beforeend', '<p class="tip"><button>Turn it on</button></p>');
    const button = root.querySelector('.tip button')!;
    const pressed = vi.fn();
    button.addEventListener('click', pressed);
    expect(pointer(button, 'pointerdown', { pointerType: 'touch' }).defaultPrevented).toBe(false);
    pointer(button, 'pointerup', { pointerType: 'touch' });
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect([pressed.mock.calls.length, q.state()]).toEqual([1, 'shown']);
  });

  it('a finger that wakes and then drags does not cost the next key press', () => {
    const { canvas, pause } = faded();
    const pressed = vi.fn();
    pause.addEventListener('click', pressed);
    pointer(canvas, 'pointerdown', { pointerType: 'touch' });
    pointer(canvas, 'pointercancel', { pointerType: 'touch' });
    key('Enter', pause);
    pause.click();
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('any key but a lone modifier', () => {
    const { q } = faded();
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) key(k);
    expect(q.state()).toBe('faded');
    key('Tab');
    expect(q.state()).toBe('shown');
  });

  it('not a hint or a garden message that appears, also under a resting pointer', async () => {
    const { q, root } = faded();
    const note = document.createElement('p');
    note.innerHTML = 'A koi has found your pond. <button>Close</button>';
    root.append(note);
    pointer(note.querySelector('button')!, 'pointerover');
    await Promise.resolve();
    wait(10_000);
    note.remove();
    wait(10_000);
    expect(q.state()).toBe('faded');
  });

  it('focus reaching a faded control (Tab, a screen reader)', () => {
    const { q, end } = faded();
    end.focus();
    expect(q.state()).toBe('shown');
  });

  it('Space pauses or resumes, only with nothing focused', () => {
    const toggle = vi.fn();
    const { q, pause } = faded(undefined, { toggle });
    expect(key(' ').defaultPrevented).toBe(true);
    expect([q.state(), toggle.mock.calls.length]).toEqual(['shown', 1]);
    key(' ', document.body, { repeat: true });
    pause.focus();
    expect(key(' ', pause).defaultPrevented).toBe(false);
    expect(toggle).toHaveBeenCalledOnce();
  });
});

describe('the page that listens', () => {
  it('hears each change once, and nothing after dispose', () => {
    const { q, root, canvas } = setup();
    const heard = vi.fn(() => q.state());
    const off = q.onChange(heard);
    q.wake();
    wait(6000);
    key('a');
    expect(heard.mock.results.map((r) => r.value)).toEqual(['faded', 'shown']);
    off();
    wait(4000);
    expect(heard).toHaveBeenCalledTimes(2);
    q.dispose();
    expect(root.dataset.quiet).toBeUndefined();
    pointer(canvas, 'pointerdown');
    expect(q.state()).toBe('faded');
  });

  it('a control that goes away under a resting mouse stops holding', () => {
    const { q, pause } = setup();
    pause.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    wait(60_000);
    expect(q.state()).toBe('shown');
    pause.checkVisibility = () => false;
    q.wake();
    wait(60_000);
    expect(q.state()).toBe('faded');
  });
});
