#!/usr/bin/env python3
"""Erzeugt public/europa.json: Landflächen, Küsten, Grenzen, Bahnstrecken und Städte in Europa aus Natural Earth (gemeinfrei).
Aufruf: python3 karte/europa.py ORDNER_MIT_GEOJSON   (Dateien aus github.com/nvkelso/natural-earth-vector, Ordner geojson; braucht shapely)"""
import json, math, os, re, sys
from shapely.geometry import box, shape
from shapely.ops import unary_union

QUELLE, HIER = sys.argv[1], os.path.dirname(os.path.abspath(__file__))
S, N, W, O = 33.5, 72.0, -25.0, 45.0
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


def packe(l):
    """Tausendstelgrad, jeweils als Abstand zum vorigen Punkt: [Breite, Länge, ...]"""
    flach, vor = [], (0, 0)
    for x, y in l:
        q = (round(y * 1000), round(x * 1000))
        if flach and q == vor: continue
        flach += [q[0] - vor[0], q[1] - vor[1]]; vor = q
    return flach


def land():
    """Landflächen als Ringe (erst außen, dann Löcher) und die Küsten daraus, ohne den Rand des Ausschnitts"""
    rahmen, flaechen, kuesten = box(W, S, O, N), [], []
    am_rand = lambda a, b: any(abs(a[i] - r) < 1e-6 and abs(b[i] - r) < 1e-6 for i, r in ((0, W), (0, O), (1, S), (1, N)))
    for name in ("land", "minor_islands"):
        for x in json.load(open(os.path.join(QUELLE, f"ne_10m_{name}.geojson"), encoding="utf-8"))["features"]:
            g = shape(x["geometry"]).buffer(0).intersection(rahmen)
            for f in getattr(g, "geoms", [g]):
                if f.geom_type != "Polygon" or f.area * 111 * 65 < 12: continue  # Inselchen unter 12 km²
                ringe = []
                for ring in [f.exterior, *f.interiors]:
                    p = list(ring.coords)
                    m = len(p) // 2
                    l = vereinfache(p[:m + 1], 400)[:-1] + vereinfache(p[m:], 400)
                    if len(l) < 4: continue
                    ringe.append(packe(l))
                    stueck = [l[0]]
                    for a, b in zip(l, l[1:]):
                        if am_rand(a, b):
                            if len(stueck) > 1: kuesten.append(packe(stueck))
                            stueck = [b]
                        else: stueck.append(b)
                    if len(stueck) > 1: kuesten.append(packe(stueck))
                if ringe: flaechen.append(ringe)
    return flaechen, kuesten


NICHT_EUROPA = {"Syrien", "Libanon", "Irak", "Iran", "Marokko", "Algerien", "Tunesien", "Grönland"}
GEHOERT_ZU = {"Republik Zypern": "Zypern", "Türkische Republik Nordzypern": "Zypern", "UN-Pufferzone in Zypern": "Zypern", "Dekelia": "Zypern", "Akrotiri": "Zypern",
              "Vereinigtes Königreich": "Großbritannien", "Isle of Man": "Großbritannien", "Jersey": "Großbritannien", "Guernsey": "Großbritannien", "Gibraltar": "Großbritannien",
              "Åland": "Finnland", "Färöer": "Dänemark", "Vatikanstadt": "Italien", "San Marino": "Italien", "Monaco": "Frankreich", "Republik Moldau": "Moldau"}


def laender():
    """Umrisse für den Länderfilter: [Name, Ring, Ring, ...]. Die Krim zählt zur Ukraine."""
    lies = lambda v: {x["properties"]["NAME_DE"]: shape(x["geometry"]).buffer(0) for x in json.load(open(os.path.join(QUELLE, f"ne_10m_admin_0_countries{v}.geojson"), encoding="utf-8"))["features"]
                      if x["properties"]["NAME_DE"] not in NICHT_EUROPA}
    alle, ua = lies(""), lies("_ukr")
    alle["Ukraine"], alle["Russland"] = ua["Ukraine"], ua["Russland"]
    gruppen = {}
    for n, g in alle.items():
        g = g.intersection(box(W, S, O, N))
        if not g.is_empty: gruppen.setdefault(GEHOERT_ZU.get(n, n), []).append(g)
    aus = []
    for n, g in sorted(gruppen.items()):
        g = unary_union(g)
        ringe = []
        for f in getattr(g, "geoms", [g]):
            if f.geom_type != "Polygon" or f.area * 111 * 65 < 50 and len(getattr(g, "geoms", [g])) > 1: continue
            for ring in [f.exterior, *f.interiors]:
                p = list(ring.coords); m = len(p) // 2
                l = vereinfache(p[:m + 1], 500)[:-1] + vereinfache(p[m:], 500)
                if len(l) > 3: ringe.append(packe(l))
        aus.append([n, *ringe])
    return aus


def strittig(p):
    """Linien, die international nicht als Staatsgrenze gelten: Krim, Teilung Zyperns"""
    return p.get("FCLASS_ISO") == "Unrecognized" or {p.get("ADM0_LEFT"), p.get("ADM0_RIGHT")} == {"Russia", "Ukraine"} and p["FEATURECLA"].startswith("Disputed")


def linien(name, toleranz, ohne_inland=False, mindestens=0):
    aus = []
    for p, teile in laden(name):
        if name.startswith("admin_0") and strittig(p): continue
        if p.get("featurecla") == "Railroad ferry": continue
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
        fertig.append(packe(l))
    return fertig


staedte = []
for p, ort in laden("populated_places"):
    if not (W < ort[0] < O and S < ort[1] < N) or in_oesterreich(*ort) or p["SCALERANK"] > 8: continue
    staedte.append([p.get("NAME_DE") or p["NAME"], round(ort[1], 2), round(ort[0], 2), p["POP_MAX"]])
staedte.sort(key=lambda s: -s[3])

flaechen, kuesten = land()
daten = dict(laender=laender(), land=flaechen, kueste=kuesten, grenzen=linien("admin_0_boundary_lines_land", 250), bahn=linien("railroads", 300, True, 2), staedte=staedte)
ziel = os.path.join(HIER, "../public/europa.json")
with open(ziel, "w", encoding="utf-8") as f: json.dump(daten, f, ensure_ascii=False, separators=(",", ":"))
print({k: (len(v), sum(len(x) for x in v) // 2) for k, v in daten.items()}, os.path.getsize(ziel) // 1024, "KB")
