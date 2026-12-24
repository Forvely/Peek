import {
  MIN_PASS_REASON,
  passReasonLength,
  passReasonMet,
} from './shared/page-pass';
import type { SinglePage } from './shared/page-pass';

// Block page side of the one-page pass: "Just this video" or "Just this post"
// opens a short form for the reason. Separate from Continue, so the forced wait,
// typed commitment, pass cap and cooldown don't touch it. The worker checks the
// request again. Returns the reason field.
export function mountPagePassOffer(
  anchor: Element,
  destination: string,
  noun: SinglePage['noun'],
): HTMLInputElement {
  const offer = document.createElement('button');
  offer.type = 'button';
  offer.className = 'quiet';
  offer.textContent = `Just this ${noun}`;

  const form = document.createElement('form');
  form.className = 'commitment';
  form.hidden = true;
  const label = document.createElement('label');
  label.htmlFor = 'page-pass-reason';
  label.textContent = `Why do you need this ${noun}?`;
  const input = document.createElement('input');
  input.id = 'page-pass-reason';
  input.type = 'text';
  input.className = 'config-text';
  input.autocomplete = 'off';
  const counter = document.createElement('p');
  counter.id = 'page-pass-count';
  counter.setAttribute('aria-live', 'polite');
  const count = () => {
    const length = passReasonLength(input.value);
    counter.textContent =
      length < MIN_PASS_REASON
        ? `${length} of ${MIN_PASS_REASON} characters`
        : `${length} characters`;
  };
  count();
  input.addEventListener('input', count);
  const note = document.createElement('p');
  note.id = 'page-pass-note';
  note.textContent = `Only this ${noun} opens, in this tab, and it uses none of your time.`;
  input.setAttribute('aria-describedby', `${counter.id} ${note.id}`);
  const problem = document.createElement('p');
  problem.setAttribute('role', 'status');
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.textContent = `Open this ${noun}`;
  form.append(label, input, counter, note, submit, problem);

  // Typed, like the typed commitment: no pasting or dropping text in.
  input.addEventListener('paste', (event) => event.preventDefault());
  input.addEventListener('drop', (event) => event.preventDefault());
  offer.addEventListener('click', () => {
    offer.hidden = true;
    form.hidden = false;
    input.focus();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!passReasonMet(input.value)) {
      problem.textContent = `Write a reason of at least ${MIN_PASS_REASON} characters.`;
      return;
    }
    submit.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'open-page-pass',
        destination,
        reason: input.value,
      });
      if (!response?.ok)
        throw new Error(response?.error ?? 'Could not open it. Try again.');
      window.location.href = destination;
    } catch (error) {
      problem.textContent =
        error instanceof Error ? error.message : 'Could not open it.';
      submit.disabled = false;
    }
  });

  anchor.after(offer, form);
  return input;
}
