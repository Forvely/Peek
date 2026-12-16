import { mountDisclosure } from './advanced-settings';
import { SCHEDULE_KEY, readSchedule } from './shared/schedule';
import type { Schedule } from './shared/schedule';

// Advanced settings of the timer card: which days and hours Peek blocks on.
export async function mountSchedule(): Promise<void> {
  const toggle = document.querySelector<HTMLButtonElement>(
    '.advanced-toggle[aria-controls="timer-advanced"]',
  );
  const panel = document.querySelector<HTMLElement>('#timer-advanced');
  const days = document.querySelectorAll<HTMLButtonElement>(
    '.schedule-days button',
  );
  const ranges = document.querySelector<HTMLUListElement>('.schedule-ranges');
  const addRange = document.querySelector<HTMLButtonElement>('.add-range');
  const message = document.querySelector<HTMLElement>('.schedule-message');
  if (!toggle || !panel || !ranges || !addRange || !message)
    throw new Error('Schedule controls are missing.');
  mountDisclosure(toggle, panel);

  let schedule: Schedule = readSchedule(undefined);

  const save = (done: string) =>
    chrome.storage.local
      .set({ [SCHEDULE_KEY]: schedule })
      .then(() => {
        message.textContent = done;
      })
      .catch((error) => {
        message.textContent =
          'Could not save the schedule. Please reopen this page.';
        console.error(error);
      });

  const timeInput = (
    value: string,
    label: string,
    onChange: (v: string) => void,
  ) => {
    const input = document.createElement('input');
    input.type = 'time';
    input.value = value;
    input.required = true;
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => onChange(input.value));
    return input;
  };

  const render = () => {
    for (const day of days)
      day.setAttribute(
        'aria-pressed',
        String(schedule.days.includes(Number(day.dataset.day))),
      );
    ranges.replaceChildren(
      ...schedule.ranges.map((range, index) => {
        const row = document.createElement('li');
        // Saves only a complete range whose start and end differ; otherwise says why.
        const update = (key: 'start' | 'end', value: string) => {
          const next = { ...range, [key]: value };
          if (!value) {
            message.textContent = 'Pick a time for both the start and the end.';
            return;
          }
          if (next.start === next.end) {
            message.textContent = 'Start and end need to be different times.';
            return;
          }
          schedule.ranges[index] = next;
          void save(`Saved. Peek blocks from ${next.start} to ${next.end}.`);
          render();
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.setAttribute(
          'aria-label',
          `Remove ${range.start} to ${range.end}`,
        );
        remove.addEventListener('click', () => {
          schedule.ranges.splice(index, 1);
          void save(`Removed ${range.start} to ${range.end}.`);
          render();
          addRange.focus();
        });
        const to = document.createElement('span');
        to.textContent = 'to';
        row.append(
          timeInput(range.start, 'Start', (v) => update('start', v)),
          to,
          timeInput(range.end, 'End', (v) => update('end', v)),
          remove,
        );
        return row;
      }),
    );
  };

  for (const day of days)
    day.addEventListener('click', () => {
      const value = Number(day.dataset.day);
      const on = !schedule.days.includes(value);
      schedule.days = on
        ? [...schedule.days, value]
        : schedule.days.filter((d) => d !== value);
      render();
      void save(
        schedule.days.length
          ? `Saved. Peek ${on ? 'blocks' : "doesn't block"} on ${day.getAttribute('aria-label')}s.`
          : "Saved. With no days picked, Peek doesn't block anything.",
      );
    });

  addRange.addEventListener('click', () => {
    schedule.ranges.push({ start: '09:00', end: '17:00' });
    render();
    void save('Saved. Peek blocks from 09:00 to 17:00.');
    ranges.querySelector<HTMLInputElement>('li:last-child input')?.focus();
  });

  try {
    schedule = readSchedule(
      (await chrome.storage.local.get(SCHEDULE_KEY))[SCHEDULE_KEY],
    );
  } catch (error) {
    console.error(error);
  }
  render();
}
