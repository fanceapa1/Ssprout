# 311 · Gardens, Sound and More

## What
Task R8 of the UI revamp (ADR 0440, docs/research/ui-revamp.md §6.10, §12, §14). Built against the panel contract; the page shows
the new insides in the old dialogs and dock until the panels are wired.
- **Gardens**: a card has a wide picture, *16 plants, 21 h 40 min* and *Open*; the panel closes once the garden is there.
- **Sound**: one narrow column with the switch first. The settings and their rules are the old ones.
- **More**: rows with how each thing stands: the floating timer, notifications (new), pressed flowers, garden data, tips; on a phone
  gardens and sound too.
- The message while a garden opens is a plain bar under the top row, and says when it is open.
- Studio section `ui-more`; docs/systems/ui.md › Gardens, More, Audio.

## Choices
- The whole garden card is the button, with *Open* drawn on it: one large target, and the hooks the visits use stay.
- The failure text stands on the card as well as in the message, because on a phone the panel covers the message.
- A sound's name still turns it off and on. The pictures have a plain label, but the toggle remembers the level.
- *Auto* stands where the pictures have numbers while a mix follows the garden: those numbers are not what plays.
- The import question adds what the file holds. "It has 16 plants" alone could be read as the file.
- A fifth notification line, *Not available in this browser*: iPhones have none outside an installed app.
- The stills are 320×200 instead of 224×140, because the card is wider. Stored ones of the old size are made again once.

## Changed when it was wired
The gardens not on view were first pre-painted for everybody. That asked every first visit for two more gardens' painters, so
it waits again until the cards are about to be seen.

## Left
- Nobody has looked at these screens yet: the captures were still queued when the tasks were joined. Look at `ui-more` in the studio.
- The wiring in `ui/index.ts`, and running the adapted specs after it: gardens, opening-garden, prepaint, sceneries,
  garden-import, sound-mixer, ui-menu.
- With it go `createHints`, `createGardenData`, `createSoundMixer` (the old dialogs), `tools.ts` with its rules in `more.css`, and the
  `opening` ink icon.
- The accounts specs still press *Export garden* and open the old dialog (R11).
