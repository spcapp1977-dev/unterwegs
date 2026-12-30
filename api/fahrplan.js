import { antwort } from '../lib/gemeinsam.js';
import { fahrplan } from '../lib/fahrplan.js';

export const GET = (request) => antwort(request, 1800, (q) => fahrplan(Number(q.get('s')), q.get('g'), Number(q.get('x')), Number(q.get('y'))), 600);
