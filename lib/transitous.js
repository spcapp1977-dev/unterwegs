// Züge in ganz Europa außerhalb Österreichs aus Transitous (gemeinschaftlich betrieben, offene Fahrplan- und Echtzeitdaten).
// Positionen sind aus Fahrplan und Verspätung berechnet, kein GPS.
// Regeln: https://transitous.org/api/ – quelloffen, nicht kommerziell, sparsam abfragen, Kontakt mitschicken.
import { inOesterreich, linie } from './geo.js';
import { gemerkt, Hinweis } from './gemeinsam.js';

const ADRESSE = () => process.env.TRANSITOUS_URL || 'https://api.transitous.org';
const FENSTER = 300; // so viele Sekunden Fahrt werden im Voraus geholt
export const HALTBAR = 90; // so lange teilen sich alle Besucher dieselbe Antwort
const JE_MINUTE = 15; // Transitous erlaubt 20 Kartenabfragen je Minute und Adresse
const GLEICHZEITIG = 2;
export const EUROPA = { west: -25, sued: 34, breite: 2.5, hoehe: 2, spalten: 28, zeilen: 19 }; // wie in public/app.js

const kontakt = () => `unterwegs-karte/0.1 (${[process.env.KONTAKT, 'https://github.com/spcapp1977-dev/unterwegs'].filter(Boolean).join('; ')})`;

// ---------- Sparsam abfragen ----------
let zuletzt = [];
let aktiv = 0;
const schlange = [];
async function hole(pfad, werte) {
  if (aktiv >= GLEICHZEITIG) await new Promise((ok) => schlange.push(ok)); else aktiv++;
  try {
    const r = await fetch(`${ADRESSE()}/api/v6/${pfad}?${new URLSearchParams(werte)}`, { headers: { 'user-agent': kontakt() }, signal: AbortSignal.timeout(14_000) });
    if (r.status === 429) throw new Hinweis(429, 'warten');
    if (!r.ok) throw new Error(`Transitous antwortet mit ${r.status}`);
    return await r.json();
  } finally {
    const naechster = schlange.shift();
    if (naechster) naechster(); else aktiv--;
  }
}

// ---------- Fahrzeuge ----------
export function zuege(gruppe, x, y) {
  if (process.env.TRANSITOUS_AUS === '1') throw new Hinweis(503, 'europa-aus');
  const { west, sued, breite, hoehe, spalten, zeilen } = EUROPA;
  let rahmen = [west, sued, west + breite * spalten, sued + hoehe * zeilen];
  if (gruppe === 'nah') {
    if (!(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < spalten && y < zeilen)) throw new Hinweis(400, 'unbekanntes-feld');
    rahmen = [west + x * breite, sued + y * hoehe, west + (x + 1) * breite, sued + (y + 1) * hoehe];
  } else if (gruppe === 'fern') { x = 0; y = 0; } else throw new Hinweis(400, 'unbekannte-gruppe');
  return gemerkt(`tr/${gruppe}/${x}/${y}`, HALTBAR * 1000, async () => {
    zuletzt = zuletzt.filter((t) => Date.now() - t < 60_000);
    if (zuletzt.length >= JE_MINUTE) throw new Hinweis(429, 'warten');
    zuletzt.push(Date.now());
    const t = Math.floor(Date.now() / 1000);
    const iso = (s) => new Date(s * 1000).toISOString().replace('.000', '');
    const fern = gruppe === 'fern';
    const roh = await hole('map/trips', {
      // Die Zoomstufe bestimmt die Zugarten: 4 nur Fernzüge, 8 auch Regionalzüge und S-Bahn
      zoom: fern ? 4 : 8, precision: fern ? 3 : 4,
      min: `${rahmen[1]},${rahmen[2]}`, max: `${rahmen[3]},${rahmen[0]}`,
      startTime: iso(t - 60), endTime: iso(t + FENSTER),
    });
    return { t: t * 1000, v: uebersetze(roh, t, fern ? 90 : 45, fern ? 3 : 4) };
  });
}

export function art(modus, name) {
  if (/^(WB|WEST)/i.test(name)) return 'wb';
  if (/^RJX?\b/i.test(name)) return 'rj';
  if (modus === 'NIGHT_RAIL' || /^(NJ|EN)\b/.test(name)) return 'nacht';
  if (modus === 'HIGHSPEED_RAIL' || modus === 'LONG_DISTANCE') return 'fern';
  if (modus === 'SUBURBAN' || modus === 'METRO') return /^(RB|RE|IRE)/.test(name) ? 'regio' : 's';
  if (modus === 'REGIONAL_RAIL' || modus === 'REGIONAL_FAST_RAIL') return 'regio';
  return null; // Busse, Flugzeuge, Schiffe
}

/** Vereinheitlicht die Zugnamen der Länder. `nr` ist die Zugnummer, bei Linien wie IC1 oder S3 bleibt sie leer. */
export function benenne(roh) {
  let name = (roh || '').replace(/\s+/g, ' ').trim().replace(/^FlixTrain /, '').replace(/^InterCity /, 'IC ').replace(/^NTV\b/, 'Italo').replace(/^xpress /, 'Zug ').replace(/^HT\d{4,}$/, 'Hull Trains').replace(/^LD\d{4,}$/, 'Lumo').replace(/^rail$/, 'Zug');
  const klammer = name.match(/^(.+?) ?\((?:([A-Za-z]+) ?)?(\d+)\)$/); // „RB33 (59246)“ oder „Ex5 (rj 251)“
  if (klammer) return { n: klammer[2] ? `${klammer[2].toUpperCase()} ${klammer[3]}` : klammer[1].slice(0, 24), nr: klammer[3] };
  if (/^\d+$/.test(name)) name = `Zug ${name}`;
  if (/^(R|RB|RE|IRE|REX|CJX|S|U|SKW|FLX|L) ?\d/i.test(name)) return { n: name.slice(0, 24) };
  const nummer = name.match(/^(\p{L}+)(?: \p{L}+)* (\d+)\b/u);
  return nummer ? { n: `${nummer[1]} ${nummer[2].replace(/^0+(?=\d)/, '')}`.replace(/^rjx? /, (x) => x.toUpperCase()), nr: nummer[2] } : { n: name.slice(0, 24) || 'Zug' };
}

/** Grenzüberschreitende Züge stehen in den Daten mehrerer Länder. Echtzeit geht vor, der genauere Name bleibt. */
function ohneDoppelte(fahrten, t) {
  const echt = (f) => f.teile.some((a) => a.realTime);
  const jetzt = (f) => f.teile.find((a) => Date.parse(a.arrival) / 1000 > t) || f.teile.at(-1);
  // Österreichs Daten kennen Railjets, die deutschen nennen sie IC
  const guete = (id, f) => (/_at-/.test(id) ? 2 : 0) + (f.n.startsWith('Zug') ? 0 : 1);
  const kasten = (s) => [Math.min(s.from.lat, s.to.lat), Math.max(s.from.lat, s.to.lat), Math.min(s.from.lon, s.to.lon), Math.max(s.from.lon, s.to.lon)];
  const nach = new Map();
  for (const [id, f] of [...fahrten].sort(([, a], [, b]) => echt(b) - echt(a))) {
    const a = jetzt(f), fam = f.k === 'regio' || f.k === 's' ? 'nah' : 'fern';
    // Zugnummer, oder Linie samt planmäßiger Ankunft
    const schluessel = [f.nr && `${fam}|${f.nr}`, `${fam}|${f.n.replace(/\s/g, '')}|${a.scheduledArrival}`].filter(Boolean);
    const gleich = schluessel.flatMap((s) => nach.get(s) || []).find((e) => {
      const b = jetzt(e.f);
      if (meter([a.to.lat, a.to.lon], [b.to.lat, b.to.lon]) < 1500) return true;
      // Die Länder teilen die Strecke verschieden auf, bei gleicher Nummer genügt Überschneidung
      const [p, q] = [kasten(a), kasten(b)];
      return f.nr && f.nr === e.f.nr && p[0] <= q[1] + 0.1 && q[0] <= p[1] + 0.1 && p[2] <= q[3] + 0.1 && q[2] <= p[3] + 0.1;
    });
    if (gleich) {
      if (guete(id, f) > gleich.guete) { gleich.f.n = f.n; gleich.f.k = f.k; gleich.guete = guete(id, f); }
      fahrten.delete(id);
      continue;
    }
    const eintrag = { f, guete: guete(id, f) };
    for (const s of schluessel) { if (!nach.has(s)) nach.set(s, []); nach.get(s).push(eintrag); }
  }
}

/** Aus Abschnitten von Halt zu Halt wird je Zug ein Linienzug mit Zeitpunkten. Österreich bleibt ausgespart. */
export function uebersetze(roh, t, toleranz = 45, genau = 4) {
  const fahrten = new Map();
  for (const a of roh) {
    const { tripId, displayName } = a.trips?.[0] || {};
    if (!tripId || /_(tn|dz|ma|il|eg|lb|sy|iq|ir)-/.test(tripId)) continue; // Nordafrika und Naher Osten liegen am Rand des Rechtecks
    const { n, nr } = benenne(displayName);
    const k = art(a.mode, n);
    if (!k) continue;
    if (!fahrten.has(tripId)) fahrten.set(tripId, { k, n, nr, teile: [] });
    fahrten.get(tripId).teile.push(a);
  }
  const sek = (z) => Date.parse(z) / 1000 - t;
  const liste = [];
  for (const f of fahrten.values()) f.teile.sort((a, b) => sek(a.departure) - sek(b.departure));
  ohneDoppelte(fahrten, t);
  for (const [id, { k, n, nr: zugnummer, teile }] of fahrten) {
    const punkte = []; // [Breite, Länge, Sekunden ab t]
    const halte = []; // [Ankunft, Name, Planzeit, Verspätung]
    for (const a of teile) {
      const ab = sek(a.departure), an = Math.max(ab, sek(a.arrival));
      if (punkte.length && ab < punkte.at(-1)[2]) continue;
      let w = linie(a.polyline || '', genau);
      if (w.length < 2) w = [[a.from.lat, a.from.lon], [a.to.lat, a.to.lon]];
      w = vereinfache(w, toleranz);
      const l = [0];
      for (let i = 1; i < w.length; i++) l.push(l[i - 1] + meter(w[i - 1], w[i]));
      w.forEach((p, i) => punkte.push([rund(p[0]), rund(p[1]), Math.round(ab + ((an - ab) * l[i]) / (l.at(-1) || 1))]));
      halte.push([an, a.to.name, uhr(a.scheduledArrival, a.to.tz), a.realTime ? Math.round((Date.parse(a.arrival) - Date.parse(a.scheduledArrival)) / 60_000) : null]);
    }
    let stueck = [], nr = 0;
    const fertig = () => {
      if (stueck.length > 1 && stueck.at(-1)[2] > -20 && stueck[0][2] < FENSTER) liste.push({ id: `eu/${id}${nr ? `/${nr}` : ''}`, eu: id, k, n, nr: zugnummer, b: '', z: '', w: stueck.map((p) => [rund(p[0]), rund(p[1])]), zt: stueck.map((p) => Math.round(p[2])), s: halte });
      stueck = []; nr++;
    };
    for (const p of verdichte(zeitraum(punkte, -40, FENSTER + 30))) if (inDerNaehe(p) && inOesterreich(p[0], p[1])) fertig(); else stueck.push(p);
    fertig();
  }
  return liste;
}

const inDerNaehe = ([lat, lon]) => lat > 46.3 && lat < 49.1 && lon > 9.4 && lon < 17.3;
const rund = (v) => Math.round(v * 1e4) / 1e4;
const meter = (a, b) => Math.hypot((a[0] - b[0]) * 111_320, (a[1] - b[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180));
const uhr = (z, tz) => (z ? new Date(z).toLocaleTimeString('de-AT', { timeZone: tz || 'Europe/Vienna', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : undefined);

/** Nur das Stück, das bis zur nächsten Abfrage gebraucht wird; die ganze Strecke gibt es beim Antippen. */
function zeitraum(p, von, bis) {
  const aus = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i - 1], b = p[i];
    const bei = (t) => [0, 1].map((n) => a[n] + ((b[n] - a[n]) * (t - a[2])) / (b[2] - a[2])).concat(t);
    if (a && a[2] < von && b[2] > von) aus.push(bei(von));
    if (b[2] >= von && b[2] <= bis) aus.push(b);
    if (a && a[2] < bis && b[2] > bis) aus.push(bei(bis));
  }
  return aus;
}

/** Nahe Österreich Zwischenpunkte setzen, damit der Übergang an der Grenze passt. */
function verdichte(w) {
  const neu = w.slice(0, 1);
  for (let i = 1; i < w.length; i++) {
    const [a, b] = [w[i - 1], w[i]];
    const nah = Math.max(a[0], b[0]) > 46.3 && Math.min(a[0], b[0]) < 49.1 && Math.max(a[1], b[1]) > 9.4 && Math.min(a[1], b[1]) < 17.3;
    const n = nah ? Math.min(100, Math.floor(meter(a, b) / 2000)) : 0;
    for (let j = 1; j <= n; j++) neu.push([0, 1, 2].map((i) => a[i] + ((b[i] - a[i]) * j) / (n + 1)));
    neu.push(b);
  }
  return neu;
}

/** Lässt Punkte weg, die weniger als `toleranz` Meter von der Linie abweichen (Douglas-Peucker). */
export function vereinfache(p, toleranz) {
  const behalten = new Set([0, p.length - 1]), stapel = [[0, p.length - 1]];
  const kx = 111_320 * Math.cos((p[0][0] * Math.PI) / 180);
  while (stapel.length) {
    const [a, b] = stapel.pop();
    const ax = p[a][1] * kx, ay = p[a][0] * 111_320, dx = p[b][1] * kx - ax, dy = p[b][0] * 111_320 - ay;
    let weit = toleranz, wo = 0;
    for (let i = a + 1; i < b; i++) {
      const x = p[i][1] * kx - ax, y = p[i][0] * 111_320 - ay;
      const s = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - s * dx, y - s * dy);
      if (d > weit) { weit = d; wo = i; }
    }
    if (wo) { behalten.add(wo); stapel.push([a, wo], [wo, b]); }
  }
  return p.filter((_, i) => behalten.has(i));
}

// ---------- Einzelne Fahrt ----------
export function zugfahrt(id) {
  if (process.env.TRANSITOUS_AUS === '1') throw new Hinweis(503, 'europa-aus');
  if (typeof id !== 'string' || !id || id.length > 300) throw new Hinweis(400, 'unbekannte-fahrt');
  return gemerkt(`tf/${id}`, 30_000, async () => uebersetzeFahrt(await hole('trip', { tripId: id })));
}

export function uebersetzeFahrt(d) {
  const l = d.legs?.[0];
  if (!l) throw new Hinweis(404, 'unbekannte-fahrt');
  const roh = linie(l.legGeometry?.points || '', l.legGeometry?.precision);
  const strecke = roh.length > 2 ? vereinfache(roh, 25) : roh;
  const stopps = [l.from, ...(l.intermediateStops || []), l.to];
  const halte = stopps.map((h) => {
    const soll = h.scheduledDeparture || h.scheduledArrival;
    const ist = h.scheduledDeparture ? h.departure : h.arrival;
    return { n: h.name, p: [h.lat, h.lon], s: uhr(soll, h.tz), i: l.realTime ? uhr(ist, h.tz) : undefined, t: Date.parse(ist || soll),
      v: l.realTime && ist ? Math.round((Date.parse(ist) - Date.parse(soll)) / 60_000) : null, g: h.track, x: h.cancelled || undefined };
  });
  return { halte, strecke, z: l.headsign || l.to.name, b: l.agencyName || '', ortszeit: halte.some((h, i) => h.s !== uhr(stopps[i].scheduledDeparture || stopps[i].scheduledArrival)) || undefined };
}
