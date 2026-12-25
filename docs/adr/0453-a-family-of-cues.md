# ADR 0453: A session bell, and a family of cues

- Status: accepted
- Date: 2026-12-25
- Amends: ADRs 0100, 0103

## Context
Only the end of a session had a sound: a phrase picked at random, struck at the same moment as a bowl
of a random pitch, and only with the garden's sounds on. A break and the return to focus were silent.
A gardener with the tab beside a PDF gets no notification (the page is in view), so a block could end
without telling anyone. Wanting to be told is not the same as wanting a garden to listen to.

## Decision
**A bell of its own.** `settings.bell` is separate from the garden's sounds: one switch at the top of
Sound, *Bell at breaks and at the end*, off at first. It rings whether the garden sounds or not. It is
an optional key (absent is off), so there is no schema bump, as with `schedules` (ADR 0170); it merges
between devices like `muted`.

**One family of sounds** (`recipes.ts` › Cues): wood, water and a small bell on the yo scale from D
(D E G A B).

| Sound | When | Shape | Belongs to |
|---|---|---|---|
| `rest` | `session:break` | two small bells falling (A–D), then a drop of water | the bell |
| `resume` | `session:focus` | two wooden notes rising (D–A), dry | the bell |
| `completion` | `session:complete` | D G A in wood, up to a held bell on D | the bell |
| `rin` | `plant:placed` | a rin bowl on D; 1.9 s after the phrase when the bell rang | the garden |
| `due` | `schedule:due` | one high little bell (E), twice | the garden |

- **The melody never varies**, so it can be learned; only the touch does, by less than 1 dB.
- **They cannot startle.** Tones rise over 12 ms or more. Studies of the startle reflex put its limit
  at a rise of about 12–25 ms, at 80 dB and more, far above these levels.
- **They read over any mix** without being loud: while one sounds the garden leans back by 3 dB. They
  bypass the mist's filter and focus's softening and are never dropped by the voice cap.
- **The bell's level.** With the garden on it follows the overall volume, but not under 40 %. With the
  garden off it rings 6 dB fuller, since nothing else is there to be polite to.
- **The browser lets sound out only after a tap.** Begin unlocks for the bell as for the garden; after
  a reload the next tap or key does. With the garden off the audio clock sleeps: the bell wakes it
  and lets it sleep again. A bell more than 3 s late (a phone that slept) stays silent.
- **Phones with a motor vibrate too**, while the bell is on: one long for a break, two short for
  focus, three for the end. iPhones have no such API in the browser.
- **Offered once**: a tip in the first session (`bell`), beside Sound, or More on a phone. Turning it on
  rings it once, so it is clear what was turned on.

## Consequences
- `playCue(cue)` joins `playBloom` and `playComplete` on the controller.
- With the garden's sounds on and the bell off, the end has its bowl but no phrase any more.
- On a locked iPhone, or with another app in front, the page is asleep and no bell can ring.
