# ADR 0453: A family of cues

- Status: accepted
- Date: 2026-12-25
- Amends: ADRs 0100, 0103

## Context
Only the end of a session had a sound: a kalimba phrase picked at random, struck at the same moment
as a bowl of a random pitch. A break, the return to focus and a planned session coming due were
silent, so a gardener looking away missed them unless notifications were on.

## Decision
Five short cues (`recipes.ts` › Cues), one family of wood, water and a small bell on the yo scale
from D (D E G A B):

| Cue | When | Shape |
|---|---|---|
| `rest` | `session:break` | two small bells falling (A–D), then a drop of water |
| `resume` | `session:focus` | two wooden notes rising (D–A), dry |
| `completion` | `session:complete` | D G A in wood, up to a held bell on D |
| `due` | `schedule:due` | one high little bell (E), twice |
| `rin` | `plant:placed` | a rin bowl on D, 1.9 s after the phrase it comes with |

- **The melody never varies**, so it can be learned; only the touch does, by less than 1 dB.
- **They cannot startle.** Tones rise over 12 ms or more. Studies of the startle reflex put its
  limit at a rise of about 12–25 ms, at 80 dB and more, far above these levels.
- **They read over any mix** without being loud: while one sounds the garden leans back by 3 dB.
  They bypass the mist's filter and focus's softening and are never dropped by the voice cap.
- **They follow the sound switch and the overall volume**, not a layer. Sound off means no cue.

## Consequences
- `playCue(cue)` joins `playBloom` and `playComplete` on the controller.
- There is no switch for the cues alone. If one is wanted it is a new setting, not a layer.
