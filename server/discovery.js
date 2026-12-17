import os from 'node:os';

const number = ip => ip.split('.').reduce((n, part) => (n * 256 + Number(part)) >>> 0, 0);
const address = n => [24, 16, 8, 0].map(bits => (n >>> bits) & 255).join('.');
const privateIP = ip => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

export function localCandidates(interfaces = os.networkInterfaces()) {
  const entries = Object.values(interfaces).flat().filter(i => i && i.family === 'IPv4' && !i.internal);
  const own = new Set(entries.map(i => i.address));
  const hosts = new Set();
  for (const item of entries) {
    if (!privateIP(item.address)) continue;
    // Bound large networks to the computer's /24; respect smaller hotspot subnets.
    const mask = (number(item.netmask) | 0xffffff00) >>> 0;
    const start = (number(item.address) & mask) >>> 0;
    const end = (start | (~mask >>> 0)) >>> 0;
    for (let ip = start + 1; ip < end; ip++) {
      const host = address(ip);
      if (!own.has(host)) hosts.add(`http://${host}`);
    }
  }
  return [...hosts].slice(0, 1024);
}

// Only authenticated, schema-validated V2 status can select a device. Never POST.
export async function discoverDevice({key, validate, fetchImpl = fetch, candidates = localCandidates(), signal, timeoutMs = 650}) {
  if (!key) return null;
  let cursor = 0, found = null;
  async function probe(url, authenticated) {
    return fetchImpl(new URL('/api/status', url), {
      method: 'GET', redirect: 'error',
      headers: authenticated ? {'X-Device-Key': key} : {},
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
    });
  }
  async function worker() {
    while (!found && !signal?.aborted && cursor < candidates.length) {
      const url = candidates[cursor++];
      try {
        const response = await probe(url, false);
        // Do not send credentials to arbitrary open web servers.
        if (![401, 403].includes(response.status)) { await response.body?.cancel(); continue; }
        await response.body?.cancel();
        const authenticated = await probe(url, true);
        if (!authenticated.ok) { await authenticated.body?.cancel(); continue; }
        const raw = await authenticated.text();
        if (raw.length > 16000) continue;
        const status = validate(JSON.parse(raw));
        if (status.wifi.connected) found ||= url;
      } catch (error) {
        if (['EPERM', 'EACCES'].includes(error.cause?.code || error.code)) throw error;
      }
    }
  }
  await Promise.all(Array.from({length: Math.min(8, candidates.length)}, worker));
  return found;
}
