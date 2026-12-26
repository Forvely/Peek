import { setRevealed } from './reveal';

// The cleanup switches in one site's advanced settings. Each switch names its
// storage key in data-key and saves on click. A switch with aria-controls also
// shows the settings under it while it is on.
export async function mountCleanup(
  group: string,
  keys: readonly string[],
): Promise<void> {
  const switches = [
    ...document.querySelectorAll<HTMLButtonElement>(`${group} .switch`),
  ];
  if (switches.length !== keys.length)
    throw new Error(`Switches are missing in ${group}.`);

  const panelOf = (switchEl: HTMLButtonElement) =>
    document.getElementById(switchEl.getAttribute('aria-controls') ?? '');

  for (const switchEl of switches)
    switchEl.addEventListener('click', async () => {
      const key = switchEl.dataset.key!;
      const on = switchEl.getAttribute('aria-checked') !== 'true';
      const panel = panelOf(switchEl);
      switchEl.setAttribute('aria-checked', String(on));
      if (panel) setRevealed(panel, on);
      try {
        await chrome.storage.local.set({ [key]: on });
      } catch (error) {
        switchEl.setAttribute('aria-checked', String(!on));
        if (panel) setRevealed(panel, !on);
        console.error(error);
      }
    });

  const render = (values: Record<string, unknown>) => {
    for (const switchEl of switches) {
      const key = switchEl.dataset.key!;
      if (!(key in values)) continue;
      const on = values[key] === true;
      const panel = panelOf(switchEl);
      switchEl.setAttribute('aria-checked', String(on));
      if (panel) setRevealed(panel, on);
    }
  };

  // Follow storage so the switches stay right if changed in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of keys)
      if (changes[key]) render({ [key]: changes[key].newValue });
  });
  try {
    const values = await chrome.storage.local.get([...keys]);
    render(Object.fromEntries(keys.map((key) => [key, values[key] ?? false])));
  } catch (error) {
    console.error(error);
  }
  for (const switchEl of switches) switchEl.disabled = false;
}
