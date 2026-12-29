import { antwort } from '../lib/gemeinsam.js';
import { fahrt } from '../lib/hafas.js';

export const GET = (request) => antwort(request, 20, (q) => fahrt(q.get('id')));
