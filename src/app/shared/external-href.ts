/**
 * Turns a stored website value into an absolute link, or '' when it isn't one.
 *
 * Contact data often holds bare domains ("kaldiscoffee.com"). Bound straight
 * to [href], the browser resolves those against the current page
 * (network.16ahead.com/kaldiscoffee.com), which lands on our 404. Only
 * http(s) links come back; bare host names get "https://"; anything else
 * (spaces, "N/A", javascript:, mailto:) returns '' so callers show plain text.
 */
export function toExternalHref ( value: unknown ): string {
  if ( typeof value !== 'string' ) return '';
  let raw = value.trim();
  if ( !raw || /\s/.test( raw ) ) return '';

  if ( raw.startsWith( '//' ) ) raw = `https:${raw}`;
  else if ( !/^[a-z][a-z\d+.-]*:/i.test( raw ) ) raw = `https://${raw}`;
  else if ( !/^https?:\/\//i.test( raw ) ) return '';

  try {
    const url = new URL( raw );
    if ( url.protocol !== 'http:' && url.protocol !== 'https:' ) return '';
    const host = url.hostname;
    // A real host: has a dot, labels of letters/digits/hyphens, a letter TLD.
    if ( !/^([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test( host ) ) return '';
    return url.href;
  } catch {
    return '';
  }
}
