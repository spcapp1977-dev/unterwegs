import { antwort } from '../lib/gemeinsam.js';
import { fahrzeuge } from '../lib/hafas.js';

export const GET = (request) => antwort(request, 25, (q) => fahrzeuge(q.get('g'), Number(q.get('x')), Number(q.get('y'))));
