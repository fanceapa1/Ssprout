import type { NotificationAnswer, NotificationIntegration } from './types';

/** Whether this browser can show notifications at all: an iPhone's Safari tab cannot. */
export const canNotify = (deps: { notifications?: NotificationIntegration }): boolean => (deps.notifications ?? browserNotifications()).supported;

/** The browser Notification API as a `NotificationIntegration` (unsupported → `supported: false`). */
export function browserNotifications(): NotificationIntegration {
  const N = typeof window !== 'undefined' ? window.Notification : undefined;
  return {
    supported: typeof N === 'function',
    permission: () => (N ? (N.permission as NotificationAnswer) : 'denied'),
    async request() {
      if (!N) return 'denied';
      try {
        return (await N.requestPermission()) as NotificationAnswer;
      } catch {
        return 'denied';
      }
    },
  };
}
