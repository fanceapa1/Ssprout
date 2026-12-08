# ADR 0416: What friends see; visibility; display names

- Status: accepted (server half, U13; U14 enforces visibility for visits)
- Date: 2026-12-08
- Builds on: ADR 0415

## Context
The display name is the only free text one person shows another (plan §3.1, §3.5). The plan gives
its outline (1–24 characters of letters, digits, spaces and `' - .`, a small blocklist, not unique)
and the visibility setting (`friends` by default or *Only me*, no public option). It leaves open
normalisation, invisible characters, confusables and what exactly each side sees.

## Decision

### What each side sees
- **Friends:** each other's display name, an opaque account id, and the date they became friends;
  later the garden snapshot (U14).
- **The receiver of a request:** the sender's display name and account id (to block or report).
- **The sender of a request:** only that it waits (id and time): never the receiver's name, id or
  code, whether it waits, was declined or is across a block.
- **The redeemer of an invite:** nothing about the inviter until they are friends.
- **The blocker:** the blocked person's name as the blocker last saw it.
- **Nobody else** sees anything. The sign-in name, the garden key and devices stay private.
- A name the viewer has reported is shown as `null` ("A gardener") to that viewer until the report is
  resolved. A name the owner reset is `null` for everyone.

### Visibility
`accounts.visibility` is `'friends'` (default) or `'private'` ("Only me"). Private keeps friendships
and names; friends see a closed gate on a visit. This task stores and serves it to its owner only;
U14 enforces it with one `403 resting` for private and not-friends alike. No public value exists.

### Display names
1. **Normalise:** NFKC (folds full-width, mathematical and other compatibility letters, so styled
   look-alikes become plain and the blocklist sees them); `’` and `ʼ` → `'`, Unicode hyphens → `-`;
   every run of white space (no-break and ideographic spaces, line breaks) → one space; trim.
2. **Length:** 1–24 code points after normalising (code points, not UTF-16 units; at most 400 units
   are read at all).
3. **Characters:** letters, combining marks, decimal digits, the space and `' - .`. Everything else is
   refused, notably every invisible or format character: zero-width space and joiners, bidi controls
   and isolates, soft hyphen, controls, private use, emoji. Refusing ZWNJ costs some Persian and
   Indic spellings; the safety of "what you see is all there is" wins.
4. **Shape:** at least one letter; no mark at the start or on punctuation; at most two combining
   marks in a row (no "zalgo" text that spills over neighbours).
5. **Scripts:** one script, or the mixes UTS #39 "highly restrictive" allows (Latin with
   Han/Hiragana/Katakana, Han/Bopomofo, Han/Hangul). This stops mixed-script spoofs (`Pаypal` with a
   Cyrillic `а`) and blocklist evasion with look-alike letters.
6. **Blocklist:** a small list (profanity, slurs, sexual terms, and names that impersonate the
   service: admin, moderator, support, Study Sprout), matched as whole words and, for a few strings
   never inside a kind name, as substrings, after removing accents, reading digits as letters,
   dropping separators and collapsing repeated letters. It is a speed bump: the real tools are
   report, block and the owner's reset. Word-only matching avoids refusing `Cassandra`, `Dickens`,
   `Nazira`.
7. **Not unique, not confusable-checked within a script.** A name identifies nobody (anyone may be
   called Mika), so a confusables table would not stop impersonation; what does is that requests
   come only from people who were given your code, and the client says to accept only people you
   know.
8. Changes: any time, 10 an hour with new codes.

## Consequences
- A friend list can hold two people with the same name; the client may tell them apart by the date
  they became friends.
- Some real names are refused (mixed scripts, rare characters, a blocklist word); the message says
  which rule, never which word.
- The blocklist is English-centred; reports cover the rest.

## Alternatives considered
- **NFC only:** keeps styled look-alikes that slip past the blocklist. Rejected.
- **Unique names, or a confusables skeleton per name:** adds an enumeration surface (taken or not)
  and does not prevent impersonation by plain names. Rejected.
- **A large blocklist:** many false positives on real names in many languages. Rejected.
