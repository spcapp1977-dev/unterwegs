#!/usr/bin/env python3
"""Erzeugt public/europa.json: die Umrisse der Länder Europas aus Natural Earth (gemeinfrei), zum Filtern und Hervorheben.
Aufruf: python3 karte/europa.py ORDNER_MIT_GEOJSON   (ne_10m_admin_0_countries.geojson und …_ukr.geojson
aus github.com/nvkelso/natural-earth-vector, Ordner geojson; braucht shapely ab 2.1)"""
import json, os, sys
from shapely import coverage_simplify
from shapely.geometry import box, shape
from shapely.ops import unary_union

QUELLE, HIER = sys.argv[1], os.path.dirname(os.path.abspath(__file__))
S, N, W, O = 33.5, 72.0, -25.0, 45.0


def packe(l):
    """Tausendstelgrad, jeweils als Abstand zum vorigen Punkt: [Breite, Länge, ...]"""
    flach, vor = [], (0, 0)
    for x, y in l:
        q = (round(y * 1000), round(x * 1000))
        if flach and q == vor: continue
        flach += [q[0] - vor[0], q[1] - vor[1]]; vor = q
    return flach


NICHT_EUROPA = {"Syrien", "Libanon", "Irak", "Iran", "Marokko", "Algerien", "Tunesien", "Grönland"}
GEHOERT_ZU = {"Republik Zypern": "Zypern", "Türkische Republik Nordzypern": "Zypern", "UN-Pufferzone in Zypern": "Zypern", "Dekelia": "Zypern", "Akrotiri": "Zypern",
              "Vereinigtes Königreich": "Großbritannien", "Isle of Man": "Großbritannien", "Jersey": "Großbritannien", "Guernsey": "Großbritannien", "Gibraltar": "Großbritannien",
              "Åland": "Finnland", "Färöer": "Dänemark", "Vatikanstadt": "Italien", "San Marino": "Italien", "Monaco": "Frankreich", "Republik Moldau": "Moldau"}


def laender():
    """Umrisse zum Filtern und Hervorheben: [Name, Ring, Ring, ...]. Die Krim zählt zur Ukraine."""
    lies = lambda v: {x["properties"]["NAME_DE"]: shape(x["geometry"]).buffer(0) for x in json.load(open(os.path.join(QUELLE, f"ne_10m_admin_0_countries{v}.geojson"), encoding="utf-8"))["features"]
                      if x["properties"]["NAME_DE"] not in NICHT_EUROPA}
    alle, ua = lies(""), lies("_ukr")
    alle["Ukraine"], alle["Russland"] = ua["Ukraine"], ua["Russland"]
    gruppen = {}
    for n, g in alle.items():
        g = g.intersection(box(W, S, O, N))
        if not g.is_empty: gruppen.setdefault(GEHOERT_ZU.get(n, n), []).append(g)
    namen = sorted(gruppen)
    # Nachbarn teilen sich danach genau dieselbe Grenzlinie, ohne Spalten
    formen = coverage_simplify([unary_union(gruppen[n]) for n in namen], 0.004)
    aus = []
    for n, g in zip(namen, formen):
        teile = [f for f in getattr(g, "geoms", [g]) if f.geom_type == "Polygon"]
        gross = [f for f in teile if f.area * 111 * 65 >= 20] or teile
        aus.append([n, *[packe(r.coords) for f in gross for r in (f.exterior, *f.interiors)]])
    return aus


ziel = os.path.join(HIER, "../public/europa.json")
daten = laender()
with open(ziel, "w", encoding="utf-8") as f: json.dump(daten, f, ensure_ascii=False, separators=(",", ":"))
print(len(daten), "Länder,", sum(len(r) for l in daten for r in l[1:]) // 2, "Punkte,", os.path.getsize(ziel) // 1024, "KB")
