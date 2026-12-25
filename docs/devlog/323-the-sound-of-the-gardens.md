# 323 · The sound of the gardens

**Why.** The owner asked for better sound design: something to have on for hours. And from a critique of
the flow: a block ended beside an open PDF without telling anyone.

**What was there.** Rendered offline and measured before anything changed (no ears involved):
- The beds were loops of 6 to 56 s. Over five minutes each garden's signal matched itself at 0.65–0.99
  (1 is identical).
- Pond, wind and rain were mono. The pond was filtered brown noise: on a phone's speaker (450 Hz and up)
  6 dB quieter than at full range, and 5 dB quieter than the coast.
- A running session made the beds up to 2.6 dB *louder*.
- One reverb and one cricket for all places; birds as single chirps at random moments.
- Only the end of a session had a sound, two at once at random pitches.
- After a call or the lock screen on an iPhone the sound did not come back; after a reload the first
  touch did not wake it.

**What changed.** ADRs 0451–0454, docs/systems/audio.md.
- **Beds** from seeded textures (bubbles, drops, leaves, single waves), played as overlapping takes that
  never line up; one breeze; levels in LUFS; built in a worker.
- **Voices** at a distance, in each garden's own space, in bouts. New: tits and white-eyes, the wren, bell
  crickets, tree crickets. Too loud before: the bush warbler, the plips, the dove.
- **Focus** 1.3 LU down with a softer top, **breaks** 0.5 LU up.
- **A session bell** with its own switch, separate from the garden's sounds; the bowl and the due cue
  stay with the garden.
- **Waking** after interruptions, on return or at a touch.
- Fire, café and lo-fi rebuilt: crackles in clusters, twelve talkers without words, sixteen bars.

**Measured** (offline, 44.1 kHz, the app's own graph; LUFS after ITU-R BS.1770):
| | pond | waterfall | oasis | coast |
|---|---|---|---|---|
| beds by day, LUFS | −38.1 → −37.8 | −37.6 → −38.1 | −39.1 → −38.5 | −37.7 → −37.8 |
| the same over 450 Hz (a phone's speaker) | −44.3 → −38.8 | −40.9 → −39.7 | −39.6 → −39.6 | −39.7 → −39.5 |
| in rain | −34.0 → −35.5 | −33.5 → −35.1 | −33.9 → −35.3 | −33.3 → −34.6 |
| focus against idle | +2.6 → −1.3 LU | +2.2 → −1.2 | +1.2 → −1.3 | +1.7 → −1.1 |
| best match with itself in 5 min (1 = a loop) | 0.95 → 0.01 | 0.84 → 0.01 | 0.65 → 0.01 | 0.92 → 0.01 |
| left and right alike (1 = mono) | 1.00 → 0.51 | 0.93 → 0.40 | 0.27 → 0.41 | 0.16 → 0.40 |
| the end's cue over the bed | +15 → +10 LU | +14 → +11 | +16 → +11 | +14 → +10 |

Cost and the rest: docs/systems/audio.md › Levels.

**Tests.** New: textures, drift, beds, spaces, loudness, texture-source; the bell in garden-audio,
sound-mixer, tips, begin, persistence and merge. E2E: sound-mixer (levels between gardens, cues over
each, the bell's switch), tips-dismiss (the bell's tip comes first in a first session).

**Left.**
- **Nobody has listened to any of this.** Levels, spectra and repetition can be measured; whether it is
  beautiful, or tiring after two hours, cannot.
- A real iPhone: a call, the lock screen, another app; the silent switch; the first touch after a reload.
- The Standard layers now share one loudness, so a mix saved before may balance a little differently.
- With the garden on and the bell off, the end has its bowl but no phrase.
