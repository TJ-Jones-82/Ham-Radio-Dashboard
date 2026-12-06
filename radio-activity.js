import { createConnection } from 'node:net';
import { randomBytes } from 'node:crypto';
import { load } from 'cheerio';
import aprs from 'aprs-parser';

const windowMs = 15 * 60_000;
const parser = new aprs.APRSParser();
const stations = new Map();
const clientId = 'PM' + randomBytes(3).toString('hex').toUpperCase();
let connectedAt = 0;
let started = false;

function prune() {
  const cutoff = Date.now() - windowMs;
  for (const [call, station] of stations) if (station.seen < cutoff) stations.delete(call);
}

function listen() {
  const stream = createConnection(14580, 'rotate.aprs2.net');
  let buffer = '';
  stream.setTimeout(90_000, () => stream.destroy());
  stream.setEncoding('latin1');
  stream.on('connect', () => stream.write('user ' + clientId + ' pass -1 vers PotaMate 1.0 filter t/p\r\n'));
  stream.on('data', chunk => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    if (buffer.length > 8192) stream.destroy();
    for (const line of lines) {
      if (/^# logresp .* (?:unverified|verified)/i.test(line)) connectedAt = Date.now();
      if (!connectedAt || line.startsWith('#') || line.length > 1024) continue;
      try {
        const { from, data } = parser.parse(line.trimEnd());
        if (!from?.call || !validPoint(data?.latitude, data?.longitude)) continue;
        const call = from.call + (from.ssid ? '-' + from.ssid : '');
        stations.set(call, { call, lat: data.latitude, lon: data.longitude, seen: Date.now() });
      } catch { /* Unsupported or malformed packet. */ }
    }
  });
  stream.on('error', () => stream.destroy());
  stream.on('close', () => {
    connectedAt = 0;
    setTimeout(listen, 30_000).unref();
  });
}

function validPoint(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

function nearby(records, lat, lon) {
  const radians = Math.PI / 180;
  const rows = [];
  for (const record of records) {
    if (Math.abs(record.lat - lat) > 0.74) continue;
    const a = Math.sin((record.lat - lat) * radians / 2) ** 2 +
      Math.cos(lat * radians) * Math.cos(record.lat * radians) * Math.sin((record.lon - lon) * radians / 2) ** 2;
    const miles = 7917.52 * Math.asin(Math.sqrt(Math.min(1, a)));
    if (miles <= 50) rows.push({ ...record, miles });
  }
  return rows.sort((a, b) => a.miles - b.miles);
}

function cachedFeed(url, ttl, decode) {
  let pending, expires = 0;
  return async () => {
    if (!pending || Date.now() >= expires) {
      expires = Date.now() + ttl;
      pending = fetch(url, { signal: AbortSignal.timeout(35_000), headers: { 'User-Agent': 'POTAMate/1.0' } })
        .then(response => {
          if (!response.ok) throw Error('Feed unavailable');
          return decode(response);
        }).catch(error => { expires = Date.now() + 15_000; throw error; });
    }
    return pending;
  };
}

// Listings often describe a bridge in free text while the RF mode stays FM.
// Preserve the publisher's wording so numbers stay with their network and slot.
const digitalTerm = /\b(?:echo[ -]?link|dmr|brandmeister|ysf|c4fm|(?:system )?fusion|wires[ -]?x|d[ -]?star|allstar(?:link)?|nxdn|p25|m17|xlx\d*|(?:ref|dcs|xrf)\d{3}[a-z]?|talk[ -]?groups?|tg\s*#?\s*\d+|reflector)\b/i;

function digitalAccess(fields, node, group) {
  const details = new Set();
  const hasNetwork = fields.some(field => digitalTerm.test(field ?? ''));
  for (const field of fields) {
    for (const line of String(field ?? '').split(/\r?\n/)) {
      const labeledNumber = /\b(?:node|room|group|time\s*slot|ts|cc|colou?r code)\s*[:#-]?\s*\d+\b/i;
      if (digitalTerm.test(line) || (hasNetwork && labeledNumber.test(line))) details.add(line.trim());
    }
  }
  const nodeText = String(node ?? '').trim();
  if (nodeText && !/^(?:0|none|no|n\/a|false|-)$/i.test(nodeText)) details.add('Node: ' + nodeText);
  const groupText = String(group ?? '').trim();
  if (details.size && /^[1-9]\d*(?:\s*[,/]\s*\d+)*$/.test(groupText)) details.add('Listed group: ' + groupText);
  return [...details].join(' · ');
}

const nets = cachedFeed('https://www.netlogger.org/api/GetActiveNets.php', 60_000, async response => {
  const xml = load(await response.text(), { xmlMode: true });
  if (!xml('ServerList > Server').length) throw Error('Invalid net listing');
  return xml('Server > Net').toArray().map(net => {
    const field = tag => xml(net).children(tag).text().trim();
    return { name: field('NetName'), frequency: field('Frequency'), mode: field('Mode'), control: field('NetControl'),
      digital: digitalAccess(['Mode', 'NetName', 'AltNetName', 'Frequency', 'Band', 'Comments', 'Remarks'].map(field)) };
  });
});

const repeaters = cachedFeed('https://hearham.com/api/repeaters/v1', 86_400_000, async response => {
  const directory = await response.json();
  if (!Array.isArray(directory) || !directory.length) throw Error('Invalid repeater directory');
  return directory.filter(r => r.latitude != null && r.longitude != null && String(r.latitude).trim() &&
    String(r.longitude).trim() && validPoint(+r.latitude, +r.longitude) && +r.frequency > 0 &&
    !(+r.latitude === 0 && +r.longitude === 0) && ![false, 0, '0'].includes(r.operational))
    .map(r => ({ call: r.callsign, city: r.city, lat: +r.latitude, lon: +r.longitude,
      mhz: +r.frequency / 1e6, tone: r.encode, mode: r.mode,
      digital: digitalAccess([r.mode, r.group, r.description], r.internet_node, r.group) }));
});

export async function radioActivity(path, request, response) {
  const send = (code, data) => response.writeHead(code, {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
  }).end(JSON.stringify(data));
  if (request.method !== 'GET') return send(405, {});
  if (path === '/api/nets') return send(200, { rows: await nets() });
  const query = new URL(request.url, 'http://localhost').searchParams;
  const lat = Number(query.get('lat')), lon = Number(query.get('lon'));
  if (!query.get('lat')?.trim() || !query.get('lon')?.trim() || !validPoint(lat, lon)) return send(400, {});
  if (path === '/api/repeaters') return send(200, { rows: nearby(await repeaters(), lat, lon) });
  if (!started) {
    started = true;
    listen();
    setInterval(prune, 60_000).unref();
  }
  prune();
  return send(200, { rows: nearby(stations.values(), lat, lon), connectedAt });
}
