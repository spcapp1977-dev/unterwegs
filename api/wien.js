import { antwort } from '../lib/gemeinsam.js';
import { paket, verzeichnis } from '../lib/wienerlinien.js';

export const GET = (request) => (new URL(request.url).searchParams.has('p')
  ? antwort(request, 120, (q) => paket(q.get('p')), 0)
  : antwort(request, 6 * 3600, () => verzeichnis(), 3600));
