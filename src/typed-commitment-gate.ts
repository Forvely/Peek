import {
  TYPED_COMMITMENT_KEY,
  commitmentMet,
  readTypedCommitment,
} from './shared/typed-commitment';

// Block page side of Typed commitment. Uses aria-disabled rather than disabled
// so it stacks with the forced wait, which drives `disabled` on its own.
export function mountCommitmentGate(continueButton: HTMLButtonElement): void {
  continueButton.setAttribute('aria-disabled', 'true');
  // Capture phase: runs before the page's own Continue handler.
  continueButton.addEventListener(
    'click',
    (event) => {
      if (continueButton.getAttribute('aria-disabled') === 'true')
        event.stopImmediatePropagation();
    },
    true,
  );

  chrome.storage.local
    .get(TYPED_COMMITMENT_KEY)
    .then((stored) => readTypedCommitment(stored[TYPED_COMMITMENT_KEY]))
    .catch((error) => {
      console.error(error);
      return readTypedCommitment(undefined);
    })
    .then((settings) => {
      if (!settings.on) {
        continueButton.removeAttribute('aria-disabled');
        return;
      }
      const field = document.createElement('div');
      field.className = 'commitment';
      const label = document.createElement('label');
      label.htmlFor = 'commitment-text';
      const target = document.createElement('blockquote');
      const input = document.createElement('textarea');
      input.id = 'commitment-text';
      input.className = 'config-text';
      input.rows = 3;
      input.autocomplete = 'off';
      const progress = document.createElement('p');
      progress.id = 'commitment-progress';
      progress.setAttribute('aria-live', 'polite');
      input.setAttribute('aria-describedby', progress.id);

      if (settings.mode === 'sentence') {
        label.textContent = 'Type this sentence to unlock Continue:';
        target.textContent = settings.sentence;
        field.append(label, target, input, progress);
      } else {
        label.textContent = 'Why do you want to open this site right now?';
        field.append(label, input, progress);
      }

      const update = () => {
        const typed = input.value;
        const met = commitmentMet(settings, typed);
        continueButton.setAttribute('aria-disabled', String(!met));
        if (settings.mode === 'reason') {
          const count = typed.replace(/\s+/g, ' ').trim().length;
          progress.textContent = met
            ? 'Continue is unlocked.'
            : `${count} of ${settings.minLength} characters`;
        } else {
          const so = typed.replace(/\s+/g, ' ').trimStart();
          progress.textContent = met
            ? 'Continue is unlocked.'
            : settings.sentence.startsWith(so)
              ? 'Keep typing.'
              : "That doesn't match the sentence yet.";
        }
      };
      // Every letter has to be typed: no pasting or dropping text in.
      input.addEventListener('paste', (event) => event.preventDefault());
      input.addEventListener('drop', (event) => event.preventDefault());
      input.addEventListener('input', update);
      continueButton.before(field);
      update();
      input.focus();
    });
}
