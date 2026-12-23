// The cleanup switches in one site's advanced settings. Each switch names its
// storage key in data-key and saves on click.
export async function mountCleanup(
  group: string,
  keys: readonly string[],
): Promise<void> {
  const switches = [
    ...document.querySelectorAll<HTMLButtonElement>(`${group} .switch`),
  ];
  if (switches.length !== keys.length)
    throw new Error(`Switches are missing in ${group}.`);

  for (const switchEl of switches)
    switchEl.addEventListener('click', async () => {
      const key = switchEl.dataset.key!;
      const on = switchEl.getAttribute('aria-checked') !== 'true';
      switchEl.setAttribute('aria-checked', String(on));
      try {
        await chrome.storage.local.set({ [key]: on });
      } catch (error) {
        switchEl.setAttribute('aria-checked', String(!on));
        console.error(error);
      }
    });

  const render = (values: Record<string, unknown>) => {
    for (const switchEl of switches) {
      const key = switchEl.dataset.key!;
      if (key in values)
        switchEl.setAttribute('aria-checked', String(values[key] === true));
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
