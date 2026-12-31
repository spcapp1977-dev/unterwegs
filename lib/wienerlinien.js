// Ersatzquelle für Wien: offene Echtzeitdaten der Wiener Linien (CC BY 4.0).
// Es gibt dort keine Fahrzeugpositionen, nur Abfahrtsprognosen je Haltepunkt.
// Jede Fahrt wird deshalb von Halt zu Halt wiedererkannt und dazwischen geschätzt.
//
// Fair Use laut data.gv.at: nur nötige Haltepunkte, höchstens eine Abfrage alle 15 Sekunden.
// Gemessen: Mit rund 210 Haltepunkten geht dauerhaft etwa eine Abfrage alle 35 Sekunden.
// Darum: jeder dritte Halt genügt, die Linien sind auf wenige Pakete verteilt, und
// zwischen zwei Abfragen rechnet die Karte mit den Prognosen weiter.
import { agent, gemerkt, Hinweis } from './gemeinsam.js';

const BASIS = process.env.WIENERLINIEN_URL || 'https://www.wienerlinien.at/ogd_realtime';
const ABSTAND = 15_500; // nie schneller als das
const NACHSCHUB = 40_000; // so lange dauert es, bis wieder eine Abfrage frei ist
const VORRAT = 2; // nach einer Pause sind zwei Abfragen kurz hintereinander erlaubt
const PAKET = 210; // Haltepunkte pro Abfrage; 250 sind erlaubt, 600 werden abgelehnt
const ARTEN = {
  ptMetro: { k: 'u', schritt: 1, tempo: 9 },
  ptTram: { k: 'bim', schritt: 3, tempo: 4.3 },
  ptTramWLB: { k: 'bim', schritt: 2, tempo: 6 },
  ptBusCity: { k: 'bus', schritt: 3, tempo: 4.8 },
  ptBusNight: { k: 'nachtbus', schritt: 3, tempo: 6.5 },
};

const meter = (a, b) => Math.hypot((a.lat - b.lat) * 111_320, (a.lon - b.lon) * 111_320 * 0.667);

export function zeilen(csv) {
  const [kopf, ...rest] = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((z) => z.split(';'));
  return rest.map((r) => Object.fromEntries(kopf.map((k, i) => [k, r[i]])));
}

/** Baut aus den drei offenen Tabellen das Liniennetz und verteilt es auf Abfragepakete. */
export function baueNetz(linienCsv, haltCsv, verlaufCsv) {
  const orte = new Map(), namenAm = new Map();
  for (const h of zeilen(haltCsv)) {
    const lat = Number(h.Latitude), lon = Number(h.Longitude);
    if (!lat || !lon) continue;
    orte.set(h.StopID, { id: h.StopID, n: h.StopText, lat, lon });
    const ort = `${lat},${lon}`;
    namenAm.set(ort, (namenAm.get(ort) || new Set()).add(h.StopText));
  }
  // Liegen mehrere verschieden benannte Halte exakt am selben Punkt, ist er ein Platzhalter.
  const platzhalter = (o) => namenAm.get(`${o.lat},${o.lon}`).size > 3;
  const linien = new Map(zeilen(linienCsv).filter((l) => l.Realtime === '1' && ARTEN[l.MeansOfTransport]).map((l) => [l.LineID, l]));
  // Der Verlauf mit der niedrigsten Nummer ist die reguläre Strecke der Richtung.
  const regulaer = new Map();
  for (const z of zeilen(verlaufCsv)) {
    if (!linien.has(z.LineID) || !z.Direction) continue;
    const s = `${z.LineID}|${z.Direction}`, nr = Number(z.PatternID);
    let v = regulaer.get(s);
    if (!v || nr < v.nr) regulaer.set(s, v = { nr, halte: [] });
    if (nr === v.nr) v.halte.push([Number(z.StopSeqCount), z.StopID]);
  }
  const strecken = [];
  for (const [s, { halte }] of regulaer) {
    const [linie, richtung] = s.split('|');
    const { LineText, MeansOfTransport } = linien.get(linie);
    const art = ARTEN[MeansOfTransport];
    const alle = berichtige(halte.sort((a, b) => a[0] - b[0]).map(([, id]) => orte.get(id)).filter(Boolean)
      .map((o) => ({ ...o, fraglich: platzhalter(o) })), art.k === 'nachtbus' ? 3000 : 1200);
    if (alle.length < 3) continue;
    const weg = [0];
    for (let i = 1; i < alle.length; i++) weg.push(weg[i - 1] + meter(alle[i - 1], alle[i]) * 1.15);
    // An der Endstation gibt es keine Abfahrten, der vorletzte Halt gehört immer dazu.
    const messung = [];
    for (let i = 0; i < alle.length - 1; i += art.schritt) messung.push(i);
    if (messung.at(-1) !== alle.length - 2) messung.push(alle.length - 2);
    const wlb = MeansOfTransport === 'ptTramWLB';
    strecken.push({ linie, richtung, b: wlb ? 'Wiener Lokalbahnen' : 'Wiener Linien', name: wlb ? 'BB' : LineText, k: art.k, tempo: art.tempo, halte: alle, weg, messung });
  }
  return { strecken, pakete: packe(strecken) };
}

/** Im Datensatz liegen einzelne Halte kilometerweit daneben: zwischen die Nachbarn setzen. */
export function berichtige(halte, umweg) {
  const gut = () => halte.filter((h) => !h.fraglich);
  for (;;) {
    const g = gut();
    let schlimmster, max = umweg;
    for (let i = 1; i < g.length - 1; i++) {
      const u = meter(g[i - 1], g[i]) + meter(g[i], g[i + 1]) - meter(g[i - 1], g[i + 1]);
      if (u > max) { max = u; schlimmster = g[i]; }
    }
    if (!schlimmster) break;
    schlimmster.fraglich = true;
  }
  const von = halte.findIndex((h) => !h.fraglich), bis = halte.findLastIndex((h) => !h.fraglich);
  if (von < 0) return [];
  for (let i = von; i <= bis; i++) {
    if (!halte[i].fraglich) continue;
    let j = i;
    while (halte[j].fraglich) j++;
    const a = halte[i - 1], b = halte[j], s = 1 / (j - i + 1);
    halte[i] = { ...halte[i], lat: a.lat + (b.lat - a.lat) * s, lon: a.lon + (b.lon - a.lon) * s, fraglich: false };
  }
  return halte.slice(von, bis + 1);
}

function packe(strecken) {
  const pakete = [];
  for (const k of ['u', 'bim', 'bus', 'nachtbus']) {
    const jeLinie = new Map();
    for (const s of strecken) if (s.k === k) jeLinie.set(s.linie, [...(jeLinie.get(s.linie) || []), s]);
    // Benachbarte Linien kommen ins selbe Paket: nach Himmelsrichtung um den Stephansplatz
    const winkel = (l) => {
      const p = l.flatMap((s) => s.halte);
      const m = (f) => p.reduce((a, h) => a + h[f], 0) / p.length;
      return Math.atan2(m('lat') - 48.2085, (m('lon') - 16.3725) * 0.667);
    };
    let paket;
    for (const l of [...jeLinie.values()].sort((a, b) => winkel(a) - winkel(b))) {
      const punkte = l.flatMap((s) => s.messung.map((i) => s.halte[i].id));
      if (!paket || new Set([...paket.punkte, ...punkte]).size > PAKET) pakete.push(paket = { id: `${k}${pakete.length}`, k, strecken: [], punkte: new Set() });
      paket.strecken.push(...l);
      punkte.forEach((p) => paket.punkte.add(p));
    }
  }
  return pakete;
}

const netz = () => gemerkt('wl-netz', 24 * 3600_000, async () => {
  const hole = async (n) => {
    const r = await fetch(`${BASIS}/doku/ogd/wienerlinien-ogd-${n}.csv`, { headers: { 'user-agent': agent() }, signal: AbortSignal.timeout(12_000) });
    if (!r.ok) throw new Error(`Wiener Linien (${n}) antworten mit ${r.status}`);
    return r.text();
  };
  return baueNetz(...await Promise.all(['linien', 'haltepunkte', 'fahrwegverlaeufe'].map(hole)));
});

/** Übersicht der Pakete mit ihrer Ausdehnung, damit die Karte nur Sichtbares anfordert. */
export async function verzeichnis() {
  aktiv();
  return {
    pakete: (await netz()).pakete.map((p) => {
      const h = p.strecken.flatMap((s) => s.halte);
      const g = (f, w) => Math.round(w(...h.map((x) => x[f])) * 1e4) / 1e4;
      return { id: p.id, k: p.k, box: [g('lat', Math.min), g('lon', Math.min), g('lat', Math.max), g('lon', Math.max)] };
    }),
  };
}

function aktiv() {
  if (process.env.WIENERLINIEN_AUS === '1') throw new Hinweis(503, 'wien-aus');
}

let guthaben = VORRAT, gezaehlt = Date.now(), fruehestens = 0;

function darfAbfragen() {
  const jetzt = Date.now();
  guthaben = Math.min(VORRAT, guthaben + Math.max(0, jetzt - gezaehlt) / NACHSCHUB);
  gezaehlt = Math.max(gezaehlt, jetzt);
  if (jetzt < fruehestens || guthaben < 1) return false;
  guthaben -= 1;
  fruehestens = jetzt + ABSTAND;
  return true;
}

const letzte = new Map();

export async function paket(id) {
  aktiv();
  const p = (await netz()).pakete.find((x) => x.id === id);
  if (!p) throw new Hinweis(400, 'unbekanntes-paket');
  const alt = letzte.get(id);
  if (alt && Date.now() - alt.t < 120_000) return alt;
  if (!darfAbfragen()) {
    if (alt && Date.now() - alt.t < 600_000) return alt;
    throw new Hinweis(429, 'warten');
  }
  const r = await fetch(`${BASIS}/monitor?${[...p.punkte].map((s) => `stopId=${s}`).join('&')}`, {
    headers: { 'user-agent': agent() }, signal: AbortSignal.timeout(12_000),
  });
  const d = await r.json().catch(() => null);
  if (d?.message?.messageCode === 316 || r.status === 403 || r.status === 429) {
    // Limit erreicht: deutlich länger warten
    guthaben = 0;
    gezaehlt = Date.now() + 60_000;
    throw new Hinweis(429, 'warten');
  }
  if (!r.ok || !d?.data) throw new Error(`Wiener Linien antworten mit ${r.status}`);
  const neu = { t: Date.now(), ...rechne(p.strecken, d.data.monitors || [], Date.now()) };
  letzte.set(id, neu);
  return neu;
}

/** Ordnet die Abfahrten den Strecken zu: "Linie|Richtung|Haltepunkt" -> [{ p, r, z }] */
export function sammle(monitore) {
  const tafel = new Map();
  for (const m of monitore) {
    const halt = m.locationStop?.properties?.attributes?.rbl;
    for (const l of m.lines || []) {
      for (const a of l.departures?.departure || []) {
        const p = Date.parse(a.departureTime?.timePlanned?.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
        if (!p) continue;
        const echt = Date.parse(a.departureTime.timeReal?.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
        const f = a.vehicle || {};
        const s = `${f.linienId ?? l.lineId}|${f.richtungsId ?? l.richtungsId}|${halt}`;
        if (!tafel.has(s)) tafel.set(s, []);
        tafel.get(s).push({ p, r: echt || p, echt: Boolean(echt), z: (f.towards || l.towards || '').trim() });
      }
    }
  }
  for (const [s, liste] of tafel) {
    liste.sort((a, b) => a.p - b.p);
    // Manche Haltepunkte kommen doppelt
    tafel.set(s, liste.filter((x, i) => !i || x.p !== liste[i - 1].p));
  }
  return tafel;
}

/** Fahrplanabstand zweier Messpunkte: der Wert, mit dem die meisten Fahrten zusammenpassen. */
export function abstand(von, nach, erwartet) {
  const bewertet = [];
  for (const a of von.slice(0, 3)) {
    for (const b of nach) {
      const d = b.p - a.p;
      if (d < -30_000 || d > erwartet * 3 + 240_000) continue;
      const probe = von.slice(0, 8);
      const treffer = probe.filter((x) => nach.some((y) => Math.abs(y.p - x.p - d) <= 60_000)).length;
      bewertet.push({ d, treffer });
    }
  }
  const beste = Math.max(0, ...bewertet.map((b) => b.treffer));
  const gut = bewertet.filter((b) => b.treffer >= beste * 0.75).sort((a, b) => Math.abs(a.d - erwartet) - Math.abs(b.d - erwartet));
  return gut.length ? Math.max(gut[0].d, 20_000) : erwartet;
}

export function rechne(strecken, monitore, jetzt) {
  const tafel = sammle(monitore);
  const orte = [], ortNr = new Map(), v = [], wege = [];
  const nr = (h) => {
    if (!ortNr.has(h.id)) { ortNr.set(h.id, orte.length); orte.push([Math.round(h.lat * 1e5) / 1e5, Math.round(h.lon * 1e5) / 1e5, h.n]); }
    return ortNr.get(h.id);
  };
  for (const s of strecken) {
    let weg; // Linienverlauf, geteilt von allen Fahrten dieser Richtung
    for (const f of fahrten(s, tafel, jetzt)) {
      const w = [];
      for (const [i, t] of f.punkte) w.push(nr(s.halte[i]), Math.round((t - jetzt) / 1000));
      // Schon unterwegs: Die Halte davor sind gefahren. Beginnt die Fahrt erst, gibt es keine.
      const [ab, seit] = f.punkte[0];
      let davor;
      if (ab > 0 && seit <= jetzt) {
        weg ??= wege.push(s.halte.map(nr)) - 1;
        davor = [weg, ab];
      }
      v.push({ id: f.id, k: s.k === 'nachtbus' ? 'bus' : s.k, n: s.name, b: s.b, z: f.z, v: f.v, w, d: davor });
    }
  }
  return { orte, wege, v };
}

function fahrten(s, tafel, jetzt) {
  const mess = s.messung
    .map((i) => ({ i, liste: tafel.get(`${s.linie}|${s.richtung}|${s.halte[i].id}`) || [] }))
    .filter((m) => m.liste.length);
  const alle = [];
  let offen = new Map(); // Abfahrt am vorigen Messpunkt -> Fahrt
  mess.forEach((m, j) => {
    const vor = mess[j - 1];
    const erwartet = vor ? ((s.weg[m.i] - s.weg[vor.i]) / s.tempo) * 1000 : 0;
    const d = vor ? abstand(vor.liste, m.liste, erwartet) : 0;
    const neu = new Map(), frei = new Set(vor?.liste);
    for (const a of m.liste) {
      let vorgaenger;
      for (const x of frei) {
        const fehler = Math.abs(a.p - x.p - d);
        if (fehler <= 90_000 && (!vorgaenger || fehler < Math.abs(a.p - vorgaenger.p - d))) vorgaenger = x;
      }
      let f = vorgaenger && offen.get(vorgaenger);
      if (f) frei.delete(vorgaenger);
      else {
        f = { stationen: [], z: a.z };
        // Am vorigen Messpunkt schon durch: Das Fahrzeug ist gerade dazwischen unterwegs.
        if (vor && a.r - d <= jetzt + 45_000) f.stationen.push([vor.i, Math.min(a.r - d, jetzt - 5_000)]);
        alle.push(f);
      }
      const t = Math.max(a.r, (f.stationen.at(-1)?.[1] ?? -Infinity) + 10_000);
      f.stationen.push([m.i, t]);
      if (f.v === undefined) f.v = a.echt ? Math.round((a.r - a.p) / 60_000) : null;
      f.id = `wl/${s.linie}/${s.richtung}/${m.i}/${a.p / 1000}`;
      neu.set(a, f);
    }
    offen = neu;
  });

  const ende = s.halte.length - 1;
  return alle.filter((f) => {
    const [i, t] = f.stationen.at(-1);
    if (i === ende - 1) f.stationen.push([ende, t + ((s.weg[ende] - s.weg[i]) / s.tempo) * 1000]);
    // Nur was jetzt oder in den nächsten Minuten fährt; einzelne Messpunkte ergeben keine Fahrt.
    return f.stationen.length > 1 && f.stationen[0][1] < jetzt + 240_000 && f.stationen.at(-1)[1] > jetzt;
  }).map((f) => ({ ...f, punkte: fuelle(s, f.stationen, jetzt) }));
}

/** Ergänzt die Halte zwischen den Messpunkten und lässt längst Vergangenes weg. */
function fuelle(s, stationen, jetzt) {
  const p = [];
  stationen.forEach(([i, t], n) => {
    if (n) {
      const [vi, vt] = stationen[n - 1];
      const ganz = s.weg[i] - s.weg[vi] || 1;
      for (let k = vi + 1; k < i; k++) p.push([k, vt + ((s.weg[k] - s.weg[vi]) / ganz) * (t - vt)]);
    }
    p.push([i, t]);
  });
  const ab = p.findIndex(([, t]) => t > jetzt);
  return p.slice(Math.max(0, ab - 1));
}

/** Selbsttest ohne Fahrzeugdaten: Ist die Quelle vom Server aus erreichbar? */
export async function selbsttest() {
  if (process.env.WIENERLINIEN_AUS === '1') return 'aus';
  try {
    const n = await netz();
    const r = await paket(n.pakete[0].id);
    return `ok, ${n.strecken.length} Strecken in ${n.pakete.length} Paketen, Probe mit ${r.v.length} Fahrten`;
  } catch (e) { return e.code === 'warten' ? 'ok, wartet auf die nächste Abfrage' : `gestört: ${e.message}`; }
}
