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
  .timer { display:inline-flex; align-items:center; gap:7px; width:max-content; white-space:nowrap; padding:6px 11px 6px 8px;
    border:1px solid #ffffff22; border-radius:999px; background:rgb(14 18 16 / .8);
    font-family:Archivo,system-ui,sans-serif; line-height:1; }
  [hidden] { display:none; }
  svg { width:16px; height:16px; display:block; }
  .label { color:#a2aba5; font-size:14px; font-weight:600; }
  .time { color:#ffffff; font-size:16px; font-weight:700; font-variant-numeric:tabular-nums; }
  .low .time { color:#ff4a3d; }
`;
const timerPanel = document.createElement('div');
timerPanel.className = 'timer';
timerPanel.setAttribute('role', 'timer');
// The mark shows the state: both bars full when paused, a red short bar near the end.
const svgNs = 'http://www.w3.org/2000/svg';
const timerMark = document.createElementNS(svgNs, 'svg');
timerMark.setAttribute('viewBox', '0 0 256 256');
timerMark.setAttribute('aria-hidden', 'true');
const makeBar = (x: string) => {
  const bar = document.createElementNS(svgNs, 'rect');
  bar.setAttribute('x', x);
  bar.setAttribute('width', '56');
  bar.setAttribute('rx', '28');
  timerMark.append(bar);
  return bar;
};
const tallBar = makeBar('58');
const shortBar = makeBar('142');
tallBar.setAttribute('y', '32');
tallBar.setAttribute('height', '184');
const timerLabel = document.createElement('span');
timerLabel.className = 'label';
const timerDisplay = document.createElement('span');
timerDisplay.className = 'time';
timerPanel.append(timerMark, timerLabel, timerDisplay);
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
  timerLabel.textContent = timerReply.running ? '' : 'Paused';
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
    timerReply.running ? timerDisplay.textContent : 'Paused',
  );
  const parent = document.fullscreenElement ?? document.documentElement;
  if (timerHost.parentNode !== parent) parent.append(timerHost);

  const low = Boolean(timerReply.running) && seconds < 10;
  timerPanel.classList.toggle('low', low);
  const paused = !timerReply.running;
  shortBar.setAttribute('y', paused ? '32' : low ? '160' : '112');
  shortBar.setAttribute('height', paused ? '184' : low ? '56' : '104');
  tallBar.setAttribute('fill', paused ? '#a2aba5' : '#c8f031');
  shortBar.setAttribute(
    'fill',
    paused ? '#a2aba5' : low ? '#ff4a3d' : '#c8f031',
  );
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
