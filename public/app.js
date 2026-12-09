const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);
const defaultLinks = { qso1: '', wrl: 'https://worldradioleague.com/' };
const linksKey = 'pota-mate-shared-tool-links';

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

let links = load(linksKey, defaultLinks);

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    alert('Browser storage is unavailable. Your changes were not saved.');
    return false;
  }
}

function el(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value ?? '';
  if (className) node.className = className;
  return node;
}

function row(values) {
  const node = el('tr');
  for (const value of values) {
    const cell = el('td');
    cell.append(value instanceof Node ? value : String(value ?? '—'));
    node.append(cell);
  }
  return node;
}

function emptyRow(body, message, columns) {
  const cell = el('td', message, 'empty');
  cell.colSpan = columns;
  const tr = el('tr');
  tr.append(cell);
  body.replaceChildren(tr);
}

function button(label, action) {
  const node = el('button', label, 'plain');
  node.addEventListener('click', action);
  return node;
}

function updateClock() {
  $('#clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC';
}
updateClock();
setInterval(updateClock, 1000);

function wrlUrl() {
  return /^https?:\/\//i.test(links.wrl ?? '') ? links.wrl : defaultLinks.wrl;
}

$$('[data-log]').forEach((node) => node.addEventListener('click', () => {
  window.open(wrlUrl(), '_blank', 'noopener,noreferrer');
}));
$$('[data-close]').forEach((node) => node.addEventListener('click', () => $('#' + node.dataset.close).close()));

function openSpotHandoff(spot, frequency, destination = 'wrl') {
  const pota = destination === 'pota';
  $('#handoff-title').textContent = pota ? 'Post this spot on POTA' : 'Log this contact in WRL';
  $('#handoff-instructions').textContent = pota ?
    'Copy the details, then sign in to POTA and choose Add Spot.' :
    'Use these details in WRL if you completed the contact.';
  $('#handoff-details').value = [
    'Callsign: ' + (spot.activator || '—'),
    'Frequency: ' + (frequency || '—'),
    'Mode: ' + (spot.mode || '—'),
    'POTA park: ' + (spot.reference || '—'),
    ...(spot.comments ? ['Comment: ' + spot.comments] : []),
  ].join('\n');
  $('#handoff-status').textContent = '';
  $('#handoff-wrl').href = pota ? 'https://pota.app/' : wrlUrl();
  $('#handoff-wrl').textContent = pota ? 'Open POTA ↗' : 'Open WRL ↗';
  $('#spot-handoff').showModal();
}

$('#copy-spot').addEventListener('click', async () => {
  const details = $('#handoff-details');
  try {
    await navigator.clipboard.writeText(details.value);
    $('#handoff-status').textContent = 'Spot details copied.';
  } catch {
    details.focus();
    details.select();
    $('#handoff-status').textContent = 'Spot details selected. Use your browser’s Copy command.';
  }
});

const sampleSpots = [
  { activator: 'N0ABC', reference: 'US-1234', name: 'Sample park A', latitude: 38.54, longitude: -90.48, frequency: '14285', mode: 'SSB' },
  { activator: 'W1XYZ', reference: 'US-5678', name: 'Sample park B', latitude: 44.35, longitude: -68.22, frequency: '7032', mode: 'CW' },
  { activator: 'VE3ZZZ', reference: 'CA-0123', name: 'Sample park C', latitude: 45.57, longitude: -78.2, frequency: '14074', mode: 'FT8' },
];
let liveSpots = [];
let spotStatus = 'Loading spots…';

function spotFrequency(spot) {
  const frequency = Number(spot.frequency) / 1000;
  return Number.isFinite(frequency) && frequency > 0 ? frequency.toFixed(3) + ' MHz' : '';
}

let lookupVersion = 0;
const callInput = $('#lookup-call');
const lookupResult = $('#lookup-result');

async function lookup(value) {
  const version = ++lookupVersion;
  callInput.value = value.trim().toUpperCase();
  const call = callInput.value;
  const valid = call.length <= 32 && /^[A-Z0-9]+(?:\/[A-Z0-9]+)*$/.test(call) && /[A-Z]/.test(call) && /\d/.test(call);
  callInput.setCustomValidity(valid ? '' : 'Enter a callsign such as W1AW or W1AW/P.');
  lookupResult.hidden = !valid;
  if (!valid) return callInput.reportValidity();
  lookupResult.textContent = 'Searching for ' + call + '…';
  try {
    const response = await fetch('/api/license?call=' + encodeURIComponent(call));
    if (!response.ok) throw new Error('License search unavailable');
    const { records, source, geography, message } = await response.json();
    if (version !== lookupVersion) return;
    lookupResult.replaceChildren();
    if (geography) {
      const summary = el('section', '', 'license-record');
      summary.append(el('strong', call + ' · Country Files callsign match'));
      for (const [label, value] of Object.entries(geography)) {
        if (value != null) summary.append(el('p', label + ': ' + value));
      }
      lookupResult.append(summary);
    }
    if (message) lookupResult.append(el('p', message));
    if (records.length) lookupResult.append(el('p', source));
    for (const record of records) {
      const section = el('section', '', 'license-record');
      section.append(el('strong', [record.call, record.name].filter(Boolean).join(' · ')));
      for (const [label, value] of Object.entries(record.fields)) {
        section.append(el('p', label + ': ' + value));
      }
      lookupResult.append(section);
    }
  } catch {
    if (version === lookupVersion) lookupResult.textContent = 'Callsign search is temporarily unavailable. Try again.';
  }
}

$('#lookup-form').addEventListener('submit', event => {
  event.preventDefault();
  lookup(callInput.value);
});
callInput.addEventListener('input', () => {
  callInput.setCustomValidity('');
  lookupVersion++;
  lookupResult.hidden = true;
});

function utcTimestamp(value) {
  if (value == null || value === '') return '';
  let timestamp = value;
  if (typeof timestamp === 'string') {
    timestamp = timestamp.trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(timestamp)) {
      timestamp = timestamp.replace(' ', 'T') + 'Z';
    }
  }
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 19).replace('T', ' ') : '';
}

function renderSpots() {
  const sample = $('#use-samples').checked;
  const spots = sample ? sampleSpots : liveSpots;
  const filter = $('#spot-mode');
  const selected = filter.value;
  const available = [...new Set(spots.map((spot) => spot.mode).filter(Boolean))].sort();
  filter.replaceChildren(new Option('All modes', ''), ...available.map((mode) => new Option(mode, mode)));
  filter.value = available.includes(selected) ? selected : '';
  const query = $('#spot-search').value.trim().toLowerCase();
  const shown = spots.filter((spot) =>
    (!filter.value || spot.mode === filter.value) &&
    [spot.activator, spot.reference, spot.name].some((value) => String(value ?? '').toLowerCase().includes(query)),
  );
  shown.sort((a, b) => utcTimestamp(b.spotTime).localeCompare(utcTimestamp(a.spotTime)));
  const body = $('#spot-rows');
  body.replaceChildren(...shown.map((spot) => {
    const park = el('div', spot.reference || '—');
    if (spot.name) park.append(el('span', spot.name, 'cell-note'));
    const frequency = spotFrequency(spot);
    return row([
      button(spot.activator, () => {
        lookup(spot.activator);
        callInput.focus();
        $('#lookup-title').scrollIntoView({ block: 'center' });
      }), park, frequency || '—', spot.mode || '—', utcTimestamp(spot.spotTime) || '—',
      button('Log in WRL', () => openSpotHandoff(spot, frequency)),
      ...(sample ? ['—'] : [button('Spot activation', () => editManualSpot(spot))]),
    ]);
  }));
  const unavailable = !sample && !spots.length;
  if (!shown.length) emptyRow(body, unavailable ? spotStatus : 'No spots match these filters.', 7);
  updateMapSpots(shown, sample);
  $('#spot-status').textContent = sample ? 'Sample data for trying the dashboard.' : unavailable ? '' : shown.length + ' of ' + spots.length + ' live spots';
}

async function refreshSpots() {
  const refresh = $('#refresh-spots');
  refresh.disabled = true;
  spotStatus = 'Loading spots…';
  liveSpots = [];
  renderSpots();
  try {
    const response = await fetch('/api/pota');
    if (!response.ok) throw new Error('Spot feed unavailable');
    liveSpots = (await response.json()).filter((spot) => spot && spot.activator);
    spotStatus = 'No active spots in the POTA feed.';
  } catch {
    spotStatus = 'Live POTA feed unavailable. Use Sample spots to try the logging workflow.';
  } finally {
    refresh.disabled = false;
    renderSpots();
  }
}
$('#refresh-spots').addEventListener('click', refreshSpots);
$('#spot-search').addEventListener('input', renderSpots);
$('#spot-mode').addEventListener('change', renderSpots);
$('#use-samples').addEventListener('change', renderSpots);

const bandNames = ['80m-40m', '30m-20m', '17m-15m', '12m-10m'];
function renderSolar(xml) {
  for (const reading of $$('[data-solar]')) {
    reading.textContent = xml?.querySelector('solardata > ' + reading.dataset.solar)?.textContent.trim() || '—';
  }
  const body = $('#bands');
  body.replaceChildren(...bandNames.map((band) => row([
    band.replace('-', '–'),
    ...['day', 'night'].map((period) => {
      const rating = xml?.querySelector('band[name="' + band + '"][time="' + period + '"]')?.textContent.trim() || '—';
      const tone = ['good', 'fair', 'poor'].includes(rating.toLowerCase()) ? rating.toLowerCase() : '';
      return el('span', rating, 'pill ' + tone);
    }),
  ])));
}

async function refreshSolar() {
  const refresh = $('#refresh-solar');
  refresh.disabled = true;
  $('#solar-status').textContent = 'Loading conditions…';
  try {
    const response = await fetch('/api/solar');
    if (!response.ok) throw new Error('Solar feed unavailable');
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (!xml.querySelector('solardata')) throw new Error('Invalid solar data');
    renderSolar(xml);
    const updated = xml.querySelector('updated')?.textContent?.trim();
    $('#solar-status').textContent = updated ? 'Updated ' + updated : 'Latest report from HamQSL';
  } catch {
    renderSolar();
    $('#solar-status').textContent = 'Live conditions unavailable.';
  } finally {
    refresh.disabled = false;
  }
}
$('#refresh-solar').addEventListener('click', refreshSolar);

function renderLinks() {
  $('#tool-links').replaceChildren(...Object.entries({ qso1: 'QSO1', wrl: 'WRL' }).map(([key, label]) => {
    const url = key === 'wrl' ? wrlUrl() : links[key];
    if (!/^https?:\/\//i.test(url ?? '')) return button('Set ' + label + ' link', openSettings);
    const link = el('a', label + ' ↗', 'plain');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }));
}
const settingsForm = $('#settings-form');
function openSettings() {
  for (const key of ['qso1', 'wrl']) settingsForm.elements.namedItem(key).value = links[key] || '';
  $('#settings').showModal();
}
$('#settings-button').addEventListener('click', openSettings);
settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const next = Object.fromEntries(new FormData(settingsForm));
  if (save(linksKey, next)) {
    links = next;
    renderLinks();
    $('#settings').close();
  }
});

function parkPoint(spot) {
  const coordinates = [spot.longitude, spot.latitude];
  if (coordinates.some((value) => !['string', 'number'].includes(typeof value) || String(value).trim() === '')) return null;
  const [lon, lat] = coordinates.map(Number);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
  if (lon === 0 && lat === 0) return null;
  return [lon, lat];
}

const canvas = $('#world');
const ctx = canvas.getContext('2d');
let polygons = [];
let markers = [];
let drawnMarkers = [];
let zoom = 1;
let center = [0, 15];
let focus = '';
let selectedSpot = null;

function decodeWorld(world) {
  const { scale, translate } = world.transform;
  const arcs = world.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
  const ring = (indexes) => indexes.flatMap((index) =>
    index < 0 ? [...arcs[~index]].reverse() : arcs[index],
  );
  return world.objects.countries.geometries.flatMap((geometry) => {
    if (geometry.type === 'Polygon') return [geometry.arcs.map(ring)];
    if (geometry.type === 'MultiPolygon') return geometry.arcs.map((polygon) => polygon.map(ring));
    return [];
  });
}

const libertyStyle = 'https://tiles.openfreemap.org/styles/liberty';
let spotMap;
let spotPins = [];
let fittedSpots = false;

function drawSpotPins() {
  if (!spotMap) return;
  for (const pin of spotPins) pin.remove();
  spotPins = markers.map(({ id, point, spot }) => {
    const button = document.createElement('button');
    button.className = 'spot-pin';
    button.type = 'button';
    button.title = [spot.reference, spot.activator].join(' · ');
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', () => inspectSpot(id));
    return new maplibregl.Marker({ element: button }).setLngLat(point).addTo(spotMap);
  });
  if (markers.length && !fittedSpots) {
    resetSpotView();
    fittedSpots = true;
  }
}

function resetSpotView() {
  if (!markers.length) return spotMap.jumpTo({ center: [0, 20], zoom: 2 });
  const bounds = new maplibregl.LngLatBounds();
  for (const marker of markers) bounds.extend(marker.point);
  spotMap.fitBounds(bounds, { padding: 40, maxZoom: 8, duration: 0 });
}

function loadSpotMap() {
  const host = $('#spot-map');
  try {
    spotMap = new maplibregl.Map({ container: host, style: libertyStyle, center: [0, 20], zoom: 2 });
    spotMap.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    spotMap.once('style.load', () => {
      host.parentElement.classList.add('vector-active');
      drawSpotPins();
    });
  } catch {
    // The built-in map supports devices without WebGL.
    host.hidden = true;
  }
}

function addLibertyLayer(map) {
  try {
    L.maplibreGL({ style: libertyStyle }).addTo(map);
  } catch {
    // Preserve the Leaflet overlays on devices without WebGL.
  }
}

function paintMap() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const dpr = devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const scale = Math.min(width / 364, height / 154) * zoom;
  const project = ([lon, lat]) => [width / 2 + (lon - center[0]) * scale, height / 2 - (lat - center[1]) * scale];
  const night = document.documentElement.dataset.view === 'night';
  ctx.strokeStyle = night ? '#2d1918' : '#274935';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let lon = -180; lon <= 180; lon += 30) {
    ctx.moveTo(...project([lon, -90]));
    ctx.lineTo(...project([lon, 90]));
  }
  for (let lat = -90; lat <= 90; lat += 30) {
    ctx.moveTo(...project([-180, lat]));
    ctx.lineTo(...project([180, lat]));
  }
  ctx.stroke();
  ctx.fillStyle = night ? '#39201d' : '#526949';
  ctx.strokeStyle = night ? '#673832' : '#a7a37e';
  ctx.lineWidth = 0.55;
  for (const polygon of polygons) {
    ctx.beginPath();
    for (const ring of polygon) {
      ring.forEach((point, index) => {
        if (index) ctx.lineTo(...project(point));
        else ctx.moveTo(...project(point));
      });
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.stroke();
  }
  drawnMarkers = markers.map(({ id, point }) => {
    const [x, y] = project(point);
    ctx.beginPath();
    ctx.arc(x, y, id === focus ? 7 : 4, 0, Math.PI * 2);
    ctx.fillStyle = night ? '#9aab79' : '#fcebc8';
    ctx.fill();
    ctx.strokeStyle = night ? '#0b0808' : '#01341c';
    ctx.stroke();
    return { id, x, y };
  });
}

function inspectSpot(id, recenter = false) {
  const marker = markers.find((item) => item.id === id);
  focus = marker?.id || '';
  selectedSpot = marker?.spot || null;
  $('#map-spot').value = focus;
  $('#map-info').hidden = !marker;
  if (marker) {
    const { spot } = marker;
    $('#map-park').textContent = [spot.reference, spot.name].filter(Boolean).join(' · ');
    $('#map-activator').textContent = [spot.activator, spotFrequency(spot), spot.mode].filter(Boolean).join(' · ');
    if (recenter) {
      center = marker.point;
      spotMap?.panTo(center);
    }
  }
  paintMap();
}

function updateMapSpots(spots, sample) {
  markers = spots.map((spot) => ({
    spot,
    point: parkPoint(spot),
    id: JSON.stringify([sample, spot.spotId ?? null, spot.activator, spot.reference, spot.frequency, spot.mode]),
  })).filter(({ point }) => point);
  const parks = new Set(markers.map(({ spot }) => spot.reference));
  const missing = spots.length - markers.length;
  $('#map-count').textContent = parks.size + (sample ? ' sample' : '') + (parks.size === 1 ? ' park mapped' : ' parks mapped') +
    (missing ? ' · ' + missing + (missing === 1 ? ' spot' : ' spots') + ' without coordinates' : '');
  const select = $('#map-spot');
  select.disabled = !markers.length;
  select.replaceChildren(new Option('Select a spot', ''), ...markers.map(({ id, spot }) =>
    new Option([spot.reference, spot.activator, spotFrequency(spot)].filter(Boolean).join(' · '), id),
  ));
  drawSpotPins();
  inspectSpot(focus);
}

canvas.addEventListener('click', (event) => {
  const box = canvas.getBoundingClientRect();
  const marker = drawnMarkers.find(({ x, y }) => Math.hypot(x - event.clientX + box.left, y - event.clientY + box.top) < 12);
  inspectSpot(marker?.id || '');
});
$('#map-spot').addEventListener('change', (event) => inspectSpot(event.target.value, true));
$('#map-log').addEventListener('click', () => {
  if (selectedSpot) openSpotHandoff(selectedSpot, spotFrequency(selectedSpot));
});
$('#zoom-in').addEventListener('click', () => { zoom = Math.min(5, zoom * 1.35); paintMap(); });
$('#zoom-out').addEventListener('click', () => { zoom = Math.max(1, zoom / 1.35); paintMap(); });
$('#reset-map').addEventListener('click', () => { zoom = 1; center = [0, 15]; inspectSpot(''); if (spotMap) resetSpotView(); });
new ResizeObserver(paintMap).observe(canvas);
fetch('/world.json').then((response) => response.json()).then((world) => {
  polygons = decodeWorld(world);
  paintMap();
}).catch(() => {
  canvas.setAttribute('aria-label', 'World boundaries unavailable');
});

renderLinks();
renderSolar();
refreshSpots();
refreshSolar();

loadSpotMap();

const viewButtons = $$('[data-view-choice]');
function showView(view) {
  document.documentElement.dataset.view = view;
  $('meta[name="theme-color"]').content = view === 'night' ? '#000000' : '#01341c';
  for (const button of viewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.viewChoice === view));
  }
  paintMap();
}
for (const button of viewButtons) {
  button.addEventListener('click', () => {
    const view = button.dataset.viewChoice;
    showView(view);
    try { localStorage.setItem('pota-mate-view', view); } catch {}
  });
}
showView(document.documentElement.dataset.view || 'day');

// Class-specific segments follow ARRL's U.S. frequency allocations. Frequencies are MHz.
const dataModes = ['CW', 'RTTY', 'Data'];
const voiceModes = ['CW', 'Phone', 'Image'];
const vhfModes = [...voiceModes, 'MCW', 'RTTY', 'Data'];
const modeLabels = {
  CW: 'CW', Phone: 'Phone (voice)', Image: 'Image', MCW: 'MCW',
  RTTY: 'RTTY', Data: 'Digital data',
};
const generalExtra = ['General', 'Extra'];
const bandPlans = [
  { band: '160 m', segments: [['1.800–2.000', [...voiceModes, 'RTTY', 'Data'], generalExtra]] },
  { band: '80 m', segments: [
    ['3.525–3.600', ['CW'], ['Technician']],
    ['3.525–3.600', dataModes, ['General']], ['3.800–4.000', voiceModes, ['General']],
    ['3.500–3.600', dataModes, ['Extra']], ['3.600–4.000', voiceModes, ['Extra']],
  ] },
  { band: '60 m', segments: [
    ['5.332, 5.348, 5.373, 5.405 (channel centers)', ['Phone', 'CW', 'Data'], generalExtra],
    ['5.3515–5.3665', ['Phone', 'CW', 'Data'], generalExtra],
  ], note: 'Secondary allocation. Channel centers are occupied-signal frequencies. For USB voice, tune 1.5 kHz below each listed center. Maximum 100 W ERP on the four channels and 9.15 W ERP in the continuous segment. Maximum bandwidth 2.8 kHz.' },
  { band: '40 m', segments: [
    ['7.025–7.125', ['CW'], ['Technician']],
    ['7.025–7.125', dataModes, ['General']], ['7.175–7.300', voiceModes, ['General']],
    ['7.000–7.125', dataModes, ['Extra']], ['7.125–7.300', voiceModes, ['Extra']],
  ] },
  { band: '30 m', segments: [['10.100–10.150', dataModes, generalExtra]], note: 'Maximum 200 W PEP. Amateur use is secondary.' },
  { band: '20 m', segments: [
    ['14.025–14.150', dataModes, ['General']], ['14.225–14.350', voiceModes, ['General']],
    ['14.000–14.150', dataModes, ['Extra']], ['14.150–14.350', voiceModes, ['Extra']],
  ] },
  { band: '17 m', segments: [['18.068–18.110', dataModes, generalExtra], ['18.110–18.168', voiceModes, generalExtra]] },
  { band: '15 m', segments: [
    ['21.025–21.200', ['CW'], ['Technician']],
    ['21.025–21.200', dataModes, ['General']], ['21.275–21.450', voiceModes, ['General']],
    ['21.000–21.200', dataModes, ['Extra']], ['21.200–21.450', voiceModes, ['Extra']],
  ] },
  { band: '12 m', segments: [['24.890–24.930', dataModes, generalExtra], ['24.930–24.990', voiceModes, generalExtra]] },
  { band: '10 m', segments: [
    ['28.000–28.300', dataModes], ['28.300–28.500', ['CW', 'Phone'], ['Technician']],
    ['28.300–29.700', voiceModes, generalExtra],
  ] },
  { band: '6 m', segments: [['50.000–50.100', ['CW']], ['50.100–54.000', vhfModes]], note: 'Primary FM simplex frequency: 52.525 MHz.' },
  { band: '2 m', segments: [['144.000–144.100', ['CW']], ['144.100–148.000', vhfModes]], note: 'National FM simplex calling frequency: 146.520 MHz.' },
  { band: '1.25 m', segments: [['222.000–225.000', vhfModes]], note: '219–220 MHz has separate fixed digital message-forwarding rules.' },
  { band: '70 cm', segments: [['420.000–450.000', vhfModes]], note: 'National FM simplex frequency: 446.000 MHz. The 420–430 MHz segment is unavailable north of Line A. Other geographic restrictions may apply.' },
];

const planClass = $('#plan-class');
const planBand = $('#plan-band');
const planMode = $('#plan-mode');
planMode.replaceChildren(new Option('All modes', ''), ...Object.entries(modeLabels).map(
  ([value, label]) => new Option(label, value)
));
planBand.replaceChildren(...bandPlans.map(({ band }) => new Option(band, band)));
const savedPlan = load('pota-mate-band-plan', {});
planClass.value = ['Technician', 'General', 'Extra'].includes(savedPlan?.license) ? savedPlan.license : 'Technician';
planBand.value = bandPlans.some(plan => plan.band === savedPlan?.band) ? savedPlan.band : '10 m';

planMode.value = Object.hasOwn(modeLabels, savedPlan?.mode) ? savedPlan.mode : '';

function renderBandPlan() {
  const plan = bandPlans.find(item => item.band === planBand.value);
  const ranges = plan.segments.filter(([, modes, classes]) =>
    (!classes || classes.includes(planClass.value)) && (!planMode.value || modes.includes(planMode.value))
  );
  function label(mode) {
    if (plan.band === '60 m' && mode === 'Phone') return 'USB voice';
    if (plan.band === '60 m' && mode === 'Data') return 'Permitted data modes';
    if (plan.band === '10 m' && planClass.value === 'Technician' && mode === 'Phone') return 'SSB voice';
    return modeLabels[mode];
  }
  const body = $('#plan-ranges');
  body.replaceChildren(...ranges.map(([frequency, modes]) =>
    row([frequency, planMode.value ? label(planMode.value) : modes.map(label).join(', ')])
  ));
  if (!ranges.length) {
    const selection = planMode.value ? label(planMode.value) + ' on ' : '';
    emptyRow(body, planClass.value + ': no transmitting privileges for ' + selection + plan.band + '.', 2);
  }
  const technicianHF = planClass.value === 'Technician' && ['80 m', '40 m', '15 m', '10 m'].includes(plan.band);
  $('#plan-notes').textContent = ranges.length ? [
    technicianHF ? 'Maximum 200 W PEP.' : '', plan.note,
    'Keep the entire transmitted signal within your authorized segment.',
  ].filter(Boolean).join(' ') : '';
}
for (const control of [planClass, planBand, planMode]) {
  control.addEventListener('change', () => {
    renderBandPlan();
    try { localStorage.setItem('pota-mate-band-plan', JSON.stringify({ license: planClass.value, band: planBand.value, mode: planMode.value })); } catch {}
  });
}
renderBandPlan();

let radioLocation;
let locationVersion = 0;
let aprsReports = [];
const activityPending = new Map();
const activityStatus = (name, message) => { $('#'+name+'-status').textContent = message; };

let stationMap, stationMarkers, observerMarker, coverageRing;

function centerAprsMap(location) {
  const center = [Number(location.lat), Number(location.lon)];
  const [lat, lon] = center.map(value => value.toFixed(2));
  $('#aprs-map-link').href = 'https://aprs.fi/#!lat=' + lat + '&lng=' + lon + '&z=9';
  $('#aprs-map-panel').hidden = false;
  if (!stationMap) {
    stationMap = L.map('aprs-map', { scrollWheelZoom: false, maxZoom: 19 }).setView(center, 9);
    addLibertyLayer(stationMap);
    coverageRing = L.circle(center, { radius: 80467.2, weight: 1, fillOpacity: 0.04 }).addTo(stationMap);
    observerMarker = L.circleMarker(center, { radius: 6, color: '#1866ae', fillOpacity: 1 })
      .bindTooltip('Your location').addTo(stationMap);
    stationMarkers = L.layerGroup().addTo(stationMap);
  }
  observerMarker.setLatLng(center);
  coverageRing.setLatLng(center);
  stationMap.fitBounds(coverageRing.getBounds(), { padding: [8, 8] });
}

function displayAprs() {
  const now = Date.now();
  aprsReports = aprsReports.filter(item => now - item.seen <= 900_000);
  if (stationMarkers) {
    stationMarkers.clearLayers();
    for (const report of aprsReports) {
      if (!Number.isFinite(report.lat) || !Number.isFinite(report.lon)) continue;
      const label = el('span', report.call + ' · ' + report.miles.toFixed(1) + ' mi');
      L.circleMarker([report.lat, report.lon], { radius: 6, color: '#953900', fillColor: '#ffb95b', fillOpacity: 1 })
        .bindTooltip(label).bindPopup(label.cloneNode(true)).addTo(stationMarkers);
    }
  }
  $('#aprs-rows').replaceChildren(...aprsReports.map(item => row([
    item.call, item.miles.toFixed(1), new Date(item.seen).toLocaleTimeString(),
  ])));
}

async function refreshActivity(name) {
  const local = name !== 'nets';
  if (local && !radioLocation) return;
  const version = local ? locationVersion : 0;
  if (activityPending.get(name) === version) return;
  activityPending.set(name, version);
  const params = local ? '?' + new URLSearchParams(radioLocation) : '';
  try {
    const response = await fetch('/api/' + name + params);
    if (!response.ok) throw Error();
    const { rows, connectedAt } = await response.json();
    if (local && version !== locationVersion) return;
    if (name === 'aprs') {
      aprsReports = rows;
      displayAprs();
      const message = !connectedAt ? 'Waiting for the APRS-IS feed. Retrying automatically.' :
        Date.now() - connectedAt < 900_000 ? 'Listening to APRS-IS. Building the 15-minute history.' :
        rows.length ? 'Latest position per station, sorted by distance.' : 'No positions heard within 50 miles in the last 15 minutes.';
      activityStatus(name, message);
    } else {
      const values = name === 'nets' ? r => [r.name, r.frequency, r.mode, r.digital, r.control] :
        r => [r.call, r.mhz.toFixed(4), r.mode, r.digital, r.tone, r.city, r.miles.toFixed(1)];
      $('#'+name+'-rows').replaceChildren(...rows.map(r => row(values(r).map(value => value || '—'))));
      activityStatus(name, rows.length ? 'Updated ' + new Date().toLocaleTimeString() :
        name === 'nets' ? 'No active nets listed by NetLogger.' : 'No listed repeaters within 50 miles.');
    }
  } catch {
    if (local && version !== locationVersion) return;
    if (name !== 'aprs') $('#'+name+'-rows').replaceChildren();
    activityStatus(name, 'Feed unavailable. Use Refresh to try again.');
  } finally {
    if (activityPending.get(name) === version) activityPending.delete(name);
  }
}
let radarMap, radarMarker, radarLayer;
const radarRegions = [
  ['hawaii', 15, 26, -164, -151],
  ['alaska', 50, 72, -176, -126],
  ['guam', 9, 18, 140, 150],
  ['carib', 10, 25, -90, -60],
  ['conus', 20, 55, -130, -60],
];

let alertRequest, alertPolygons;
async function refreshWeatherAlerts() {
  if (!radarMap || document.hidden) return;
  alertRequest?.abort();
  const request = new AbortController();
  alertRequest = request;
  const bounds = radarMap.getBounds();
  const params = new URLSearchParams({
    f: 'geojson', geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
    geometry: bounds.toBBoxString(), spatialRel: 'esriSpatialRelIntersects',
    where: "prod_type LIKE '%Watch%' OR prod_type LIKE '%Warning%'",
    outFields: 'prod_type,wfo,ends', returnGeometry: 'true', geometryPrecision: '4',
    maxAllowableOffset: '0.002', orderByFields: 'objectid', resultRecordCount: '200',
  });
  const endpoint = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/MapServer/1/query?';
  const group = L.featureGroup();
  try {
    for (let offset = 0; ; ) {
      params.set('resultOffset', offset);
      const response = await fetch(endpoint + params, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]), cache: 'no-store',
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!Array.isArray(data.features)) throw Error();
      for (const feature of data.features) {
        const { prod_type: event, ends, wfo } = feature.properties || {};
        if (!feature.geometry || !event) continue;
        const end = ends ? new Date(ends) : null;
        if (end && end.getTime() <= Date.now()) continue;
        const warning = /warning/i.test(event);
        const popup = document.createElement('div');
        popup.append(el('strong', event));
        if (wfo) popup.append(el('p', 'NWS office ' + wfo));
        if (end && Number.isFinite(end.getTime())) popup.append(el('p', 'Until ' + end.toLocaleString()));
        L.geoJSON(feature, { style: { color: warning ? '#c02736' : '#ab6400', weight: 3,
          dashArray: warning ? undefined : '8 5', fillOpacity: warning ? 0.18 : 0.08 } })
          .bindPopup(popup).addTo(group);
      }
      offset += data.features.length;
      if (!data.features.length || !(data.properties?.exceededTransferLimit || data.exceededTransferLimit || data.features.length === 200)) break;
    }
    if (request.signal.aborted) return;
    if (alertPolygons) radarMap.removeLayer(alertPolygons);
    alertPolygons = group.addTo(radarMap);
    radarMarker.bringToFront();
    activityStatus('alerts', group.getLayers().length ? 'Current NWS alert areas. Tap an outline for details.' :
      'No active NWS watches or warnings returned for this map area.');
  } catch {
    if (request.signal.aborted) return;
    if (alertPolygons) radarMap.removeLayer(alertPolygons);
    activityStatus('alerts', 'NWS watch and warning data unavailable.');
  }
}

let motionTimer, motionRequest;
const motionButton = $('#radar-motion');
function stopRadarLoop() {
  if (!motionRequest) return;
  motionRequest.abort();
  motionRequest = null;
  clearTimeout(motionTimer);
  motionButton.textContent = 'Play storm movement';
  motionButton.setAttribute('aria-pressed', 'false');
  if (radarLayer) {
    delete radarLayer.wmsParams.time;
    radarLayer.redraw();
  }
}
motionButton.addEventListener('click', async () => {
  if (motionRequest) return stopRadarLoop();
  if (!radarLayer) return;
  const request = new AbortController();
  motionRequest = request;
  motionButton.textContent = 'Return to latest radar';
  motionButton.setAttribute('aria-pressed', 'true');
  activityStatus('radar', 'Loading recent NWS radar scans…');
  try {
    const [region, layer] = radarLayer.wmsParams.layers.split(':');
    const url = 'https://opengeo.ncep.noaa.gov/geoserver/' + region + '/' + layer + '/ows?service=WMS&version=1.3.0&request=GetCapabilities';
    const response = await fetch(url, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]) });
    if (!response.ok) throw Error();
    const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');
    const dimension = [...xml.querySelectorAll('Dimension, Extent')].find(node =>
      node.getAttribute('name') === 'time' && node.textContent.includes(','));
    const scans = [...new Set((dimension?.textContent ?? '').split(',').map(value => Date.parse(value.trim()))
      .filter(t => t >= Date.now() - 1800000 && t <= Date.now()))].sort((a, b) => a - b);
    if (scans.length < 2) throw Error();
    let index = 0;
    function advance() {
      if (request.signal.aborted) return;
      radarLayer.setParams({ time: new Date(scans[index]).toISOString() });
      index = (index + 1) % scans.length;
      motionTimer = setTimeout(() => {
        if (!radarLayer.isLoading()) advance();
        else radarLayer.once('load', advance);
      }, 1100);
    }
    advance();
  } catch {
    if (request.signal.aborted) return;
    stopRadarLoop();
    activityStatus('radar', 'Recent scan history unavailable. Showing latest radar.');
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && motionRequest) stopRadarLoop();
  if (!document.hidden && radarMap) refreshWeatherAlerts();
});

function centerRadar({ latitude, longitude }) {
  stopRadarLoop();
  motionButton.disabled = true;
  const center = [latitude, longitude];
  $('#radar-map').hidden = false;
  if (!radarMap) {
    radarMap = L.map('radar-map', { scrollWheelZoom: false, maxZoom: 19 });
    addLibertyLayer(radarMap);
    radarMarker = L.circleMarker(center, { radius: 5, color: '#164e8a', fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip('Your location').addTo(radarMap);
  }
  radarMap.off('moveend', refreshWeatherAlerts);
  radarMap.setView(center, 8);
  radarMap.on('moveend', refreshWeatherAlerts);
  refreshWeatherAlerts();
  radarMarker.setLatLng(center);
  if (radarLayer) radarMap.removeLayer(radarLayer);
  radarLayer = null;
  const region = radarRegions.find(([, south, north, west, east]) =>
    latitude >= south && latitude <= north && longitude >= west && longitude <= east);
  if (!region) {
    activityStatus('radar', 'Your location is outside the NWS regional radar mosaics.');
    return;
  }
  motionButton.disabled = false;
  const id = region[0];
  function thisScanLabel() {
    const time = radarLayer?.wmsParams.time;
    return time ? 'Observed radar · ' + new Date(time).toLocaleString() + ' · Alert outlines are current.' :
      'NWS base reflectivity · Map refreshed ' + new Date().toLocaleTimeString();
  }
  let tileFailed = false;
  radarLayer = L.tileLayer.wms('https://opengeo.ncep.noaa.gov/geoserver/ows', {
    layers: id + ':' + id + '_bref_qcd', format: 'image/png', transparent: true,
    opacity: 0.72, maxNativeZoom: 8, attribution: 'NOAA / National Weather Service',
  }).on('loading', () => {
    tileFailed = false;
    activityStatus('radar', 'Loading NWS radar…');
  }).on('tileerror', () => { tileFailed = true; }).on('load', () => {
    activityStatus('radar', tileFailed ? 'Some radar imagery is unavailable. Open NWS radar for the official viewer.' :
      thisScanLabel());
  }).addTo(radarMap);
}
setInterval(() => {
  refreshWeatherAlerts();
  if (radarLayer && !motionRequest && !document.hidden) radarLayer.setParams({ _refresh: Math.floor(Date.now() / 300000) });
}, 300000);

for (const button of $$('[data-radio-location]')) {
  button.addEventListener('click', () => {
    const locationStatus = message => {
      for (const name of ['repeaters', 'aprs', 'radar']) activityStatus(name, message);
    };
    if (!navigator.geolocation) return locationStatus('Location is unavailable in this browser.');
    locationStatus('Getting your location…');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      locationVersion++;
      radioLocation = { lat: coords.latitude.toFixed(4), lon: coords.longitude.toFixed(4) };
      centerAprsMap(radioLocation);
      aprsReports = [];
      displayAprs();
      $('#repeaters-rows').replaceChildren();
      locationStatus('Loading nearby activity…');
      centerRadar(coords);
      for (const name of ['repeaters', 'aprs']) {
        $('#'+name+'-refresh').disabled = false;
        refreshActivity(name);
      }
    }, () => locationStatus('Location unavailable. Allow location access and try again.'), {
      timeout: 20_000, maximumAge: 60_000, enableHighAccuracy: true,
    });
  });
}
for (const name of ['repeaters', 'aprs', 'nets']) {
  $('#'+name+'-refresh').addEventListener('click', () => refreshActivity(name));
}
function pollActivity() {
  if (document.hidden) return;
  displayAprs();
  refreshActivity('aprs');
  refreshActivity('nets');
}
setInterval(pollActivity, 30_000);
setInterval(() => {
  if (aprsReports.some(item => Date.now() - item.seen > 900_000)) displayAprs();
}, 1000);
document.addEventListener('visibilitychange', pollActivity);
refreshActivity('nets');

const activationKey = 'pota-mate-activation';
let activation = load(activationKey, null);
const activationForm = $('#activation-form');
const activationStatus = $('#activation-status');

function showActivation() {
  $('#activation-actions').hidden = !activation?.started;
  $('#activation-save').textContent = activation?.started ? 'Update activation' : 'Start activation';
  activationStatus.textContent = activation?.started ?
    activation.call + ' at ' + activation.park + ' · Started ' + new Date(activation.started).toLocaleString() : '';
}
for (const input of activationForm.elements) {
  if (input.name && activation?.[input.name]) input.value = activation[input.name];
}
showActivation();
activationForm.addEventListener('submit', event => {
  event.preventDefault();
  const details = Object.fromEntries(new FormData(activationForm));
  details.call = details.call.toUpperCase();
  details.park = details.park.toUpperCase();
  const next = { ...details, started: activation?.started || new Date().toISOString() };
  if (!save(activationKey, next)) return;
  activation = next;
  showActivation();
});
$('#activation-end').addEventListener('click', () => {
  const next = { ...activation, started: null };
  if (!save(activationKey, next)) return;
  activation = next;
  showActivation();
  activationStatus.textContent = 'Session ended.';
});
$('#activation-wrl').href = wrlUrl();
$('#activation-wrl').addEventListener('click', event => { event.currentTarget.href = wrlUrl(); });
$('#activation-copy').addEventListener('click', async () => {
  const details = [activation.call, activation.park,
    (Number(activation.frequency) * 1000).toFixed(3).replace(/\.?0+$/, '') + ' kHz',
    activation.mode, activation.comment].filter(Boolean).join(' · ');
  try {
    await navigator.clipboard.writeText(details);
    activationStatus.textContent = 'Spot details copied. Sign in to POTA and choose Add Spot to publish.';
  } catch {
    activationStatus.textContent = details;
  }
});

const manualSpotForm = $('#manual-spot-form');
function editManualSpot(spot) {
  const fields = manualSpotForm.elements;
  fields.call.value = spot.activator ?? '';
  fields.park.value = spot.reference ?? '';
  fields.frequency.value = Number(spot.frequency) > 0 ? Number(spot.frequency) / 1000 : '';
  fields.mode.value = [...fields.mode.options].some(option => option.value === spot.mode) ? spot.mode : 'Other';
  fields.comment.value = String(spot.comments ?? '').slice(0, 150);
  manualSpotForm.scrollIntoView({ block: 'center' });
  fields.frequency.focus({ preventScroll: true });
}
manualSpotForm.addEventListener('submit', event => {
  event.preventDefault();
  const { call, park, frequency, mode, comment } = Object.fromEntries(new FormData(manualSpotForm));
  const destination = event.submitter?.value || 'pota';
  const formattedFrequency = destination === 'pota' ?
    Number((Number(frequency) * 1000).toFixed(3)) + ' kHz' : frequency + ' MHz';
  openSpotHandoff({ activator: call.toUpperCase(), reference: park.toUpperCase(), mode, comments: comment },
    formattedFrequency, destination);
});

const emergencyForm = $('#emergency-form');
const emergencyResults = $('#emergency-results');
const emergencyStatus = $('#emergency-status');
const parkReferencePattern = /^[A-Z0-9]{1,8}-[0-9]{1,10}$/;

let emergencyLookup = 0;
async function showEmergencyContacts(reference) {
  const lookupId = ++emergencyLookup;
  emergencyResults.replaceChildren();
  emergencyStatus.textContent = 'Looking up ' + reference + '…';
  try {
    const response = await fetch('/api/park?' + new URLSearchParams({ ref: reference }));
    if (lookupId !== emergencyLookup) return;
    if (response.status === 404) {
      emergencyStatus.textContent = 'No POTA park found for ' + reference + '.';
      return;
    }
    if (!response.ok) throw Error();
    const park = await response.json();
    if (lookupId !== emergencyLookup) return;
    const location = [...new Set([park.location, park.region].filter(Boolean))].join(' ');
    emergencyStatus.textContent = [park.name, reference, location].filter(Boolean).join(' · ');
    renderEmergencyLinks(location, reference.startsWith('US-'), park.name);
  } catch {
    if (lookupId === emergencyLookup) emergencyStatus.textContent = 'Park directory unavailable. Try again.';
  }
}

emergencyForm.addEventListener('submit', async event => {
  event.preventDefault();
  emergencyLookup++;
  const query = emergencyForm.elements.query.value.trim().toUpperCase();
  emergencyResults.replaceChildren();
  if (emergencyForm.elements.kind.value === 'park') {
    if (parkReferencePattern.test(query)) return showEmergencyContacts(query);
    emergencyStatus.textContent = 'Enter a park reference such as US-1234.';
    return;
  }
  if (!/^[A-Z0-9]+(?:\/[A-Z0-9]+)*$/.test(query) || !/[A-Z]/.test(query) || !/\d/.test(query)) {
    emergencyStatus.textContent = 'Enter a valid amateur callsign.';
    return;
  }
  const lookupId = emergencyLookup;
  emergencyStatus.textContent = 'Looking up registered location…';
  try {
    const response = await fetch('/api/license?' + new URLSearchParams({ call: query }));
    if (!response.ok) throw Error();
    const data = await response.json();
    if (lookupId !== emergencyLookup) return;
    const fields = data.records?.find(record => record.fields?.['Registered state'])?.fields;
    if (!fields) {
      emergencyStatus.textContent = data.message || 'No registered locality available for this callsign.';
      return;
    }
    const location = [fields['Registered city'], fields['Registered state'], fields['Registered ZIP']].filter(Boolean).join(' ');
    emergencyStatus.textContent = query + ' · Registered location ' + location + ' (' + (data.source || 'license directory') + '). Confirm the operator’s current location.';
    renderEmergencyLinks(location + ' USA', true);
  } catch {
    if (lookupId === emergencyLookup) emergencyStatus.textContent = 'Callsign directory unavailable. Try again.';
  }
});

function renderEmergencyLinks(location, usa, park) {
  if (usa) {
    const call = el('a', 'Open phone app for 911', 'primary');
    call.href = 'tel:911';
    emergencyResults.append(call, el('span', 'Confirm the call on your device.'));
  }
  for (const [label, agency] of [
    ['Park office or rangers', 'official park office ranger phone'],
    ['Police or sheriff', 'local government police sheriff non-emergency phone'],
    ['Fire or EMS', 'local government fire EMS non-emergency phone'],
  ].slice(park ? 0 : 1)) {
    const link = el('a', 'Find ' + label, 'plain');
    link.href = 'https://www.google.com/search?' + new URLSearchParams({
      q: [park, location, agency].filter(Boolean).join(' '),
    });
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    emergencyResults.append(link);
  }
  emergencyResults.append(el('span', 'Confirm the local agency and phone number on its official site.'));
}

const sectionMenu = $('#section-menu');
sectionMenu.addEventListener('click', event => {
  if (event.target.closest('a')) sectionMenu.open = false;
});
sectionMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && sectionMenu.open) {
    sectionMenu.open = false;
    sectionMenu.querySelector('summary').focus();
  }
});
document.addEventListener('click', event => {
  if (!sectionMenu.contains(event.target)) sectionMenu.open = false;
});

for (const toggle of $$('[data-list-toggle]')) {
  toggle.addEventListener('click', () => {
    const expanded = toggle.closest('[data-list-preview]').classList.toggle('list-expanded');
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.textContent = expanded ? 'Show latest 3' : 'Show all';
  });
}
