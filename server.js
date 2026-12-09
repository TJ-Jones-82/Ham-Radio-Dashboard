import zipcodes from 'zipcodes';
import { radioActivity } from './radio-activity.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';


import { parseCallsign } from '@ham2k/lib-callsigns';
import { analyzeFromCountryFile, useBuiltinCountryFile } from '@ham2k/lib-country-files';

useBuiltinCountryFile();

async function callookRecords(call) {
  const upstream = await fetch('https://callook.info/' + encodeURIComponent(call) + '/json', {
    signal: AbortSignal.timeout(8000),
  });
  if (!upstream.ok) throw Error('Callook unavailable');
  const record = await upstream.json();
  if (record.status === 'INVALID') return [];
  if (record.status !== 'VALID' || record.current?.callsign?.toUpperCase() !== call) {
    throw Error('Unexpected Callook response');
  }
  const fields = {};
  const locality = record.address?.line2?.trim().match(/^(.*?)\s+([A-Z]{2})\s+(\d{5})(?:-\d{4})?$/);
  if (locality) {
    fields['Registered city'] = locality[1].replace(/,$/, '');
    fields['Registered state'] = locality[2];
    fields['Registered ZIP'] = locality[3];
  }
  if (record.current.operClass) fields['License Class'] = record.current.operClass;
  if (record.otherInfo?.grantDate) fields['Grant Date'] = record.otherInfo.grantDate;
  if (record.otherInfo?.expiryDate) fields['Expire Date'] = record.otherInfo.expiryDate;
  return [{ call, name: record.name, fields }];
}

async function potaRecords(call) {
  const upstream = await fetch('https://api.pota.app/stats/user/' + encodeURIComponent(call), {
    signal: AbortSignal.timeout(8000),
  });
  if (upstream.status === 404) return [];
  if (!upstream.ok) throw new Error('POTA directory unavailable');
  const profile = await upstream.json();
  if (profile.callsign?.toUpperCase() !== call) throw new Error('Unexpected POTA response');
  return [{ call, name: profile.name, fields: {} }];
}

async function searchLicense(call, response) {
  const parsed = parseCallsign(call);
  const base = parsed.baseCall || call;
  const entity = analyzeFromCountryFile(parsed);
  const usa = /^(?:[KNW]|A[A-L])/.test(base);
  const source = usa ? 'Callook FCC license record' : 'POTA operator profile';
  let records = [];
  let message;
  try {
    records = usa ? await callookRecords(base) : await potaRecords(base);
    if (!records.length) message = 'No matching ' + source + ' for ' + base + '.';
  } catch {
    message = 'The ' + (usa ? 'Callook' : 'POTA') + ' directory is temporarily unavailable.';
  }
  const mobile = parsed.postindicators?.some(value => ['AM', 'MM'].includes(value));
  const geography = entity?.entityName && !mobile ? {
    'DXCC entity': entity.entityName, 'CQ zone': entity.cqZone, 'ITU zone': entity.ituZone,
  } : null;
  response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ records, source, geography, message }));
}

const files = {
  '/maplibre-gl.js': ['../node_modules/maplibre-gl/dist/maplibre-gl.js', 'text/javascript'],
  '/maplibre-gl.css': ['../node_modules/maplibre-gl/dist/maplibre-gl.css', 'text/css'],
  '/leaflet-maplibre.js': ['../node_modules/@maplibre/maplibre-gl-leaflet/leaflet-maplibre-gl.js', 'text/javascript'],
  '/leaflet.js': ['../node_modules/leaflet/dist/leaflet.js', 'text/javascript'],
  '/leaflet.css': ['../node_modules/leaflet/dist/leaflet.css', 'text/css'],
  '/kr4ftv-header.png': ['kr4ftv-header.png', 'image/png'],
  '/kr4ftv-icon-512.png': ['kr4ftv-icon-512.png', 'image/png'],
  '/favicon.ico': ['favicon.ico', 'image/x-icon'],
  '/kr4ftv-icon-192.png': ['kr4ftv-icon-192.png', 'image/png'],
  '/kr4ftv-icon-180.png': ['kr4ftv-icon-180.png', 'image/png'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/world.json': ['world.json', 'application/json'],
};
const feeds = {
  '/api/pota': 'https://api.pota.app/spot/activator',
  '/api/solar': 'https://www.hamqsl.com/solarxml.php',
};

createServer(async (request, response) => {
  const path = request.url?.split('?')[0];
  try {
    if (['/api/repeaters', '/api/aprs', '/api/nets'].includes(path)) {
      await radioActivity(path, request, response);
      return;
    }
    if (path === '/api/local-phones') {
      const query = new URL(request.url, 'http://localhost').searchParams;
      let lat = Number(query.get('lat')), lon = Number(query.get('lon'));
      const zip = query.get('zip');
      if (zip) {
        if (!/^\d{5}$/.test(zip)) return response.writeHead(400).end();
        const place = zipcodes.lookup(zip);
        if (!place) return response.writeHead(404).end();
        ({ latitude: lat, longitude: lon } = place);
      } else if (!query.get('lat')?.trim() || !query.get('lon')?.trim()) {
        return response.writeHead(400).end();
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return response.writeHead(400).end();
      }
      const data = '[out:json][timeout:12];nwr(around:25000,'+lat.toFixed(3)+','+lon.toFixed(3)+')' +
        '["amenity"~"^(police|fire_station|ambulance_station)$"][~"^(phone|contact:phone)$"~"."];out tags 50;';
      const hosts = ['overpass-api.de', 'overpass.private.coffee'];
      // Start the two worldwide mirrors together so a slow primary cannot
      // consume the request budget before the backup gets a chance.
      const controller = new AbortController();
      let directory;
      try {
        directory = await Promise.any(hosts.map(async host => {
          const upstream = await fetch('https://' + host + '/api/interpreter?' + new URLSearchParams({ data }), {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12500)]),
          });
          if (!upstream.ok) throw Error('Phone directory unavailable');
          const payload = await upstream.json();
          if (payload.remark || !Array.isArray(payload.elements)) throw Error('Incomplete phone directory');
          return payload;
        }));
      } catch {
        return response.writeHead(503, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ error: 'Directory providers did not respond.' }));
      } finally {
        controller.abort();
      }
      const seen = new Set();
      const listings = [];
      for (const item of directory.elements) {
        const tags = item.tags || {};
        const phone = String(tags['contact:phone'] || tags.phone || '').trim();
        const dial = phone.replace(/[ ().-]/g, '');
        if (!/^\+?\d{7,15}$/.test(dial) || seen.has(dial)) continue;
        seen.add(dial);
        listings.push({ name: tags.name, category: tags.amenity, phone, dial,
          source: 'https://www.openstreetmap.org/' + item.type + '/' + item.id });
      }
      return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ listings }));
    }
    if (path === '/api/park') {
      const ref = new URL(request.url, 'http://localhost').searchParams.get('ref') || '';
      if (!/^[A-Z0-9]{1,8}-[0-9]{1,10}$/.test(ref)) return response.writeHead(400).end();
      const upstream = await fetch('https://api.pota.app/park/' + ref, { signal: AbortSignal.timeout(8000) });
      if (upstream.status === 404) return response.writeHead(404).end();
      if (!upstream.ok) throw Error('Park directory unavailable');
      const park = await upstream.json();
      if (park.reference !== ref || !park.name) return response.writeHead(404).end();
      return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        name: park.name, region: park.locationDesc, location: park.locationName, latitude: park.latitude, longitude: park.longitude,
      }));
    }
    if (path === '/api/license') {
      const call = new URL(request.url, 'http://localhost').searchParams.get('call') || '';
      if (call.length > 32 || !/^[A-Z0-9]+(?:\/[A-Z0-9]+)*$/.test(call) || !/[A-Z]/.test(call) || !/\d/.test(call)) {
        response.writeHead(400).end('Invalid callsign');
        return;
      }
      await searchLicense(call, response);
      return;
    }
    if (Object.hasOwn(feeds, path)) {
      const upstream = await fetch(feeds[path], { signal: AbortSignal.timeout(7000) });
      if (!upstream.ok) throw new Error('Upstream unavailable');
      const body = await upstream.text();
      if (path === '/api/pota' && !Array.isArray(JSON.parse(body))) throw new Error('Invalid spot feed');
      if (path === '/api/solar' && !body.includes('<solardata>')) throw new Error('Invalid solar feed');
      response.writeHead(200, { 'Content-Type': path === '/api/pota' ? 'application/json' : 'application/xml' });
      response.end(body);
      return;
    }
    if (!Object.hasOwn(files, path)) {
      response.writeHead(404).end('Not found');
      return;
    }
    const [file, type] = files[path];
    const body = await readFile(new URL('./public/' + file, import.meta.url));
    response.writeHead(200, { 'Content-Type': type.startsWith('image/') ? type : type + '; charset=utf-8' }).end(body);
  } catch {
    response.writeHead(502, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Feed or file unavailable' }));
  }
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log('POTA Mate listening on port ' + (process.env.PORT || 3000));
});
