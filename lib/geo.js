import { GRENZE } from './grenze.js';

const KM = 111.32;

/** Liegt der Punkt in Österreich oder höchstens `puffer` km außerhalb? */
export function inOesterreich(lat, lon, puffer = 3) {
  let innen = false;
  let naechste = Infinity;
  const kx = KM * Math.cos((lat * Math.PI) / 180);
  for (let i = 0, j = GRENZE.length - 1; i < GRENZE.length; j = i++) {
    const [x1, y1] = GRENZE[i];
    const [x2, y2] = GRENZE[j];
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) innen = !innen;
    const ax = (x1 - lon) * kx, ay = (y1 - lat) * KM;
    const dx = (x2 - x1) * kx, dy = (y2 - y1) * KM;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    naechste = Math.min(naechste, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return innen || naechste <= puffer;
}

/** Entpackt eine kodierte Linie zu [[Breite, Länge], …]. */
export function linie(text, genau = 5) {
  const punkte = [];
  const teiler = 10 ** genau;
  let i = 0, lat = 0, lon = 0;
  while (i < text.length) {
    for (let k = 0; k < 2; k++) {
      let b, schub = 0, r = 0;
      do {
        b = text.charCodeAt(i++) - 63;
        r |= (b & 31) << schub;
        schub += 5;
      } while (b >= 32);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (k) lon += d; else lat += d;
    }
    punkte.push([lat / teiler, lon / teiler]);
  }
  return punkte;
}
