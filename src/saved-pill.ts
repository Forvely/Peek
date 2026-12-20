// Every setting saves the moment it changes. This pops up a small "Saved" pill
// each time one does, so you can see it happen.

// Storage changes this soon after you touch the page are yours; later ones come
// from the extension itself, such as the visit timer.
const YOURS_WITHIN_MS = 3000;
const SHOWN_MS = 1600;

export function mountSavedPill(): void {
  const page = document.querySelector<HTMLElement>('main.options');
  const pill = document.querySelector<HTMLElement>('.saved-pill');
  const text = pill?.querySelector<HTMLElement>('.saved-text');
  const mark = pill?.querySelector<SVGElement>('.save-mark');
  if (!page || !pill || !text || !mark)
    throw new Error('Saved pill is missing.');

  let touchedAt = 0;
  for (const type of ['pointerdown', 'keydown', 'input', 'change'])
    page.addEventListener(type, () => (touchedAt = Date.now()), true);

  let hideTimer: number | undefined;
  mark.addEventListener('animationend', () => mark.classList.remove('peeking'));
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area !== 'local' || Date.now() - touchedAt > YOURS_WITHIN_MS) return;
    // Set while hidden so screen readers announce it each time.
    text.textContent = 'Saved';
    pill.classList.add('show');
    // Restart the peek so each save gets its own.
    mark.classList.remove('peeking');
    void mark.getBoundingClientRect();
    mark.classList.add('peeking');
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      pill.classList.remove('show');
      // Emptied once it has faded out.
      hideTimer = window.setTimeout(() => (text.textContent = ''), 300);
    }, SHOWN_MS);
  });
}
