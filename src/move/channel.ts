/** A garden that arrives in one tab is written under the app of another: that one lets go of its own copy and reloads. */
const NAME = 'studysprout:arrived';

export function tellOtherTabs(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(NAME);
  channel.postMessage(null);
  channel.close();
}

export function onArrival(fn: () => void): void {
  if (typeof BroadcastChannel !== 'undefined') new BroadcastChannel(NAME).onmessage = fn;
}
