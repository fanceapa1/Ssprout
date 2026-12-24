/**
 * Give the browser a turn between slices of work: a message task, not a timer. Chrome wakes the
 * timers of a tab that is not showing once a second, which stretched an opening from seconds to
 * tens of seconds (ADR 0426), and it holds nested timers back 4 ms everywhere.
 */
let port: MessagePort | null = null;
const waiting: Array<() => void> = [];

export function nextTask(): Promise<void> {
  if (typeof MessageChannel === 'undefined' || typeof window === 'undefined') return new Promise((done) => setTimeout(done, 0));
  if (!port) {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
    port = channel.port2;
  }
  const to = port;
  return new Promise((done) => {
    waiting.push(done);
    to.postMessage(0);
  });
}
