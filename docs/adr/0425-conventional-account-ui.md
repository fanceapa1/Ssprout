# ADR 0425: A conventional account, friends and visit interface

- Status: accepted
- Date: 2026-12-23
- Supersedes: the interface parts of ADR 0411 (the choice lives in the sheet; the second confirmation)
  and ADR 0412 (the sheet grows inside Garden data; its words)
- Amends: ADR 0400 (the tip's words and anchor)
- Builds on: ADR 0415, ADR 0416

## Context
The owner tried the accounts build (2026-12-23): it works, but it is not intuitive. Everything sits in
one long "Garden & sign-in" sheet behind a download icon, in words of its own ("Name your garden",
"garden key"). They asked for a conventional user experience, and for friends and visits next.

## Decision
The full specification is `docs/research/accounts-ux.md`. In short:
- **An account button at the top right**: *Log in* and *Sign up*, or an avatar with a menu (Profile,
  Friends, Settings, Log out). Sync status is in that menu and in Settings.
- **One dialog per job** (sign up, log in, reset password, recovery code, settings, log out, delete)
  instead of one sheet, with standard words. Watercolour style stays.
- **The recovery code** is the garden key renamed. Sign-up says there is no email and so no reset link.
  Logging in with the code is no longer offered beside the password: *Forgot password?* is the one path.
- **The silent account is shown as a backup**, never as an account, with a switch in Garden data, which
  is otherwise the default build's dialog again. The one prompt to sign up is the existing tip, reworded.
- **Two gardens meet in a dialog**, opened by itself only right after the person's own login or import;
  otherwise a mark on the avatar. A radio choice and *Continue* replace the second confirmation. A
  guest's import asks nothing more: they confirmed it, and the backup follows.
- **Friends is a dialog from the menu**, not the plan's dock section (plan §2.12): one place, one badge.
- **A visit has a fixed bar** with *Back to my garden*. Controls that act on your own garden are hidden.
- **Unchanged:** the server API, sync, merge, backups, the log out and deletion steps, privacy rules.

## Consequences
- `account-sheet*.ts` and its specs are retired; a small UI kit (`src/ui/kit/`) is shared by three tasks.
- The account task must land the kit and the shell first; the others write against their signatures.
- Friends is less visible than a dock section would be: only people who open the menu find it. If few do,
  a dock section can reuse the same parts.
- Pairing (stopped) has a place kept for it in Settings › Devices.

## Alternatives considered
- **Rewording the existing sheet:** cheaper, but it stays one long page behind the wrong icon. Rejected.
- **A full-page account area with routes:** conventional too, but it leaves the garden and the running
  timer, and the site has no router. Rejected.
- **A toast with buttons as the sign-up prompt:** more insistent than the tip, which already has the
  timing, the once-only rule and tests. Rejected for now.
