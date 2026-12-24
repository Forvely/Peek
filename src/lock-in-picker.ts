import { minutesLabel } from './shared/timer-length';

// Block page side of Lock-in session: bars to pick the visit's length, shown
// above Continue. Starts on the last, the normal time per visit, so picking is
// optional; returns it and reports each new pick.
export function mountLockInPicker(
  continueButton: HTMLElement,
  choices: number[],
  onPick: (minutes: number) => void,
): number {
  const normal = choices[choices.length - 1]!;
  const field = document.createElement('div');
  field.className = 'lock-in';
  const label = document.createElement('p');
  label.id = 'lock-in-label';
  label.textContent = 'How long is this visit?';
  const bars = document.createElement('div');
  bars.className = 'length-bars';
  bars.setAttribute('role', 'radiogroup');
  bars.setAttribute('aria-labelledby', label.id);
  for (const minutes of choices) {
    const choice = document.createElement('label');
    choice.style.setProperty('--minutes', String(minutes));
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'visit-length';
    radio.setAttribute('aria-label', minutesLabel(minutes));
    radio.checked = minutes === normal;
    radio.addEventListener('change', () => onPick(minutes));
    const bar = document.createElement('span');
    bar.className = 'bar';
    choice.append(radio, bar, `${minutes} min`);
    bars.append(choice);
  }
  field.append(label, bars);
  continueButton.before(field);
  return normal;
}
