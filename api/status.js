import { fahrplanstand } from '../lib/fahrplan.js';
import { selbsttest } from '../lib/wienerlinien.js';

// Öffentlich, enthält aber nur Zustände und keine Fahrzeugdaten.
export async function GET() {
  const daten = {
    oebb: process.env.HAFAS_AID ? 'eingerichtet' : 'aus',
    westbahn: process.env.WESTBAHN_AUS === '1' ? 'aus' : 'an',
    wienerlinien: await selbsttest(),
    fahrplan: await fahrplanstand(),
    zugangscode: process.env.ZUGANGSCODE ? 'gesetzt' : 'offen',
  };
  return new Response(JSON.stringify(daten, null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'vercel-cdn-cache-control': 'max-age=60' },
  });
}
