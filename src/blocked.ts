import './styles.css';
import { mountCommitmentGate } from './typed-commitment-gate';
import { mountLockInPicker } from './lock-in-picker';
import { mountPagePassOffer } from './page-pass-offer';
import {
  PAGE_PASS_ON_KEYS,
  readPagePassOn,
  singlePage,
} from './shared/page-pass';
import { LOCK_IN_KEY, lockInChoices, readLockIn } from './shared/lock-in';
import {
  TIMER_MINUTES_KEY,
  minutesLabel,
  readTimerMinutes,
} from './shared/timer-length';
import {
  FORCED_WAIT_KEY,
  WAIT_USES_KEY,
  readForcedWait,
  readUsesToday,
  today,
  waitSeconds,
} from './shared/forced-wait';
import {
  PASS_CAP_KEY,
  PASS_USES_KEY,
  passesLeft,
  readPassCap,
  readPassUses,
} from './shared/pass-cap';
import {
  COOLDOWN_KEY,
  COOLDOWN_VISITS_KEY,
  cooldownEndsAt,
  readCooldown,
  readCooldownVisits,
} from './shared/cooldown';

import {
  LATE_NIGHT_KEY,
  isLateNight,
  readLateNight,
} from './shared/late-night';

// Late night: lead with a reminder to drink water and go to bed.
chrome.storage.local
  .get(LATE_NIGHT_KEY)
  .then((stored) => {
    const now = new Date();
    if (!isLateNight(readLateNight(stored[LATE_NIGHT_KEY]), now)) return;
    const reminder = document.querySelector<HTMLElement>('.late-night');
    const heading = reminder?.querySelector('.late-night-title');
    if (!reminder || !heading) return;
    heading.textContent = `It's ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Time for bed.`;
    reminder.hidden = false;
  })
  .catch(console.error);

const params = new URLSearchParams(window.location.search);
const destination = params.get('destination');
const title = document.querySelector('#blocked-title');
try {
  if (destination && title)
    title.textContent = `No time left for ${new URL(destination).hostname.replace(/^www\./, '')}`;
} catch {
  /* Keep the generic title for an unreadable destination. */
}
const continueButton =
  document.querySelector<HTMLButtonElement>('#continue-site');
const blockedStatus = document.createElement('p');
blockedStatus.setAttribute('role', 'status');
continueButton?.after(blockedStatus);
if (continueButton) mountCommitmentGate(continueButton);
// One-page pass, unless it's turned off for this site. The worker checks the setting too.
let passReason: HTMLInputElement | null = null;
const page = singlePage(destination ?? undefined);
if (destination && page) {
  const onKey = PAGE_PASS_ON_KEYS[page.noun];
  chrome.storage.local
    .get(onKey)
    .then((stored) => {
      if (readPagePassOn(stored[onKey]))
        passReason = mountPagePassOffer(blockedStatus, destination, page.noun);
    })
    .catch(console.error);
}

// Forced wait: Continue stays locked for a countdown that grows with each use
// today. Locked until the setting loads, so a quick click can't skip it.
let waitOn = false;
let usesToday = 0;
if (continueButton) {
  const label = continueButton.textContent;
  continueButton.disabled = true;
  chrome.storage.local
    .get([FORCED_WAIT_KEY, WAIT_USES_KEY])
    .then((stored) => {
      const settings = readForcedWait(stored[FORCED_WAIT_KEY]);
      waitOn = settings.on;
      usesToday = readUsesToday(stored[WAIT_USES_KEY]);
      return waitOn ? waitSeconds(settings, usesToday) : 0;
    })
    .catch((error) => {
      console.error(error);
      return 0;
    })
    .then((seconds) => {
      const unlock = () => {
        continueButton.textContent = label;
        continueButton.disabled = false;
      };
      if (seconds <= 0) return unlock();
      // Only time spent with this tab in front counts. Each gap between ticks
      // counts if the tab was visible when the gap began.
      let leftMs = seconds * 1000;
      let last = Date.now();
      let wasVisible = document.visibilityState === 'visible';
      const tick = () => {
        const now = Date.now();
        if (wasVisible) leftMs -= now - last;
        last = now;
        wasVisible = document.visibilityState === 'visible';
        const left = Math.ceil(leftMs / 1000);
        if (left <= 0) {
          clearInterval(timer);
          document.removeEventListener('visibilitychange', tick);
          return unlock();
        }
        continueButton.textContent = `Continue in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}${wasVisible ? '' : ' · paused'}`;
      };
      const timer = setInterval(tick, 250);
      document.addEventListener('visibilitychange', tick);
      tick();
    });
}

// Daily pass cap: say how many passes are left; with none, there's no Continue.
// The passes are shared by all blocked sites. The worker enforces the cap too;
// this is only what the page shows.
chrome.storage.local
  .get([PASS_CAP_KEY, PASS_USES_KEY])
  .then((stored) => {
    const cap = readPassCap(stored[PASS_CAP_KEY]);
    const left = passesLeft(cap, readPassUses(stored[PASS_USES_KEY]));
    if (left === null) return;
    const note = document.createElement('p');
    note.className = 'pass-note';
    const passes = cap.count === 1 ? 'pass' : 'passes';
    if (left === 0) {
      if (continueButton) continueButton.hidden = true;
      // No Continue, so the note about what Continue gives doesn't apply.
      document
        .querySelector<HTMLElement>('#timer-note')
        ?.toggleAttribute('hidden', true);
      if (title) title.textContent = 'No passes left today';
      note.textContent = `You've used today's ${cap.count === 1 ? 'pass' : `${cap.count} passes`} for blocked sites. They come back at midnight.`;
    } else {
      note.textContent = `${left} of ${cap.count} ${passes} left today, shared by all blocked sites. Continue uses one.`;
    }
    (continueButton ?? title)?.before(note);
  })
  .catch(console.error);

// Cooldown: while blocked sites cool down there's no Continue. The worker
// enforces it too; this is only what the page shows. Reloads when it's over.
chrome.storage.local
  .get([COOLDOWN_KEY, COOLDOWN_VISITS_KEY])
  .then((stored) => {
    const ends = cooldownEndsAt(
      readCooldown(stored[COOLDOWN_KEY]),
      readCooldownVisits(stored[COOLDOWN_VISITS_KEY]),
    );
    if (!ends) return;
    if (continueButton) continueButton.hidden = true;
    document
      .querySelector<HTMLElement>('#timer-note')
      ?.toggleAttribute('hidden', true);
    if (title) title.textContent = 'Blocked sites are cooling down';
    const note = document.createElement('p');
    note.className = 'pass-note';
    note.textContent = `Your next pass opens at ${new Date(ends).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
    (continueButton ?? title)?.before(note);
    setTimeout(
      () => {
        // Don't wipe a one-page pass reason that's being typed.
        if (!passReason?.value) location.reload();
      },
      ends - Date.now() + 500,
    );
  })
  .catch(console.error);

let timerMinutes = readTimerMinutes(undefined);
let lockedIn = false;
const timerNote = document.querySelector('#timer-note');
const showTimerMinutes = () => {
  if (timerNote)
    timerNote.textContent = lockedIn
      ? `Continue gives you ${minutesLabel(timerMinutes)}, and you can't end the visit early. They only count down while a blocked site is the tab in front of you.`
      : `Continue gives you ${minutesLabel(timerMinutes)}. They only count down while a blocked site is the tab in front of you.`;
};
// Continue waits for this, so a quick click can't skip the lock-in pick.
const timerReady = chrome.storage.local
  .get([TIMER_MINUTES_KEY, LOCK_IN_KEY])
  .then((stored) => {
    timerMinutes = readTimerMinutes(stored[TIMER_MINUTES_KEY]);
    const lockIn = readLockIn(stored[LOCK_IN_KEY]);
    if (lockIn.on && continueButton) {
      lockedIn = true;
      timerMinutes = mountLockInPicker(
        continueButton,
        lockInChoices(lockIn, timerMinutes),
        (minutes) => {
          timerMinutes = minutes;
          showTimerMinutes();
        },
      );
    }
    showTimerMinutes();
  })
  .catch(console.error);

continueButton?.addEventListener('click', async () => {
  if (!destination || continueButton.disabled) return;
  continueButton.disabled = true;
  try {
    await timerReady;
    const durationMs = timerMinutes * 60 * 1000;
    const response = await chrome.runtime.sendMessage({
      type: 'start-site-timer',
      durationMs,
      destination,
    });
    if (!response?.ok)
      throw new Error(
        response?.error ?? 'Could not start the timer. Please try again.',
      );
    if (waitOn)
      await chrome.storage.local
        .set({ [WAIT_USES_KEY]: { day: today(), count: usesToday + 1 } })
        .catch(console.error);
    window.location.href = destination;
  } catch (error) {
    blockedStatus.textContent =
      error instanceof Error ? error.message : 'Could not start the timer.';
    continueButton.disabled = false;
  }
});
