import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { einzelfahrt, kodiere, starte, wahrePositionen, wienerMonitor, wienerNetz } from './attrappe.js';

let server, hafas, westbahn, api;
before(async () => {
  server = await starte(4012);
  Object.assign(process.env, { HAFAS_AID: 'probe', HAFAS_URL: 'http://localhost:4012/hafas', WESTBAHN_FAHRTEN_URL: 'http://localhost:4012/fahrten', WESTBAHN_STROM_URL: 'http://localhost:4012/strom', WIENERLINIEN_URL: 'http://localhost:4012/wl' });
  hafas = await import('../lib/hafas.js');
  westbahn = await import('../lib/westbahn.js');
  api = { fahrzeuge: (await import('../api/fahrzeuge.js')).GET, westbahn: (await import('../api/westbahn.js')).GET, wien: (await import('../api/wien.js')).GET, fahrt: (await import('../api/fahrt.js')).GET };
});
after(() => { server.closeAllConnections(); server.close(); });
const ruf = (n, q = '') => api[n](new Request(`http://x/api/${n}?${q}`));

test('Linien werden richtig entpackt (echtes Beispiel aus der ÖBB-Auskunft)', async () => {
  const { linie } = await import('../lib/geo.js');
  const [erster] = linie('qqw_Hclvy@bTsKvSqN');
  assert.ok(Math.abs(erster[0] - 47.311765) < 1e-4 && Math.abs(erster[1] - 9.622584) < 1e-4);
  assert.deepEqual(linie(kodiere([[48.1, 16.3], [47.05, 9.7]])), [[48.1, 16.3], [47.05, 9.7]]);
});
test('Österreich-Umriss', async () => {
  const { inOesterreich } = await import('../lib/geo.js');
  assert.ok(inOesterreich(48.2, 16.37)); assert.ok(inOesterreich(47.26, 11.4)); assert.ok(inOesterreich(47.503, 9.74));
  assert.ok(!inOesterreich(48.14, 11.56)); assert.ok(!inOesterreich(48.148, 17.107));
});
test('Verspätung über Mitternacht und mit Tagesvorsatz', () => {
  assert.equal(hafas.verspaetung('235500', '01000300'), 8);
  assert.equal(hafas.verspaetung('131000', '131200'), 2);
  assert.equal(hafas.verspaetung('000200', '235900'), -3);
});
test('Zugarten und Betreiber', () => {
  const k = (catOutS, cls) => hafas.kategorie({ cls, prodCtx: { catOutS } });
  assert.deepEqual([k('RJX', 1), k('ICE', 1), k('Bsv', 2), k('NJ', 4096), k('s', 32), k('U', 256), k('str', 512), k('obu', 64)], ['rj', 'fern', 'sev', 'nacht', 's', 'u', 'bim', 'bus']);
  assert.equal(hafas.kurz('RegioBus Steiermark | Österreichische Postbus Aktiengesellschaft'), 'RegioBus Steiermark | Postbus');
  assert.equal(hafas.kurz('Wiener Linien GmbH & Co KG'), 'Wiener Linien');
  assert.equal(hafas.kurz('Dr.Richard Kärnten GmbH & Co KG'), 'Dr.Richard Kärnten');
  assert.equal(hafas.kurz('Loacker Tours Gesellschaft m.b.H'), 'Loacker Tours');
  assert.equal(hafas.kurz('Linz Linien AG'), 'Linz Linien');
  assert.equal(hafas.kurz('WESTbahn Management GmbH'), 'Westbahn');
  assert.equal(hafas.kurz('Salzburg AG - O-Bus'), 'Salzburg AG - O-Bus');
});
test('Wiener Ortszeit im Sommer und Winter', () => {
  assert.equal(westbahn.wienerZeit('2026-12-29T13:05:18.684'), Date.UTC(2026, 11, 29, 12, 5, 18, 684));
  assert.equal(westbahn.wienerZeit('2026-07-01T13:00:00'), Date.UTC(2026, 6, 1, 11));
});
test('Westbahn: Stillstand und fertige Fahrten fallen weg', () => {
  const jetzt = westbahn.wienerZeit('2026-12-29T13:00:00');
  const fahrt = { trid: 1, trainnr: '910', stid1: 1, stid2: 8, pdep: '2026-12-29T12:00:00', parr: '2026-12-29T14:30:00' };
  const strom = (t) => westbahn.lies(`data: {"timestamp":"${t}","payload":{"latitude":48.1,"longitude":14.9},"trid":1,"type":"location"}\n\ndata: {"times`);
  assert.equal(westbahn.verbinde(strom('2026-12-29T12:59:50'), [fahrt], jetzt)[0].n, 'WB 910');
  assert.equal(westbahn.verbinde(strom('2026-12-29T12:30:00'), [fahrt], jetzt).length, 0);
  assert.equal(westbahn.verbinde(strom('2026-12-29T12:59:50'), [{ ...fahrt, parr: '2026-12-29T12:10:00' }], jetzt).length, 0);
});
test('Schnittstellen liefern Fahrzeuge und weisen Unsinn ab', async () => {
  const zug = await (await ruf('fahrzeuge', 'g=zug')).json();
  assert.equal(zug.v.filter((f) => f.k === 'wb' && /^WB 90\d$/.test(f.n)).length, 10);
  assert.ok(zug.v.length > 50 && zug.v.every((f) => f.id && f.k && f.p));
  assert.ok((await (await ruf('fahrzeuge', 'g=bus&x=6&y=2')).json()).v.length > 50);
  assert.equal((await (await ruf('westbahn')).json()).v.length, 12);
  assert.equal((await ruf('fahrzeuge', 'g=bus&x=99&y=0')).status, 400);
  assert.equal((await ruf('fahrzeuge', 'g=toString')).status, 400);
  assert.equal((await ruf('fahrt', 'id=irgendwas')).status, 400);
});
test('Fahrtverlauf mit Ausfall', () => {
  const { halte, strecke } = hafas.uebersetzeFahrt(einzelfahrt());
  assert.equal(halte.length, 6); assert.equal(halte[0].v, 4); assert.equal(halte[4].x, true); assert.equal(strecke.length, 6);
  assert.ok(Math.abs(halte[0].p[0] - strecke[0][0]) < 1e-3 && Math.abs(halte[0].p[1] - strecke[0][1]) < 1e-3);
});
test('Zugangscode und fehlender ÖBB-Zugang', async () => {
  process.env.ZUGANGSCODE = 'geheim';
  const r = await ruf('westbahn');
  assert.equal(r.status, 401); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await ruf('westbahn', 'k=geheim')).status, 200);
  delete process.env.ZUGANGSCODE;
  const aid = process.env.HAFAS_AID; delete process.env.HAFAS_AID;
  assert.equal((await ruf('fahrzeuge', 'g=stadt&x=0&y=0')).status, 503);
  process.env.HAFAS_AID = aid;
});

test('Wien: geschätzte Positionen treffen die wahren', async () => {
  const { baueNetz, rechne } = await import('../lib/wienerlinien.js');
  const n = wienerNetz(), netz = baueNetz(n.linien, n.haltepunkte, n.fahrwegverlaeufe);
  assert.equal(netz.strecken.length, 10);
  assert.equal(netz.strecken.find((s) => s.name === '1').halte.length, 28); // reguläre Strecke, nicht die Kurzführung
  let schlecht = 0, gesamt = 0, summe = 0, mitWeg = 0;
  for (let m = 0; m < 60; m += 7) {
    const jetzt = Date.UTC(2026, 11, 29, 12, m, 13);
    const wahr = wahrePositionen(n, jetzt), gefunden = [];
    for (const p of netz.pakete) {
      const e = rechne(p.strecken, wienerMonitor(n, p.punkte, jetzt).data.monitors, jetzt);
      for (const f of e.v) {
        if (f.w[1] > 0) { assert.equal(f.d, undefined); continue; } // fährt erst los
        if (f.d) { assert.equal(e.wege[f.d[0]][f.d[1]], f.w[0]); mitWeg++; } else assert.equal(e.wege.some((g) => g.indexOf(f.w[0]) > 0 && g.indexOf(f.w[2]) === g.indexOf(f.w[0]) + 1), false);
        const [a, ta, b, tb] = f.w, s = Math.min(1, -ta / (tb - ta || 1));
        const [A, B] = [e.orte[a], e.orte[b]];
        gefunden.push({ n: f.n, z: f.z, v: f.v, lat: A[0] + (B[0] - A[0]) * s, lon: A[1] + (B[1] - A[1]) * s });
      }
    }
    assert.ok(Math.abs(gefunden.length - wahr.length) <= wahr.length * 0.08, `${gefunden.length} statt ${wahr.length}`);
    for (const w of wahr) {
      const d = Math.min(...gefunden.filter((g) => g.n === w.n && g.z.endsWith(`${w.r}`)).map((g) => Math.hypot((g.lat - w.lat) * 111320, (g.lon - w.lon) * 74250)));
      gesamt++; summe += Math.min(d, 2000); if (!(d < 400)) schlecht++;
    }
  }
  assert.ok(mitWeg > gesamt * 0.8, `${mitWeg} von ${gesamt} mit bisherigem Weg`);
  console.log(`mittlerer Fehler ${Math.round(summe / gesamt)} m, daneben ${schlecht} von ${gesamt}`);
  assert.ok(schlecht / gesamt < 0.05);
});
test('Wien: falsche Koordinaten werden zwischen die Nachbarn gesetzt', async () => {
  const { berichtige } = await import('../lib/wienerlinien.js');
  const halte = [48.21, 48.215, 48.175, 48.225, 48.23].map((lat, i) => ({ id: `${i}`, lat, lon: 16.39 }));
  const neu = berichtige(halte, 1200);
  assert.equal(neu.length, 5); assert.ok(Math.abs(neu[2].lat - 48.22) < 1e-9);
  assert.equal(berichtige([48.21, 48.215, 48.22].map((lat, i) => ({ id: `${i}`, lat, lon: 16.39, fraglich: i === 0 })), 1200).length, 2);
});
test('Wien: Pakete, Taktsperre und Abschalten', async () => {
  const { pakete } = await (await ruf('wien')).json();
  assert.deepEqual(pakete.map((p) => p.k), ['u', 'bim', 'bus']);
  assert.ok((await (await ruf('wien', 'p=u0')).json()).v.length > 5);
  assert.equal((await ruf('wien', 'p=u0')).status, 200); // aus dem Zwischenspeicher
  assert.equal((await ruf('wien', 'p=bim1')).status, 429); // zweite Abfrage zu früh
  assert.equal((await ruf('wien', 'p=quatsch')).status, 400);
  process.env.WIENERLINIEN_AUS = '1';
  assert.equal((await ruf('wien')).status, 503);
  delete process.env.WIENERLINIEN_AUS;
});

test('Zu jeder Fahrzeugart gibt es eine Zeichnung', async () => {
  const { BILDER } = await import('../public/bilder.js');
  for (const k of ['wb', 'rj', 'ice', 'fern', 'nacht', 'regio', 's', 'u', 'bim', 'bus', 'sev', 'schiff', 'seil']) assert.ok(BILDER[k]?.[1].includes('<path'), k);
});

test('Europa: Züge ohne Österreich-Teil, ohne Busse, mit Verspätung', async () => {
  process.env.TRANSITOUS_URL = 'http://localhost:4012';
  const { GET } = await import('../api/europa.js');
  const { inOesterreich } = await import('../lib/geo.js');
  const ruf = async (q) => GET(new Request(`http://x/api/europa?${q}`));
  const fern = await (await ruf('g=fern')).json();
  assert.ok(fern.v.length > 4 && fern.v.every((f) => ['rj', 'fern'].includes(f.k)));
  assert.ok(fern.v.some((f) => f.s[0][3] === null) && fern.v.some((f) => f.s[0][3] > 0));
  for (const f of fern.v) {
    assert.equal(f.w.length, f.zt.length);
    assert.ok(f.zt.every((z, i) => !i || z >= f.zt[i - 1]));
    assert.ok(f.w.every(([a, b]) => !inOesterreich(a, b, 2.9)), f.n);
  }
  assert.ok(fern.v.some((f) => f.k === 'rj' && f.w[0][1] < 13)); // zwischen München und Salzburg
  assert.ok(fern.v.every((f) => f.zt[0] >= -41 && f.zt.at(-1) <= 331)); // nur das nächste Stück
  const nah = await (await ruf('g=nah&x=14&y=7')).json();
  assert.ok(nah.v.some((f) => f.k === 's') && nah.v.some((f) => f.n === 'RE5') && !nah.v.some((f) => f.n.startsWith('FLX')));
  const d = await (await ruf(`id=${encodeURIComponent(fern.v[0].eu)}`)).json();
  assert.ok(d.halte.length > 2 && d.b === 'Probebahn' && d.halte[0].v === 2);
  assert.equal((await ruf('g=nah&x=28&y=0')).status, 400);
  // Mehr als 15 neue Ausschnitte je Minute werden nicht abgefragt
  let gebremst = 0;
  for (let y = 0; y < 10; y++) for (let x = 0; x < 2; x++) if ((await ruf(`g=nah&x=${x}&y=${y}`)).status === 429) gebremst++;
  assert.equal(gebremst, 7);
  process.env.TRANSITOUS_AUS = '1';
  assert.equal((await ruf('g=fern')).status, 503);
  delete process.env.TRANSITOUS_AUS;
});

test('Europa: derselbe Zug aus drei Ländern erscheint einmal (Namen aus echten Daten)', async () => {
  const { uebersetze, benenne } = await import('../lib/transitous.js');
  const n = (x) => { const b = benenne(x); return [b.n, b.nr]; };
  assert.deepEqual(['RB33 (59246)', 'IC 407 Chopin', 'Ex5 (rj 251)', 'TGV INOUI 5537', 'FlixTrain FLX10', 'IC1', 'InterCity 937', 'EIP 3512/3 Ex03', '210', 'rj 175', 'S4', 'БВ 6621'].map(n),
    [['RB33', '59246'], ['IC 407', '407'], ['RJ 251', '251'], ['TGV 5537', '5537'], ['FLX10', undefined], ['IC1', undefined], ['IC 937', '937'], ['EIP 3512', '3512'], ['Zug 210', '210'], ['RJ 175', '175'], ['S4', undefined], ['БВ 6621', '6621']]);
  const t = Date.UTC(2027, 0, 1, 8, 38) / 1000;
  const m = { name: 'München', lat: 48.14, lon: 11.558 }, s = { name: 'Salzburg', lat: 47.813, lon: 13.045 }, fr = { name: 'Freilassing', lat: 47.837, lon: 12.977 };
  const zug = (id, name, mode, from, to, realTime, an = '2027-01-01T09:58:00Z') => ({ trips: [{ tripId: id, displayName: name }], mode, from, to, realTime, departure: '2027-01-01T08:28:00Z', arrival: an, scheduledDeparture: '2027-01-01T08:28:00Z', scheduledArrival: an, polyline: '' });
  const v = uebersetze([
    zug('20270101_09:28_at-Railway_1', 'RJX 63', 'HIGHSPEED_RAIL', m, fr, false, '2027-01-01T09:54:00Z'), zug('20270101_09:28_hu-mav_1', 'xpress 63', 'LONG_DISTANCE', m, s, true), zug('20270101_09:28_de-DELFI_1', 'IC 63', 'LONG_DISTANCE', m, s, true),
    zug('20270101_09:28_de-DELFI_2', 'RB33 (1)', 'REGIONAL_RAIL', m, s, true), zug('20270101_09:28_de-DELFI_3', 'RB33 (2)', 'REGIONAL_RAIL', s, m, true), zug('20270101_09:28_at-Railway_2', 'RB 33', 'REGIONAL_RAIL', m, s, false),
  ], t);
  assert.deepEqual([...new Map(v.map((f) => [f.eu, f.n.replace(' ', '')])).values()].sort(), ['RB33', 'RB33', 'RJX63']);
});
