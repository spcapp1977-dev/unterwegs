#!/usr/bin/env python3
"""Erzeugt public/ausland.json: Grenzen, Küsten, Bahnstrecken und Städte rund um Österreich aus Natural Earth (gemeinfrei).
Aufruf: python3 karte/ausland.py ORDNER_MIT_GEOJSON   (Dateien aus github.com/nvkelso/natural-earth-vector, Ordner geojson)"""
import json, math, os, re, sys

QUELLE, HIER = sys.argv[1], os.path.dirname(os.path.abspath(__file__))
S, N, W, O = 41.0, 56.0, 1.0, 32.0
UMRISS = json.loads(re.search(r"GRENZE = (\[\[.*?\]\]);", open(os.path.join(HIER, "../lib/grenze.js"), encoding="utf-8").read())[1])


def laden(name):
    for x in json.load(open(os.path.join(QUELLE, f"ne_10m_{name}.geojson"), encoding="utf-8"))["features"]:
        g = x["geometry"]
        if not g: continue
        c = g["coordinates"]
        yield x["properties"], {"LineString": [c], "MultiLineString": c, "Point": c}.get(g["type"])


def in_oesterreich(x, y):
    drin = False
    for (ax, ay), (bx, by) in zip(UMRISS, UMRISS[1:]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax: drin = not drin
    return drin


def vereinfache(p, t):
    """Douglas-Peucker, Toleranz in Metern"""
    behalten, stapel = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stapel:
        a, b = stapel.pop()
        k = math.cos(math.radians(p[a][1]))
        dx, dy = (p[b][0] - p[a][0]) * k, p[b][1] - p[a][1]
        weit, bei = 0, None
        for i in range(a + 1, b):
            px, py = (p[i][0] - p[a][0]) * k, p[i][1] - p[a][1]
            s = max(0, min(1, (px * dx + py * dy) / (dx * dx + dy * dy or 1)))
            d = math.hypot(px - s * dx, py - s * dy) * 111320
            if d > weit: weit, bei = d, i
        if weit > t: behalten.add(bei); stapel += [(a, bei), (bei, b)]
    return [p[i] for i in sorted(behalten)]


def linien(name, toleranz, ohne_inland=False, mindestens=0):
    aus = []
    for _, teile in laden(name):
        for linie in teile:
            stueck = []
            for x, y, *_ in [*linie, (999, 999)]:
                if W < x < O and S < y < N and not (ohne_inland and in_oesterreich(x, y)): stueck.append((x, y)); continue
                if len(stueck) > 1: aus.append(stueck)
                stueck = []
    fertig = []
    for l in aus:
        l = vereinfache(l, toleranz)
        if sum(math.hypot((a[0] - b[0]) * 75, (a[1] - b[1]) * 111) for a, b in zip(l, l[1:])) < mindestens: continue
        # Tausendstelgrad, jeweils als Abstand zum vorigen Punkt: [Breite, Länge, ...]
        flach, vor = [], (0, 0)
        for x, y in l:
            q = (round(y * 1000), round(x * 1000)); flach += [q[0] - vor[0], q[1] - vor[1]]; vor = q
        fertig.append(flach)
    return fertig


staedte = []
for p, ort in laden("populated_places"):
    if not (W < ort[0] < O and S < ort[1] < N) or in_oesterreich(*ort) or p["SCALERANK"] > 8: continue
    staedte.append([p.get("NAME_DE") or p["NAME"], round(ort[1], 2), round(ort[0], 2), p["POP_MAX"]])
staedte.sort(key=lambda s: -s[3])

daten = dict(grenzen=linien("admin_0_boundary_lines_land", 250) + linien("coastline", 400, mindestens=12), bahn=linien("railroads", 300, True, 2), staedte=staedte)
ziel = os.path.join(HIER, "../public/ausland.json")
with open(ziel, "w", encoding="utf-8") as f: json.dump(daten, f, ensure_ascii=False, separators=(",", ":"))
print({k: (len(v), sum(len(x) for x in v) // 2) for k, v in daten.items()}, os.path.getsize(ziel) // 1024, "KB")
