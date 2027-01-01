import { bild } from './bilder.js';

const ARTEN = {
  wb: ['Westbahn', '#1268b3'], rj: ['Railjet', '#971b2f'], fern: ['Fernzüge', '#b8501a'], nacht: ['Nachtzüge', '#3a2f86'],
  regio: ['Regionalzüge', '#46586a'], s: ['S-Bahn', '#087e8b'], u: ['U-Bahn', '#6b3fa0'], bim: ['Bim', '#c4262e'],
  bus: ['Bus', '#8a6100'], sev: ['Ersatzverkehr', '#6b5b4d'], schiff: ['Schiff', '#23708f'], seil: ['Seilbahn', '#5d6b1f'],
};
const U_BAHN = { U1: '#d3202c', U2: '#93579f', U3: '#c96a14', U4: '#1a8a42', U6: '#8a5a2c' };
const REIHUNG = ['seil', 'bus', 'sev', 'bim', 'schiff', 'u', 's', 'regio', 'fern', 'nacht', 'rj', 'wb'];
const RASTER = { west: 9.5, sued: 46.3, breite: 1.1, hoehe: 0.7, spalten: 7, zeilen: 4 };
const NAH = 10; // ab dieser Zoomstufe kommen Stadtverkehr und Busse dazu
const $ = (id) => document.getElementById(id);
const farbe = (f) => (f.k === 'u' && U_BAHN[f.n]) || ARTEN[f.k][1];

const merke = {
  lies(k) { try { return localStorage.getItem(k); } catch { return null; } },
  setz(k, v) { try { localStorage.setItem(k, v); } catch { /* privat */ } },
};
let code = new URLSearchParams(location.hash.slice(1)).get('code') || merke.lies('code') || '';
if (location.hash.includes('code=')) { merke.setz('code', code); history.replaceState(null, '', location.pathname); }

// ---------- Karte ----------
const karte = L.map('karte', { zoomControl: false, minZoom: 3, maxZoom: 20, bounceAtZoomLimits: false });
// Kein fester Rand, der beim Wischen bremst. Nur wer Europa ganz verlässt, wird zurückgeholt.
karte.on('moveend', () => {
  const m = karte.getCenter(), ziel = [Math.max(25, Math.min(75, m.lat)), Math.max(-40, Math.min(60, m.lng))];
  if (Math.abs(ziel[0] - m.lat) > 0.5 || Math.abs(ziel[1] - m.lng) > 0.5) karte.panTo(ziel);
});
{ // dort weitermachen, wo man zuletzt war, sonst Mitteleuropa
  const [lat, lon, zoom] = (merke.lies('blick') || '').split(',').map(Number);
  if (zoom) karte.setView([lat, lon], zoom); else karte.fitBounds([[42.5, -3], [55.5, 23]]);
}
karte.on('moveend', () => { const m = karte.getCenter(); merke.setz('blick', [m.lat.toFixed(4), m.lng.toFixed(4), karte.getZoom()].join()); });
if (matchMedia('(pointer: fine) and (min-width: 760px)').matches) L.control.zoom({ position: 'topright' }).addTo(karte);
karte.attributionControl.setPrefix(false);
karte.attributionControl.addAttribution('<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>, Daten von <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Fahrplan: <a href="https://data.mobilitaetsverbuende.at">Mobilitätsverbünde Österreich OG – data.mobilitaetsverbuende.at</a>, Wien: <a href="https://data.wien.gv.at">Stadt Wien – data.wien.gv.at</a> (CC BY 4.0), Züge außerhalb Österreichs: <a href="https://transitous.org/sources/">Transitous und seine Quellen</a>, ohne Gewähr');

// ---------- Hintergrund: OpenStreetMap über OpenFreeMap ----------
karte.createPane('grund').style.cssText = 'z-index:150;pointer-events:none';
const nacht = matchMedia('(prefers-color-scheme: dark)');
const skript = (src) => new Promise((ok, fehler) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fehler; document.head.append(s); });

/** Der fertige Stil, mit deutschen Namen und deutlicheren Bahnstrecken */
async function kartenstil() {
  const r = await fetch(`https://tiles.openfreemap.org/styles/${nacht.matches ? 'dark' : 'positron'}`);
  if (!r.ok) throw new Error(`OpenFreeMap antwortet mit ${r.status}`);
  const stil = await r.json();
  for (const l of stil.layers) {
    const text = l.layout?.['text-field'];
    if (text && JSON.stringify(text).includes('name')) l.layout['text-field'] = ['coalesce', ['get', 'name:de'], ['get', 'name:latin'], ['get', 'name']];
  }
  stil.layers = stil.layers.filter((l) => !/^railway/.test(l.id));
  const vor = stil.layers.findIndex((l) => /^boundary/.test(l.id));
  const ton = nacht.matches ? '#4a5c69' : '#8fa0ac';
  stil.layers.splice(vor < 0 ? stil.layers.length : vor, 0, {
    id: 'bahn', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
    filter: ['all', ['in', ['get', 'class'], ['literal', ['rail', 'transit']]], ['!', ['has', 'service']]],
    paint: { 'line-color': ton, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 10, 1, 14, 2, 18, 4] },
  });
  return stil;
}
(async () => {
  try {
    const [stil] = await Promise.all([kartenstil(), skript('/vendor/maplibre-gl.js').then(() => skript('/vendor/leaflet-maplibre-gl.js'))]);
    const grund = L.maplibreGL({ style: stil, pane: 'grund', attributionControl: false, padding: 0.15 }).addTo(karte);
    nacht.addEventListener('change', async () => grund.getMaplibreMap().setStyle(await kartenstil()));
  } catch (e) {
    // Ältere Geräte ohne WebGL: fertige Bilder von OpenStreetMap
    console.warn(e);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19 }).addTo(karte);
  }
})();

// ---------- Länder ----------
let laender = []; // Umrisse zum Filtern und Hervorheben
fetch('/europa.json').then((r) => r.json()).then((d) => {
  const auspacken = (l) => {
    const p = [];
    for (let i = 0, a = 0, b = 0; i < l.length; i += 2) p.push([(a += l[i]) / 1000, (b += l[i + 1]) / 1000]);
    return p;
  };
  laender = d.map(([name, ...ringe]) => {
    const r = ringe.map(auspacken), p = r.flat();
    return { name, r, s: Math.min(...p.map((q) => q[0])), n: Math.max(...p.map((q) => q[0])), w: Math.min(...p.map((q) => q[1])), o: Math.max(...p.map((q) => q[1])) };
  });
  $('land').append(...laender.map((l) => new Option(l.name, l.name)));
  auswerten();
}).catch(() => {}); // ohne Umrisse fehlen nur Länderfilter und Hervorhebung

/** Legt einen Schleier über alles außer den genannten Ländern. */
const Schleier = L.Layer.extend({
  onAdd() {
    this.c = L.DomUtil.create('canvas', 'leaflet-zoom-animated', karte.getPane('grund'));
    this.c.style.cssText = 'position:absolute;z-index:2;transition:opacity .3s;opacity:0';
    karte.on('moveend zoomend resize viewreset', this.male, this);
    karte.on('zoomanim', this.mitzoomen, this);
    nacht.addEventListener('change', () => this.male());
  },
  zeige(namen) {
    const neu = namen.join('|');
    if (neu === this.namen) return;
    this.namen = neu;
    this.hell = laender.filter((l) => namen.includes(l.name));
    if (this.hell.length) this.male();
    this.c.style.opacity = this.hell.length ? 1 : 0;
  },
  mitzoomen(e) { L.DomUtil.setTransform(this.c, karte._latLngBoundsToNewLayerBounds(this.grenzen || karte.getBounds(), e.zoom, e.center).min, karte.getZoomScale(e.zoom, this.zoom)); },
  male() {
    if (!this.hell?.length) return;
    const rand = 0.25, g = karte.getSize(), d = Math.min(devicePixelRatio || 1, 2);
    const ecke = karte.containerPointToLayerPoint([-g.x * rand, -g.y * rand]).round();
    const [b, h] = [g.x * (1 + 2 * rand), g.y * (1 + 2 * rand)];
    this.zoom = karte.getZoom();
    this.grenzen = L.latLngBounds(karte.layerPointToLatLng(ecke), karte.layerPointToLatLng(ecke.add([b, h])));
    this.c.width = b * d; this.c.height = h * d;
    this.c.style.width = `${b}px`; this.c.style.height = `${h}px`;
    L.DomUtil.setTransform(this.c, ecke, 1);
    const s = this.c.getContext('2d');
    s.setTransform(d, 0, 0, d, 0, 0);
    s.fillStyle = nacht.matches ? 'rgb(8 12 16 / .78)' : 'rgb(255 255 255 / .74)';
    s.fillRect(0, 0, b, h);
    const pfad = new Path2D();
    for (const l of this.hell) {
      if (l.s > this.grenzen.getNorth() || l.n < this.grenzen.getSouth() || l.w > this.grenzen.getEast() || l.o < this.grenzen.getWest()) continue;
      for (const r of l.r) {
        let vor;
        for (const q of r) {
          const p = karte.latLngToLayerPoint(q)._subtract(ecke);
          if (!vor) pfad.moveTo(p.x, p.y); else if (Math.abs(p.x - vor.x) + Math.abs(p.y - vor.y) < 1) continue; else pfad.lineTo(p.x, p.y);
          vor = p;
        }
        pfad.closePath();
      }
    }
    s.globalCompositeOperation = 'destination-out';
    s.fillStyle = s.strokeStyle = '#000';
    s.fill(pfad, 'evenodd');
    s.globalCompositeOperation = 'source-over';
    s.lineJoin = 'round';
    s.lineWidth = 1.5;
    s.strokeStyle = nacht.matches ? 'rgb(190 212 230 / .7)' : 'rgb(23 50 77 / .6)';
    s.stroke(pfad);
  },
});
const schleier = new Schleier().addTo(karte);

const flaeche = L.DomUtil.create('canvas', 'fahrzeuge', karte.getContainer());
const stift = flaeche.getContext('2d');
const route = L.polyline([], { weight: 5, opacity: 0.75, interactive: false }).addTo(karte);
const gefahren = L.polyline([], { weight: 4, opacity: 0.75, dashArray: '7 9', interactive: false }).addTo(karte);
let stationen = []; // Halte, die das ausgewählte Fahrzeug noch anfährt

// ---------- Daten ----------
const quellen = new Map(); // Schlüssel -> { t, ms, v: Map, geholt }
const gezeigt = new Map(); // Fahrt -> zuletzt gezeichnete Position, für weiche Übergänge
const stoerung = {};
let gesperrt = false;

async function hole(pfad, werte = {}) {
  const q = new URLSearchParams(werte);
  if (code) q.set('k', code);
  const r = await fetch(`/api/${pfad}?${q}`, { signal: AbortSignal.timeout(25_000) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) frageCode();
  if (!r.ok) throw new Error(d.fehler || 'quelle-gestoert');
  return d;
}

const zuletztGut = {};
const laufend = new Set();
const versucht = new Map();
async function lade(schluessel, pfad, werte, quelle) {
  if (laufend.has(schluessel)) return;
  laufend.add(schluessel);
  versucht.set(schluessel, Date.now());
  try {
    const d = await hole(pfad, werte);
    const vorher = quellen.get(schluessel);
    if (d.orte) entpacke(d);
    if (quelle === 'europa') for (const f of d.v) { f.zeit = f.zt.map((z) => d.t + z * 1000); f.ab = d.t; }
    const v = new Map(d.v.map((f) => [f.id, vorbereitet(f, d, vorher)]));
    quellen.set(schluessel, { t: d.t, v, geholt: Date.now() });
    delete stoerung[quelle];
    zuletztGut[quelle] = Date.now();
  } catch (e) {
    if (e.message === 'zugangscode' || e.message === 'warten') return e.message; // Dialog ist offen bzw. nächster Takt
    stoerung[quelle] = e.message;
    const alt = quellen.get(schluessel);
    if (alt && Date.now() - alt.t > haltbar(schluessel)) quellen.delete(schluessel);
  } finally {
    laufend.delete(schluessel);
  }
  auswerten();
}

/** Abfahrtsprognosen der Wiener Linien: Halte und Zeitpunkte je Fahrt */
function entpacke(d) {
  for (const f of d.v) {
    f.halte = []; f.zeit = [];
    for (let i = 0; i < f.w.length; i += 2) { f.halte.push(d.orte[f.w[i]]); f.zeit.push(d.t + f.w[i + 1] * 1000); }
    f.w = f.halte.map((h) => [h[0], h[1]]);
    f.p = f.w[0];
    // Bisheriger Weg laut Linienverlauf
    if (f.d) f.davor = d.wege[f.d[0]].slice(0, f.d[1]).map((i) => d.orte[i]);
  }
}

/** Legt fest, von wo nach wo und in welcher Zeit sich ein Fahrzeug bewegt. */
function vorbereitet(f, d, vorher) {
  f.start = d.t;
  f.dauer = d.ms;
  if (f.eu) { Object.assign(f, euInfo.get(f.eu)); euHalt(f); }
  f.suche = `${f.n} ${f.b} ${f.z} ${f.eu && f.h || ''} ${ARTEN[f.k][0]} ${f.k === 'rj' ? 'RJ RJX' : ''}`.toLowerCase();
  if (f.gps) {
    // GPS: vom letzten bekannten Punkt zum neuen gleiten
    const alt = vorher?.v.get(f.id);
    const nah = alt && karte.distance(alt.p, f.p) < 4000;
    f.w = nah ? [alt.p, f.p] : undefined;
    f.start = Date.now();
    f.dauer = 10_000;
    if (nah && karte.distance(alt.p, f.p) < 30) f.kurs = alt.kurs;
  }
  if (f.zeit) { const o = ort(f, Date.now()); f.p = [o.lat, o.lon]; return f; }
  if (f.w) {
    f.laengen = [0];
    for (let i = 1; i < f.w.length; i++) {
      const [a, b] = [f.w[i - 1], f.w[i]];
      f.laengen.push(f.laengen[i - 1] + Math.hypot(b[0] - a[0], (b[1] - a[1]) * 0.67));
    }
  }
  return f;
}

function ort(f, jetzt) {
  if (f.zeit) {
    // Die Zeit läuft nur vorwärts, also beim letzten Abschnitt weitersuchen
    let i = f.i || 1;
    while (i < f.zeit.length - 1 && f.zeit[i] < jetzt) i++;
    f.i = i;
    const [a, b] = [f.w[i - 1], f.w[i]];
    const s = Math.max(0, Math.min(1, (jetzt - f.zeit[i - 1]) / (f.zeit[i] - f.zeit[i - 1] || 1)));
    if (a[0] !== b[0] || a[1] !== b[1]) f.kurs = Math.atan2((b[1] - a[1]) * 0.67, b[0] - a[0]);
    return { lat: a[0] + (b[0] - a[0]) * s, lon: a[1] + (b[1] - a[1]) * s, kurs: f.kurs };
  }
  const gesamt = f.laengen?.at(-1);
  if (!gesamt) return { lat: f.p[0], lon: f.p[1], kurs: f.kurs };
  const s = Math.max(0, Math.min(1, (jetzt - f.start) / f.dauer)) * gesamt;
  let i = 1;
  while (i < f.laengen.length - 1 && f.laengen[i] < s) i++;
  const [a, b] = [f.w[i - 1], f.w[i]];
  const anteil = (s - f.laengen[i - 1]) / (f.laengen[i] - f.laengen[i - 1] || 1);
  if (b[0] !== a[0] || b[1] !== a[1]) f.kurs = Math.atan2((b[1] - a[1]) * 0.67, b[0] - a[0]);
  return { lat: a[0] + (b[0] - a[0]) * anteil, lon: a[1] + (b[1] - a[1]) * anteil, kurs: f.kurs };
}

function felder(raster = RASTER) {
  const { west, sued, breite, hoehe, spalten, zeilen } = raster;
  const g = karte.getBounds();
  const zwischen = (v, max) => Math.max(0, Math.min(max, v));
  const x0 = Math.floor((g.getWest() - west) / breite), x1 = Math.floor((g.getEast() - west) / breite);
  const y0 = Math.floor((g.getSouth() - sued) / hoehe), y1 = Math.floor((g.getNorth() - sued) / hoehe);
  const liste = [];
  if (x1 < 0 || y1 < 0 || x0 >= spalten || y0 >= zeilen) return liste;
  for (let x = zwischen(x0, spalten - 1); x <= zwischen(x1, spalten - 1); x++) {
    for (let y = zwischen(y0, zeilen - 1); y <= zwischen(y1, zeilen - 1); y++) liste.push([x, y]);
  }
  return liste;
}

function aktualisiere() {
  if (document.hidden || gesperrt) return;
  const reif = (k, ms) => Date.now() - Math.max(quellen.get(k)?.geholt || 0, versucht.get(k) || 0) > ms;
  aktualisiereWien();
  aktualisierePlan();
  aktualisiereEuropa();
  // Ist die ÖBB gar nicht eingerichtet, genügt ab und zu ein neuer Versuch.
  const takt = stoerung.oebb === 'oebb-nicht-eingerichtet' ? 300_000 : 27_000;
  if (will('wb') && reif('wb', 9_500)) lade('wb', 'westbahn', {}, 'wb');
  if (ZUEGE.some(will) && reif('zug', takt)) lade('zug', 'fahrzeuge', { g: 'zug' }, 'oebb');
  if (karte.getZoom() < NAH) return;
  for (const [x, y] of felder()) {
    for (const [g, noetig] of [['stadt', will('u') || will('bim')], ['bus', will('bus')]]) {
      const k = `${g}/${x}/${y}`;
      if (noetig && reif(k, takt)) lade(k, 'fahrzeuge', { g, x, y }, 'oebb');
    }
  }
}

// ---------- Züge in ganz Europa (Testversion) ----------
// In Österreich gelten weiter die eigenen Quellen, der Server spart das Land deshalb aus.
const EUROPA = { west: -25, sued: 34, breite: 2.5, hoehe: 2, spalten: 28, zeilen: 19 }; // wie in lib/transitous.js
const FELDER_MAX = 12; // mehr Felder auf einmal wären zu viele Abfragen
const euInfo = new Map(); // Ziel und Betreiber, sobald eine Fahrt einmal geöffnet war
let euPause = 0;
const euNah = () => ['regio', 's'].some(will);

/** Nächster Halt samt Planzeit und Verspätung; rückt mit der Zeit weiter. */
function euHalt(f) {
  const s = (f.s.find((h) => f.ab + h[0] * 1000 > Date.now()) || f.s.at(-1));
  [, f.h, f.hz, f.v] = s;
}

async function aktualisiereEuropa() {
  if (document.hidden || gesperrt || stoerung.europa === 'europa-aus' || Date.now() < euPause || laufend.has('europa')) return;
  const faellig = (k) => Date.now() - (quellen.get(k)?.geholt || 0) > 92_000 && Date.now() - (versucht.get(k) || 0) > 25_000;
  const liste = [];
  if (['wb', 'rj', 'fern', 'nacht'].some(will)) liste.push(['eu/fern', { g: 'fern' }]);
  const nah = euNah() ? felder(EUROPA) : [];
  if (nah.length <= FELDER_MAX) {
    const mitte = karte.getCenter();
    const weit = ([x, y]) => Math.hypot(EUROPA.west + (x + 0.5) * EUROPA.breite - mitte.lng, EUROPA.sued + (y + 0.5) * EUROPA.hoehe - mitte.lat);
    for (const [x, y] of nah.sort((a, b) => weit(a) - weit(b))) liste.push([`eu/${x}/${y}`, { g: 'nah', x, y }]);
  }
  const naechstes = liste.find(([k]) => faellig(k));
  if (!naechstes) return;
  laufend.add('europa');
  // Eine Abfrage nach der anderen
  const ergebnis = await lade(naechstes[0], 'europa', naechstes[1], 'europa');
  laufend.delete('europa');
  euPause = Date.now() + (ergebnis === 'warten' ? 10_000 : stoerung.europa ? 30_000 : 0);
  if (!euPause || Date.now() >= euPause) setTimeout(aktualisiereEuropa, 200);
}

/** Derselbe Zug kann aus zwei Quellen kommen: gleiche Nummer oder, ohne Nummer, gleiche Gattung am selben Ort. */
function euDoppelte(einmal) {
  const art = (k) => (k === 'rj' || k === 'wb' || k === 'nacht' ? 'fern' : k);
  const nummer = (f) => (f.eu ? f.nr : f.n.match(/\d+/)?.[0]);
  const gattung = (n) => n.match(/^[a-zäöü]+/i)?.[0].toUpperCase() || '';
  // Fernzüge mit Nummer findet der erste Korb, alles andere der zweite
  const koerbe = new Map();
  const reihe = [...einmal.values()].filter((f) => BAHN.has(f.k)).sort((a, b) => Boolean(a.eu) - Boolean(b.eu));
  for (const f of reihe) {
    const fern = art(f.k) === 'fern', n = nummer(f);
    const eigener = fern && n ? `nr${n}` : `${art(f.k)}|${gattung(f.n)}`;
    if (f.eu) {
      const liste = koerbe.get(eigener) || [];
      const gleich = liste.findIndex((g) => {
        if (Math.abs(g.p[0] - f.p[0]) > 0.6 || Math.abs(g.p[1] - f.p[1]) > 1.2) return false;
        const weit = karte.distance(g.p, f.p);
        if (fern && n) return weit < 60_000;
        if (g.eu && g.h !== f.h) return false; // zwei Züge derselben Linie
        return (fern || f.n.replace(/\s/g, '') === g.n.replace(/\s/g, '')) && weit < (g.eu ? 1500 : 8000);
      });
      if (gleich >= 0) {
        const g = liste[gleich];
        // Echtzeit schlägt reinen Fahrplan, außer der andere ist gerade ausgewählt
        const besser = (f.v != null && g.v == null && !g.gps && g.id !== offen?.id) || f.id === offen?.id;
        if (!besser) { einmal.delete(f.id); continue; }
        if (!g.eu) { f.n = g.n; f.k = g.k; }
        einmal.delete(g.id);
        liste.splice(gleich, 1);
      }
    }
    // Heimische Züge liegen in beiden Körben, damit auch Züge ohne Nummer sie finden
    for (const k of f.eu ? [eigener] : new Set([eigener, `${art(f.k)}|${gattung(f.n)}`])) { if (!koerbe.has(k)) koerbe.set(k, []); koerbe.get(k).push(f); }
  }
}

// ---------- Ersatzquelle Wien ----------
// Springt ein, solange die ÖBB-Auskunft fehlt oder ausfällt, und tritt zurück, sobald sie wieder liefert.
let wien, wienPause = 0, wienOffen = 0;
const haltbar = (schluessel) => (schluessel.startsWith('plan/') ? Infinity : schluessel.startsWith('wien/') ? 900_000 : schluessel.startsWith('eu/') ? 290_000 : 180_000);
const ZUEGE = ['wb', 'rj', 'fern', 'nacht', 'regio', 's', 'sev', 'schiff', 'seil'];
const oebbFehlt = () => Boolean(stoerung.oebb) && Date.now() - (zuletztGut.oebb || 0) > 60_000;

function wienNoetig() {
  if (!wien || karte.getZoom() < NAH) return [];
  const g = karte.getBounds();
  const stunde = Number(new Date().toLocaleString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', hourCycle: 'h23' }).slice(0, 2));
  return wien.filter((p) => {
    if (p.k === 'nachtbus' ? !will('bus') || stunde > 5 : !will(p.k)) return false;
    if (p.k === 'bus' && stunde > 0 && stunde < 4) return false;
    return g.intersects([[p.box[0], p.box[1]], [p.box[2], p.box[3]]]);
  });
}

async function aktualisiereWien() {
  if (!oebbFehlt()) {
    // Die ÖBB liefert wieder: Ersatz erst abräumen, wenn ihre Stadtdaten da sind
    if (!stoerung.oebb && [...quellen.keys()].some((k) => k.startsWith('stadt/') || k.startsWith('bus/'))) {
      for (const k of quellen.keys()) if (k.startsWith('wien/')) quellen.delete(k);
    }
    return;
  }
  if (stoerung.wien === 'wien-aus' || Date.now() < wienPause || laufend.has('wien')) return;
  if (!wien) {
    if (karte.getZoom() < NAH) return;
    wienPause = Date.now() + 20_000;
    try { wien = (await hole('wien')).pakete; wienPause = 0; delete stoerung.wien; } catch (e) { if (e.message !== 'zugangscode') stoerung.wien = e.message; meldung(); return; }
  }
  // Ein Paket nach dem anderen: Fehlendes zuerst, dann das älteste; das Tempo gibt der Server vor
  const noetig = wienNoetig();
  const alter = (p) => quellen.get(`wien/${p.id}`)?.t || 0;
  wienOffen = noetig.filter((p) => !alter(p)).length;
  const mitte = karte.getCenter();
  const weit = (x) => karte.distance(mitte, [(x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2]) + ['u', 'bim', 'bus', 'nachtbus'].indexOf(x.k) * 50_000;
  const p = noetig.filter((x) => Date.now() - alter(x) > 180_000).sort((a, b) => alter(a) - alter(b) || weit(a) - weit(b))[0];
  if (!p) return;
  wienPause = Date.now() + 30_000;
  const ergebnis = await lade(`wien/${p.id}`, 'wien', { p: p.id }, 'wien');
  // Kam die Antwort aus dem gemeinsamen Zwischenspeicher, geht es gleich weiter.
  const frisch = Date.now() - alter(p) < 5_000;
  wienPause = Date.now() + (ergebnis === 'warten' ? 8_000 : stoerung.wien ? 30_000 : frisch ? 16_000 : 500);
  wienOffen = wienNoetig().filter((x) => !alter(x)).length;
  meldung();
}

// ---------- Fahrplan ohne Echtzeit ----------
// Füllt alles, wofür es gerade keine Live-Quelle gibt. Jede Datei gilt für zwei Stunden.
const ABSCHNITT = 7200;
const plaene = new Map();
let planPause = 0, planGerechnet = 0;

function planNoetig() {
  const jetzt = Date.now() / 1000;
  const ab = Math.floor(jetzt / ABSCHNITT) * ABSCHNITT;
  const liste = ZUEGE.some(will) ? [[ab, 'zug']] : [];
  if (karte.getZoom() >= NAH) {
    const mitte = karte.getCenter();
    const weit = ([x, y]) => Math.hypot(RASTER.west + (x + 0.5) * RASTER.breite - mitte.lng, RASTER.sued + (y + 0.5) * RASTER.hoehe - mitte.lat);
    for (const [x, y] of felder().sort((a, b) => weit(a) - weit(b))) {
      if (will('u') || will('bim')) liste.push([ab, 'stadt', x, y]);
      if (will('bus')) liste.push([ab, 'bus', x, y]);
    }
  }
  return liste;
}

async function aktualisierePlan() {
  if (!oebbFehlt()) {
    if (!stoerung.oebb && zuletztGut.oebb && plaene.size) {
      plaene.clear();
      for (const k of quellen.keys()) if (k.startsWith('plan/')) quellen.delete(k);
    }
    return;
  }
  const noetig = planNoetig();
  if (Date.now() - planGerechnet > 15_000) rechnePlan();
  if (Date.now() < planPause || laufend.has('plan')) return;
  const fehlt = noetig.filter((n) => !plaene.has(n.join('/')));
  if (!fehlt.length) return;
  laufend.add('plan');
  try {
    // Nacheinander, das Nächstgelegene zuerst
    for (const [s, g, x = 0, y = 0] of fehlt) {
      const d = await hole('fahrplan', { s, g, x, y });
      plaene.set([s, g, ...(g === 'zug' ? [] : [x, y])].join('/'), d);
      rechnePlan();
      auswerten();
    }
    delete stoerung.plan;
  } catch (e) {
    if (e.message !== 'zugangscode') stoerung.plan = e.message;
    planPause = Date.now() + (e.message.startsWith('fahrplan-') ? 600_000 : 30_000);
  } finally {
    laufend.delete('plan');
  }
}

/** Macht aus den Fahrplandateien die Fahrzeuge, die gerade unterwegs sind. */
function rechnePlan() {
  planGerechnet = Date.now();
  const jetzt = Date.now() / 1000;
  for (const [schluessel, d] of plaene) {
    if (d.ab + ABSCHNITT < jetzt) { // Abschnitt vorbei, der nächste wird geladen
      if (d.ab + ABSCHNITT + 60 < jetzt) { plaene.delete(schluessel); quellen.delete(`plan/${schluessel}`); }
      if (!plaene.has(schluessel)) continue;
    }
    const vorher = quellen.get(`plan/${schluessel}`)?.v;
    const v = new Map();
    for (const m of d.v) {
      const [k, n, b, z, w, starts] = m;
      const dauer = w.at(-1);
      for (const s of starts) {
        const start = d.ab + s;
        if (start > jetzt + 20 || start + dauer < jetzt) continue;
        const o = d.orte[w[0]];
        const id = `fp/${k}/${n}/${start}/${dauer}/${o[0]},${o[1]}`;
        const alt = vorher?.get(id);
        if (alt) { v.set(id, alt); continue; }
        // Halte und Linienzug teilen sich alle Fahrten desselben Musters
        m.halte ??= Array.from({ length: w.length / 2 }, (_, i) => d.orte[w[2 * i]]);
        m.w ??= m.halte.map((h) => [h[0], h[1]]);
        const f = { id, k, n, b: d.b[b], z, v: null, plan: 1, halte: m.halte, w: m.w, zeit: m.halte.map((_, i) => (start + w[2 * i + 1]) * 1000), p: m.w[0] };
        v.set(id, vorbereitet(f, {}));
      }
    }
    quellen.set(`plan/${schluessel}`, { t: Date.now(), v });
  }
}

const WIEN = [48.1, 16.17, 48.34, 16.6];
const inWien = (p) => p[0] > WIEN[0] && p[0] < WIEN[2] && p[1] > WIEN[1] && p[1] < WIEN[3];

// ---------- Filter ----------
/** In welchem Land ist das Fahrzeug gerade? Neu gerechnet wird erst, wenn es sich gut einen Kilometer bewegt hat. */
const landVon = new Map();
function landDes(f) {
  const [y, x] = f.p, alt = landVon.get(f.id);
  if (alt && Math.abs(alt.y - y) < 0.01 && Math.abs(alt.x - x) < 0.015) return alt.name;
  // Auf langen Brücken gilt das Land, aus dem der Zug kommt
  const name = landAn(y, x) || alt?.name || '';
  landVon.set(f.id, { y, x, name });
  return name;
}
function landAn(y, x) {
  const drin = (l) => {
    if (y < l.s || y > l.n || x < l.w || x > l.o) return false;
    let innen = false;
    for (const r of l.r) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (r[i][0] > y !== r[j][0] > y && x < ((r[j][1] - r[i][1]) * (y - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) innen = !innen;
    }
    return innen;
  };
  // Die Umrisse sind vereinfacht: an der Küste zählt das nächste Land bis etwa 6 km
  const naechstes = () => {
    let bestes = '', weit = 0.055;
    for (const l of laender) {
      if (y < l.s - 0.1 || y > l.n + 0.1 || x < l.w - 0.1 || x > l.o + 0.1) continue;
      for (const r of l.r) for (let i = 1; i < r.length; i++) {
        const dy = r[i][0] - r[i - 1][0], dx = (r[i][1] - r[i - 1][1]) * 0.65, ay = y - r[i - 1][0], ax = (x - r[i - 1][1]) * 0.65;
        const t = Math.max(0, Math.min(1, (ay * dy + ax * dx) / (dy * dy + dx * dx || 1)));
        const d = Math.hypot(ay - t * dy, ax - t * dx);
        if (d < weit) { weit = d; bestes = l.name; }
      }
    }
    return bestes;
  };
  return laender.find(drin)?.name || naechstes();
}

/** Alle Länder einer Strecke in Fahrtrichtung. Kurze Streifzüge über die Grenze ohne Halt zählen nicht. */
function laenderDerStrecke(linie, halte) {
  const km = new Map();
  let laenge = 0;
  for (let i = 1; i < linie.length; i++) laenge += karte.distance(linie[i - 1], linie[i]) / 1000;
  const schritt = Math.max(1, laenge / 600);
  for (let i = 1; i < linie.length; i++) {
    const [a, b] = [linie[i - 1], linie[i]], weit = karte.distance(a, b) / 1000, n = Math.max(1, Math.ceil(weit / schritt));
    if (weit > 30) { // Gerade ohne bekannten Verlauf: nur die Enden sind sicher
      for (const p of [a, b]) { const name = landAn(p[0], p[1]); if (name) km.set(name, (km.get(name) || 0) + weit / 2); }
      continue;
    }
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n, name = landAn(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      if (name) km.set(name, (km.get(name) || 0) + weit / n);
    }
  }
  const mitHalt = new Set(halte.filter((h) => h.p).map((h) => landAn(h.p[0], h.p[1])).filter(Boolean));
  return [...new Set([...km.keys(), ...mitHalt])].filter((n) => km.get(n) >= 8 || mitHalt.has(n));
}

/** Hebt die Länder des ausgewählten Fahrzeugs hervor, solange die Strecke lädt das aktuelle. */
function hebeHervor(linie, halte = []) {
  if (!offen || !laender.length) return;
  const marke = `${offen.id}|${linie?.length || 0}|${halte.length}`;
  if (marke === hebeHervor.marke) return;
  hebeHervor.marke = marke;
  const namen = linie?.length > 1 ? laenderDerStrecke(linie, halte) : [];
  Object.assign(hebeHervor, { id: offen.id, namen });
  if (namen.length > 1) kopfzeile();
  schleier.zeige(namen.length ? namen : [landDes(offen)].filter(Boolean));
}
const gewaehlt = new Set((merke.lies('arten') || '').split(',').filter((k) => k in ARTEN));
let sichtbar = [];
let alle = [];
const will = (k) => !gewaehlt.size || gewaehlt.has(k);

for (const [k, [name, ton]] of Object.entries(ARTEN)) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.k = k;
  b.style.setProperty('--farbe', ton);
  b.innerHTML = `<i></i>${name} <span></span>`;
  b.setAttribute('aria-pressed', gewaehlt.has(k));
  b.onclick = () => {
    if (!gewaehlt.delete(k)) gewaehlt.add(k);
    b.setAttribute('aria-pressed', gewaehlt.has(k));
    merke.setz('arten', [...gewaehlt].join(','));
    aktualisiere();
    auswerten();
  };
  $('arten').append(b);
}
$('land').onchange = () => {
  const l = laender.find((x) => x.name === $('land').value);
  // Norwegen samt Spitzbergen oder Frankreich samt Korsika: der größte Umriss bestimmt den Ausschnitt
  if (l) {
    const r = [...l.r].sort((a, b) => b.length - a.length)[0];
    karte.fitBounds(L.latLngBounds(r), { paddingTopLeft: innerWidth < 760 ? [10, 120] : [440, 20], paddingBottomRight: [20, 50] });
    if (innerWidth < 760) $('mehr').click(); // Feld zu, sonst verdeckt es das Land
  }
  auswerten();
};
$('text').oninput = $('betreiber').onchange = $('spaet').onchange = () => auswerten();
$('mehr').onclick = () => {
  $('tafel').hidden = !$('tafel').hidden;
  $('mehr').setAttribute('aria-expanded', !$('tafel').hidden);
};
$('suche').onsubmit = (e) => {
  e.preventDefault();
  $('text').blur();
  if (!$('text').value.trim() || !sichtbar.length) return;
  const einer = sichtbar.length === 1 && sichtbar[0];
  karte.fitBounds(L.latLngBounds(sichtbar.map((f) => f.p)), { paddingTopLeft: [40, 130], paddingBottomRight: [60, 60], maxZoom: 12, animate: !einer });
  if (einer) waehle(einer);
};

const FERN = new Set(['wb', 'rj', 'fern', 'nacht']);
const BAHN = new Set(['wb', 'rj', 'fern', 'nacht', 'regio', 's']);
/** Kurswagen stehen im Fahrplan als eigene Züge. Gleiches Ziel, gleicher nächster Halt, gleiche Minute: ein Zug. */
function kuppeln(liste) {
  const zuege = new Map();
  for (const f of liste) {
    f.zug = null;
    const h = f.plan && BAHN.has(f.k) && kommende(f)[0];
    if (!h) continue;
    const k = `${f.z}|${h.n}|${Math.round(h.t / 60_000)}`;
    if (!zuege.has(k)) zuege.set(k, []);
    zuege.get(k).push(f);
    f.zug = zuege.get(k);
  }
  // Fünfstellige Nummern sind Kurswagen, sie stehen hinten
  const rang = (f) => (+(f.n.match(/\d+/)?.[0] ?? 0) >= 10_000 ? 100 : 0) - REIHUNG.indexOf(f.k);
  for (const g of zuege.values()) g.sort((a, b) => rang(a) - rang(b));
}
/** Je gekuppeltem Zug nur ein Punkt, der ausgewählte geht vor. */
function einPunkt(liste) {
  const da = new Set(liste);
  return liste.filter((f) => !f.zug || f === (f.zug.find((g) => g.id === offen?.id && da.has(g)) || f.zug.find((g) => da.has(g))));
}

function auswerten() {
  const einmal = new Map();
  for (const f of [...quellen].filter(([s]) => s.startsWith('plan/')).flatMap(([, q]) => [...q.v.values()])) f.p = Object.values(ort(f, Date.now())).slice(0, 2);
  for (const [s, q] of quellen) if (s.startsWith('eu/')) for (const f of q.v.values()) { euHalt(f); const o = ort(f, Date.now()); f.p = [o.lat, o.lon]; }
  const ersatz = [...quellen.keys()].some((s) => s.startsWith('wien/'));
  for (const [s, q] of quellen) {
    if (Date.now() - q.t > haltbar(s)) continue; // veraltet: lieber nicht anzeigen
    for (const [id, f] of q.v) {
      if (f.zeit && (f.zeit[0] > Date.now() + 10_000 || f.zeit.at(-1) < Date.now() - 15_000)) continue;
      if (ersatz && !f.zeit && (f.b === 'Wiener Linien' || f.b === 'Wiener Lokalbahnen')) continue; // nicht doppelt zeigen
      einmal.set(id, f);
    }
  }
  // Die Westbahn kommt doppelt: GPS hat Vorrang, die ÖBB-Auskunft steuert die Halte bei.
  const gps = new Map();
  for (const f of einmal.values()) if (f.gps) gps.set(f.n, f);
  for (const [id, f] of einmal) {
    const echt = f.k === 'wb' && !f.gps && gps.get(f.n);
    if (echt) { if (f.plan) echt.nachPlan = f; else echt.fahrt = id; einmal.delete(id); }
  }
  // Für Linien, die von den Wiener Linien kommen, gilt nicht zusätzlich der Fahrplan.
  const live = new Set();
  for (const f of einmal.values()) if (f.zeit && !f.plan && !f.eu) live.add(`${f.k}|${f.n}`);
  if (live.size) for (const [id, f] of einmal) if (f.plan && live.has(`${f.k}|${f.n}`) && inWien(f.p)) einmal.delete(id);
  euDoppelte(einmal);
  alle = [...einmal.values()];
  kuppeln(alle);
  const worte = $('text').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const betreiber = $('betreiber').value;
  const spaet = $('spaet').checked;
  const land = laender.length ? $('land').value : '';
  const passt = alle.filter((f) => (!land || landDes(f) === land) && (!betreiber || f.b === betreiber) && (!spaet || f.v >= 5) && worte.every((w) => f.suche.includes(w)));
  // In der Übersicht nur Fernzüge, sonst wäre Österreich ein einziger Fleck
  const weitblick = karte.getZoom() >= 6 || land || gewaehlt.size > 0 || worte.length > 0;
  sichtbar = einPunkt(passt.filter((f) => will(f.k) && (weitblick || FERN.has(f.k)))).sort((a, b) => REIHUNG.indexOf(a.k) - REIHUNG.indexOf(b.k));
  for (const id of gezeigt.keys()) if (!einmal.has(id)) gezeigt.delete(id);
  for (const id of landVon.keys()) if (!einmal.has(id)) landVon.delete(id);

  const zahl = {};
  for (const f of passt) zahl[f.k] = (zahl[f.k] || 0) + 1;
  for (const b of $('arten').children) b.querySelector('span').textContent = zahl[b.dataset.k] || '';
  $('mehr').classList.toggle('an', Boolean(land || betreiber || spaet));

  const namen = [...new Set([...alle.map((f) => f.b), betreiber].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  if ($('betreiber').options.length - 1 !== namen.length || namen.some((n, i) => $('betreiber').options[i + 1].value !== n)) {
    $('betreiber').replaceChildren(new Option('Alle Betreiber', ''), ...namen.map((n) => new Option(n, n)));
    $('betreiber').value = betreiber;
  }
  if (offen) {
    const neu = einmal.get(offen.id);
    if (neu) {
      offen = neu;
      kopfzeile();
      if (neu.zeit && !neu.eu) zeigeWienerHalte(neu, $('blatt').lastElementChild);
      else if (weg) zeigeWeg();
      else if (neu.nachPlan && !neu.fahrt) zeigeWienerHalte(neu.nachPlan, $('blatt').lastElementChild);
    }
  }
  meldung();
}

function meldung() {
  const teile = [];
  const lange = karte.getZoom() < NAH && ['u', 'bim', 'bus'].some(will);
  const ohneOebb = stoerung.oebb === 'oebb-nicht-eingerichtet';
  if (sichtbar.length) teile.push(`${sichtbar.length} unterwegs${$('land').value ? ` · ${$('land').value}` : ''}`);
  else if (quellen.size && (!lange || $('land').value)) teile.push($('land').value ? `${$('land').value}: gerade keine Züge gefunden` : 'Nichts gefunden');
  if (lange && ['', 'Österreich'].includes($('land').value)) teile.push(ohneOebb && !plaene.size ? 'Für U-Bahn, Bim und Bus auf Wien zoomen' : 'Busse, Bim und U-Bahn beim Hineinzoomen');
  if (!lange && oebbFehlt() && wienOffen) teile.push(`Wien lädt, noch ${wienOffen} ${wienOffen === 1 ? 'Teil' : 'Teile'}`);
  const planDa = plaene.size > 0;
  if (oebbFehlt() && planDa) teile.push('hohle Punkte: nur Fahrplan');
  else if (ohneOebb) teile.push(laufend.has('plan') ? 'Fahrplan lädt …' : 'Züge folgen nach Zusage der ÖBB');
  else if (stoerung.oebb) teile.push('ÖBB-Auskunft gerade nicht erreichbar');
  if (stoerung.europa && stoerung.europa !== 'europa-aus') teile.push('Züge im Ausland gerade nicht erreichbar');
  else if (!stoerung.europa && euNah() && felder(EUROPA).length > FELDER_MAX) teile.push('Regionalzüge beim Hineinzoomen');
  if (stoerung.wien && stoerung.wien !== 'wien-aus') teile.push('Wiener Linien gerade nicht erreichbar');
  if (stoerung.wb && stoerung.wb !== 'westbahn-aus') teile.push('Westbahn gerade nicht erreichbar');
  if (gesperrt) teile.length = 0;
  const text = teile.filter(Boolean).join(' · ') || (quellen.size ? '' : 'Lade …');
  if ($('stand').textContent !== text) $('stand').textContent = text;
}

// ---------- Zeichnen ----------
function groesse() {
  const { x, y } = karte.getSize();
  const d = Math.min(devicePixelRatio || 1, 2);
  flaeche.width = x * d; flaeche.height = y * d;
  flaeche.style.width = `${x}px`; flaeche.style.height = `${y}px`;
  stift.setTransform(d, 0, 0, d, 0, 0);
}
karte.on('resize', groesse);
groesse();

const dunkel = matchMedia('(prefers-color-scheme: dark)');
function zeichen(c, f, x, y, kurs, r) {
  const ton = farbe(f);
  const plan = f.v == null && !f.gps;
  const rand = dunkel.matches ? '#10171d' : '#fff';
  if (f.gps) { c.beginPath(); c.arc(x, y, r + Math.min(5, r * 1.1), 0, 7); c.fillStyle = `${ton}40`; c.fill(); }
  if (kurs != null && r > 3.5) {
    c.save(); c.translate(x, y); c.rotate(kurs);
    c.beginPath(); c.moveTo(0, -r - 6); c.lineTo(r * 0.75, -r + 1); c.lineTo(-r * 0.75, -r + 1); c.closePath();
    c.fillStyle = ton; c.fill(); c.restore();
  }
  c.beginPath(); c.arc(x, y, r, 0, 7);
  c.fillStyle = plan ? rand : ton; c.fill();
  c.lineWidth = plan ? 2 : 1.5; c.strokeStyle = plan ? ton : rand; c.stroke();
}

let treffer = [];
function zeichne() {
  const { x: breite, y: hoehe } = karte.getSize();
  const zoom = karte.getZoom();
  const jetzt = Date.now();
  stift.clearRect(0, 0, breite, hoehe);
  stift.font = '600 12px Barlow, sans-serif';
  stift.textBaseline = 'middle';
  treffer = [];
  stift.font = '600 12px Barlow, sans-serif';
  const schilder = new Set();
  const blass = (f) => (stationen.length && offen?.id !== f.id ? 0.35 : 1);
  for (const f of sichtbar) {
    const o = ort(f, jetzt);
    const p = karte.latLngToContainerPoint([o.lat, o.lon]);
    // Kleine Sprünge nach neuen Daten weich ausgleichen
    let g = gezeigt.get(f.id);
    if (!g || g.zoom !== zoom) g = { lat: o.lat, lon: o.lon, zoom };
    g.lat += (o.lat - g.lat) * 0.12; g.lon += (o.lon - g.lon) * 0.12;
    gezeigt.set(f.id, g);
    const q = karte.latLngToContainerPoint([g.lat, g.lon]);
    if (Math.hypot(q.x - p.x, q.y - p.y) < 160) { p.x = q.x; p.y = q.y; } else { g.lat = o.lat; g.lon = o.lon; }
    if (p.x < -40 || p.y < -40 || p.x > breite + 40 || p.y > hoehe + 40) continue;
    const gross = ['wb', 'rj', 'fern', 'nacht'].includes(f.k);
    const r = (zoom < 4 ? 1.8 : zoom < 6 ? (gross ? 2.8 : 2) : zoom < 8 ? (gross ? 4.5 : 3) : zoom < 11 ? (gross ? 6 : 4.5) : 6.5) + (offen?.id === f.id ? 2 : 0);
    stift.globalAlpha = blass(f); // der gewählte Weg soll lesbar bleiben
    zeichen(stift, f, p.x, p.y, o.kurs, r);
    treffer.push([p.x, p.y, f, r]);
  }
  stift.globalAlpha = 1;
  const punkte = stationen.map((h) => ({ n: h.n.replace(/ (Bahnhof|Bahnhst)$/, ''), ...karte.latLngToContainerPoint(h.p) })).filter((h) => h.x > -20 && h.y > -20 && h.x < breite + 20 && h.y < hoehe + 20);
  for (const h of punkte) {
    stift.beginPath();
    stift.arc(h.x, h.y, 4.5, 0, 7);
    stift.fillStyle = dunkel.matches ? '#10171d' : '#fff';
    stift.fill();
    stift.lineWidth = 2.5;
    stift.strokeStyle = farbe(offen);
    stift.stroke();
  }
  const selbst = treffer.find((t) => t[2].id === offen?.id);
  if (selbst) zeichen(stift, selbst[2], selbst[0], selbst[1], selbst[2].kurs, selbst[3]);

  // Schilder zuletzt, wichtige zuerst, überlappende weglassen
  const ab = { wb: 7, rj: 8, fern: 8, nacht: 8, regio: 10, s: 10, sev: 10, schiff: 10, seil: 12, u: 12, bim: 13, bus: 13 };
  const platz = (x, y, w) => {
    const zellen = [];
    for (let a = Math.floor(x / 14); a <= (x + w) / 14; a++) for (let b = Math.floor(y / 14); b <= (y + 18) / 14; b++) zellen.push(a * 10_000 + b);
    if (zellen.some((z) => schilder.has(z))) return false;
    zellen.forEach((z) => schilder.add(z));
    return true;
  };
  if (selbst) platz(selbst[0] + selbst[3] + 5, selbst[1] - 9, stift.measureText(offen.n).width + 9);
  for (const h of [...punkte.slice(0, 1), ...punkte.slice(-1), ...punkte.slice(1, -1)]) { // nächster Halt und Ziel zuerst
    const w = stift.measureText(h.n).width + 9;
    const x = [h.x + 9, h.x - 9 - w].find((x) => platz(x, h.y - 9, w));
    if (x == null) continue;
    stift.fillStyle = dunkel.matches ? 'rgb(26 36 45 / .88)' : 'rgb(255 255 255 / .88)';
    stift.beginPath(); stift.roundRect(x, h.y - 9, w, 18, 4); stift.fill();
    stift.fillStyle = dunkel.matches ? '#edf2f5' : '#14202b';
    stift.fillText(h.n, x + 4.5, h.y + 0.5);
  }
  for (let i = treffer.length - 1; i >= 0; i--) {
    const [x, y, f, r] = treffer[i];
    if (offen?.id !== f.id && zoom < ab[f.k] && sichtbar.length > 40) continue;
    const w = stift.measureText(f.n).width + 9;
    const [sx, sy] = [x + r + 5, y - 9];
    const zellen = [];
    for (let a = Math.floor(sx / 14); a <= (sx + w) / 14; a++) for (let b = Math.floor(sy / 14); b <= (sy + 18) / 14; b++) zellen.push(a * 10_000 + b);
    if (offen?.id !== f.id && zellen.some((z) => schilder.has(z))) continue;
    zellen.forEach((z) => schilder.add(z));
    stift.globalAlpha = blass(f);
    stift.fillStyle = farbe(f);
    stift.beginPath(); stift.roundRect(sx, sy, w, 18, 4); stift.fill();
    stift.fillStyle = '#fff';
    stift.fillText(f.n, sx + 4.5, y + 0.5);
  }
  stift.globalAlpha = 1;
}
let zuletzt = 0;
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
let bewegt = false;
karte.on('move', () => { bewegt = true; });
karte.on('zoomstart', () => { flaeche.style.opacity = 0; });
karte.on('zoomend', () => { flaeche.style.opacity = 1; bewegt = true; });
(function bild(t) {
  if (bewegt || t - zuletzt > (ruhig.matches ? 1000 : 50)) { zeichne(); zuletzt = t; bewegt = false; }
  requestAnimationFrame(bild);
})(0);

for (const c of document.querySelectorAll('[data-probe]')) {
  const s = c.getContext('2d'); s.scale(2, 2);
  zeichen(s, { gps: { k: 'wb', gps: 1 }, echt: { k: 'rj', v: 0 }, plan: { k: 'rj', v: null } }[c.dataset.probe], 14, 16, 0, 6);
}

// ---------- Details ----------
let offen = null;
karte.on('click', (e) => {
  const { x, y } = e.containerPoint;
  const d = (t) => Math.hypot(t[0] - x, t[1] - y);
  const nah = treffer.filter((t) => d(t) < 24).sort((a, b) => d(a) - d(b))[0];
  if (nah) waehle(nah[2]); else schliesse();
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') schliesse(); });

function schliesse() { offen = null; $('blatt').hidden = true; keinWeg(); }
function keinWeg() { hebeHervor.marke = ''; if (!offen) schleier.zeige([]); weg = null; stationen = []; route.setLatLngs([]); gefahren.setLatLngs([]); }

const el = (art, klasse, text) => { const n = document.createElement(art); if (klasse) n.className = klasse; if (text != null) n.textContent = text; return n; };
function lage(v) {
  if (v == null) return el('span', '', 'Keine Echtzeitdaten');
  return v > 0 ? el('span', 'spaet', `${v} Min. verspätet`) : el('span', 'gut', v < 0 ? `${-v} Min. früher` : 'Pünktlich');
}

/** Erster Halt, dessen Abfahrt noch bevorsteht (Vergleich in Wiener Ortszeit). */
function naechsterHalt(halte) {
  if (halte[0]?.t) { const i = halte.findIndex((h) => h.t > Date.now()); return i < 0 ? halte.length : i; } // Ausland, eigene Zeitzonen
  const uhr = new Date().toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const min = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const i = halte.findIndex((h) => { let d = min(h.i || h.s) - min(uhr); if (d < -720) d += 1440; if (d > 720) d -= 1440; return d >= 0; });
  return i < 0 ? halte.length : i;
}

// ---------- Weg des ausgewählten Fahrzeugs ----------
let weg = null; // Strecke und Halte aus der ÖBB-Auskunft
function zeichneWeg(vorher, nachher, halte) {
  const o = ort(offen, Date.now()), hier = [o.lat, o.lon], color = farbe(offen);
  gefahren.setStyle({ color }).setLatLngs(vorher.length ? [...vorher.map((p) => [p[0], p[1]]), hier] : []);
  route.setStyle({ color }).setLatLngs(nachher.length ? [hier, ...nachher] : []);
  stationen = halte;
  // Bei ganzen Fahrten zählen auch die schon gefahrenen Halte
  const ganz = weg?.strecke?.length > 1 ? weg.strecke : [...vorher, ...nachher].map((p) => [p[0], p[1]]);
  hebeHervor(ganz, weg?.halte || (offen.halte || offen.nachPlan?.halte || halte).map((h) => (Array.isArray(h) ? { p: h[2] && h } : h)));
}
/** Trennt eine Strecke dort, wo das Fahrzeug ihr am nächsten ist. */
function teile(linie, halte) {
  if (linie.length < 2) { zeichneWeg([], [], halte); return; }
  const o = ort(offen, Date.now());
  let bei = 0, kleinster = Infinity;
  for (let i = 1; i < linie.length; i++) {
    const [ay, ax] = [linie[i - 1][0] - o.lat, (linie[i - 1][1] - o.lon) * 0.67];
    const [dy, dx] = [linie[i][0] - linie[i - 1][0], (linie[i][1] - linie[i - 1][1]) * 0.67];
    const s = Math.max(0, Math.min(1, -(ay * dy + ax * dx) / (dy * dy + dx * dx || 1)));
    const weit = Math.hypot(ay + s * dy, ax + s * dx);
    if (weit < kleinster) { kleinster = weit; bei = i; }
  }
  zeichneWeg(linie.slice(0, bei), linie.slice(bei), halte);
}
function zeigeWeg() {
  teile(weg.strecke, weg.halte.slice(naechsterHalt(weg.halte)).filter((h) => h.p && !h.x));
}

/** Alle Halte der Fahrt: gefahrene blass, daneben die Planzeit und in Rot die Verspätung in Minuten. */
function halteliste(halte) {
  const ol = el('ol');
  const naechster = halte.find((h) => !h.vorbei && !h.x);
  for (const h of halte) {
    const li = el('li', h.vorbei ? 'vorbei' : h === naechster ? 'naechster' : '');
    li.append(el('span', h.x ? 'aus' : '', h.n));
    const zeit = el('time', '', h.t || '');
    if (h.v) {
      const um = el('b', h.v > 0 ? 'spaet' : 'gut', ` ${h.v > 0 ? '+' : '−'}${Math.abs(h.v)}`);
      um.title = `${Math.abs(h.v)} Min. ${h.v > 0 ? 'verspätet' : 'früher'}`;
      zeit.append(um);
    }
    li.append(zeit);
    const zusatz = [h.x && 'entfällt', h.g && `Steig ${h.g}`].filter(Boolean).join(', ');
    if (zusatz) li.append(el('small', '', zusatz));
    ol.append(li);
  }
  return ol;
}

/** Liste so weit rollen, dass über dem nächsten Halt noch der letzte gefahrene zu sehen ist. */
function zumNaechsten(liste) {
  const li = liste.querySelector('.naechster');
  if (li) liste.scrollTop = li.offsetTop - liste.offsetTop - 44;
}

/** Schiebt die Karte nur so weit, dass die Strecke (oder wenigstens das Fahrzeug) neben dem Infofeld zu sehen ist. */
function insBild() {
  const blatt = $('blatt').getBoundingClientRect(), schmal = innerWidth < 760;
  const frei = { l: schmal ? 24 : blatt.right + 24, r: innerWidth - 60, o: schmal ? $('kopf').getBoundingClientRect().bottom + 16 : 24, u: (schmal ? blatt.top : innerHeight) - 30 };
  const o = ort(offen, Date.now());
  const hier = karte.latLngToContainerPoint([o.lat, o.lon]);
  const rahmen = (p) => ({ l: Math.min(...p.map((q) => q.x)), r: Math.max(...p.map((q) => q.x)), o: Math.min(...p.map((q) => q.y)), u: Math.max(...p.map((q) => q.y)) });
  const ganz = rahmen([hier, ...[...gefahren.getLatLngs(), ...route.getLatLngs()].map((p) => karte.latLngToContainerPoint(p))]);
  const nur = rahmen([hier]);
  // Je Richtung: passt die ganze Strecke hinein, zählt sie, sonst das Fahrzeug
  const schub = (a, b) => {
    const k = ganz[b] - ganz[a] <= frei[b] - frei[a] ? ganz : nur;
    return k[a] < frei[a] ? k[a] - frei[a] : k[b] > frei[b] ? k[b] - frei[b] : 0;
  };
  const x = Math.round(schub('l', 'r')), y = Math.round(schub('o', 'u'));
  if (x || y) karte.panBy([x, y]);
}

async function waehle(f) {
  offen = f;
  keinWeg();
  const b = $('blatt');
  b.style.setProperty('--farbe', farbe(f));
  const kopf = el('div', 'kopfzeile'), halte = el('div', 'halte');
  b.replaceChildren(...[kopf, bild(f), halte].filter(Boolean));
  b.hidden = false;
  b.scrollTop = 0;
  hebeHervor();
  kopfzeile();
  if ((f.zeit && !f.eu) || (f.nachPlan && !f.fahrt)) { zeigeWienerHalte(f.zeit ? f : f.nachPlan, halte); zumNaechsten(halte); insBild(); return; }
  const fahrt = f.eu || (f.gps ? f.fahrt : f.id);
  insBild();
  if (!fahrt) return;
  halte.append(el('p', 'leise', 'Halte werden geladen …'));
  try {
    const d = await hole(f.eu ? 'europa' : 'fahrt', { id: fahrt });
    if (f.eu) euInfo.set(f.eu, { z: d.z, b: d.b, ortszeit: d.ortszeit });
    if (offen?.id !== f.id) return;
    weg = d;
    if (f.eu) { Object.assign(offen, euInfo.get(f.eu)); kopfzeile(); }
    zeigeWeg();
    const weiter = naechsterHalt(d.halte);
    halte.replaceChildren(halteliste(d.halte.map((h, i) => ({ ...h, t: h.s, vorbei: i < weiter }))));
    zumNaechsten(halte);
    insBild();
  } catch {
    if (offen?.id === f.id) halte.replaceChildren(el('p', 'leise', 'Die Halte sind gerade nicht abrufbar.'));
  }
}

const uhrzeit = (t) => new Date(t).toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' });
const kommende = (f) => f.halte.map((h, i) => ({ n: h[2], t: f.zeit[i] })).filter((h) => h.n && h.t > Date.now());

function zeigeWienerHalte(f, ziel) {
  const spaeter = (offen?.v || 0) * 60_000;
  // Im Fahrplan stehen Planzeiten, bei den Wiener Linien erwartete Zeiten
  const jetzt = Date.now() - (f.plan ? spaeter : 0);
  const alle = f.halte.map((h, i) => ({ n: h[2], p: [h[0], h[1]], z: f.zeit[i], vorbei: f.zeit[i] <= jetzt })).filter((h) => h.n);
  const halte = alle.filter((h) => !h.vorbei);
  if (offen?.gps) teile(f.w, halte); // echte Position, der Fahrplan kennt nur den Weg
  else zeichneWeg([...(f.davor || []), ...f.w.filter((_, i) => f.zeit[i] <= jetzt)], f.w.filter((_, i) => f.zeit[i] > jetzt), halte);
  ziel.replaceChildren(halteliste([
    ...(f.davor || []).map((h) => ({ n: h[2], vorbei: true })), // ohne Zeit, die Wiener Linien liefern nur die nächsten Abfahrten
    ...alle.map((h) => ({ n: h.n, vorbei: h.vorbei, t: uhrzeit(h.z - (f.plan ? 0 : spaeter)), v: h.vorbei ? null : offen?.v })),
  ]));
}

function kopfzeile() {
  const f = offen, kopf = $('blatt').firstElementChild;
  if (!f || !kopf) return;
  const oben = el('div', 'oben');
  const zu = el('button', 'zu', '×');
  zu.setAttribute('aria-label', 'Schließen');
  zu.onclick = schliesse;
  oben.append(el('span', 'schild', f.n), el('h2', '', f.z || ARTEN[f.k][0]), zu);
  const p = el('p');
  p.append(lage(f.v));
  if (f.kmh != null) p.append(`, ${f.kmh} km/h`);
  const naechster = f.zeit && !f.eu && kommende(f)[0];
  if (naechster) p.append(`, nächster Halt ${naechster.n} (${f.plan ? 'planmäßig' : 'ca.'} ${uhrzeit(naechster.t)})`);
  if (f.h) p.append(`, nächster Halt ${f.h}${f.hz ? ` (geplant ${f.hz})` : ''}`);
  const art = f.plan ? 'Position nur aus dem Fahrplan berechnet' : f.zeit && !f.eu ? 'Position aus Abfahrtszeiten geschätzt' : f.gps ? 'GPS-Position' : f.v == null ? 'Position nur aus dem Fahrplan berechnet' : 'Position aus Fahrplan und Echtzeitdaten berechnet';
  const mit = [...new Set((f.zug || []).map((g) => g.n))].filter((n) => n !== f.n);
  const klein = el('p', 'leise', [f.b, f.von && `ab ${f.von}`, hebeHervor.id === f.id && hebeHervor.namen.length > 1 && `fährt durch ${hebeHervor.namen.join(', ')}`, mit.length && `gekuppelt mit ${mit.join(', ')}`, art, f.ortszeit && 'Zeiten in Ortszeit'].filter(Boolean).join(' · '));
  // Fokus auf dem Schließen-Knopf behalten, wenn sich der Kopf erneuert
  const fokus = document.activeElement?.classList.contains('zu');
  kopf.replaceChildren(oben, p, klein);
  if (fokus) zu.focus();
}

// ---------- Standort, Zugang, Takt ----------
let ich;
$('standort').onclick = () => karte.locate({ setView: true, maxZoom: 14 });
karte.on('locationfound', (e) => { ich?.remove(); ich = L.circleMarker(e.latlng, { radius: 7, color: '#fff', weight: 3, fillColor: '#1268b3', fillOpacity: 1, interactive: false }).addTo(karte); });
karte.on('locationerror', () => { $('stand').textContent = 'Standort nicht verfügbar. Bitte im Browser erlauben.'; });

function frageCode() {
  if (gesperrt) return;
  gesperrt = true;
  $('falsch').hidden = !code;
  $('code').value = code;
  $('code').setAttribute('aria-invalid', Boolean(code));
  $('tor').showModal();
  $('code').select();
}
$('tor').addEventListener('cancel', (e) => e.preventDefault());
$('tor').addEventListener('close', () => {
  code = $('code').value.trim();
  merke.setz('code', code);
  gesperrt = false;
  versucht.clear();
  wienPause = 0;
  planPause = 0;
  euPause = 0;
  aktualisiere();
});

karte.on('moveend', () => { aktualisiere(); meldung(); });
karte.on('zoomend', auswerten);
document.addEventListener('visibilitychange', aktualisiere);
setInterval(aktualisiere, 2_000);
setInterval(auswerten, 5_000);
aktualisiere();
meldung();
