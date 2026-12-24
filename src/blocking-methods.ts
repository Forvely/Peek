import { setRevealed } from './reveal';
import {
  FORCED_WAIT_KEY,
  readForcedWait,
  waitSeconds,
} from './shared/forced-wait';

// Blocking methods card: makes the controls react, and saves Forced wait. The
// other methods are saved by their own *-setting.ts files.
export function mountBlockingMethods(): void {
  const card = document.querySelector<HTMLElement>('.methods');
  if (!card) return;

  // Each switch shows or hides the settings under it, animated (reveal.ts).
  for (const sw of card.querySelectorAll<HTMLButtonElement>('.switch')) {
    const config = document.getElementById(
      sw.getAttribute('aria-controls') ?? '',
    );
    sw.addEventListener('click', () => {
      const on = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(on));
      if (config) setRevealed(config, on);
    });
  }

  // Pill groups: one pick each.
  for (const group of card.querySelectorAll<HTMLElement>('[data-choice]')) {
    group.addEventListener('click', (event) => {
      const pill = (event.target as Element).closest('button');
      if (!pill || pill.disabled) return;
      for (const other of group.querySelectorAll('button'))
        other.setAttribute('aria-pressed', String(other === pill));
      group.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  // Segmented controls: smear the thumb on every pick.
  for (const group of card.querySelectorAll<HTMLElement>('.segmented')) {
    group.addEventListener('change', (event) => {
      // Loading a saved choice fires this on the group itself: no animation then.
      if (event.target === group) return;
      group.classList.remove('sliding');
      void group.offsetWidth;
      group.classList.add('sliding');
    });
    group.addEventListener('animationend', () =>
      group.classList.remove('sliding'),
    );
  }

  // − and + steppers.
  for (const stepper of card.querySelectorAll<HTMLElement>('.stepper')) {
    const output = stepper.querySelector('output')!;
    const dots = stepper.querySelector<HTMLElement>('.pass-dots');
    const min = Number(stepper.dataset.min);
    const max = Number(stepper.dataset.max);
    const step = Number(stepper.dataset.step);
    const render = () => {
      const value = Number(output.value);
      for (const button of stepper.querySelectorAll<HTMLButtonElement>(
        'button',
      ))
        button.disabled =
          button.dataset.dir === '1' ? value >= max : value <= min;
      if (dots)
        dots.replaceChildren(
          ...Array.from({ length: value }, () => document.createElement('i')),
        );
    };
    stepper.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        'button[data-dir]',
      );
      if (!button) return;
      const next = Number(output.value) + Number(button.dataset.dir) * step;
      output.value = String(Math.min(max, Math.max(min, next)));
      render();
    });
    render();
  }

  // Cooldown: a smaller copy of the Time per visit dial, in 5-minute steps.
  for (const dial of card.querySelectorAll<HTMLElement>('.minutes-dial')) {
    const input = dial.querySelector('input')!;
    const presets = dial.nextElementSibling;
    const min = Number(dial.dataset.min);
    const max = Number(dial.dataset.max);
    const set = (minutes: number) => {
      const value = Math.min(max, Math.max(min, Math.round(minutes) || min));
      input.value = String(value);
      input.style.setProperty('--digits', String(input.value.length));
      for (const button of dial.querySelectorAll<HTMLButtonElement>(
        '[data-step]',
      ))
        button.disabled =
          Number(button.dataset.step) > 0 ? value >= max : value <= min;
      for (const preset of presets?.querySelectorAll<HTMLButtonElement>(
        '[data-minutes]',
      ) ?? [])
        preset.setAttribute(
          'aria-pressed',
          String(Number(preset.dataset.minutes) === value),
        );
    };
    dial.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        '[data-step]',
      );
      if (button) set(Number(input.value) + Number(button.dataset.step));
    });
    input.addEventListener('input', () =>
      input.style.setProperty('--digits', String(input.value.length || 1)),
    );
    input.addEventListener('change', () => set(Number(input.value)));
    presets?.addEventListener('click', (event) => {
      const preset = (event.target as Element).closest<HTMLButtonElement>(
        '[data-minutes]',
      );
      if (preset) set(Number(preset.dataset.minutes));
    });
    set(Number(input.value));
  }

  // Forced wait: every change saves; the ladder shows the first six waits.
  const waitSwitch = card.querySelector<HTMLButtonElement>(
    '[aria-controls="m-wait-config"]',
  );
  const waitConfig = document.getElementById('m-wait-config');
  const ladder = card.querySelector<HTMLOListElement>('.wait-ladder ol');
  const ladderGroups = card.querySelectorAll<HTMLElement>('[data-ladder]');
  const picked = (name: string) =>
    card.querySelector<HTMLButtonElement>(
      `[data-ladder="${name}"] [aria-pressed="true"]`,
    )?.dataset.value;
  const currentWait = () =>
    readForcedWait({
      on: waitSwitch?.getAttribute('aria-checked') === 'true',
      start: Number(picked('start')),
      grow: picked('grow'),
    });
  const drawLadder = () => {
    if (!ladder) return;
    const settings = currentWait();
    const waits = Array.from({ length: 6 }, (_, i) => waitSeconds(settings, i));
    const longest = Math.max(...waits);
    ladder.replaceChildren(
      ...waits.map((wait, i) => {
        const li = document.createElement('li');
        // Square root keeps the early, short waits visibly different.
        li.style.setProperty('--h', String(Math.sqrt(wait / longest)));
        const label =
          wait >= 60 ? `${+(wait / 60).toFixed(1)} min` : `${wait} s`;
        li.innerHTML = `<span class="rung"></span><b>${label}</b>`;
        li.setAttribute('aria-label', `Visit ${i + 1}: ${label}`);
        return li;
      }),
    );
  };
  const saveWait = () => {
    drawLadder();
    chrome.storage.local
      .set({ [FORCED_WAIT_KEY]: currentWait() })
      .catch(console.error);
  };
  // Runs after the switch handler above has flipped aria-checked.
  waitSwitch?.addEventListener('click', saveWait);
  ladderGroups.forEach((group) => group.addEventListener('change', saveWait));
  chrome.storage.local
    .get(FORCED_WAIT_KEY)
    .then((stored) => {
      const settings = readForcedWait(stored[FORCED_WAIT_KEY]);
      waitSwitch?.setAttribute('aria-checked', String(settings.on));
      if (waitConfig) waitConfig.hidden = !settings.on;
      for (const group of ladderGroups) {
        const value = String(
          group.dataset.ladder === 'start' ? settings.start : settings.grow,
        );
        for (const pill of group.querySelectorAll<HTMLButtonElement>('button'))
          pill.setAttribute(
            'aria-pressed',
            String(pill.dataset.value === value),
          );
      }
    })
    .catch(console.error)
    .finally(() => {
      drawLadder();
      // Off until the saved state is in, so a click can't land on the default.
      if (waitSwitch) waitSwitch.disabled = false;
    });

  // Typed commitment: show the field for the chosen kind of text.
  const typeMode = card.querySelector<HTMLElement>('[data-type-mode]');
  typeMode?.addEventListener('change', () => {
    const mode = typeMode.querySelector<HTMLInputElement>(':checked')?.value;
    for (const panel of card.querySelectorAll<HTMLElement>('[data-type-panel]'))
      panel.hidden = panel.dataset.typePanel !== mode;
  });

  // Lock-in session: lengths longer than the time per visit can't be picked.
  // They keep their tick, so raising the time brings them back.
  const lengths = card.querySelector<HTMLElement>('[data-lock-lengths]');
  const cap = card.querySelector<HTMLElement>('.lock-cap');
  const minutesInput =
    document.querySelector<HTMLInputElement>('#timer-minutes');
  const capLengths = () => {
    if (!lengths || !cap) return;
    const limit = Number(minutesInput?.value) || 5;
    const boxes = [...lengths.querySelectorAll('input')];
    for (const box of boxes) box.disabled = Number(box.value) > limit;
    if (!boxes.some((box) => box.checked && !box.disabled))
      cap.textContent = `None picked, so the block page offers your full ${limit} min.`;
    else if (boxes.some((box) => box.disabled))
      cap.textContent = `Your time per visit is ${limit} min, so longer lengths are off.`;
    else
      cap.textContent = `Pick as many as you like. Your full ${limit} min is always offered too.`;
  };
  minutesInput?.addEventListener('input', capLengths);
  lengths?.addEventListener('change', capLengths);
  capLengths();
}
