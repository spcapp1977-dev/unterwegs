// Zwischenspeicher, Zugangscode und Antwortformat für alle Schnittstellen.
const speicher = new Map();

/** Führt `laden` höchstens einmal pro `ms` aus, auch bei vielen gleichzeitigen Besuchern. */
export async function gemerkt(schluessel, ms, laden) {
  const alt = speicher.get(schluessel);
  if (alt && Date.now() < alt.bis) return alt.wert;
  const wert = laden();
  speicher.set(schluessel, { bis: Date.now() + ms, wert });
  if (speicher.size > 500) speicher.delete(speicher.keys().next().value);
  try {
    return await wert;
  } catch (fehler) {
    // Nach einem Fehler 10 Sekunden Pause, damit eine gestörte Quelle nicht überrannt wird.
    speicher.set(schluessel, { bis: Date.now() + Math.min(ms, 10_000), wert });
    throw fehler;
  }
}

export class Hinweis extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export function agent() {
  return `unterwegs-karte/0.1 (${process.env.KONTAKT || 'privates Open-Source-Projekt'})`;
}

export async function antwort(request, sekunden, arbeit, nachlauf = 10) {
  const url = new URL(request.url);
  const code = process.env.ZUGANGSCODE;
  if (code && url.searchParams.get('k') !== code) return json({ fehler: 'zugangscode' }, 401, 0);
  try {
    return json(await arbeit(url.searchParams), 200, sekunden, nachlauf);
  } catch (e) {
    if (e instanceof Hinweis) return json({ fehler: e.code }, e.status, 0);
    console.error(e);
    return json({ fehler: 'quelle-gestoert' }, 502, 0);
  }
}

function json(daten, status, sekunden, nachlauf) {
  const h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (sekunden) {
    h['cache-control'] = 'public, max-age=0, must-revalidate';
    // Das Vercel-Netz beantwortet alle Besucher aus einer einzigen Abfrage.
    h['vercel-cdn-cache-control'] = `max-age=${sekunden}${nachlauf ? `, stale-while-revalidate=${nachlauf}` : ''}`;
  }
  return new Response(JSON.stringify(daten), { status, headers: h });
}
