// ÖBB-Auskunft: Züge, S-Bahn, U-Bahn, Bim und Busse fast aller Betreiber.
// Positionen sind aus Fahrplan und Echtzeit-Verspätung berechnet, kein GPS.
import { inOesterreich, linie } from './geo.js';
import { agent, gemerkt, Hinweis } from './gemeinsam.js';

const ADRESSE = process.env.HAFAS_URL || 'https://fahrplan.oebb.at/bin/mgate.exe';
const FENSTER = 90_000; // so viele Millisekunden Fahrt liefert die Quelle im Voraus
const GRENZWERT = 1000; // mehr Fahrzeuge gibt die Quelle pro Abfrage nicht her

export const GRUPPEN = { zug: 1 + 2 + 4 + 8 + 16 + 32 + 128 + 4096, stadt: 256 + 512, bus: 64 };
export const RASTER = { west: 9.5, sued: 46.3, breite: 1.1, hoehe: 0.7, spalten: 7, zeilen: 4 };
const GESAMT = [9.5, 46.3, 17.2, 49.1];

export async function hafas(meth, req) {
  const aid = process.env.HAFAS_AID;
  if (!aid) throw new Hinweis(503, 'oebb-nicht-eingerichtet');
  const r = await fetch(ADRESSE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': agent() },
    body: JSON.stringify({
      id: '1', ver: '1.67', lang: 'deu', formatted: false,
      auth: { type: 'AID', aid },
      client: { id: 'OEBB', type: 'WEB', name: 'webapp', l: 'vs_webapp' },
      svcReqL: [{ meth, req }],
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) throw new Error(`ÖBB-Auskunft antwortet mit ${r.status}`);
  const antwort = await r.json();
  const teil = antwort.svcResL?.[0];
  if (antwort.err && antwort.err !== 'OK') throw new Error(`ÖBB-Auskunft: ${antwort.err}`);
  if (teil?.err !== 'OK') throw new Error(`ÖBB-Auskunft: ${teil?.err}`);
  return teil.res || {};
}

async function ausschnitt(klassen, [w, s, o, n], tiefe = 0) {
  const e6 = (v) => Math.round(v * 1e6);
  const res = await hafas('JourneyGeoPos', {
    maxJny: GRENZWERT, onlyRT: false, trainPosMode: 'CALC',
    rect: { llCrd: { x: e6(w), y: e6(s) }, urCrd: { x: e6(o), y: e6(n) } },
    perSize: FENSTER, perStep: FENSTER,
    jnyFltrL: [{ type: 'PROD', mode: 'INC', value: String(klassen) }],
  });
  if ((res.jnyL?.length || 0) < GRENZWERT || tiefe >= 2) return uebersetze(res);
  const mx = (w + o) / 2, my = (s + n) / 2;
  const viertel = [[w, s, mx, my], [mx, s, o, my], [w, my, mx, n], [mx, my, o, n]];
  return (await Promise.all(viertel.map((v) => ausschnitt(klassen, v, tiefe + 1)))).flat();
}

export function fahrzeuge(gruppe, x, y) {
  const klassen = Object.hasOwn(GRUPPEN, gruppe) ? GRUPPEN[gruppe] : 0;
  if (!klassen) throw new Hinweis(400, 'unbekannte-gruppe');
  let rechteck = GESAMT;
  if (gruppe !== 'zug') {
    const { west, sued, breite, hoehe, spalten, zeilen } = RASTER;
    if (!(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < spalten && y < zeilen)) {
      throw new Hinweis(400, 'unbekanntes-feld');
    }
    rechteck = [west + x * breite, sued + y * hoehe, west + (x + 1) * breite, sued + (y + 1) * hoehe];
  } else { x = 0; y = 0; }
  return gemerkt(`f/${gruppe}/${x}/${y}`, 25_000, async () => {
    const t = Date.now();
    const alle = await ausschnitt(klassen, rechteck);
    return { t, ms: FENSTER, v: [...new Map(alle.map((f) => [f.id, f])).values()] };
  });
}

/** Übersetzt die Rohantwort in schlanke Einträge und lässt rein ausländische Fahrten weg. */
export function uebersetze(res) {
  const { prodL = [], opL = [], locL = [], polyL = [] } = res.common || {};
  const liste = [];
  for (const j of res.jnyL || []) {
    const p = prodL[j.prodX];
    if (!p || !j.pos) continue;
    const betreiber = kurz(opL[p.oprX]?.name);
    const kat = betreiber === 'Westbahn' ? 'wb' : kategorie(p);
    const lat = j.pos.y / 1e6, lon = j.pos.x / 1e6;
    const heimisch = kat === 'wb' || kat === 'rj' || kat === 'nacht' || betreiber === 'ÖBB';
    if (!heimisch && !inOesterreich(lat, lon)) continue;

    const weg = (j.ani?.polyG?.polyXL || []).flatMap((i) => (polyL[i]?.crdEncYX ? linie(polyL[i].crdEncYX) : []));
    const naechster = naechsterHalt(j);
    const soll = naechster && (naechster.aTimeS || naechster.dTimeS);
    liste.push({
      id: j.jid, k: kat, n: kat === 'wb' ? `WB ${bezeichnung(p).replace(/\D+/g, '')}` : bezeichnung(p), b: betreiber, z: j.dirTxt || '',
      p: [rund(lat), rund(lon)],
      w: weg.length > 1 ? weg : undefined,
      h: naechster ? locL[naechster.locX]?.name : undefined,
      hz: uhr(soll),
      v: laufend(j, naechster), // null = keine Echtzeitdaten
    });
  }
  return liste;
}

function naechsterHalt(j) {
  const ziel = j.ani?.tLocX?.[0];
  return j.stopL?.find((s, i) => i > 0 && s.locX === ziel) || j.stopL?.find((s) => s.locX === ziel);
}

/** Verspätung am nächsten Halt; fehlt sie dort, an einem anderen Halt der Fahrt. */
function laufend(j, naechster) {
  for (const s of [naechster, ...[...(j.stopL || [])].reverse()]) {
    if (s?.aTimeR && s.aTimeS) return verspaetung(s.aTimeS, s.aTimeR);
    if (s?.dTimeR && s.dTimeS) return verspaetung(s.dTimeS, s.dTimeR);
  }
  return null;
}

const rund = (v) => Math.round(v * 1e5) / 1e5;

export function kategorie(p) {
  const kurzname = (p.prodCtx?.catOutS || '').trim().toUpperCase();
  if (kurzname === 'BSV') return 'sev';
  if (kurzname === 'RJ' || kurzname === 'RJX') return 'rj';
  if (kurzname === 'NJ' || kurzname === 'EN') return 'nacht';
  if (p.cls & 256) return 'u';
  if (p.cls & 512) return 'bim';
  if (p.cls & 64) return 'bus';
  if (p.cls & 32) return 's';
  if (p.cls & 16) return 'regio';
  if (p.cls & 128) return 'schiff';
  return 'fern';
}

function bezeichnung(p) {
  const linieNr = p.prodCtx?.line?.trim();
  if (p.cls & (32 | 64 | 256 | 512) && linieNr) return linieNr;
  return (p.name || p.nameS || '').replace(/\s+/g, ' ').trim();
}

export function kurz(name = '') {
  if (!name || name === 'Daten nicht vorhanden') return '';
  return name
    .replace(/ÖBB-Personenverkehr AG/g, 'ÖBB')
    .replace(/Österreichische Postbus Aktiengesellschaft/g, 'Postbus')
    .replace(/\s*(,\s*)?\b(Touristikgesellschaft|Verkehrsgesellschaft|Gesellschaft)?\s*(Ges\.?\s?m\.?\s?b\.?\s?H\.?|G?es\.m\.b\.H|m\.b\.H\.?|mbH|GmbH|Gmbh)(?=$|[\s|/&])/g, '')
    .replace(/\s*&?\s*\bCo\.?\s*KG\.?/gi, '')
    .replace(/\s+(AG|KG)(?=$|\s\|)/g, '')
    .replace(/^westbahn\b.*/i, 'Westbahn')
    .replace(/\s+/g, ' ')
    .trim();
}

function sekunden(z) {
  if (!z) return null;
  const s = z.slice(-6);
  return +s.slice(0, 2) * 3600 + +s.slice(2, 4) * 60 + +s.slice(4, 6);
}
export function uhr(z) {
  return z ? `${z.slice(-6, -4)}:${z.slice(-4, -2)}` : undefined;
}
/** Verspätung in Minuten, auch über Mitternacht. */
export function verspaetung(soll, ist) {
  let d = sekunden(ist) - sekunden(soll);
  if (d > 43_200) d -= 86_400;
  if (d < -43_200) d += 86_400;
  return Math.round(d / 60);
}

export function fahrt(id) {
  if (typeof id !== 'string' || !id.startsWith('2|#VN#') || id.length > 500) throw new Hinweis(400, 'unbekannte-fahrt');
  return gemerkt(`d/${id}`, 20_000, async () => uebersetzeFahrt(await hafas('JourneyDetails', { jid: id, getPolyline: true })));
}

export function uebersetzeFahrt(res) {
  const { locL = [], polyL = [] } = res.common || {};
  const j = res.journey || {};
  const strecke = (j.polyG?.polyXL || []).flatMap((i) => (polyL[i]?.crdEncYX ? linie(polyL[i].crdEncYX) : []));
  const halte = (j.stopL || []).filter((s) => s.aTimeS || s.dTimeS).map((s) => {
    const an = !s.dTimeS;
    const soll = an ? s.aTimeS : s.dTimeS;
    const ist = an ? s.aTimeR : s.dTimeR;
    const steig = s.dPltfR || s.dPltfS || s.aPltfR || s.aPltfS;
    const ortpunkt = locL[s.locX]?.crd;
    return {
      n: locL[s.locX]?.name || '', p: ortpunkt && [ortpunkt.y / 1e6, ortpunkt.x / 1e6], s: uhr(soll), i: uhr(ist),
      v: ist ? verspaetung(soll, ist) : null,
      g: steig?.txt, x: Boolean(s.aCncl || s.dCncl) || undefined,
    };
  });
  return { halte, strecke };
}
