import {
  BLACKLIST_KEY,
  DEFAULT_BLACKLIST,
  readBlacklist,
  sitePatterns,
} from './shared/blacklist';

// Accepts "example.com", "www.Example.com." or a pasted URL; returns the bare site.
export function normalizeDomain(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  try {
    const url = new URL(text.includes('://') ? text : `http://${text}`);
    // Blocking a site also blocks its subdomains, so "www." would only narrow it.
    const host = url.hostname.replace(/\.$/, '').replace(/^www\./, '');
    return /^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

export async function mountDomainTags(): Promise<void> {
  const field = document.querySelector<HTMLElement>('.domain-field');
  const list = document.querySelector<HTMLUListElement>('.domain-tags');
  const input = document.querySelector<HTMLInputElement>('#domain-input');
  const message = document.querySelector<HTMLElement>('.domain-message');
  if (!field || !list || !input || !message)
    throw new Error('Domain controls are missing.');

  let domains: string[] = [];
  const suggestions = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.domain-suggestions button[data-suggest]',
    ),
  ];

  const render = () => {
    // A suggestion that's already in the list has nothing left to add.
    for (const button of suggestions)
      button.parentElement!.hidden = domains.includes(
        normalizeDomain(button.dataset.suggest ?? '') ?? '',
      );
    const row = suggestions[0]?.closest('ul');
    if (row)
      row.hidden = suggestions.every((button) => button.parentElement!.hidden);
    list.replaceChildren(
      ...domains.map((domain) => {
        const tag = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = domain;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.dataset.domain = domain;
        remove.setAttribute('aria-label', `Remove ${domain}`);
        remove.textContent = '×';
        tag.append(text, remove);
        return tag;
      }),
    );
  };

  const save = () =>
    chrome.storage.local.set({ [BLACKLIST_KEY]: domains }).catch((error) => {
      message.textContent = 'Could not save domains. Please reopen this page.';
      console.error(error);
    });

  // Releases the site access granted for an added domain. Defaults are granted by the
  // manifest (required), so they cannot be removed and are skipped.
  const releaseAccess = async (domain: string) => {
    if (DEFAULT_BLACKLIST.includes(domain) || domains.includes(domain)) return;
    try {
      await chrome.permissions.remove({ origins: sitePatterns(domain) });
    } catch (error) {
      console.error(error);
    }
  };

  const removeDomain = (domain: string) => {
    domains = domains.filter((item) => item !== domain);
    message.textContent = `Removed ${domain}.`;
    render();
    void save();
    void releaseAccess(domain);
  };

  // The countdown overlay needs access to the site; blocking itself works without it.
  const requestAccess = async (domain: string) => {
    try {
      const granted = await chrome.permissions.request({
        origins: sitePatterns(domain),
      });
      if (!granted)
        message.textContent = `${domain} will be blocked, but the countdown won't show there without site access.`;
    } catch (error) {
      console.error(error);
    }
  };

  // Must run straight from a key press or click: Chrome requires that for permission prompts.
  const addDomain = (domain: string) => {
    if (domains.includes(domain)) {
      message.textContent = `${domain} is already added.`;
      return;
    }
    domains = [...domains, domain];
    message.textContent = '';
    render();
    void save();
    void requestAccess(domain);
  };

  try {
    const saved: unknown = (await chrome.storage.local.get(BLACKLIST_KEY))[
      BLACKLIST_KEY
    ];
    domains = readBlacklist(saved);
  } catch (error) {
    message.textContent = 'Could not load saved domains.';
    console.error(error);
  }
  render();
  input.disabled = false;

  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    // Backspace in an empty field removes the last tag; holding it down won't clear them all.
    if (event.key === 'Backspace') {
      if (input.value || event.repeat || !domains.length) return;
      event.preventDefault();
      removeDomain(domains[domains.length - 1]!);
      return;
    }

    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!input.value.trim()) return;

    const domain = normalizeDomain(input.value);
    if (!domain) {
      message.textContent = 'Enter a domain like example.com.';
      return;
    }
    input.value = '';
    addDomain(domain);
  });

  // Clicking a suggested site adds it like typing it would.
  for (const button of suggestions) {
    button.setAttribute('aria-label', `Add ${button.dataset.suggest}`);
    button.addEventListener('click', () => {
      const domain = normalizeDomain(button.dataset.suggest ?? '');
      if (domain) addDomain(domain);
      // The button hides once its site is added; keep focus on the page.
      input.focus();
    });
  }

  list.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      'button[data-domain]',
    );
    if (!button?.dataset.domain) return;
    removeDomain(button.dataset.domain);
    input.focus();
  });

  // Clicking empty space in the box focuses the text field.
  field.addEventListener('click', (event) => {
    if (event.target === field) input.focus();
  });
}
