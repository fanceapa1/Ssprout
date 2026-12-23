# 273 · R3: The Gardens cards fill sooner

## Why
A first visitor who scrolled to Gardens on the public site saw blank cards: the last one filled
after 39 s on a loaded laptop. The fill took one garden after another, so the coast's shipped
picture (ADR 0399) waited behind two paintings, and each 8 ms slice of a painting waited for an
idle callback, which a busy page grants about four times a second.

## What
- A card within 400 px of the window takes what needs no painting at once (`Thumbnails.show`):
  its stored thumbnail, else the shipped still. This does not wait for the garden to be ready,
  for a session to end or for another garden's painting.
- While a card in the window is waiting for its picture, painting takes one slice a frame instead
  of one per idle callback, and so does the garden on view's live take. Cards in the window are
  filled first. Otherwise nothing changed (amends ADR 0339).
- A waiting card shows a pale landscape wash (CSS only), not a near-white blank.
- No new picture assets, and nothing is painted that was not painted before.

## Times

## Left open
- During a session the pre-paint still pauses, so cards never seen stay washes until it ends.
- A garden already being painted is finished before one that has just come into the window.
