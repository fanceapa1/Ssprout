# ADR 0450: Plans and starts expect what is likely

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0173 (the plan a start is filled in with), ADR 0192 (the plan editor)

## Context
Ten days of studying with the app, played through, went wrong mostly at the edges of a session. Return in the plan form, pressed to
close a phone's keyboard, saved the plan for tonight. A 90 minute session began without a break, because *Unbroken* had been chosen for
it. The same subject was typed anew every day, in several spellings. A plan that passed could only be removed, and the resting garden
never said that anything was planned.

## Decision
- **Only *Save plan* saves.** Return ends the field it is pressed in.
- **Today and Tomorrow** are one press. Another day gets the hour that most of the last ten plans have, if at least two share it, else
  9:00; today gets the next half hour. A time the person chose stays.
- **From 50 minutes a plan with breaks is chosen first** (Pomodoro). *Unbroken* stays the first in the list, and a plan the person
  pressed stays chosen until the page is reloaded.
- **The last three names** stand under an empty name field in both forms.
- **A passed plan** can be started, if it was today's, or moved to tomorrow.
- **The resting garden names the next plan** within a day, in one line without a button.
- Minus and plus five minutes stand beside the number: a slider step is 2 mm on a phone.

Nothing new is stored. The hour and the names are read from the plans and the log.

### Rejected
- **Remembering *Unbroken* in the garden's data.** It needs a new field, and older sessions cannot tell a choice from the old default.
- **A list of subjects to manage.** Names that come back by themselves do the same without upkeep.
- **Counting plans that passed**, or a colour for them: it reads as blame.

## Consequences
- Someone who always studies unbroken for 50 minutes or more chooses it once after every reload.
- A new plan's time can change when its day does, as long as nobody chose the time.
