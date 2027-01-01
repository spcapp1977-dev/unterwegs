"""Sucht für Züge ohne eingetragenen Streckenverlauf (meist im Ausland) den Weg im Bahnnetz aus bahnnetz.json."""
import heapq, json, math, os
from collections import defaultdict


def meter(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians((a[0] + b[0]) / 2)))


class Bahnnetz:
    FANG = 3000  # so weit darf ein Bahnhof neben der Strecke liegen

    def __init__(self, pfad=os.path.join(os.path.dirname(os.path.abspath(__file__)), "bahnnetz.json")):
        self.kanten, self.von, self.raster, self.ort, self.bekannt = [], defaultdict(list), defaultdict(set), {}, {}
        for a, b, flach in json.load(open(pfad)):
            p, y, x = [], 0, 0
            for i in range(0, len(flach), 2):
                y += flach[i]; x += flach[i + 1]; p.append((y / 1e4, x / 1e4))
            weg = [0.0]
            for q, r in zip(p, p[1:]): weg.append(weg[-1] + meter(q, r))
            k = len(self.kanten)
            self.kanten.append((a, b, p, weg)); self.ort[a], self.ort[b] = p[0], p[-1]
            self.von[a].append((b, weg[-1], k, True)); self.von[b].append((a, weg[-1], k, False))
            for q, r in zip(p, p[1:]):
                for i in range(int(min(q[0], r[0]) / .1), int(max(q[0], r[0]) / .1) + 1):
                    for j in range(int(min(q[1], r[1]) / .1), int(max(q[1], r[1]) / .1) + 1): self.raster[(i, j)].add(k)

    def nahe(self, h):
        """Nächste Stellen auf den Strecken rund um einen Halt: [(Abstand, Kante, Meter ab Anfang)]"""
        zy, zx, aus = int(h[0] / .1), int(h[1] / .1), []
        for k in {k for i in (-1, 0, 1) for j in (-1, 0, 1) for k in self.raster.get((zy + i, zx + j), ())}:
            _, _, p, weg = self.kanten[k]
            best = (self.FANG, None)
            c = math.cos(math.radians(h[0]))
            for i, (q, r) in enumerate(zip(p, p[1:])):
                dx, dy, px, py = (r[1] - q[1]) * c, r[0] - q[0], (h[1] - q[1]) * c, h[0] - q[0]
                s = max(0, min(1, (px * dx + py * dy) / (dx * dx + dy * dy or 1)))
                d = math.hypot(px - s * dx, py - s * dy) * 111320
                if d < best[0]: best = (d, weg[i] + s * (weg[i + 1] - weg[i]))
            if best[1] is not None: aus.append((best[0], k, best[1]))
        return sorted(aus)[:6]

    def stueck(self, k, von, bis):
        """Punkte einer Kante zwischen zwei Stellen, in Fahrtrichtung"""
        _, _, p, weg = self.kanten[k]
        a, b = sorted((von, bis))
        def bei(m):
            for i in range(1, len(p)):
                if weg[i] >= m:
                    s = (m - weg[i - 1]) / ((weg[i] - weg[i - 1]) or 1)
                    return (p[i - 1][0] + (p[i][0] - p[i - 1][0]) * s, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * s)
            return p[-1]
        t = [bei(a), *[q for q, m in zip(p, weg) if a < m < b], bei(b)]
        return t if von <= bis else t[::-1]

    def weg(self, von, nach):
        """Streckenpunkte zwischen zwei Halten oder [], wenn es keinen vernünftigen Weg gibt."""
        s = (round(von[0], 3), round(von[1], 3), round(nach[0], 3), round(nach[1], 3))
        if s not in self.bekannt:
            rueck = self.bekannt.get((*s[2:], *s[:2]))
            self.bekannt[s] = rueck[::-1] if rueck is not None else self._suche(von, nach)
        return self.bekannt[s]

    def _suche(self, von, nach):
        luft = meter(von, nach)
        starts, ziele = self.nahe(von), self.nahe(nach)
        if not starts or not ziele: return []
        grenze = luft * 1.7 + 3000
        beste, fertig = (grenze, None), None
        # Strafe für den Abstand zum Gleis, damit der Halt an seiner eigenen Strecke bleibt
        for da, k, m in starts:
            for db, k2, m2 in ziele:
                if k == k2 and abs(m - m2) + 3 * (da + db) < beste[0]: beste = (abs(m - m2) + 3 * (da + db), ("direkt", k, m, m2))
        enden = defaultdict(list)
        for d, k, m in ziele:
            a, b, _, weg = self.kanten[k]
            enden[a].append((m + 3 * d, k, 0, m)); enden[b].append((weg[-1] - m + 3 * d, k, weg[-1], m))
        kosten, her, offen = {}, {}, []
        def dazu(n, c, woher):
            if c < kosten.get(n, grenze):
                kosten[n] = c; her[n] = woher; heapq.heappush(offen, (c + meter(self.ort[n], nach), c, n))
        for d, k, m in starts:
            a, b, _, weg = self.kanten[k]
            dazu(a, m + 3 * d, (None, k, m, 0)); dazu(b, weg[-1] - m + 3 * d, (None, k, m, weg[-1]))
        while offen:
            f, c, n = heapq.heappop(offen)
            if f >= beste[0]: break
            if c > kosten[n]: continue
            for z, k, a, b in enden.get(n, ()):
                if c + z < beste[0]: beste = (c + z, ("netz", n, k, a, b))
            for m, l, k, vor in self.von[n]: dazu(m, c + l, (n, k, 0 if vor else l, l if vor else 0))
        if not beste[1]: return []
        if beste[1][0] == "direkt": teile = [beste[1][1:]]
        else:
            _, n, k, a, b = beste[1]
            teile = [(k, a, b)]
            while n is not None: vor, k, a, b = her[n]; teile.append((k, a, b)); n = vor
            teile.reverse()
        p = []
        for k, a, b in teile:
            for q in self.stueck(k, a, b):
                if not p or meter(p[-1], q) > 5: p.append(q)
        return p
