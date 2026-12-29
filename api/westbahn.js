import { antwort } from '../lib/gemeinsam.js';
import { westbahn } from '../lib/westbahn.js';

export const GET = (request) => antwort(request, 9, () => westbahn());
