// Used by the background worker and by Vite to scope the overlay to these sites.
export const blacklist = ['youtube.com', 'reddit.com'];

export function isBlacklisted(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      blacklist.some(
        (site) =>
          parsed.hostname === site || parsed.hostname.endsWith('.' + site),
      )
    );
  } catch {
    return false;
  }
}
