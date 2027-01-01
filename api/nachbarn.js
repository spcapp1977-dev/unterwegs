import { antwort } from '../lib/gemeinsam.js';
import { HALTBAR, zuege, zugfahrt } from '../lib/transitous.js';

// ?id=… liefert die Halte einer Fahrt, sonst die Züge in den Nachbarländern
export const GET = (request) => (new URL(request.url).searchParams.has('id')
  ? antwort(request, 30, (q) => zugfahrt(q.get('id')))
  : antwort(request, HALTBAR, (q) => zuege(q.get('g'), Number(q.get('x')), Number(q.get('y')))));
