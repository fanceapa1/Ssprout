# ADR 0451: Beds that never repeat

- Status: accepted
- Date: 2026-12-25
- Amends: ADRs 0100, 0103, 0213, 0283, 0303, 0376

## Context
The garden is meant to sound for hours behind a studying person. Every bed was a plain loop: the
pond, the wind and the rain shared 6 and 7 s of filtered noise under sine LFOs, the falls repeated
after 13 and 9 s, the seguia after 9, the palms after 17, the sea after 56 s with the same seven
waves. Listeners can learn and recognise a stretch of noise that recurs over tens of seconds
(Warren, Bashford, Cooley & Brubaker 2001, doi:10.3758/BF03200511), so loops of this length are
exactly the ones that tire. The pond, the wind and the rain were also mono and nearly featureless,
and the pond had almost nothing above 500 Hz, which a phone's speaker does not play.

## Decision
- **Textures, not loops.** Each continuous sound is a seeded stereo texture of 11–51 s
  (`textures.ts`) made of what makes the sound in nature: showers of ringing bubbles for water,
  drops for rain, fluttering bands and tiny ticks for leaves, single waves for the sea, under
  irregular 1/f swells (`grains.ts`). The generators write around the end of the buffer, so there
  is no seam.
- **Takes.** The backend (`beds.ts`) plays a texture as overlapping takes: each starts at a random
  place, runs 11–21 s at a speed within ±3.5 %, and cross-fades with the next over 2.5–4 s at equal
  power. Every take would loop by itself, so a throttled or frozen page keeps its sound. Music
  (lo-fi) plays straight.
- **Slow life.** Each bed's level wanders by 1–2 dB over tens of seconds. One breeze, lulls and
  fresher spells of irregular length, moves the wind's body, its leaves and the palms together, and
  a fresher breeze is a brighter one. The sea lays one of six different waves every 5.5–11 s, never
  one of the last two, in irregular sets.
- **What comes next is pure and seeded** (`drift.ts`); the backend only schedules it, from the
  controller's tick (`advance()`), 2.5 s ahead.
- **Textures are built in a worker** (`texture-worker.ts`), which ends when nothing waits. Without
  a worker they are built in the page, one per task. An offline render builds them at once.
- **No hole between gardens.** An incoming bed's level does its fading (its first take does not), rises
  about twice as quickly as the outgoing one falls, and the outgoing one holds until the incoming
  texture is built, 4 s at most.
- **One loudness.** Every texture is levelled by ITU-R BS.1770 loudness, not RMS, and each layer's
  level is stated in LUFS (`BEDS`), so the four gardens meet at one loudness.
- A layer that has been silent for 14 s lets its sources go.

## Consequences
- Nothing in the settings, the mixer's names or the stored mixes changes.
- The first seconds after turning the sound on are filled as textures arrive; each fades in.
- The samples differ from before for the same seed; tests check properties, not samples.
- An AudioWorklet could synthesise without any buffer, but it would cost a phone's audio thread all
  the time; a buffer played back costs almost nothing.
