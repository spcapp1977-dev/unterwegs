"""Baut einen kleinen erfundenen GTFS-Datensatz und prüft fahrplan/baue.py damit."""
import csv, datetime as dt, io, json, os, subprocess, sys, tempfile, time, zipfile
from zoneinfo import ZoneInfo
W = ZoneInfo("Europe/Vienna")
STADT = {"wien": ("Wien Hbf", 48.185, 16.376), "stp": ("St. Pölten Hbf", 48.208, 15.624), "linz": ("Linz Hbf", 48.29, 14.291), "sbg": ("Salzburg Hbf", 47.813, 13.045), "mue": ("München Hbf", 48.14, 11.558),
         "graz": ("Graz Hbf", 47.072, 15.416), "bruck": ("Bruck/Mur", 47.414, 15.279), "g1": ("Jakominiplatz", 47.067, 15.442), "g2": ("Hauptplatz", 47.071, 15.438), "g3": ("Andritz", 47.109, 15.423),
         "w1": ("Schottentor", 48.214, 16.361), "w2": ("Börse", 48.216, 16.366), "w3": ("Prater", 48.213, 16.4)}
def zeit(m): return f"{m // 60:02d}:{m % 60:02d}:00"
def baue(pfad, mitForm=True, nurZug=False):
    linien = [("rjx", "RJX", 101, "obb", ["wien", "stp", "linz", "sbg"], [0, 25, 78, 150], 60), ("s1", "S1", 109, "obb", ["bruck", "graz"], [0, 40], 30), ("wb", "WB", 102, "wb", ["wien", "linz", "sbg"], [0, 80, 155], 60),
              ("t4", "4", 900, "gl", ["g1", "g2", "g3"], [0, None, 14], 10), ("b1", "1", 0, "wl", ["w1", "w2", "w3"], [0, 3, 12], 7), ("pb", "311", 700, "pb", ["bruck", "g3"], [0, 55], 30),
              ("ec1", "EC", 102, "obb", ["mue", "sbg"], [0, 100], 120, "Wien Hauptbahnhof"), ("ec2", "EC", 102, "obb", ["sbg", "linz", "wien"], [112, 180, 260], 120)]
    if nurZug: linien = linien[:2]
    t = {"agency.txt": [["agency_id", "agency_name"], ["obb", "ÖBB-Personenverkehr AG"], ["wb", "WESTbahn Management GmbH"], ["gl", "Holding Graz Linien"], ["wl", "Wiener Linien GmbH & Co KG"], ["pb", "Österreichische Postbus Aktiengesellschaft"]],
         "stops.txt": [["stop_id", "stop_name", "stop_lat", "stop_lon"], *[[k, *v] for k, v in STADT.items()]],
         "routes.txt": [["route_id", "agency_id", "route_short_name", "route_long_name", "route_type"], *[[l[0], l[3], l[1], "", l[2]] for l in linien]],
         "calendar.txt": [["service_id", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "start_date", "end_date"], ["t"] + [1] * 7 + ["20200101", "20991231"]],
         "calendar_dates.txt": [["service_id", "date", "exception_type"]], "trips.txt": [["route_id", "service_id", "trip_id", "trip_headsign", "trip_short_name", "shape_id"]],
         "stop_times.txt": [["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"]], "shapes.txt": [["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"]]}
    if mitForm:
        # Strecke mit Bogen nach Norden zwischen Linz und Salzburg
        for i, p in enumerate([STADT["wien"][1:], STADT["stp"][1:], (48.12, 14.87), STADT["linz"][1:], (48.16, 14.03), (48.0, 13.66), STADT["sbg"][1:]]): t["shapes.txt"].append(["west", *p, i])
    for id, _, _, _, st, off, takt, *nach in linien:
        for nr, ab in enumerate(range(0, 24 * 60, takt)):
            trip = f"{id}{ab}"
            t["trips.txt"].append([id, "t", trip, nach[0] if nach else STADT[st[-1]][0], str(60 + nr) if id in ("rjx", "wb", "ec1", "ec2") else "", "west" if id in ("rjx", "wb") and mitForm else ""])
            for i, (s, o) in enumerate(zip(st, off)): t["stop_times.txt"].append([trip, "" if o is None else zeit(ab + o), "" if o is None else zeit(ab + o + (2 if 0 < i < len(st) - 1 else 0)), s, i])
    with zipfile.ZipFile(pfad, "w") as z:
        for n, zeilen in t.items():
            f = io.StringIO(); csv.writer(f).writerows(zeilen); z.writestr(n, f.getvalue())
if __name__ == "__main__":
    ziel = sys.argv[1] if len(sys.argv) > 1 else None
    with tempfile.TemporaryDirectory() as tmp:
        baue(f"{tmp}/Railway.zip"); baue(f"{tmp}/zwei.zip", False, True)
        aus = ziel or f"{tmp}/aus"
        baue_py = os.path.join(os.path.dirname(__file__), "..", "fahrplan", "baue.py")
        subprocess.run([sys.executable, baue_py, aus, f"{tmp}/Railway.zip", f"{tmp}/zwei.zip"], check=True, stdout=subprocess.DEVNULL)
        i = json.load(open(f"{aus}/index.json")); jetzt = int(time.time()); s = jetzt // 7200 * 7200
        assert i["abschnitte"][0] == s and i["datensaetze"][1]["fahrten"]["doppelt"] > 50, i
        d = json.load(open(f"{aus}/{s}/zug.json"))
        aktiv = [(v, st) for v in d["v"] for st in v[5] if s + st <= jetzt < s + st + v[4][-1]]
        arten = {v[0] for v, _ in aktiv}
        assert {"rj", "wb", "s"} <= arten, arten
        rj = [v for v, _ in aktiv if v[0] == "rj"]
        assert 2 <= len(rj) <= 3, len(rj)                                    # 150 Minuten Fahrt im Stundentakt
        assert rj[0][1].startswith("RJX ") and d["b"][rj[0][2]] == "ÖBB", rj[0][:3]
        namen = [d["orte"][n][2] for n in rj[0][4][::2] if len(d["orte"][n]) > 2]
        assert namen == ["Wien Hbf", "St. Pölten Hbf", "Linz Hbf", "Salzburg Hbf"], namen
        assert any(abs(d["orte"][n][0] - 48.12) < .01 for n in rj[0][4][::2]), "Bogen fehlt"
        zeiten = rj[0][4][1::2]; assert zeiten == sorted(zeiten)
        # Abfahrt genau zur vollen Stunde Wiener Zeit
        assert all((s + st) % 3600 == 0 for v, st in aktiv if v[0] == "rj")
        # An der Grenze geteilter Zug ist wieder einer, auch wenn er noch im Ausland fährt
        ec = [v for v, _ in aktiv if v[0] == "fern"]
        assert ec and all([d["orte"][n][2] for n in v[4][::2] if len(d["orte"][n]) > 2] == ["München Hbf", "Salzburg Hbf", "Linz Hbf", "Wien Hbf"] and v[4][-1] == 260 * 60 for v in ec), ec
        # Im Ausland ohne eingetragenen Verlauf: München - Salzburg führt über Rosenheim
        weg = [d["orte"][n] for n in ec[0][4][::2]]
        assert any(abs(p[0] - 47.85) < .03 and abs(p[1] - 12.12) < .04 for p in weg) and len(weg) > 15, weg
        zeiten = ec[0][4][1::2]; assert zeiten == sorted(zeiten)
        g = json.load(open(f"{aus}/{s}/stadt-5-1.json")); t4 = next(v for v in g["v"] if v[1] == "4")
        assert t4[0] == "bim" and 0 < t4[4][3] < 14 * 60, t4                 # fehlende Zwischenzeit ergänzt
        assert os.path.exists(f"{aus}/{s}/bus-5-1.json")
        # Nennt der erste Teil ein anderes Ziel, entscheidet bei Fernzügen die Nummer
        sys.path.insert(0, os.path.dirname(baue_py)); sys.dont_write_bytecode = True
        import baue as b
        teil = lambda n, z, von, nach, d: ("rj", n, "ÖBB", z, (von, nach), (0, d))
        A, B, C = (47.0, 11.0, "A"), (47.5, 12.0, "B"), (48.0, 13.0, "C")
        e = b.verbinde({teil("RJX 1", "X", A, B, 600): {0}, teil("RJX 1", "C", B, C, 600): {700}, teil("RJX 2", "C", B, C, 600): {700}})
        assert sorted((k[1], k[3], k[5], tuple(v)) for k, v in e.items()) == [("RJX 1", "C", (0, 600, 700, 1300), (0,)), ("RJX 2", "C", (0, 600), (700,))], e
        print("Fahrplan-Test bestanden")
