// Fahrplan für ganz Österreich (offene Daten der Mobilitätsverbünde), ohne Echtzeit.
// Aufbereitet wird er täglich von fahrplan/baue.py, abgelegt im Zweig "fahrplan".
import { agent, gemerkt, Hinweis } from './gemeinsam.js';
import { RASTER } from './hafas.js';

const BASIS = process.env.FAHRPLAN_URL || 'https://raw.githubusercontent.com/spcapp1977-dev/unterwegs/fahrplan';

async function hole(pfad) {
  const r = await fetch(`${BASIS}/${pfad}`, { headers: { 'user-agent': agent() }, signal: AbortSignal.timeout(12_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Fahrplan antwortet mit ${r.status}`);
  return r.json();
}

const verzeichnis = () => gemerkt('fp-index', 600_000, () => hole('index.json'));

export async function fahrplan(ab, gruppe, x, y) {
  if (process.env.FAHRPLAN_AUS === '1') throw new Hinweis(503, 'fahrplan-aus');
  let name = 'zug';
  if (gruppe === 'stadt' || gruppe === 'bus') {
    if (!(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < RASTER.spalten && y < RASTER.zeilen)) throw new Hinweis(400, 'unbekanntes-feld');
    name = `${gruppe}-${x}-${y}`;
  } else if (gruppe !== 'zug') throw new Hinweis(400, 'unbekannte-gruppe');
  const index = await verzeichnis();
  if (!index) throw new Hinweis(503, 'fahrplan-fehlt');
  if (!index.abschnitte.includes(ab)) throw new Hinweis(404, 'fahrplan-abgelaufen');
  return (await hole(`${ab}/${name}.json`)) || { ab, orte: [], b: [], v: [] };
}

export async function fahrplanstand() {
  if (process.env.FAHRPLAN_AUS === '1') return 'aus';
  try {
    const i = await verzeichnis();
    if (!i) return 'noch nicht aufbereitet';
    const ende = (i.abschnitte.at(-1) + i.dauer) * 1000;
    return `${ende > Date.now() ? 'ok' : 'abgelaufen'}, Stand ${new Date(i.erzeugt * 1000).toISOString().slice(0, 16)}Z, ${i.dateien} Dateien`;
  } catch (e) { return `gestört: ${e.message}`; }
}
