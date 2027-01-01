#!/usr/bin/env python3
"""Erzeugt fahrplan/bahnnetz.json: die Bahnstrecken aus Natural Earth als Netz, an allen Abzweigungen geteilt.
Aufruf: python3 karte/bahnnetz.py ORDNER_MIT_GEOJSON"""
import json, math, os, sys
from collections import Counter, defaultdict

HIER = os.path.dirname(os.path.abspath(__file__))
S, N, W, O = 41.0, 56.0, 1.0, 32.0
FANG = 0.012  # Grad: so nahe Enden gehören zusammen


def vereinfache(p, t):
    behalten, stapel = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stapel:
        a, b = stapel.pop()
        k = math.cos(math.radians(p[a][0]))
        dx, dy = (p[b][1] - p[a][1]) * k, p[b][0] - p[a][0]
        weit, bei = 0, None
        for i in range(a + 1, b):
            px, py = (p[i][1] - p[a][1]) * k, p[i][0] - p[a][0]
            s = max(0, min(1, (px * dx + py * dy) / (dx * dx + dy * dy or 1)))
            d = math.hypot(px - s * dx, py - s * dy) * 111320
            if d > weit: weit, bei = d, i
        if weit > t: behalten.add(bei); stapel += [(a, bei), (bei, b)]
    return [p[i] for i in sorted(behalten)]


linien = []
for x in json.load(open(os.path.join(sys.argv[1], "ne_10m_railroads.geojson"), encoding="utf-8"))["features"]:
    g = x["geometry"]
    for l in ([] if not g else g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]):
        l = [(round(p[1], 4), round(p[0], 4)) for p in l]
        l = [p for i, p in enumerate(l) if not i or p != l[i - 1]]
        if len(l) > 1 and any(S < a < N and W < b < O for a, b in l): linien.append(l)

# Loses Ende nahe an einer anderen Strecke: dort anschließen
zelle = lambda p: (int(p[0] / 0.05), int(p[1] / 0.05))
raster = defaultdict(list)
for n, l in enumerate(linien):
    for i, p in enumerate(l): raster[zelle(p)].append((p, n))
haeufig = Counter(p for l in linien for p in set(l))
anschluss = 0
for n, l in enumerate(linien):
    for ende in (0, -1):
        p = l[ende]
        if haeufig[p] > 1: continue
        zx, zy = zelle(p)
        nah = [(math.hypot(q[0] - p[0], (q[1] - p[1]) * 0.67), q) for a in (-1, 0, 1) for b in (-1, 0, 1) for q, m in raster[(zx + a, zy + b)] if m != n]
        if nah and min(nah)[0] < FANG:
            q = min(nah)[1]
            (l.insert(0, q) if ende == 0 else l.append(q)); haeufig[q] += 1; anschluss += 1

knoten = {p for p, z in haeufig.items() if z > 1} | {l[0] for l in linien} | {l[-1] for l in linien}
nr, kanten = {}, []
for l in linien:
    ab = 0
    for i in range(1, len(l)):
        if l[i] in knoten:
            stueck = vereinfache(l[ab:i + 1], 120); ab = i
            if stueck[0] == stueck[-1] and len(stueck) < 3: continue
            a, b = (nr.setdefault(p, len(nr)) for p in (stueck[0], stueck[-1]))
            flach, vor = [], (0, 0)
            for p in stueck:
                q = (round(p[0] * 1e4), round(p[1] * 1e4)); flach += [q[0] - vor[0], q[1] - vor[1]]; vor = q
            kanten.append([a, b, flach])
eltern = list(range(len(nr)))
def wurzel(x):
    while eltern[x] != x: eltern[x] = eltern[eltern[x]]; x = eltern[x]
    return x
for a, b, _ in kanten: eltern[wurzel(a)] = wurzel(b)
ziel = os.path.join(HIER, "../fahrplan/bahnnetz.json")
with open(ziel, "w") as f: json.dump(kanten, f, separators=(",", ":"))
print(len(nr), "Knoten,", len(kanten), "Kanten,", anschluss, "Anschlüsse, größte Teilnetze", Counter(wurzel(x) for x in range(len(nr))).most_common(4), os.path.getsize(ziel) // 1024, "KB")
