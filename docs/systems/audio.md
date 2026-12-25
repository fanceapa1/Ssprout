# Audio system

`src/audio/` — a fully procedural Web Audio soundscape (no audio files), made to be in the background
for hours: water, wind, rain, birds and insects that never repeat, a place of its own for each garden,
and a small bell for the session. **Muted by default**; nothing is created or played until the user
has unmuted *and* a user gesture has unlocked audio. Every change fades.

- The **Japanese garden** is a pond: round bubbles over a thin skin of water, broad leaves, tits,
  white-eyes and the bush warbler; bell crickets (suzumushi) after dark.
- The **waterfall** is a churning plunge under a soft mist, in a gorge that rings: the wren, the
  dipper, and the kajika frog at dusk (› Waterfall).
- The **Ksar oasis** is a quick bright trickle and dry fronds in an earthen court: doves, buntings,
  a field cricket, a gecko (› Oasis).
- The **Greek coast** is single waves drawing back over pebbles, pines and cicadas; a tree cricket
  and the Scops owl at night (› Coast).

## Modules
| File | Pure? | Role |
|---|---|---|
| `params.ts` | yes | time of day / weather / activity / fauna / garden → bed levels, filters, event rates (`mixParams`) |
| `recipes.ts` | yes | each one-shot and cue as data (`SoundSpec`: tone/noise voices, pitch contours, envelopes) |
| `planner.ts` | yes | seeded Poisson scheduler: which events start in the last `dt`, voice cap, gaps, side and distance |
| `textures.ts` | yes | every continuous sound as a seeded stereo texture at one loudness (`makeTexture`, ADR 0451) |
| `grains.ts`, `dsp.ts` | yes | what textures are made of: 1/f swells, circular noise, showers of rings, bubbles; filters |
| `coast-bed.ts`, `oasis-bed.ts`, `standard-loops.ts` | yes | the makers of those places' textures: waves and cicadas; trickle, murmur, palms; fire, café, lo-fi |
| `loudness.ts` | yes | ITU-R BS.1770 loudness, and levelling to it |
| `drift.ts` | yes | what comes next: takes, wander, the breeze, waves |
| `spaces.ts` | yes | each garden's reverb, and a voice at a distance (ADR 0452) |
| `noise.ts` | yes | seeded white/pink/brown noise |
| `gate.ts` | yes | mute/unlock/dispose state machine → engine commands |
| `texture-source.ts`, `texture-worker.ts` | no | builds textures in a worker, or here where there is none |
| `beds.ts` | no | the continuous beds in Web Audio: takes, breeze, waves, their levels (`BEDS`) |
| `backend.ts` | no | the graph and the generic `SoundSpec` renderer (`AudioBackend` facade) |
| `garden-audio.ts` | — | controller: bus listeners, gate, planner tick, cues, waking after an interruption |
| `audio.studio.ts` | — | studio section "Audio": ink sketch of every sound, click to play |
| `debug.ts` | — | `?dev` `sprout.audio`: the controller plus offline renders (`measure`, `scene`) |

The pure files and the beds' scheduling are unit-tested without an AudioContext (`*.test.ts`).

## Graph
```
  beds       takes of a texture → breeze, gust → wander → layer gain ─┐
             single waves ──────────────────────→ wander → layer gain ┴→ bed (activity) → warmth (250 Hz shelf) ─┐
  events     voices → gain → distance LP → pan → layer dry ────────────────────────────────────────────────────┴→ G
                                             └→ layer wet → air LP → garden fade → the garden's space ───────────→ L
  bowl, due  voices → gain → pan → garden fade ──────────────────────────────────────────────────────────────────→ L
  bell       voices → gain → pan ─┬──────────────────────────────────────────────────────────────────────────────→ L
                                  └→ the garden's space ─────────────────────────────────────────────────────────→ L

  G  air LP (mist 2.4 kHz, focus 9 kHz) → duck (−3 dB under a cue) → garden fade (master, 2 s) → L
  L  compressor (gentle limiter, −18 dB, 3:1) → destination
```
- At most `MAX_VOICES = 6` planned events sound at once and 12 one-shots in all; cues are never
  dropped, at most `MAX_CHIMES = 2` overlap. One-shot voices disconnect on `ended`.
- A bed is built when it is first wanted and lets its sources go 14 s after it falls silent. The
  context is suspended while muted.

## Textures (ADR 0451)
A texture is 11–51 s of seeded stereo PCM that continues from its last sample into its first, at
−20 LUFS. Dark ones render at a third of the context's rate, bright ones at half (the buffer source
resamples them). They follow what is known of the real sounds:

| Texture | Made of | After |
|---|---|---|
| `pond`, `trickle`, `plunge` | showers of bubbles (38, 160 and 420 a second), each a damped sine at 3.26 / r Hz that rises as it nears the surface, over a thin band of noise | Minnaert's bubble; van den Doel, *Physically based models for liquid sounds* (2005): bubbles are what water sounds like. A calm river's spectrum peaks near 860 Hz |
| `rain` | a far fall, close to pink up to 3 kHz and falling above; 300 drops a second of very uneven strength; pats on leaves; plinks in water | recordings of rain read near pink up to about 3 kHz |
| `leaves`, `air` | leaves: a band at 1–4 kHz that flutters irregularly, with fine ticks; air: a low rush around 300 Hz | Fégeant's field measurements: leaves striking leaves peak near 4–5 kHz close by; conifers peak near 400 Hz (Bolin 2006) |
| `waves`, `swash`, `surf` | six single waves (a slow wash, foam, the backwash with rattling pebbles or hissing sand), each running along the shore from one ear to the other; the far surf between them | Bolin & Åbom, *Air-borne sound generated by sea waves*, JASA 127 (2010) |
| `cicadas` | nine singers at 3.6–4.6 kHz, 3.5–7 pulses a second, in slow bouts | *Cicada orni*: 4.8 ± 0.5 kHz, 4.7 ± 1.3 echemes a second |
| `spray`, `palms`, `murmur`, `fire`, `cafe`, `lofi`, `white`, `brown` | see each maker | — |

Listeners like streams better than fountains, and fountains better than waterfalls; they like low
sharpness and much variation in time (Galbrun & Ali, JASA 133, 2013). So nothing here has a sharp
top, and swells have equal power in every octave from minutes to tenths of a second (`pinkSwell`),
as measured for running water.

## Drift (ADR 0451)
`beds.ts` never loops a texture plainly. `advance()`, on every controller tick, plans 2.5 s ahead:
- **Takes**: random place (at least a fifth of the texture away), ±3.5 % speed, 8–17 s plus a
  2.5–4 s equal-power cross-fade. Should the ticks stop, the current take loops by itself.
- **Wander**: each bed's level moves by up to 0.8–1.6 dB every 6–20 s.
- **Breeze**: one strength, 0.35–1.3, for the wind's body, the leaves (which answer more strongly and
  brighten) and the palms. Planned gusts swell on top of it.
- **Waves**: one of six, 5–12 s apart, never one of the last two, in irregular sets.
- **Hand-over**: a rising layer rises about twice as quickly as another falls, starts at full voice under its own
  level (the sea as a wave breaks), and an outgoing one holds (4 s at most) until the incoming texture is there,
  so a change of garden has no hole in it.
- Lo-fi plays straight: sixteen bars, 51 s, with chords voiced and single notes placed differently.

## Space and distance (ADR 0452)
| Garden | Space | |
|---|---|---|
| pond | 1.1 s, soft early reflections | hedges, a bank, a wooden wall |
| waterfall | 1.5 s | rock on both sides |
| oasis | 0.8 s, close early walls | a court of rammed earth |
| coast | 1 s, late answers | open water and a cliff |

The planner gives birds, frogs and insects a distance (`DISTANCE`); `atDistance` makes a far voice up
to 9 dB quieter, duller, more reverberant and nearer the middle.

## The bell and the cues (ADR 0453)
`settings.bell` (off at first) is the switch of the **session bell**, separate from the garden's sounds:

| Sound | When | Shape |
|---|---|---|
| `rest` | bell on, `session:break` | two small bells falling (A–D), then a drop of water |
| `resume` | bell on, `session:focus` | two wooden notes rising (D–A), dry |
| `completion` | bell on, `session:complete` (`playComplete()` always) | D G A in wood up to a held bell on D |
| `rin` | garden on, `plant:placed` (1.9 s later when the bell rang), `playBloom()` | a rin bowl on D |
| `due` | garden on, `schedule:due` | one high little bell (E), twice |

- Tones rise over at least 12 ms, and the garden leans back 3 dB while one sounds.
- The bell has its own way out (bus `bell`), past the garden's master fade. With the garden on it follows
  the volume, never under 40 %; with the garden off it is 6 dB fuller, wakes the suspended context and
  lets it sleep again (`ring` in `garden-audio.ts`). More than 3 s late, it stays silent.
- It vibrates too where there is a motor (`BELL_VIBRATION`).
- The watering pour (`session:water`) is a garden sound.

## Layers & events
| Layer / event | When | Notes |
|---|---|---|
| water bed | the pond | `pond` |
| plip | the pond, ~3.5/min | sine with fast pitch drop, sometimes a fainter second drop |
| wind bed + gusts | always; gusts ~0.5/min | `air` and `leaves`; how leafy depends on the garden (`LEAVES`) |
| small birds (`chirp`) | dawn chorus, fewer midday, none at night (≥20 s apart) | a bout from one perch: 2–4 strophes of a tit's figure or a white-eye's warble, seconds apart; ×2.2 with `small-birds` |
| bush warbler "hō-hokekyo" | rare, mostly mornings (≥25 s apart) | long held whistle, then ho-ke-kyo |
| swallows | daylight, only with `swallows` | quick high twitter |
| bell cricket | the pond and the falls, dusk → before dawn (≥9 s apart) | 5–9 rings near 4.3 kHz, ~30 strokes a second (measured: 4.5–4.7 kHz, 25–30 Hz) |
| tree cricket | the coast after dark (≥12 s apart) | trills near 2.5 kHz about once a second for 11–19 s (*Oecanthus pellucens*: 2.3–3 kHz, one or two a second) |
| field cricket | the oasis; a few elsewhere, dusk → before dawn | a run of 7–15 short chirps |
| rain bed + drips | weather `rain` | `rain`; birds ×0.35, plips ×0.3 |
| mist | weather `mist` | everything except cues through a 2.4 kHz low-pass, birds ×0.7 |
| in focus | | bed −1.5 dB, top softened at 9 kHz, voices ×0.65, over 8 s |
| in a break | | bed +0.5 dB, open top, voices ×1.3, over 8 s |
| paused | | bed ×0.55, events ×0.5, wind ×0.7 (the garden holds its breath) |
| falls bed | the waterfall (the falls layer) | `plunge` and `spray`, › Waterfall |
| splash | the waterfall, ~1.4/min (×0.6 in rain) | a rounded slap of water noise, a little spatter, 1–3 low bubbles; on the `falls` layer |
| wren | the waterfall, by day (≥40 s apart) | five or six seconds of quick notes and trills, far up the stream |
| brown dipper | the waterfall, by day, most at dawn and late afternoon (≥30 s apart) | 9–15 quick rippling notes around 3.2 kHz, now and then a trill; on `birds` |
| kajika frog | the waterfall after dusk, once a kajika has been seen there (≥25 s apart) | 7–10 rising whistled slides, the gaps closing; ×1.3 in rain; on `crickets` |
| seguia and palms beds | the oasis (the `seguia` and `palms` layers) | › Oasis; gusts and the breeze swell the palms |
| laughing dove | the oasis, by day, most in the morning and before dusk (≥18 s apart) | five low eased notes climbing to the third, sometimes twice; on `birds` |
| house bunting | the oasis, by day, most in the early morning (≥12 s apart) | 5–8 quick down-slurred notes at 3–4 kHz, stepping down; on `birds` |
| bee-eater | the oasis, warm hours, not in rain (≥25 s apart) | 1–3 burred "prrüp" calls around 2.6 kHz; on `birds` |
| insect shimmer | the oasis, midday, none in rain (≥8 s apart) | a faint 5–6.5 kHz rasp swelling in and out over 4–7 s; on `crickets` |
| gecko | the oasis after dark, rare (≥40 s apart) | 3–8 dry clicks; on `crickets` |
| frog chorus | the oasis on warm evenings (≥30 s apart) | 2–3 distant frogs rattling at ~12 pulses a second; ×1.3 in rain; on `crickets` |
| sea and cicadas beds | the coast (the `sea` and `cicadas` layers) | › Coast; the cicadas follow `CHORUS_CURVE` |
| caique | the coast, any hour (≥50 s apart) | 2–3 soft slaps on the hull and one creak of the mooring rope, to the left; on `sea` |
| gull | the coast, by day (≥40 s apart) | 2–4 far mewing "kyow" notes; on `birds` |
| goat bells | the coast, by day, most in the morning and before dusk (≥45 s apart) | 2–3 dull clanks from the cliff on the right; on `birds` |
| chapel bell | the coast, around sunset only, at most once an hour (≥3600 s apart) | three slow distant strokes, to the left; on `birds` |
| Scops owl | the coast after dark (≥150 s apart) | a spell of one soft ~1.2 kHz note every 2.3–2.9 s, 8–15 times; on `crickets` |
| watering pour | every `session:water` (in focus and in breaks), `playPour()` | ~2 s trickle: band-passed water noise swelling in over ≥ 0.25 s, an airy top, 10–15 rising bubbles under the stream; one at a time (ADR 0182) |

## API
```ts
const audio = createGardenAudio({ bus, getState: store.get, clock /*, seed, createBackend, timers */ });
audio.unlock();                 // from a user gesture
audio.setMuted(false);          // also follows 'settings:changed'
audio.isMuted();
audio.setWeather('rain' | 'mist' | 'sun' | null);
audio.setActivity({ sessionActive, paused, resting }); // resting: in a break
audio.setFauna(['small-birds', 'swallows']);
audio.setTimeOfDay(23);         // override; null → follow the clock's local hour
audio.playBloom(); audio.playComplete(); audio.playPour();
audio.playCue('rest' | 'resume' | 'completion' | 'due' | 'rin');
audio.dispose();
```
Bus events consumed: `settings:changed` (mute), `plant:placed` (bloom), `session:water`
(the pour), `schedule:due` (its cue), `fauna:arrived` (adds a creature), and the session events below.

**The ambience follows the active session** (SPEC §2 › Parallel sessions, ADR 0150). On every
`session:start`, `session:pause`, `session:resume`, `session:switch`, `session:cancel`,
`session:break`, `session:focus` and `session:complete` the audio re-reads `getState().session` (the session controller emits after the
store changed) and takes weather and activity from it; it never uses the event's session id:

| Situation | Weather bed | Activity |
|---|---|---|
| active session in focus | its weather | focus (the garden keeps back a little) |
| active session in a break | its weather | break (the garden opens up) |
| active session paused | its weather | paused (the held breath) |
| a switch | the session switched to | it runs (a switch resumes it) |
| a waiting session cancelled | unchanged (no mix is re-applied) | unchanged |
| the active one completes or is cancelled, others waiting | none (clear) | idle; waiting sessions never sound |

`session:break`, `session:focus` and `session:complete` also ring the bell, when it is on. Sessions that only wait are always silent.
Initial muted/weather/activity/fauna come from `getState()` the same way (a reload mid-session
sounds right). `setWeather` / `setActivity` write the same fields (the studio uses them); the last
write wins until the next session event re-reads the state. A `state/replace` (import) or reset
emits no session event, so the bed changes with the next one.

## Integration (as wired)
- `src/main.ts` builds `createGardenAudio({ bus, getState: store.get, clock, scenery })` on the
  viewed garden's `Scenery.sound` and passes it to `createUI({ audio })`. A store subscription calls
  `audio.setScenery(sound)` whenever `state.scenery` changes (ADR 0283); the same id is a no-op.
- Gesture unlock (`src/ui/index.ts`): with sound on (persisted), the first `pointerdown` / `keydown`
  calls `audio.unlock()`; starting a session (`beforeStart`) unlocks too. A finger's `pointerdown` is not
  yet the gesture browsers want, so the controller tries again when it lifts (ADR 0454).
- **After an interruption** (a call, the lock screen, another app on iOS): the master is silent at once;
  the controller resumes the clock when the page is seen again or at the next gesture, and fades in
  over 1.5 s. While the clock runs these listeners do nothing.
- On iOS the page asks for the `ambient` audio session: the garden mixes with other music and obeys the
  silent switch.
- Mute toggle (`src/ui/tools.ts`): the "Garden sounds" tool calls `controller.updateSettings({ muted })`
  (emits `settings:changed`, which audio follows), then `audio.setMuted(muted)` and
  `audio.unlock()` inside the click. Order does not matter: unmute-then-unlock and
  unlock-then-unmute both fade in.
- Fauna: nothing calls `audio.setFauna`; creatures are added by `fauna:arrived` on the bus (emitted
  by the fauna system on first sight and re-emitted by `controller.announceFauna`) and by the
  initial `getState()`. Both use the `state.faunaSeen` keys: the bare id in the Japanese garden,
  `waterfall:<id>` at the falls (`faunaSeenKey`, ADR 0240).
- `?dev` has `sprout.audio` (› Personal sound mixer, › Waterfall). The ambience's `sprout.setTime` /
  `sprout.setWeather` do not reach audio (use `audio.setTimeOfDay` / `audio.setWeather` in code or
  the studio's "Live soundscape").

## Tuning
- **Levels**: `beds.ts` › `BEDS` — each layer at 100 % in LUFS before the master. Measure a change with
  `sprout.audio.scene` (or the unit loudness of a texture) and keep the four gardens within 1.5 LU.
- **Rates**: `params.ts` — `BASE_RATES` (events/min), `BED`, `FOCUS`, `LEAVES`, `MASTER_LEVEL`,
  `FADE_S`, `BREATHE_S`, and the hour curves. The studio entry `audio/soundscape` plots the curves.
- **Sounds**: `recipes.ts` for one-shots and cues, the makers for textures; the studio sketch redraws
  from the same data, so tweak → reload studio → look and click.
- **Spacing / density limits**: `planner.ts` — `MIN_GAP_S`, `PAN_SPREAD`, `DISTANCE`, `MAX_VOICES`.
- **Spaces**: `spaces.ts` — `SPACES`.
- Listen in the studio (`/Ssprout/studio.html#audio`): click a card to play it; click
  "Live soundscape" to cycle off → sun → rain → mist → night through the real controller.

## Levels
Loudness is measured after ITU-R BS.1770 on offline renders at 44.1 kHz through the app's own graph.
Before ADR 0451 → now:

| | pond | waterfall | oasis | coast |
|---|---|---|---|---|
| beds by day, LUFS | −38.1 → −37.8 | −37.6 → −38.2 | −39.1 → −38.6 | −37.7 → −37.8 |
| the same over 450 Hz (a phone's speaker) | −44.3 → −38.9 | −40.9 → −39.8 | −39.6 → −39.7 | −39.7 → −39.5 |
| in rain | −34.0 → −35.5 | −33.5 → −35.2 | −33.9 → −35.4 | −33.3 → −34.7 |
| focus against idle | +2.6 → −1.3 LU | +2.2 → −1.2 | +1.2 → −1.3 | +1.7 → −1.2 |
| best match with itself in 5 min (1 = a loop) | 0.95 → 0.01 | 0.84 → 0.01 | 0.65 → 0.01 | 0.92 → 0.01 |
| left and right alike (1 = mono) | 1.00 → 0.48 | 0.93 → 0.40 | 0.27 → 0.41 | 0.16 → 0.40 |
| the end's cue over the bed | +15 → +10 LU | +14 → +11 | +16 → +11 | +14 → +10 |

So the four gardens lie within 1 LU of each other, also on a phone. In a break the beds are 0.5 LU up. The
bell with the garden off peaks at −22 LUFS (momentary), −16 dBTP. No bed renders a click: outside the splashes
and plips themselves nothing above 9 kHz stands out of the texture.

**Cost.** Seconds to render 40 s offline with voices, the lowest of three, on the same machine:

| | pond day | pond night | coast day | oasis day | waterfall, rain | waterfall night |
|---|---|---|---|---|---|---|
| before | 0.87 | 1.04 | 0.93 | 1.11 | 1.14 | 0.61 |
| now | 0.77 | 1.07 | 0.83 | 0.95 | 1.53 | 1.45 |

The beds alone cost the same as before; the waterfall's nights cost more because they now have insects in a
reverb, as the pond's always had. (Read before the spaces were shortened and the insects' strokes became a
tremolo, which only lowered it.) The page builds only the noise and the reverb itself, in 10–70 ms, where it
used to block for 45–550 ms; the textures take 0.1–0.75 s each in the worker. A garden's textures hold
11 MB (pond) to 27 MB (coast), rain 5 MB more; they are let go when a bed rests.

## Tests
`textures.test.ts` (determinism, one loudness, seams, width, spectra against the table above, slow
life without jumps, single waves), `drift.test.ts` (takes never line up in an hour, breeze, waves),
`beds.test.ts` (overlapping takes at slow ticks too, sources let go when silent, music straight),
`texture-source.test.ts` (one worker, and what happens without one), `loudness.test.ts` (the
standard's 997 Hz check), `spaces.test.ts`, and in `recipes.test.ts` the cues' shapes and attacks and
the singers' bouts. `garden-audio.test.ts` covers the bell (its three sounds, off, alone with the garden
off, late, its level), focus and break, and waking after an interruption, with a fake backend.

Personal mixes (ADR 0213): `core/soundscape.test.ts`, additions
to `params.test.ts` / `garden-audio.test.ts`, and `tests/e2e/sound-mixer.spec.ts` (including
real OfflineAudioContext renders, UI persistence, scenery changes, keyboard and narrow phones).

`params.test.ts` (curves, weather/activity/fauna mapping, low levels), `planner.test.ts`
(determinism, rate accuracy, step-size independence, voice cap, gaps), `gate.test.ts`
(autoplay gating, fades, dispose), `recipes.test.ts` (valid quiet specs, warbler shape,
pentatonic phrase), `noise.test.ts` (spectral tilt, seamless loops, decaying IR),
`garden-audio.test.ts` (controller with a fake backend and manual timers; the parallel-session
cases run the real session controller and store so events arrive in the app's order).

The places: `params.test.ts › the waterfall`, `› the oasis`, `› the coast` (beds instead of the pond's
water, voices by hour and by sighting, rain, pauses, custom mixes keep to their place),
`recipes.test.ts` (each voice), `planner.test.ts` (planned lengths, gaps of the rare voices),
`garden-audio.test.ts` (each place plays its own bed, a sighting there sounds there),
`core/soundscape.test.ts` (palettes, presets, mixes saved before a bed existed) and
`tests/e2e/sound-mixer.spec.ts` (the palettes on view, and `› real audio graph …`: levels between the
gardens, glides, the sea's breath, cues over every garden).

## Personal sound mixer (ADR 0213)
`core/soundscape.ts` is the shared, pure catalogue and preference model. **Standard** has nine
layers: rain, ocean waves, wind, birds, fireplace, café, lo-fi, white and brown noise. **Scenery**
uses a registered palette: pond water/leaves/birds/crickets/rain, the waterfall's falls/leaves/
birds/crickets/rain, the oasis's (› Oasis) and the coast's (› Coast).
`createGardenAudio({ scenery: 'pond' })` defaults to the pond; `main.ts` calls `setScenery(id)`
with the viewed garden's `Scenery.sound`. That changes the mix with a 2 s glide and notifies
`onSceneryChange`; it does not select or unlock visual art.

`settings.soundscape` stores the selected collection, overall volume, one Standard mix and
per-scenery mixes in schema v3. The v2 → v3 migration preserves all old fields and the mute
choice; absent sound preferences keep the original automatic mix.
Scenery's `mode: 'garden'` follows weather/hour; `custom` uses fixed levels. Standard is always
custom and stays identical across scenery changes. Both still follow the **active session**: a
custom or Standard mix ignores the session's weather, but its bed fullness and event rates come
from the active session's activity, so a `session:switch`, a pause or a bloom with others waiting
moves it exactly as it moves the garden mix, and ending a waiting session changes nothing
(`garden-audio.test.ts › the sound mixes follow the active session too`). The parameter mapper filters out layers
outside the active palette even if an imported mix contains values for hidden layers.
The session controller emits `settings:changed` for whole-state restore/reset as well as edits,
so importing a muted mix immediately mutes the real audio gate without a reload.

`standard-loops.ts` makes original fireplace, café and lo-fi PCM: seeded fire rumble/crackle,
a room of twelve far talkers whose words the walls blur, with an occasional cup, and a 75 BPM
sixteen-bar instrumental with soft keys, bass and brushes. No recordings, downloads, speech or external music services.
Ocean waves lay single waves on sand over a far surf. Mute suspends the whole context.

Each `MixParams` includes `eventLevels` (percent) and `extra` (percent). One-shots route through
their layer's dry and wet gains, so reducing birds/crickets/water/rain also fades existing voices
and future reverb sends. Watering and chimes stay independent of layer sliders but follow overall
volume and mute. New gains glide over 1.5 s. The Standard layers now share one loudness at 100 %
(they lay up to 10 LU apart), so a mix saved before may balance a little differently.

The studio has `audio/standard-waves`, `standard-fire`, `standard-cafe`, `standard-lofi`,
`standard-white`, `standard-brown`, each with a waveform and click-to-play/stop. `?dev` adds
`sprout.audio` (controller plus `measure`). E2E verifies each Standard layer has RMS > 0.0001,
peak < 0.2, all-nine peak < 0.3, and zero layer gains silence a scheduled bird. These are
headroom/isolation checks, not a substitute for subjective listening.

## Waterfall (ADR 0283)
The waterfall garden (`Scenery.sound: 'waterfall'`) plays its own profile: the `falls` layer in
place of the pond water, the gorge's wind, birds, crickets (the kajika's layer) and rain. Presets
"By the falls" and "Dusk in the gorge".

**The bed**: `plunge` (23 s: rumble under 190 Hz, a roar around 480 Hz, the churn of 420 bubbles a
second at 0.5–2.2 kHz, each part surging on its own) and, 9 dB under it, `spray` (19 s: a wide soft hiss,
1.7–5 kHz).

**The mix there** (`waterfallMix`, garden mode): falls 70 %, no water or plips, wind ×0.6 and little leaf in it, gusts
×0.6. The wren follows `DIPPER_CURVE`; bell crickets at 0.6 of the pond's. Distant chirps ×0.6 under the roar (×1.4 once a wagtail has been seen at the falls), the
warbler ×0.8, house-martin twitter only once the iwatsubame have been seen there.
Splashes ~1.4/min (×0.6 in rain), the dipper on `DIPPER_CURVE`, the kajika on `KAJIKA_CURVE` once
seen there (×1.3 in rain). A custom mix plays only the events of its place (`PLACE_EVENTS`): the
pond never gets a dipper, the waterfall never a plip.

**Switching gardens** glides every gain over 2 s (falling with a time constant of 0.67 s, rising with 0.3) while the
picture cross-fades in 0.9 s, and one garden's space fades into the other's.

**Studio**: `audio/falls`, `audio/splash`, `audio/dipper`, `audio/kajika`, `audio/wren`, and the dipper and
kajika curves on `audio/soundscape`.

**Not done**: the yamasemi's rattle, the heron's croak, the house martins' own call (they use the
garden swallows' twitter), a dipper "zit" call on landing, and spray that follows the falls'
animated flow. The bed is checked by unit spectra and offline renders only: it still needs a
listen by ear in the studio and over a long session.

## Oasis (ADR 0303)
The Ksar oasis (`Scenery.sound: 'oasis'`) plays its own profile: the `seguia` and `palms` layers,
birds ("Doves and buntings" in the mixer there), crickets ("Insects and geckos") and rain. Presets
"In the palm grove" and "A warm night by the basin".

**The beds** (`oasis-bed.ts`):
- `trickle` (24 s): 160 rising bubbles a second at 0.6–2.4 kHz over a thin sheet of water that
  flickers, and a little air. `murmur` (19 s), 5 dB under it: the oued's slow flow and its eddies.
- `palms` (23 s): tiny ticks of noise, 500 to 2500 a second as the fronds stir, through 1.3–6 kHz, over
  a soft whoosh. The breeze and the gusts move the whole bed.

**The mix there** (`oasisMix`, garden mode): seguia 60 %, palms 45 % × (0.4 + 0.6 × the breeze),
×0.7 in mist or while paused, ×1.1 in rain; the shared wind at 0.6 × the breeze (some open air
under the fronds, and no dip when switching from the pond); no pond water, plips or warbler.
`OASIS_WIND_CURVE` (the breeze): 0.5 at night, rising from 10 h to 1 at 14 h. Gusts at 0.6/min ×
the breeze, and each gust swells the palms as well as the wind.
The field cricket sings at 1.4 of its base rate. Voices per minute at full activity: dove 0.7 (`DOVE_CURVE`, ×1.4 once a laughing dove is seen
there), bunting 0.6 (`BUNTING_CURVE`), bee-eater 0.25 (`BEEEATER_CURVE`), shimmer 1.6
(`CICADA_CURVE`), gecko 0.4 (`GECKO_CURVE`, ×1.5 once seen there), frogs 0.35 (`FROG_CURVE`,
×1.5 once a Sahara frog is seen there); distant chirps at half the garden's, swallows only once
seen there. In a custom mix gusts follow the palms slider (`PLACE_EVENT_LAYER`).

| hour | voices per minute (idle, clear) |
|---|---|
| 7.5 | dove 0.70, bunting 0.54, chirp 0.24, bee-eater 0.04, gust 0.35 |
| 13 | shimmer 1.52, dove 0.32, bunting 0.28, bee-eater 0.24, chirp 0.11, gust 0.57 |
| 20.5 | field crickets 1.6, frogs 0.35, gecko 0.27, gust 0.40 |
| 23 | field crickets 2.2, gecko 0.35, frogs 0.17, gust 0.33 |

**Studio**: `audio/oasis` (the trickle, murmur and palms as level traces; click to play the oasis's
garden mix), `audio/dove`, `audio/bunting`, `audio/beeeater`, `audio/cicada`, `audio/gecko`,
`audio/frogs`, and the dove and gecko curves on `audio/soundscape`.

**Not done**: no hoopoe "oop-oop-oop" or stork bill-clatter; no seasons (bee-eaters only from April
to September, frogs mostly in spring and summer). The voices do not follow the creatures on screen.
Nobody has listened yet: everything here is spectra, rates and offline levels.

## Coast (ADR 0376)
The Greek coast (`Scenery.sound: 'coast'`) plays its own profile: the `sea` and `cicadas` layers,
the shared wind ("Breeze in the pines" there), birds ("Gulls and goat bells"), crickets ("The owl
and crickets") and rain. Presets "Along the shore" and "A still night on the cove".

**The beds** (`coast-bed.ts`):
- `waves`: six stereo clips of one wave each (12.5 s). A wash rises over 1.6–2.6 s and falls slowly;
  0.9 s after its peak the backwash draws up to 2600 pebbles a second down the shore, tiny rings at
  1.3–4.4 kHz. One ear hears it 0.1–0.45 s before the other. `swash` is the same on sand, for the
  Standard collection's waves.
- `surf` (21 s), 4.5 dB under them: the far surf and small laps at the rocks.
- `cicadas` (29 s): nine singers spread across the image, in slow bouts, held between 2.5 and 5.8 kHz.

**The mix there** (`coastMix`, garden mode): sea 70 % (× 1.1 in rain), no pond water, plips,
chirps or warbler; the shared wind × 0.75 and 450 Hz higher (an airy hush; not in rain); cicadas
30 % × `CHORUS_CURVE` (0 before 6:30, 0.15 at 8 h, 0.9 at 12:30, 1 at 14:30, 0.4 at 18:30, 0 from
20:30), 0 in rain, × 0.5 in mist, × 0.7 paused, × 1.15 once a cicada is seen there. Voices per
minute at full activity: caique 0.25 (× 1.3 in rain), gull 0.35 (`GULL_CURVE`, × 1.4 once seen),
goat bells 0.3 (`GOAT_CURVE`, × 0.3 in rain, × 1.5 once the goats are seen), chapel 0.012
(`CHAPEL_CURVE`, 19–21 h), tree cricket 1.5 (`CRICKET_CURVE`), Scops owl 0.25 (`SCOPS_CURVE`, × 0.3 in rain, × 1.3 once seen),
field crickets × 0.25 of the garden's; swallows only once seen there. Gusts × 0.8.

| hour | sound (idle, clear; voices per minute) |
|---|---|
| 7 | cicadas 1.5 %; caique 0.25, gull 0.24, goat bells 0.20, gust 0.35 |
| 13 | cicadas 28 %; caique 0.25, gull 0.24, goat bells 0.16, gust 0.40 |
| 20 | cicadas 1.8 %; tree crickets 0.8, field crickets 0.2, caique 0.25, goat bells 0.12, gull 0.07, owl 0.05, chapel 0.01 |
| 23 | no cicadas; tree crickets 1.5, field crickets 0.4, caique 0.25, owl 0.24, goat bells 0.03 |

Minimum gaps: caique 50 s, gull 40 s, goat bells 45 s, owl 150 s (a spell lasts at most 42 s),
chapel 3600 s (at most once an hour of listening). Sides: the caique −0.45 and the chapel −0.55
(left in the painting), the goats +0.45, each ± a little.

**Studio**: `audio/coast` (the sea and the cicadas as level traces; click to play the coast's
garden mix at 14 h), `audio/caique`, `audio/gull`, `audio/goatbell`, `audio/chapel`, `audio/scops`,
and the cicada and owl curves on `audio/soundscape`.

**Not done**: no blue rock thrush, hoopoe or halyard tap on the mast; no seasons (cicadas sing
June to September); the voices do not follow the creatures on screen. Nobody has listened yet.

