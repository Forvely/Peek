// Every setting saves the moment it changes. This pops up a small "Saved" pill
// so you can see it happen, but only once you've paused: clicking a stepper up
// ten times gives one "Saved" at the end, not ten.

// Storage changes this soon after you touch the page are yours; later ones come
// from the extension itself, such as the visit timer.
const YOURS_WITHIN_MS = 3000;
// How long you have to stop for the changes to count as done. Typing gets
// longer, since people pause between words.
const SETTLE_MS = 700;
const SETTLE_TYPING_MS = 1500;
const SHOWN_MS = 1600;

export function mountSavedPill(): void {
  const page = document.querySelector<HTMLElement>('main.options');
  const pill = document.querySelector<HTMLElement>('.saved-pill');
  const text = pill?.querySelector<HTMLElement>('.saved-text');
  const mark = pill?.querySelector<SVGElement>('.save-mark');
  if (!page || !pill || !text || !mark)
    throw new Error('Saved pill is missing.');

  let touchedAt = 0;
  // A save that hasn't been confirmed yet.
  let unconfirmed = false;
  let pressing = false;
  let settleTimer: number | undefined;
  let hideTimer: number | undefined;

  const typing = () =>
    document.activeElement instanceof HTMLTextAreaElement ||
    (document.activeElement instanceof HTMLInputElement &&
      !['checkbox', 'radio'].includes(document.activeElement.type));

  const hide = () => {
    clearTimeout(hideTimer);
    pill.classList.remove('show');
    // Emptied once it has faded out.
    hideTimer = window.setTimeout(() => (text.textContent = ''), 300);
  };

  const show = () => {
    clearTimeout(hideTimer);
    // Set while hidden so screen readers announce it each time.
    text.textContent = 'Saved';
    pill.classList.add('show');
    // Restart the peek so each confirmation gets its own.
    mark.classList.remove('peeking');
    void mark.getBoundingClientRect();
    mark.classList.add('peeking');
    hideTimer = window.setTimeout(hide, SHOWN_MS);
  };

  // Wait for a pause; any new save or touch starts the wait again.
  const settle = () => {
    clearTimeout(settleTimer);
    if (!unconfirmed || pressing) return;
    settleTimer = window.setTimeout(
      () => {
        unconfirmed = false;
        show();
      },
      typing() ? SETTLE_TYPING_MS : SETTLE_MS,
    );
  };

  const touched = () => {
    touchedAt = Date.now();
    // Busy again: the pill gets out of the way until the next pause.
    if (pill.classList.contains('show')) hide();
    settle();
  };
  for (const type of ['keydown', 'input', 'change'])
    page.addEventListener(type, touched, true);
  // Nothing shows while a button is held down.
  page.addEventListener(
    'pointerdown',
    () => {
      pressing = true;
      touched();
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(type, () => {
      pressing = false;
      settle();
    });

  mark.addEventListener('animationend', () => mark.classList.remove('peeking'));
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area !== 'local' || Date.now() - touchedAt > YOURS_WITHIN_MS) return;
    unconfirmed = true;
    settle();
  });
}
