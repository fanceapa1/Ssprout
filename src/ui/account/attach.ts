import { whenAccountHost, type AccountHost } from '../garden-data';
import { createAuth } from './auth';
import { addBackupRow } from './backup';
import { createChooseGarden } from './choose';
import { createRecoveryCode } from './code';
import { createDeleteAccount, createLogOut } from './leave';
import { createSettings } from './settings';
import { createShell, type AccountDeps, type AccountShell } from './shell';
import { choiceWaiting, loggedOutElsewhere } from './status';

/** The account UI on a host: the shell with every dialog behind it. */
export function createAccount(host: AccountHost, deps: AccountDeps): AccountShell {
  const { accounts, sync, store, lifecycle } = deps;
  /** the last username on this page, for the login field after being logged out elsewhere */
  let lastUsername: string | null = deps.startedAs.claimed ? deps.startedAs.username : null;

  const shell = createShell(host, deps, (made, changed) => {
    const garden = createChooseGarden(made, deps);
    const code = createRecoveryCode(made, deps, changed);
    const settings = createSettings(made, deps, { tabs: made.settingsTabs, code, deleteAccount: createDeleteAccount(made, deps) });
    return {
      auth: createAuth(made, deps, { code, garden, lastUsername: () => lastUsername }),
      settings: (tab, opener) => settings.open(tab, opener),
      tabAdded: () => settings.changed(),
      logOut: createLogOut(made, deps),
      chooseGarden: (opener) => garden.open(opener),
      codeWaiting: () => code.waiting(),
      showCode: (opener) => code.reopen(opener),
    };
  });
  addBackupRow(shell, deps);

  // ── an import: a person chooses (their other devices are involved), a guest already has ───────
  let importing = false;
  const settleGuest = async (choice: 'local' | 'combine'): Promise<void> => {
    const s = sync.status();
    if (accounts.status().signedIn && !accounts.status().claimed && s.state === 'paused' && (s.reason === 'unlinked' || s.reason === 'replaced')) await lifecycle.choose(choice);
  };
  host.onImport(() => {
    if (!accounts.status().signedIn) return;
    importing = true;
    void sync
      .sync()
      .then(async () => {
        if (choiceWaiting(accounts.status(), sync.status())) shell.chooseGarden();
        else await settleGuest('local');
      })
      .finally(() => (importing = false));
  });

  // ── what the engine reports ─────────────────────────────────────────────────────────────────
  let loggedOut = false;
  let wasNamed = deps.startedAs.claimed;
  const tell = (): void => {
    if (!loggedOut || shell.busyStudying()) return;
    loggedOut = false;
    shell.toast({
      text: 'You were logged out on this device. Log in to keep your garden in sync.',
      stay: true,
      action: { label: 'Log in', run: () => shell.openAuth('log-in') },
    });
  };
  const watch = (): void => {
    const who = accounts.status();
    if (who.claimed) {
      lastUsername = who.username;
      wasNamed = true;
      loggedOut = false;
    } else if (who.signedIn) {
      wasNamed = false;
    } else if (wasNamed && loggedOutElsewhere(who, sync.status())) {
      wasNamed = false;
      loggedOut = true;
    }
    tell();
    // a guest's backup that stopped for any other reason: nothing is lost, nothing is asked
    if (!importing && !who.claimed) void settleGuest('combine');
  };
  accounts.subscribe(watch);
  sync.subscribe(watch);
  store.subscribe(tell);
  watch();
  return shell;
}

/** Resolves with the shell once the UI has offered its host. */
export async function attachAccount(deps: AccountDeps): Promise<AccountShell> {
  return createAccount(await whenAccountHost(), deps);
}
