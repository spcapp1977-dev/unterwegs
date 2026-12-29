// Westbahn-ZugFinder: echte GPS-Positionen samt Geschwindigkeit.
import { agent, gemerkt, Hinweis } from './gemeinsam.js';

const FAHRTEN = process.env.WESTBAHN_FAHRTEN_URL || 'https://westbahn.at/api/v1/trains/runs?status=all';
const STROM = process.env.WESTBAHN_STROM_URL || 'https://rts.westbahn.at/radar?snapshot=0';
const ALT = 10 * 60_000; // ältere Positionen gelten nicht mehr als live

const HALTE = {
  1: 'Wien Westbahnhof', 2: 'Wien Hütteldorf', 3: 'St. Pölten', 4: 'Amstetten', 5: 'Linz', 6: 'Wels',
  7: 'Attnang-Puchheim', 8: 'Salzburg Hbf', 9: 'Salzburg Taxham Europark', 13: 'Wien Meidling', 14: 'Wien Hbf',
  16: 'Klagenfurt', 22: 'Vöcklabruck', 28: 'Prien am Chiemsee', 30: 'Rosenheim', 35: 'München Ost', 36: 'München Hbf',
  40: 'Kufstein', 41: 'Wörgl', 42: 'Innsbruck Hbf', 44: 'Imst-Pitztal', 45: 'Landeck-Zams', 46: 'St. Anton am Arlberg',
  48: 'Bludenz', 50: 'Frastanz', 51: 'Feldkirch', 52: 'Rankweil', 53: 'Götzis', 54: 'Altach', 55: 'Hohenems',
  56: 'Dornbirn', 57: 'Bregenz Hbf', 60: 'Augsburg', 61: 'Günzburg', 62: 'Ulm', 63: 'Stuttgart', 64: 'Jenbach',
  65: 'Innsbruck Westbahnhof', 66: 'Bregenz Riedenburg', 67: 'Lindau-Reutin', 68: 'Lindau-Insel', 69: 'Salzburg Süd',
  70: 'Puch Urstein', 71: 'Hallein', 72: 'Golling-Abtenau', 73: 'Werfen', 74: 'Bischofshofen',
  75: 'St. Johann im Pongau', 77: 'Semmering', 79: 'Bruck an der Mur', 80: 'Graz', 81: 'Kühnsdorf Klopeiner See',
  83: 'Pörtschach am Wörthersee', 84: 'Villach', 85: 'Passau', 86: 'Schwarzach-St. Veit', 87: 'Lend',
  88: 'Taxenbach-Rauris', 89: 'Bruck-Fusch', 90: 'Zell am See', 91: 'Maishofen-Saalbach', 92: 'Saalfelden',
  93: 'München Pasing', 94: 'Payerbach-Reichenau', 95: 'Plattling', 96: 'Landshut', 97: 'Freising',
  98: 'Spittal-Millstätter See', 1013: 'Wiener Neustadt',
};

/** Die Westbahn sendet Wiener Ortszeit ohne Zeitzone. */
export function wienerZeit(text) {
  const utc = Date.parse(`${text}Z`);
  if (Number.isNaN(utc)) return NaN;
  const versatz = (t) => {
    const teile = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Vienna', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(t).map((p) => [p.type, p.value]));
    return Date.UTC(teile.year, teile.month - 1, teile.day, teile.hour, teile.minute, teile.second) - Math.floor(t / 1000) * 1000;
  };
  return utc - versatz(utc - versatz(utc));
}

/** Zerlegt den Ereignisstrom; ein unvollständiges letztes Ereignis wird ignoriert. */
export function lies(text) {
  const zuege = new Map();
  for (const zeile of text.slice(0, text.lastIndexOf('\n') + 1).split('\n')) {
    if (!zeile.startsWith('data:')) continue;
    let e;
    try { e = JSON.parse(zeile.slice(5)); } catch { continue; }
    if (!e.trid) continue;
    if (!zuege.has(e.trid)) zuege.set(e.trid, {});
    zuege.get(e.trid)[e.type] = { ...e.payload, t: e.timestamp };
  }
  return zuege;
}

async function mitschnitt() {
  const ende = new AbortController();
  const frist = setTimeout(() => ende.abort(), 8_000);
  let text = '';
  try {
    const r = await fetch(STROM, { headers: { accept: 'text/event-stream', 'user-agent': agent() }, signal: ende.signal });
    if (!r.ok) throw new Error(`Westbahn antwortet mit ${r.status}`);
    const entziffern = new TextDecoder();
    let schluss;
    for await (const stueck of r.body) {
      text += entziffern.decode(stueck, { stream: true });
      // Der aktuelle Stand kommt gleich am Anfang; danach reicht eine kurze Weile.
      schluss ??= setTimeout(() => ende.abort(), 1_500);
    }
  } catch (e) {
    if (!text) throw e;
  } finally {
    clearTimeout(frist);
  }
  return lies(text);
}

export function westbahn() {
  if (process.env.WESTBAHN_AUS === '1') throw new Hinweis(503, 'westbahn-aus');
  return gemerkt('westbahn', 9_000, async () => {
    const [zuege, fahrten] = await Promise.all([
      mitschnitt(),
      gemerkt('westbahn-fahrten', 60_000, async () => {
        const r = await fetch(FAHRTEN, { headers: { 'user-agent': agent() }, signal: AbortSignal.timeout(8_000) });
        if (!r.ok) throw new Error(`Westbahn antwortet mit ${r.status}`);
        return (await r.json()).data || [];
      }),
    ]);
    return { t: Date.now(), v: verbinde(zuege, fahrten) };
  });
}

export function verbinde(zuege, fahrten, jetzt = Date.now()) {
  const nachId = new Map(fahrten.map((f) => [f.trid, f]));
  const liste = [];
  for (const [id, { location: ort, speed, 'train-run-time': abschnitt }] of zuege) {
    const f = nachId.get(id);
    if (!f || !ort || (!ort.latitude && !ort.longitude)) continue;
    if (jetzt - wienerZeit(ort.t) > ALT) continue;
    if (jetzt < wienerZeit(f.pdep_with_delay || f.pdep) - 15 * 60_000) continue;
    if (jetzt > wienerZeit(f.parr_with_delay || f.parr) + 5 * 60_000) continue;
    const verspaetet = abschnitt?.parrWithDelay
      ? Math.round((wienerZeit(abschnitt.parrWithDelay) - wienerZeit(abschnitt.parr)) / 60_000) : null;
    liste.push({
      id: `wb${id}`, k: 'wb', n: `WB ${f.trainnr}`, b: 'Westbahn', gps: 1,
      z: HALTE[f.stid2] || '', von: HALTE[f.stid1] || '',
      p: [ort.latitude, ort.longitude], kmh: speed?.speed,
      h: HALTE[abschnitt?.stid2], hz: abschnitt?.parr?.slice(11, 16), v: verspaetet,
    });
  }
  return liste;
}
