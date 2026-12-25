/**
 * Room for the account button before its chunk has loaded (docs/research/accounts-ux.md §3), so
 * nothing in the top row moves when it fades in. In the entry chunk, behind the literal build test.
 */
const CSS = `
.ui-root .shell-end{min-width:var(--account-w,var(--bar));justify-content:flex-end}
#ui[data-layout='phone'] .shell-end{min-width:calc(2 * var(--bar) + 8px)}
#ui[data-layout='phone'][data-account] .zoom{right:104px}
#ui[data-layout='phone'][data-account] .shell-name{max-width:calc(100vw - 174px)}
@media (min-width:1100px){#ui[data-layout='desk'][data-account='guest']{--account-w:152px}}
@media (min-width:1100px) and (max-width:1279.98px){#ui[data-layout='desk'][data-account='guest']:has(.timer[data-kind='session']){--account-w:var(--bar)}}`;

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
