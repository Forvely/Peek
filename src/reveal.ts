// Shows or hides a panel with the opening animation in styles.css (.reveal):
// the panel grows while its children drop in one by one with a slight spring,
// and closing plays it back before the panel is hidden.
//
// The .collapsed class is only there while the panel animates, so code that
// sets `hidden` directly (such as restoring saved settings) still works.

// How long closing takes; the .reveal.collapsed transitions in styles.css match it.
const CLOSE_MS = 320;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const hideTimers = new WeakMap<HTMLElement, number>();

export function setRevealed(panel: HTMLElement, open: boolean): void {
  clearTimeout(hideTimers.get(panel));
  if (open) {
    if (!panel.hidden && !panel.classList.contains('collapsed')) return;
    // Number the shown children so each drops in a little after the last.
    let index = 0;
    for (const child of panel.querySelectorAll<HTMLElement>(':scope > *'))
      child.style.setProperty('--i', String(child.hidden ? 0 : index++));
    if (panel.hidden) {
      panel.classList.add('collapsed');
      panel.hidden = false;
    }
    // Lay out the collapsed state first, so the opening transitions run.
    void panel.offsetHeight;
    panel.classList.remove('collapsed');
  } else {
    if (panel.hidden) return;
    panel.classList.add('collapsed');
    hideTimers.set(
      panel,
      window.setTimeout(
        () => {
          panel.hidden = true;
          panel.classList.remove('collapsed');
        },
        reducedMotion.matches ? 0 : CLOSE_MS,
      ),
    );
  }
}
