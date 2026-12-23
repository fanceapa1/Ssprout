import { whenAccountHost, type AccountHost } from '../garden-data';
import { createShell, type AccountDeps, type AccountShell, type ShellDialogs } from './shell';

/**
 * Until the dialogs land (devlog 266), every button leads to the "Garden & sign-in" sheet through
 * its own entry, so nothing on the page is a dead end.
 */
const oldSheet = (host: AccountHost): ShellDialogs => {
  const show = (): void => host.root.querySelector<HTMLElement>('.menu [data-tool="data"]')?.click();
  return { auth: show, settings: show, logOut: show, chooseGarden: show };
};

/** Resolves with the shell once the UI has offered its host. */
export async function attachAccount(deps: AccountDeps): Promise<AccountShell> {
  const host = await whenAccountHost();
  return createShell(host, deps, () => oldSheet(host));
}
