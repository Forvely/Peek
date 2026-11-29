interface TimerReply {
  ok: boolean;
  remainingMs?: number;
  running?: boolean;
  blocked?: boolean;
}

const timerHost = document.createElement('div');
timerHost.id = 'site-countdown-overlay';
timerHost.style.cssText =
  'all:initial!important;position:fixed!important;top:4px!important;left:4px!important;z-index:2147483647!important;pointer-events:none!important;';
const timerShadow = timerHost.attachShadow({ mode: 'closed' });
const timerStyle = document.createElement('style');
timerStyle.textContent = `
  .timer { display:inline-flex; width:max-content; white-space:nowrap; padding:4px 8px; border:1px solid #ffffff30; border-radius:12px;
    background: #00000060;
    font-family:system-ui,sans-serif; align-items:center; justify-content:center; font-size:12px; line-height:1;}
  [hidden] { display:none; }
  .label { color: #c5cee0; font-size:16px; font-weight:700; letter-spacing:.08em; text-align:center;}
  .time { font-size:16px; line-height:1; font-weight:700; font-variant-numeric:tabular-nums; text-align:center; color: white;}
`;

const timerPanel = document.createElement('div');
timerPanel.className = 'timer';
timerPanel.setAttribute('role', 'timer');
const timerLabel = document.createElement('span');
timerLabel.className = 'label';
const timerDisplay = document.createElement('span');
timerDisplay.className = 'time';
timerPanel.append(timerLabel, timerDisplay);
timerShadow.append(timerStyle, timerPanel);
let timerReply: TimerReply | null = null;
let timerReceivedAt = 0;
let timerRequestPending = false;
let timerStopped = false;

function renderSiteTimer() {
  if (
    !timerReply?.ok ||
    !timerReply.blocked ||
    document.visibilityState === 'hidden'
  ) {
    timerHost.remove();
    return;
  }
  const elapsed = timerReply.running
    ? Math.max(0, performance.now() - timerReceivedAt)
    : 0;
  const seconds = Math.ceil(
    Math.max(0, (timerReply.remainingMs ?? 0) - elapsed) / 1000,
  );
  timerLabel.textContent = timerReply.running ? '' : 'PAUSED';
  timerLabel.hidden = Boolean(timerReply.running);
  timerDisplay.hidden = !timerReply.running;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  let parts: number[]; // Only display hours when needed.
  if (hours === 0) {
    parts = [minutes, remainingSeconds];
  } else {
    parts = [hours, minutes, remainingSeconds];
  }

  timerDisplay.textContent = parts
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
  timerPanel.setAttribute(
    'aria-label',
    timerReply.running ? timerDisplay.textContent : 'PAUSED',
  );
  const parent = document.fullscreenElement ?? document.documentElement;
  if (timerHost.parentNode !== parent) parent.append(timerHost);

  timerDisplay.style.color =
    timerReply.running && seconds < 10 ? '#ff5555' : 'white';
}

async function refreshSiteTimer() {
  if (timerStopped || timerRequestPending) return;
  timerRequestPending = true;
  try {
    timerReply = (await chrome.runtime.sendMessage({
      type: 'get-site-timer',
    })) as TimerReply;
    timerReceivedAt = performance.now();
    renderSiteTimer();
  } catch {
    // A reloaded extension invalidates old content scripts. A page refresh installs the new one.
    if (!chrome.runtime.id) {
      timerStopped = true;
      timerHost.remove();
      window.clearInterval(timerPoll);
      window.clearInterval(timerRender);
    }
  } finally {
    timerRequestPending = false;
  }
}

function updateSiteVisibility() {
  // Stop local animation immediately, then ask the worker for the authoritative state.
  if (timerReply) timerReply.running = false;
  renderSiteTimer();
  void refreshSiteTimer();
}

document.addEventListener('visibilitychange', updateSiteVisibility);
document.addEventListener('fullscreenchange', renderSiteTimer);
window.addEventListener('focus', updateSiteVisibility);
window.addEventListener('blur', updateSiteVisibility);
const timerPoll = window.setInterval(() => {
  if (document.visibilityState !== 'hidden') void refreshSiteTimer();
}, 500);
const timerRender = window.setInterval(renderSiteTimer, 100);
void refreshSiteTimer();
