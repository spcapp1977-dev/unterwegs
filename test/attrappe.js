// Nachgebaute Quellen im echten Antwortformat, zum Entwickeln ohne Zugang:
//   npm run probe
import { createServer } from 'node:http';

const ORTE = [['Wien Hbf', 48.185, 16.376], ['St. Pölten Hbf', 48.208, 15.624], ['Linz Hbf', 48.29, 14.291], ['Salzburg Hbf', 47.813, 13.045], ['Innsbruck Hbf', 47.263, 11.401], ['Bregenz', 47.503, 9.74], ['Graz Hbf', 47.072, 15.416], ['Klagenfurt Hbf', 46.616, 14.313], ['Villach Hbf', 46.618, 13.848], ['Leoben Hbf', 47.386, 15.089], ['Eisenstadt', 47.845, 16.52], ['München Hbf', 48.14, 11.558]];
const ARTEN = [['RJX', 1, 'RJX 86', 1], ['ICE', 1, 'ICE 2', 1], ['IC', 4, 'IC 54', 1], ['NJ', 4096, 'NJ 46', 1], ['REX', 16, 'REX 3', 1], ['s', 32, 'S', 1], ['Bsv', 2, 'Bus 51', 1], ['U', 256, 'U', 3], ['str', 512, '', 3], ['Bus', 64, '', 3], ['Bus', 64, '', 2]];
const WB = [['WB', 4096, 'WB 90', 4]];
const BETREIBER = [null, 'ÖBB-Personenverkehr AG', 'Österreichische Postbus Aktiengesellschaft', 'Wiener Linien GmbH & Co KG', 'WESTbahn Management GmbH'];

let zufall = 7;
const z = () => (zufall = (zufall * 48271) % 2147483647) / 2147483647;
export function kodiere(punkte) {
  let aus = '', a = 0, o = 0;
  const eins = (d) => { let v = d < 0 ? ~(d << 1) : d << 1; while (v >= 32) { aus += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } aus += String.fromCharCode(v + 63); };
  for (const [lat, lon] of punkte) { const x = Math.round(lat * 1e5), y = Math.round(lon * 1e5); eins(x - a); eins(y - o); a = x; o = y; }
  return aus;
}
const hms = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}${String(Math.floor(min) % 60).padStart(2, '0')}00`;

export function lagebild(req) {
  zufall = 7;
  const bits = Number(req.jnyFltrL[0].value), { llCrd: a, urCrd: b } = req.rect;
  const locL = ORTE.map(([name, lat, lon]) => ({ name, crd: { x: lon * 1e6, y: lat * 1e6 } }));
  const prodL = [], polyL = [], jnyL = [];
  for (let i = 0; i < 900; i++) {
    const [kat, cls, name, op] = i >= 890 ? WB[0] : ARTEN[i < 260 ? i % 7 : 7 + (i % 4)];
    let v = Math.floor(z() * ORTE.length), n = (v + 1 + Math.floor(z() * 3)) % ORTE.length;
    let [, la, lo] = ORTE[v], [, lb, lp] = ORTE[n];
    if (cls >= 64 && cls <= 512) { la = 48.12 + z() * 0.18; lo = 16.22 + z() * 0.3; lb = la + (z() - 0.5) * 0.06; lp = lo + (z() - 0.5) * 0.08; }
    const t = z(), lauf = cls < 64 || cls > 512 ? 0.03 : 0.12, nr = i >= 890 ? i - 890 : 1 + Math.floor(z() * (cls === 256 ? 4 : 60)), spaet = z() > 0.7 ? Math.floor(z() * 25) : 0, rt = z() > 0.2;
    const p = [la + (lb - la) * t, lo + (lp - lo) * t], q = [p[0] + (lb - la) * lauf, p[1] + (lp - lo) * lauf];
    if (!(cls & bits) || p[1] * 1e6 < a.x || p[1] * 1e6 > b.x || p[0] * 1e6 < a.y || p[0] * 1e6 > b.y) continue;
    prodL.push({ cls, name: `${name}${nr}`, oprX: op, prodCtx: { catOutS: kat, line: cls & (32 | 64 | 256 | 512) ? `${name}${nr}` : undefined } });
    polyL.push({ crdEncYX: kodiere([p, q]) });
    jnyL.push({ jid: `2|#VN#1#${i}#`, prodX: prodL.length - 1, dirTxt: ORTE[n][0], pos: { x: Math.round(p[1] * 1e6), y: Math.round(p[0] * 1e6) },
      stopL: [{ locX: v, dTimeS: hms(780) }, { locX: n, aTimeS: hms(1435), aTimeR: rt ? hms(1435 + spaet) : undefined }],
      ani: { mSec: [0, 90000], fLocX: [v, v], tLocX: [n, n], polyG: { polyXL: [polyL.length - 1] } } });
  }
  return { common: { locL, prodL, polyL, opL: BETREIBER.map((name) => ({ name })) }, jnyL };
}

const minuteJetzt = () => { const [h, m] = new Date().toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hourCycle: 'h23' }).split(':'); return +h * 60 + +m; };
export function einzelfahrt(beginn = 720) {
  return { common: { locL: ORTE.map(([name, lat, lon]) => ({ name, crd: { x: lon * 1e6, y: lat * 1e6 } })), polyL: [{ crdEncYX: kodiere(ORTE.slice(0, 6).map((o) => [o[1], o[2]])) }] },
    journey: { polyG: { polyXL: [0] }, stopL: ORTE.slice(0, 6).map((_, i) => ({ locX: i, ...(i ? { aTimeS: hms(beginn + i * 40), aTimeR: hms(beginn + 4 + i * 40) } : {}), ...(i < 5 ? { dTimeS: hms(beginn + 2 + i * 40), dTimeR: hms(beginn + 6 + i * 40), dPltfS: { txt: String(i + 1) } } : {}), aCncl: i === 4 || undefined })) } };
}

// Kleines Wiener Netz mit bekannten Positionen: [LineID, Name, Art, Halte, Takt in Minuten, m/s]
const WL = [[304, 'U4', 'ptMetro', 20, 4, 9], [101, '1', 'ptTram', 28, 7, 4.2], [162, '62', 'ptTram', 26, 8, 4.5], [413, '13A', 'ptBusCity', 18, 6, 4], [431, '31A', 'ptBusCity', 24, 10, 5.5]];
const START = Date.UTC(2026, 0, 1);
export function wienerNetz() {
  const halte = [], verlauf = [], strecken = [];
  WL.forEach(([id, name, art, n, takt, tempo], l) => {
    const w = l * 1.1 + 0.3, abst = art === 'ptMetro' ? 0.0075 : 0.0035;
    const orte = Array.from({ length: n }, (_, i) => ({ lat: 48.2085 + Math.sin(w) * (i - n / 2) * abst * 0.7 + Math.sin(i / 3) * 0.002, lon: 16.3725 + Math.cos(w) * (i - n / 2) * abst }));
    for (const r of [1, 2]) {
      const folge = r === 1 ? orte : [...orte].reverse();
      let zeit = 0;
      const h = folge.map((o, i) => {
        if (i) zeit += Math.round(Math.hypot((o.lat - folge[i - 1].lat) * 111320, (o.lon - folge[i - 1].lon) * 74250) * 1.15 / tempo / 60 + 0.2) * 60 || 60;
        const x = { id: 1000 + l * 100 + (r - 1) * 50 + i, ...o, soll: zeit * 1000 };
        halte.push([x.id, 60200000 + l * 100 + i, `${name} Halt ${i}`, 'Wien', 49000001, x.lon.toFixed(7), x.lat.toFixed(7)]);
        return x;
      });
      h.forEach((x, i) => verlauf.push([id, r, i, x.id, r]));
      h.slice(3, 9).forEach((x, i) => verlauf.push([id, r + 10, i, x.id, r])); // Kurzführung, darf nicht gewählt werden
      strecken.push({ id, name, r, h, takt: takt * 60_000 });
    }
  });
  const csv = (k, z) => [k, ...z.map((x) => x.join(';'))].join('\r\n');
  return { strecken, linien: csv('LineID;LineText;SortingHelp;Realtime;MeansOfTransport', WL.map((l) => [l[0], l[1], l[0], 1, l[2]])),
    haltepunkte: csv('StopID;DIVA;StopText;Municipality;MunicipalityID;Longitude;Latitude', halte), fahrwegverlaeufe: csv('LineID;PatternID;StopSeqCount;StopID;Direction', verlauf) };
}
const spaet = (s, n) => ((n * 7 + s.id + s.r) % 5) * 45_000; // jede Fahrt hat ihre eigene Verspätung
export function wahrePositionen(netz, jetzt) {
  const liste = [];
  for (const s of netz.strecken) {
    for (let n = Math.floor((jetzt - START - 7200e3) / s.takt); n <= (jetzt - START) / s.takt; n++) {
      const t = jetzt - (START + n * s.takt + spaet(s, n)), i = s.h.findIndex((x) => x.soll > t);
      if (t < 0 || i < 1) continue;
      const [a, b] = [s.h[i - 1], s.h[i]], f = (t - a.soll) / (b.soll - a.soll);
      liste.push({ n: s.name, r: s.r, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, v: Math.round(spaet(s, n) / 60_000) });
    }
  }
  return liste;
}
export function wienerMonitor(netz, punkte, jetzt) {
  const iso = (t) => `${new Date(t + 3600e3).toISOString().slice(0, 23)}+0100`;
  const monitors = [];
  for (const s of netz.strecken) {
    s.h.slice(0, -1).forEach((x) => {
      if (!punkte.has(String(x.id))) return;
      const departure = [];
      for (let n = Math.floor((jetzt - START - 7200e3) / s.takt); ; n++) {
        const p = START + n * s.takt + x.soll, echt = p + spaet(s, n);
        if (p > jetzt + 70 * 60_000) break;
        if (echt > jetzt) departure.push({ departureTime: { timePlanned: iso(p), timeReal: iso(echt) }, vehicle: { name: s.name, towards: `Ziel ${s.name}${s.r}`, richtungsId: String(s.r), linienId: s.id } });
      }
      monitors.push({ locationStop: { properties: { attributes: { rbl: x.id } } }, lines: [{ name: s.name, departures: { departure } }] });
    });
  }
  return { message: { messageCode: 1, value: 'OK' }, data: { monitors } };
}

// ---------- Nachbarländer (Transitous) ----------
const AUSLAND = [
  ['ICE', 'HIGHSPEED_RAIL', 60, [['Stuttgart Hbf', 48.784, 9.182], ['Augsburg Hbf', 48.365, 10.886], ['München Hbf', 48.14, 11.558]], [0, 70, 105]],
  ['RJX', 'HIGHSPEED_RAIL', 60, [['München Hbf', 48.14, 11.558], ['Salzburg Hbf', 47.813, 13.045], ['Wien Hbf', 48.185, 16.376], ['Budapest-Keleti', 47.5, 19.084]], [0, 90, 235, 395]],
  ['EC', 'LONG_DISTANCE', 120, [['Praha hl.n.', 50.083, 14.436], ['Brno hl.n.', 49.19, 16.613], ['Wien Hbf', 48.185, 16.376]], [0, 150, 240]],
  ['RE5', 'REGIONAL_RAIL', 30, [['München Hbf', 48.14, 11.558], ['Rosenheim', 47.85, 12.119], ['Salzburg Hbf', 47.813, 13.045]], [0, 40, 115]],
  ['S1', 'SUBURBAN', 10, [['München Hbf', 48.14, 11.558], ['Freising', 48.395, 11.744]], [0, 40]],
  ['FLX 5', 'COACH', 30, [['München Hbf', 48.14, 11.558], ['Augsburg Hbf', 48.365, 10.886]], [0, 60]],
];
const isoZeit = (ms) => new Date(ms).toISOString();
const platz = ([name, lat, lon]) => ({ name, lat, lon });
export function auslandsZuege(q) {
  const [von, bis] = ['startTime', 'endTime'].map((k) => Date.parse(q.get(k))), liste = [];
  const genau = 10 ** (5 - Number(q.get('precision')));
  for (const [nr, [name, mode, takt, halte, min]] of AUSLAND.entries()) {
    if (Number(q.get('zoom')) < 7 && /REGIONAL|SUBURBAN/.test(mode)) continue;
    for (let s = Math.floor((von - 8 * 36e5) / (takt * 6e4)) * takt * 6e4, i = 0; s < bis; s += takt * 6e4, i++) {
      const v = nr === 2 ? null : (i % 4) * 2;
      for (let h = 1; h < halte.length; h++) {
        const ab = s + (min[h - 1] + (h > 1 ? 2 : 0)) * 6e4, an = s + min[h] * 6e4, d = (v || 0) * 6e4;
        if (ab + d > bis || an + d < von) continue;
        const zug = /\d/.test(name) ? name : `${name} ${(s / (takt * 6e4)) % 900}`;
        liste.push({ trips: [{ tripId: `${nr}_${s}`, displayName: zug }], mode, from: platz(halte[h - 1]), to: platz(halte[h]), departure: isoZeit(ab + d), arrival: isoZeit(an + d), scheduledDeparture: isoZeit(ab), scheduledArrival: isoZeit(an), realTime: v != null, polyline: kodiere([halte[h - 1], halte[h]].map((p) => [p[1] / genau, p[2] / genau])) });
      }
    }
  }
  return liste;
}
export function auslandsFahrt(id) {
  const [nr, s] = id.split('_').map(Number), [, , , halte, min] = AUSLAND[nr];
  const stopp = halte.map((h, i) => ({ ...platz(h), arrival: isoZeit(s + min[i] * 6e4 + 12e4), scheduledArrival: isoZeit(s + min[i] * 6e4), departure: isoZeit(s + min[i] * 6e4 + 12e4), scheduledDeparture: isoZeit(s + min[i] * 6e4) }));
  return { legs: [{ from: stopp[0], intermediateStops: stopp.slice(1, -1), to: stopp.at(-1), headsign: halte.at(-1)[0], agencyName: 'Probebahn', realTime: true, legGeometry: { points: kodiere(halte.map((p) => [p[1], p[2]])), precision: 5 } }] };
}

export const schalter = { oebb: true };
const wien = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(' ', 'T');
export function starte(port) {
  const netz = wienerNetz();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/schalter') { schalter.oebb = url.searchParams.get('oebb') === '1'; return res.end('ok'); }
    if (req.url === '/hafas' && !schalter.oebb) { res.writeHead(500); return res.end(); }
    if (url.pathname === '/api/v6/map/trips') return res.end(JSON.stringify(auslandsZuege(url.searchParams)));
    if (url.pathname === '/api/v6/trip') return res.end(JSON.stringify(auslandsFahrt(url.searchParams.get('tripId'))));
    const tabelle = url.pathname.match(/ogd-(\w+)\.csv$/)?.[1];
    if (tabelle) return res.end(netz[tabelle]);
    if (url.pathname === '/wl/monitor') return res.end(JSON.stringify(wienerMonitor(netz, new Set(url.searchParams.getAll('stopId')), Date.now())));
    if (req.url === '/hafas') {
      let t = ''; for await (const s of req) t += s;
      const { meth, req: r } = JSON.parse(t).svcReqL[0];
      return res.end(JSON.stringify({ err: 'OK', svcResL: [{ err: 'OK', res: meth === 'JourneyDetails' ? einzelfahrt(minuteJetzt() - 60) : lagebild(r) }] }));
    }
    const jetzt = Date.now(), n = 12;
    if (req.url === '/fahrten') {
      return res.end(JSON.stringify({ success: true, data: Array.from({ length: n }, (_, i) => ({ trid: i + 1, trainnr: String(900 + i), stid1: 1, stid2: 8, pdep: wien(jetzt - 36e5), parr: wien(jetzt + 36e5) })) }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (let i = 0; i < n; i++) {
      const s = ((i / n) + jetzt / 6e6) % 1, k = Math.min(2, Math.floor(s * 3)), f = s * 3 - k, [, a, b] = ORTE[k], [, c, d] = ORTE[k + 1];
      const e = (type, payload) => res.write(`event: ${type}\nid: 1\ndata: ${JSON.stringify({ timestamp: wien(jetzt), payload, trid: i + 1, type })}\n\n`);
      e('speed', { speed: 120 + i * 7 }); e('location', { latitude: a + (c - a) * f, longitude: b + (d - b) * f });
      e('train-run-time', { stid1: 1, stid2: 5, parr: wien(jetzt + 6e5), parrWithDelay: wien(jetzt + 6e5 + (i % 4) * 12e4) });
    }
  });
  return new Promise((ok) => server.listen(port, () => ok(server)));
}

if (process.argv[2] === 'karte') {
  await starte(4011);
  Object.assign(process.env, { HAFAS_AID: 'probe', HAFAS_URL: 'http://localhost:4011/hafas', WESTBAHN_FAHRTEN_URL: 'http://localhost:4011/fahrten', WESTBAHN_STROM_URL: 'http://localhost:4011/strom', WIENERLINIEN_URL: 'http://localhost:4011/wl', TRANSITOUS_URL: process.env.TRANSITOUS_URL || 'http://localhost:4011', FAHRPLAN_URL: process.env.FAHRPLAN_URL || 'http://localhost:4020' });
  if (process.argv[3] === 'ohne-oebb') delete process.env.HAFAS_AID;
  await import('../lokal.js');
}
