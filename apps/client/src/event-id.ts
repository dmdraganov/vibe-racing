// getRandomValues also works when a LAN game is served over HTTP.
export function eventId(prefix: 'solo' | 'garage' | 'action') {
  return `${prefix}-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
}
