/**
 * Room for the account button before its chunk has loaded (docs/research/accounts-ux.md §3), so
 * nothing on the stage moves when it fades in. In the entry chunk, behind the literal build test.
 */
const CSS = `
.ui-root{--account-w:54px}
.ui-root .menu{margin-right:var(--account-w)}
.ui-root .quiet-line{top:72px;max-width:min(560px,calc(100% - 24px))}
@media (min-width:1100px){.ui-root[data-account='guest']{--account-w:196px}}
@media (max-width:600px){.ui-root{--account-w:50px}}`;

export function reserveAccountRoom(root: HTMLElement): void {
  if (!document.getElementById('account-room')) {
    const style = document.createElement('style');
    style.id = 'account-room';
    style.textContent = CSS;
    document.head.append(style);
  }
  let claimed = false;
  try {
    // a look at `ACCOUNT_KEY` without the store's reader, which would split off a chunk of its own
    claimed = (JSON.parse(localStorage.getItem('studysprout:account') ?? 'null') as { claimed?: unknown } | null)?.claimed === true;
  } catch {
    // blocked or unreadable storage: a guest
  }
  root.dataset.account = claimed ? 'user' : 'guest';
}
