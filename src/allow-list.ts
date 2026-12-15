// A tag field for an allow list (YouTube channels, subreddits) saved in chrome.storage.local.
export interface AllowList<T> {
  section: HTMLElement; // Holds .allow-field, .allow-tags, an input and .allow-message.
  storageKey: string;
  noun: string; // "channels", used in error messages.
  read: (value: unknown) => T[];
  id: (item: T) => string;
  label: (item: T) => string;
  // Turns typed text into an item, or returns a message explaining what to paste.
  parse: (text: string, say: (message: string) => void) => Promise<T | string>;
  // Called when an item that is already listed is added again; return true if it changed.
  merge?: (existing: T, incoming: T) => boolean;
}

export async function mountAllowList<T>(list: AllowList<T>): Promise<void> {
  const field = list.section.querySelector<HTMLElement>('.allow-field');
  const tags = list.section.querySelector<HTMLUListElement>('.allow-tags');
  const input = list.section.querySelector<HTMLInputElement>('input');
  const message = list.section.querySelector<HTMLElement>('.allow-message');
  if (!field || !tags || !input || !message)
    throw new Error(`Controls for ${list.noun} are missing.`);

  let items: T[] = [];
  let pending = false;

  const render = () => {
    tags.replaceChildren(
      ...items.map((item) => {
        const tag = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = list.label(item);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.dataset.id = list.id(item);
        remove.setAttribute('aria-label', `Remove ${list.label(item)}`);
        remove.textContent = '×';
        tag.append(text, remove);
        return tag;
      }),
    );
  };

  const save = () =>
    chrome.storage.local
      .set({ [list.storageKey]: items })
      .catch((error: unknown) => {
        message.textContent = `Could not save ${list.noun}. Please reopen this page.`;
        console.error(error);
      });

  const add = (item: T) => {
    const existing = items.find((other) => list.id(other) === list.id(item));
    if (existing) {
      if (list.merge?.(existing, item)) {
        render();
        void save();
      }
      message.textContent = `${list.label(existing)} is already allowed.`;
      return;
    }
    items = [...items, item];
    message.textContent = `Added ${list.label(item)}.`;
    render();
    void save();
  };

  const remove = (id: string) => {
    const item = items.find((other) => list.id(other) === id);
    items = items.filter((other) => list.id(other) !== id);
    if (item) message.textContent = `Removed ${list.label(item)}.`;
    render();
    void save();
  };

  try {
    items = list.read(
      (await chrome.storage.local.get(list.storageKey))[list.storageKey],
    );
  } catch (error) {
    message.textContent = `Could not load saved ${list.noun}.`;
    console.error(error);
  }
  render();
  input.disabled = false;

  // The popup can change the list while this page is open.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[list.storageKey]) return;
    items = list.read(changes[list.storageKey]!.newValue);
    render();
  });

  input.addEventListener('keydown', async (event) => {
    if (event.isComposing) return;
    // Backspace in an empty field removes the last tag; holding it down won't clear them all.
    if (event.key === 'Backspace') {
      if (input.value || event.repeat || !items.length) return;
      event.preventDefault();
      remove(list.id(items[items.length - 1]!));
      return;
    }
    if (event.key !== 'Enter' || pending) return;
    event.preventDefault();
    if (!input.value.trim()) return;

    pending = true;
    input.disabled = true;
    try {
      const result = await list.parse(input.value, (text) => {
        message.textContent = text;
      });
      if (typeof result === 'string') {
        message.textContent = result;
      } else {
        input.value = '';
        add(result);
      }
    } finally {
      pending = false;
      input.disabled = false;
      input.focus();
    }
  });

  tags.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      'button[data-id]',
    );
    if (!button?.dataset.id) return;
    remove(button.dataset.id);
    input.focus();
  });

  // Clicking empty space in the box focuses the text field.
  field.addEventListener('click', (event) => {
    if (event.target === field) input.focus();
  });
}
