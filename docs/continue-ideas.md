# Replacing the one-click "Continue" — feature ideas

Goal: Peek is for people who want a **hard lock**. Today, when a blocked site's timer runs out, the redirect page has a "Continue" button that undoes the block in one click. These are the options we brainstormed. Tick the ones to build.

## Friction on Continue (soft options)

- [ ] **Forced wait** — the Continue button appears only after a countdown (e.g. 10–30 s), maybe longer each time it's used.
- [ ] **Typed commitment** — the user must type a sentence ("I choose to keep browsing <site>") or a reason before Continue unlocks.
- [ ] **Limited pass** — Continue grants only a short extra window (e.g. 5 min), then the block comes back.
- [ ] **Daily pass cap** — at most 2–3 passes per site per day; after that, no Continue.
- [ ] **Cooldown** — after a pass is used, that site can't be unlocked again for a set time (e.g. 1 hour).

## Hard lock options

- [ ] **Strict mode** — no Continue button at all; the site stays blocked until the timer or schedule ends (or until tomorrow).
- [ ] **Lock-in session** — pick a length up front (2 h, until tomorrow morning, …). Once started it can't be shortened or cancelled.
- [ ] **Scheduled unlock only** — sites can be reached only in allowed windows; outside them, no way in.
- [ ] **Locked settings during a lock** — the options page is read-only while a lock is active, so blocks can't be removed or timers lengthened.

## Stopping the obvious workarounds

- [ ] **Block chrome://extensions** during a lock (or redirect away from it) so the extension can't simply be disabled or removed.
  - Note: extensions can't truly block `chrome://` pages; this is best-effort (e.g. closing or redirecting the tab when it's opened).
- [ ] **Removal cooldown** — turning off strict mode or deleting a block only takes effect after a long delay (e.g. 24 h).
- [ ] **Hidden passphrase** — set a long passphrase when the lock starts; it's hidden during the lock and must be typed to end it early.

## Open questions

- Should these be per site or global?
- Default mode for new users: soft friction or strict?
- What happens on a fresh install or after reinstall — is a lock lost?
