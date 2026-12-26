// YouTube cleanup switches in the YouTube advanced settings. All off by default.
export const YT_HIDE_SHORTS_KEY = 'ytHideShorts';
export const YT_HIDE_HOME_KEY = 'ytHideHomeFeed';
// Under Hide home feed: keep the feed, but only videos from the allowed channels.
export const YT_HOME_ALLOWED_KEY = 'ytHomeAllowedChannels';
export const YT_HIDE_SIDEBAR_KEY = 'ytHideSidebar';

export const YOUTUBE_CLEANUP_KEYS = [
  YT_HIDE_SHORTS_KEY,
  YT_HIDE_HOME_KEY,
  YT_HOME_ALLOWED_KEY,
  YT_HIDE_SIDEBAR_KEY,
] as const;
