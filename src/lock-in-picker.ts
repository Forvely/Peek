import { minutesLabel } from './shared/timer-length';

// Block page side of Lock-in session: pills to pick the visit's length, shown
// above Continue. Starts on the shortest; returns it and reports each new pick.
export function mountLockInPicker(
  continueButton: HTMLElement,
  choices: number[],
  onPick: (minutes: number) => void,
): number {
  const field = document.createElement('div');
  field.className = 'lock-in';
  const label = document.createElement('p');
  label.id = 'lock-in-label';
  label.textContent = 'How long is this visit?';
  const list = document.createElement('ul');
  list.className = 'minute-presets';
  list.setAttribute('aria-labelledby', label.id);
  for (const minutes of choices) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.textContent = `${minutes} min`;
    pill.setAttribute('aria-label', minutesLabel(minutes));
    pill.setAttribute('aria-pressed', String(minutes === choices[0]));
    pill.addEventListener('click', () => {
      for (const other of list.querySelectorAll('button'))
        other.setAttribute('aria-pressed', String(other === pill));
      onPick(minutes);
    });
    const item = document.createElement('li');
    item.append(pill);
    list.append(item);
  }
  field.append(label, list);
  continueButton.before(field);
  return choices[0]!;
}
