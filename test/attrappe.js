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

export function einzelfahrt() {
  return { common: { locL: ORTE.map(([name]) => ({ name })), polyL: [{ crdEncYX: kodiere(ORTE.slice(0, 6).map((o) => [o[1], o[2]])) }] },
    journey: { polyG: { polyXL: [0] }, stopL: ORTE.slice(0, 6).map((_, i) => ({ locX: i, ...(i ? { aTimeS: hms(720 + i * 40), aTimeR: hms(724 + i * 40) } : {}), ...(i < 5 ? { dTimeS: hms(722 + i * 40), dTimeR: hms(726 + i * 40), dPltfS: { txt: String(i + 1) } } : {}), aCncl: i === 4 || undefined })) } };
}

const wien = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).replace(' ', 'T');
export function starte(port) {
  const server = createServer(async (req, res) => {
    if (req.url === '/hafas') {
      let t = ''; for await (const s of req) t += s;
      const { meth, req: r } = JSON.parse(t).svcReqL[0];
      return res.end(JSON.stringify({ err: 'OK', svcResL: [{ err: 'OK', res: meth === 'JourneyDetails' ? einzelfahrt() : lagebild(r) }] }));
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
  Object.assign(process.env, { HAFAS_AID: 'probe', HAFAS_URL: 'http://localhost:4011/hafas', WESTBAHN_FAHRTEN_URL: 'http://localhost:4011/fahrten', WESTBAHN_STROM_URL: 'http://localhost:4011/strom' });
  await import('../lokal.js');
}
