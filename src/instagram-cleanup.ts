// Blocks Instagram Reels: hides the Reels tabs and sends Reels pages to the home page.
// Registered by the background worker on instagram.com while Instagram is blocked.
// Content scripts can't import; options.ts and options.html use the same key.
const IG_HIDE_REELS_KEY = 'igHideReels';

const style = document.createElement('style');
style.id = 'peek-instagram-cleanup';
// The Reels entry in the menu (/reels/) and the Reels tab on profiles (/name/reels/).
style.textContent =
  'html[peek-hide-reels] a[href$="/reels/"] { display: none !important; }';
// At document_start there is no <head> yet; <html> takes the style just as well.
(document.head ?? document.documentElement).append(style);

let hideReels = false;

function apply(value: unknown) {
  hideReels = value === true;
  document.documentElement.toggleAttribute('peek-hide-reels', hideReels);
  leaveReels();
}

// Reels open at /reels/, /reels/<id>, /reel/<id> and /<name>/reel/<id>.
function leaveReels() {
  if (hideReels && /^\/([\w.]+\/)?reels?(\/|$)/.test(location.pathname))
    location.replace('/');
}

chrome.storage.local
  .get(IG_HIDE_REELS_KEY)
  .then((values) => apply(values[IG_HIDE_REELS_KEY]))
  .catch(console.error);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[IG_HIDE_REELS_KEY])
    apply(changes[IG_HIDE_REELS_KEY].newValue);
});

// Instagram is a single-page app: clicking a reel doesn't load a new page.
navigation.addEventListener('currententrychange', leaveReels);
