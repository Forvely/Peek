import './styles.css';
import { mountDomainTags } from './domain-tags';
import { mountAdvancedSettings } from './advanced-settings';
import { mountTimerLength } from './timer-length-setting';
import { mountTimerReset } from './timer-reset-setting';
import { mountSchedule } from './schedule-setting';
import { mountLateNight } from './late-night-setting';
import { mountSaveTabSettings } from './save-tabs-setting';
import { mountAudioTimer } from './audio-timer-setting';
import { mountPagePass } from './page-pass-setting';
import { mountSavedPill } from './saved-pill';
import { mountBlockingMethods } from './blocking-methods';
import { mountCooldown } from './cooldown-setting';
import { mountPassCap } from './pass-cap-setting';
import { mountSettingsLock } from './settings-lock-setting';
import { mountTypedCommitment } from './typed-commitment-setting';
import { mountLockIn } from './lock-in-setting';
import { mountCleanup } from './cleanup-setting';
import { YT_TIMER_ONLY_WITH_AUDIO_KEY } from './shared/audio-timer';
import { YOUTUBE_CLEANUP_KEYS } from './shared/youtube-cleanup';

type Theme = 'light' | 'dark';
const THEME_KEY = 'theme';

// Follow the device theme until the user picks one; the pick is saved.
const root = document.documentElement;
const themeToggle = document.querySelector<HTMLButtonElement>('.theme-toggle');
const systemDark = matchMedia('(prefers-color-scheme: dark)');

const isTheme = (value: unknown): value is Theme =>
  value === 'light' || value === 'dark';

const syncThemeToggle = () => {
  const dark = root.dataset.theme
    ? root.dataset.theme === 'dark'
    : systemDark.matches;
  themeToggle?.setAttribute('aria-checked', String(dark));
};

async function initTheme(): Promise<void> {
  try {
    const saved: unknown = (await chrome.storage.local.get(THEME_KEY))[
      THEME_KEY
    ];
    if (isTheme(saved)) root.dataset.theme = saved;
  } catch (error) {
    console.error(error);
  }
  syncThemeToggle();
  // Flush the initial knob position before enabling its slide transition.
  void themeToggle?.offsetWidth;
  themeToggle?.classList.add('ready');
}

themeToggle?.addEventListener('click', () => {
  const theme: Theme =
    themeToggle.getAttribute('aria-checked') === 'true' ? 'light' : 'dark';
  root.dataset.theme = theme;
  syncThemeToggle();

  // Restart the blur animation on every click.
  themeToggle.classList.remove('sliding');
  void themeToggle.offsetWidth;
  themeToggle.classList.add('sliding');

  chrome.storage.local.set({ [THEME_KEY]: theme }).catch(console.error);
});
themeToggle?.addEventListener('animationend', () =>
  themeToggle.classList.remove('sliding'),
);
systemDark.addEventListener('change', () => {
  if (!root.dataset.theme) syncThemeToggle();
});

// Holding any − or + button keeps stepping.
for (const button of document.querySelectorAll<HTMLButtonElement>(
  '.minutes-dial [data-step], .stepper [data-dir]',
)) {
  let hold = 0;
  let repeated = false;
  const stop = () => {
    clearTimeout(hold);
    clearInterval(hold);
  };
  button.addEventListener('pointerdown', () => {
    repeated = false;
    hold = window.setTimeout(() => {
      hold = window.setInterval(() => {
        if (button.disabled) return stop();
        repeated = true;
        button.click();
      }, 80);
    }, 400);
  });
  button.addEventListener('pointerleave', stop);
  button.addEventListener('pointercancel', stop);
  window.addEventListener('pointerup', () => {
    stop();
    // The release still fires a click: skip it, the hold already stepped.
    if (repeated && !button.disabled && button.matches(':hover'))
      button.addEventListener('click', (e) => e.stopImmediatePropagation(), {
        capture: true,
        once: true,
      });
    repeated = false;
  });
}

void initTheme();
void mountDomainTags();
void mountTimerLength();
void mountTimerReset();
void mountSchedule();
void mountLateNight();
void mountAdvancedSettings();
void mountSaveTabSettings();
void mountAudioTimer();
void mountPagePass('video');
void mountPagePass('post');
mountBlockingMethods();
void mountPassCap();
void mountCooldown();
void mountSettingsLock();
void mountTypedCommitment();
void mountLockIn();
void mountCleanup('.yt-timer', [YT_TIMER_ONLY_WITH_AUDIO_KEY]);
void mountCleanup('.yt-cleanup', YOUTUBE_CLEANUP_KEYS);
void mountCleanup('#instagram-settings', ['igHideReels']);
mountSavedPill();
