# 338: Tips leave by themselves in focus

**What.** A tip shown during focus fades out after twenty seconds with its control, and stands again in the break (ADR 0457, the
owner's decision). One tip in a block of focus. Garden messages were short already and are unchanged.

**On the way.**
- When a note left while the controls were faded, the other words of its bar shone up for a moment as the bar faded. The bar now goes whole.
- On a phone the speaker did not come back for the note about the bell: the bar's own fade won over it.

**How.** `tip-turn.ts` holds the rule; the time is the app's clock, looked at on the controller's tick. The specs that dismissed one tip in
focus and waited for the next now find it in the break.

**Left.** The floating timer's button is there only in focus, so its tip comes back in the next block, not in the break.
