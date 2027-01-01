#!/usr/bin/env python3
"""Lädt die offenen Fahrplandaten (GTFS) und macht daraus kleine Dateien für die Karte.

Quelle: Mobilitätsverbünde Österreich OG – data.mobilitaetsverbuende.at
Aufruf:  python3 baue.py ZIELORDNER [GTFS.zip …]
Ohne Zip-Dateien wird heruntergeladen; dafür braucht es MVO_BENUTZER und MVO_PASSWORT.

Ergebnis: ZIEL/index.json und ZIEL/<Beginn>/<Gruppe>.json. Eine Datei gilt für zwei
Stunden ab <Beginn> (Unixzeit). Gleiche Fahrten stehen nur einmal da, mit allen Startzeiten.
"""
import csv, datetime as dt, functools, io, json, math, os, re, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, zipfile
from collections import Counter, defaultdict
from zoneinfo import ZoneInfo

WIEN = ZoneInfo("Europe/Vienna")
BASIS = "https://data.mobilitaetsverbuende.at/api/public/v1/data-sets"
ANMELDUNG = "https://user.mobilitaetsverbuende.at/auth/realms/dbp-public/protocol/openid-connect/token"
ABSCHNITT = 7200
STUNDEN = 50  # so weit wird vorausgerechnet; reicht, falls ein Lauf ausfällt
RASTER = dict(west=9.5, sued=46.3, breite=1.1, hoehe=0.7, spalten=7, zeilen=4)  # wie in public/app.js


# ---------- Herunterladen ----------
# Falls die Datensatzliste im Portal nicht antwortet (Stand Dezember 2026)
BEKANNT = {66: "Railway", 73: "Salzburg Flex", 74: "Linz AG Flex", 75: "Vorarlberg Flex", 76: "Tyrol Flex",
           77: "Upper Austria Flex", 78: "Carinthia Flex", 79: "Styria Flex", 80: "Eastern Region Flex"}


PORTAL_GESTOERT = 75  # Rückgabewert: später noch einmal versuchen


def anfrage(url, daten=None, kopf=None, ziel=None, frist=120):
    r = urllib.request.Request(url, data=daten, headers={"User-Agent": "unterwegs-karte (github.com/spcapp1977-dev/unterwegs)", **(kopf or {})})
    with urllib.request.urlopen(r, timeout=frist) as a:
        if ziel is None:
            return json.load(a)
        while stueck := a.read(1 << 20):
            ziel.write(stueck)


def schluessel():
    felder = dict(client_id="dbp-public-ui", grant_type="password", scope="openid",
                  username=os.environ["MVO_BENUTZER"], password=os.environ["MVO_PASSWORT"])
    try:
        return anfrage(ANMELDUNG, urllib.parse.urlencode(felder).encode())["access_token"]
    except urllib.error.HTTPError as e:
        sys.exit(f"Anmeldung abgelehnt ({e.code}). Bitte MVO_BENUTZER und MVO_PASSWORT prüfen.")


def fahrplanjahr(tag):
    """Das Fahrplanjahr beginnt am zweiten Sonntag im Dezember."""
    d = dt.date(tag.year, 12, 8)
    return tag.year + (tag >= d + dt.timedelta(days=(6 - d.weekday()) % 7))


def lade(ordner, heute):
    wunsch = str(fahrplanjahr(heute))
    try:
        saetze = anfrage(f"{BASIS}?tagIds=20&tagFilterModeInclusive=false", frist=25)
    except OSError as e:
        print(f"  Datensatzliste antwortet nicht ({e}), nehme die bekannten Datensätze.")
        saetze = [dict(id=i, nameEn=n, latestVersions=[dict(year=wunsch)]) for i, n in BEKANNT.items()]
    # "Flex" enthält jeweils alles aus dem einfachen Datensatz; 57 heißt bei Flex anders,
    # 70 ist veraltet, 72 ein Sammelarchiv
    flex = {s["nameEn"].replace(" Flex", "") for s in saetze if "Flex" in s["nameEn"]}
    dateien = []
    for s in saetze:
        if str(s["id"]) in ("57", "70", "72") or s["nameEn"] in flex:
            continue
        jahre = {str(v["year"]) for v in s.get("latestVersions", [])}
        jahr = wunsch if wunsch in jahre else max(jahre, default=None)
        if not jahr:
            continue
        pfad = os.path.join(ordner, f"{s['id']}.zip")
        grund = ""
        for versuch in (1, 2):
            try:
                with open(pfad, "wb") as f:
                    anfrage(f"{BASIS}/{s['id']}/{jahr}/file", kopf={"Authorization": f"Bearer {schluessel()}"}, ziel=f)
                if not zipfile.is_zipfile(pfad): raise OSError("keine Zip-Datei: " + open(pfad, "rb").read(120).decode("utf-8", "replace"))
                break
            except urllib.error.HTTPError as e:
                grund = f"Status {e.code}"  # ohne Antworttext, der enthält die Kontonummer
                if e.code == 451:
                    sys.exit("Die Lizenz ist noch nicht bestätigt: im Portal anmelden, einen GTFS-Datensatz öffnen "
                             "und der „Datenlizenz Mobilitätsverbünde Österreich“ zustimmen.")
                if e.code in (401, 403): grund = "abgelehnt, " + grund; print(f"  {s['nameEn']}: {grund}"); break
                else: print(f"  {s['nameEn']}: {grund}")
            except OSError as e:
                print(f"  {s['nameEn']}: Versuch {versuch} gescheitert ({e})")
            if versuch == 2: break
            time.sleep(10)
        if not zipfile.is_zipfile(pfad):
            if not dateien and s is saetze[0] and "abgelehnt" not in grund:
                print("Das Portal liefert gerade nichts. Nächster Versuch beim nächsten Lauf.")
                sys.exit(PORTAL_GESTOERT)
            continue
        print(f"  {s['nameEn']} {jahr}: {os.path.getsize(pfad) / 1e6:.1f} MB")
        dateien.append((s["nameEn"], pfad))
    return dateien


# ---------- Lesen ----------
def tabelle(z, name):
    pfad = next((n for n in z.namelist() if n.split("/")[-1] == name), None)
    if not pfad:
        return
    with z.open(pfad) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig", newline=""))


def sek(t):
    if not t or t.count(":") != 2:
        return None
    h, m, s = t.split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


def tagesbeginn(tag):
    """GTFS-Zeiten zählen ab 12 Stunden vor Mittag, auch bei der Zeitumstellung."""
    return int(dt.datetime(tag.year, tag.month, tag.day, 12, tzinfo=WIEN).timestamp()) - 43200


EIGENE_NAMEN = {
    "OEBB Personenverkehr AG Kundenservice": "ÖBB", "Schweizerische Bundesbahnen": "SBB", "Ceske Drahy": "České dráhy",
    "Slovenske zeleznice": "Slovenske železnice", "Raaberbahn AG GYSEV Zrt.": "Raaberbahn", "Holding Graz - Kommunale Dienstleistungen": "Graz Linien",
}


def kurz(n):
    n = n or ""
    n = re.sub(r"ÖBB[- ]Personenverkehr\s*(AG|Aktiengesellschaft)?", "ÖBB", n)
    n = re.sub(r"(Österreichische|ÖBB)[- ]Postbus\s*(AG|Aktiengesellschaft)?", "Postbus", n)
    n = re.sub(r"\s*,?\s*(Ges\.?\s?m\.?\s?b\.?\s?H\.?|G?es\.m\.b\.H\.?|m\.b\.H\.?|mbH|GmbH)(?=$|[\s,|/&])", "", n, flags=re.I)
    n = re.sub(r"\s*&?\s*\bCo\.?\s*KG\.?", "", n, flags=re.I)
    n = re.sub(r"\s+(AG|KG|Aktiengesellschaft)$", "", n)
    n = re.sub(r"^westbahn\b.*", "Westbahn", n, flags=re.I)
    n = re.sub(r"\s+", " ", n).strip()
    return EIGENE_NAMEN.get(n, n)


def art(typ, name, betreiber):
    t = int(typ or 3)
    if t == 714: return "sev"
    if t in (0, 5) or 900 <= t < 1000: return "bim"
    if t == 1 or 400 <= t < 500: return "u"
    if t in (6, 7) or 1300 <= t < 1500: return "seil"
    if t == 4 or t == 1000 or t == 1200: return "schiff"
    if not (t == 2 or 100 <= t < 200): return "bus"
    if betreiber == "Westbahn" or re.match(r"WB\b|WEST", name): return "wb"
    if re.match(r"RJX?\b", name): return "rj"
    if re.match(r"(NJ|EN)\b", name): return "nacht"
    if re.match(r"S\s?\d", name) or t == 109: return "s"
    if re.match(r"(ICE|IC|ECE?|IR|D|RGJ|FLX)\b", name) or t in (101, 102): return "fern"
    return "regio"


GRUPPE = dict(u="stadt", bim="stadt", bus="bus")


BAHN = {"wb", "rj", "fern", "nacht", "regio", "s"}


@functools.cache
def netz():
    from wege import Bahnnetz
    return Bahnnetz()


def meter(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 75000)


def vereinfache(p, toleranz):
    """Lässt Punkte weg, die weniger als `toleranz` Meter von der Linie abweichen (Douglas-Peucker)."""
    behalten, stapel = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stapel:
        a, b = stapel.pop()
        ax, ay = p[a][1] * 75000, p[a][0] * 111320
        dx, dy = p[b][1] * 75000 - ax, p[b][0] * 111320 - ay
        l2, weit, wo = dx * dx + dy * dy or 1, toleranz, None
        for i in range(a + 1, b):
            x, y = p[i][1] * 75000 - ax, p[i][0] * 111320 - ay
            t = max(0, min(1, (x * dx + y * dy) / l2))
            d = math.hypot(x - t * dx, y - t * dy)
            if d > weit: weit, wo = d, i
        if wo: behalten.add(wo); stapel += [(a, wo), (wo, b)]
    return [p[i] for i in sorted(behalten)]


def zwischenpunkte(form, halte, toleranz):
    """Punkte der Strecke zwischen je zwei Halten. None, wenn es keine Form gibt oder sie nicht zu den Halten passt."""
    if not form or len(form) < 2: return None
    # Lange Geraden unterteilen, damit jeder Halt einen nahen Punkt findet
    dicht = [form[0]]
    for a, b in zip(form, form[1:]):
        n = int(meter(a, b) // 150)
        dicht += [(a[0] + (b[0] - a[0]) * i / (n + 1), a[1] + (b[1] - a[1]) * i / (n + 1)) for i in range(1, n + 1)] + [b]
    stellen, ab = [], 0
    for h in halte:
        bester, bd = None, 500.0
        for i in range(ab, len(dicht)):
            d = meter(dicht[i], h)
            if d < bd: bester, bd = i, d
            elif bester is not None and bd < 60 and d > 800: break  # schon vorbei: Rundkurse nicht überspringen
        if bester is None: return None
        stellen.append(bester); ab = bester
    return [vereinfache([halte[i], *dicht[a:b + 1], halte[i + 1]], toleranz)[1:-1] if b > a else []
            for i, (a, b) in enumerate(zip(stellen, stellen[1:]))]


# ---------- Aufbereiten ----------
def lies(pfad, tage, muster, gesehen, bericht):
    with zipfile.ZipFile(pfad) as z:
        dienst = defaultdict(set)
        wochentag = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
        for c in tabelle(z, "calendar.txt"):
            for t in tage:
                if c["start_date"] <= t.strftime("%Y%m%d") <= c["end_date"] and c[wochentag[t.weekday()]] == "1":
                    dienst[c["service_id"]].add(t)
        je_tag = {t.strftime("%Y%m%d"): t for t in tage}
        for c in tabelle(z, "calendar_dates.txt"):
            if t := je_tag.get(c["date"]):
                (dienst[c["service_id"]].add if c["exception_type"] == "1" else dienst[c["service_id"]].discard)(t)

        agenturen = {a.get("agency_id", ""): kurz(a["agency_name"]) for a in tabelle(z, "agency.txt")}
        einzig = next(iter(agenturen.values()), "") if len(agenturen) == 1 else ""
        linien = {r["route_id"]: r for r in tabelle(z, "routes.txt")}
        fahrten = {t["trip_id"]: t for t in tabelle(z, "trips.txt") if dienst.get(t["service_id"])}
        orte = {}
        for s in tabelle(z, "stops.txt"):
            try: orte[s["stop_id"]] = (round(float(s["stop_lat"]), 5), round(float(s["stop_lon"]), 5), s["stop_name"].strip())
            except (ValueError, KeyError, TypeError): pass
        formen = defaultdict(list)
        noetig = {t.get("shape_id") for t in fahrten.values()} - {None, ""}
        if noetig:
            for s in tabelle(z, "shapes.txt"):
                if s["shape_id"] in noetig:
                    formen[s["shape_id"]].append((int(s["shape_pt_sequence"]), float(s["shape_pt_lat"]), float(s["shape_pt_lon"])))
            for f in formen.values(): f.sort()

        zeiten = defaultdict(list)
        for s in tabelle(z, "stop_times.txt"):
            if s["trip_id"] in fahrten and s.get("stop_id") in orte:
                an, ab = sek(s.get("arrival_time")), sek(s.get("departure_time"))
                zeiten[s["trip_id"]].append((int(s["stop_sequence"]), an if an is not None else ab, ab if ab is not None else an, s["stop_id"]))

        wege, zahl = {}, Counter()
        for tid, st in zeiten.items():
            st.sort()
            # Fehlende Zwischenzeiten gleichmäßig verteilen
            fest = [i for i, x in enumerate(st) if x[1] is not None]
            if len(fest) < 2: continue
            st = st[fest[0]:fest[-1] + 1]
            fest = [i - fest[0] for i in fest]
            for a, b in zip(fest, fest[1:]):
                for i in range(a + 1, b):
                    t = round(st[a][2] + (st[b][1] - st[a][2]) * (i - a) / (b - a))
                    st[i] = (st[i][0], t, t, st[i][3])
            f = fahrten[tid]; r = linien[f["route_id"]]
            b = agenturen.get(r.get("agency_id", ""), einzig)
            rk, tk = (r.get("route_short_name") or "").strip(), (f.get("trip_short_name") or "").strip()
            roh = rk or (r.get("route_long_name") or "").strip() or tk
            k = art(r.get("route_type"), tk if re.match(r"[A-Za-z]", tk) else roh, b)
            name = re.sub(r"\s+", " ", roh)
            if k in ("wb", "rj", "fern", "nacht"):
                nr = re.search(r"\d+", tk) or re.search(r"\d+", roh)
                gattung = "WB" if k == "wb" else (re.match(r"[A-Za-z]+", tk) or re.match(r"[A-Za-z]+", roh) or [""])[0]
                name = f"{gattung} {nr[0]}".strip() if nr else name
            name = name[:24]
            ids = tuple(x[3] for x in st)
            weg = wege.get((f.get("shape_id"), ids))
            if weg is None:
                form = [(p[1], p[2]) for p in formen.get(f.get("shape_id"), [])]
                stellen = [orte[i][:2] for i in ids]
                weg = zwischenpunkte(form, stellen, 40 if GRUPPE.get(k) else 80)
                if weg is None:
                    weg = [[] for _ in stellen[1:]]
                    if k in BAHN:
                        # Ohne eingetragenen Verlauf, meist im Ausland: den Gleisen folgen
                        for i, (p, q) in enumerate(zip(stellen, stellen[1:])):
                            if meter(p, q) > 3000:
                                weg[i] = [tuple(x) for x in netz().weg(p, q)]; zahl["gesucht"] += 1; zahl["gefunden"] += bool(weg[i])
                wege[(f.get("shape_id"), ids)] = weg
            beginn = st[0][2]
            punkte, flach = [], []
            for i, x in enumerate(st):
                o = orte[x[3]]
                punkte.append(o); flach.append(x[1] - beginn if i else 0)
                if i < len(st) - 1:
                    if x[2] - x[1] >= 60 and i: punkte.append(o[:2] + ("",)); flach.append(x[2] - beginn)  # Aufenthalt
                    kette = [o[:2], *weg[i], orte[st[i + 1][3]][:2]]
                    laenge = [0.0]
                    for a, c in zip(kette, kette[1:]): laenge.append(laenge[-1] + meter(a, c))
                    for q, l in zip(weg[i], laenge[1:]):
                        punkte.append((round(q[0], 5), round(q[1], 5), ""))
                        flach.append(round(x[2] - beginn + (st[i + 1][1] - x[2]) * l / (laenge[-1] or 1)))
            ziel = (f.get("trip_headsign") or orte[ids[-1]][2]).strip()
            dauer = st[-1][1] - beginn
            schluesselbund = (k, name, b, ziel, tuple(punkte), tuple(flach))
            for t in dienst[f["service_id"]]:
                start = tagesbeginn(t) + beginn
                # Dieselbe Fahrt steht oft in mehreren Datensätzen
                doppelt = (k in ("bus", "sev"), re.sub(r"\D", "", name) or name, start // 60, dauer // 60, round(punkte[0][0], 2), round(punkte[0][1], 2))
                if doppelt in gesehen and gesehen[doppelt] != pfad: zahl["doppelt"] += 1; continue
                gesehen[doppelt] = pfad
                muster[schluesselbund].add(start); zahl[k] += 1
        bericht.append(dict(fahrten=dict(zahl), formen=len(formen), arten=dict(Counter(r.get("route_type") for r in linien.values())),
                            beispiele=[[r.get("route_short_name"), (r.get("route_long_name") or "")[:40], r.get("route_type"), f.get("trip_short_name"), f.get("trip_headsign")]
                                       for f in list(fahrten.values())[::max(1, len(fahrten) // 12)][:12] for r in [linien[f["route_id"]]]]))


def gleichname(n):
    return re.sub(r"[^a-zäöüß]", "", re.sub(r"hauptbahnhof|hbf|bahnhof|\bhlavn[ií]\b|hl\.\s?n\.", "", n.lower()))


def verbinde(muster):
    """Durchgehende Züge stehen oft in Teilen im Fahrplan, getrennt an der Grenze oder wo die Fahrtrichtung wechselt.
    Gleicher Name, gleiches Ziel, Weiterfahrt am selben Ort binnen einer Stunde: ein Zug."""
    neu, teile = defaultdict(set), []
    for bund, starts in muster.items():
        if bund[0] in BAHN: teile += [(t, bund) for t in starts]
        else: neu[bund] = starts
    teile.sort(key=lambda x: (x[0], x[1][:4]))
    anfang = defaultdict(list)
    for i, (t, b) in enumerate(teile): anfang[(b[1], gleichname(b[3]))].append(i)
    nummer = defaultdict(list)
    for i, (t, b) in enumerate(teile):
        if b[0] in ("wb", "rj", "fern", "nacht"): nummer[b[1]].append(i)
    fort, vergeben = {}, set()
    for genau in (True, False):  # zuerst mit gleichem Ziel, dann bei Fernzügen allein nach der Zugnummer
        for i, (t, b) in enumerate(teile):
            ende, da = b[4][-1], t + b[5][-1]
            if i in fort or gleichname(ende[2]) == gleichname(b[3]): continue  # schon am Ziel
            for j in anfang[(b[1], gleichname(b[3]))] if genau else nummer[b[1]]:
                t2, b2 = teile[j]
                if j != i and j not in vergeben and 0 <= t2 - da <= 3600 and meter(ende[:2], b2[4][0][:2]) < 2000:
                    fort[i] = j; vergeben.add(j); break
    for i, (t, b) in enumerate(teile):
        if i in vergeben: continue
        kette, j = [(t, b)], i
        while j in fort: j = fort[j]; kette.append(teile[j])
        if len(kette) > 1:
            punkte, flach = list(b[4]), list(b[5])
            for t2, b2 in kette[1:]:
                punkte += [b2[4][0][:2] + ("",), *b2[4][1:]]
                flach += [x + t2 - t for x in b2[5]]
            k, name, betreiber = max((x[1] for x in kette), key=lambda x: sum(bool(p[2]) for p in x[4]))[:3]
            # "TP" sind reine Übergabepunkte an der Grenze, dort steigt niemand ein
            b = (k, name, betreiber, kette[-1][1][3], tuple(p[:2] + ("",) if p[2].startswith("TP ") else p for p in punkte), tuple(flach))
        neu[b].add(t)
    print(f"  {len(vergeben)} Teilfahrten mit ihrem Zug verbunden")
    return neu


def felder(punkte):
    r = RASTER
    return {(x, y) for p in punkte for x, y in [(int((p[1] - r["west"]) // r["breite"]), int((p[0] - r["sued"]) // r["hoehe"]))]
            if 0 <= x < r["spalten"] and 0 <= y < r["zeilen"]}


def schreibe(ziel, muster, jetzt, bericht):
    erster = jetzt // ABSCHNITT * ABSCHNITT
    abschnitte = range(erster, erster + STUNDEN * 3600, ABSCHNITT)
    koerbe = defaultdict(list)
    for (k, name, b, z, punkte, flach), starts in muster.items():
        gruppe = GRUPPE.get(k)
        namen = [f"{gruppe}-{x}-{y}" for x, y in felder(punkte)] if gruppe else ["zug"]
        for s in abschnitte:
            passend = sorted(t - s for t in starts if t < s + ABSCHNITT + 600 and t + flach[-1] > s - 60)
            if passend:
                for n in namen: koerbe[(s, n)].append((k, name, b, z, punkte, flach, passend))
    gesamt = 0
    for (s, n), eintraege in koerbe.items():
        orte, nr, betreiber, v = [], {}, [], []
        for k, name, b, z, punkte, flach, starts in eintraege:
            if b not in betreiber: betreiber.append(b)
            w = []
            for p, t in zip(punkte, flach):
                if p not in nr: nr[p] = len(orte); orte.append(list(p) if p[2] else list(p[:2]))
                w += [nr[p], t]
            v.append([k, name, betreiber.index(b), z, w, starts])
        os.makedirs(os.path.join(ziel, str(s)), exist_ok=True)
        text = json.dumps(dict(ab=s, orte=orte, b=betreiber, v=v), ensure_ascii=False, separators=(",", ":"))
        gesamt += len(text)
        with open(os.path.join(ziel, str(s), f"{n}.json"), "w", encoding="utf-8") as f: f.write(text)
    index = dict(erzeugt=jetzt, dauer=ABSCHNITT, abschnitte=list(abschnitte), dateien=len(koerbe), megabyte=round(gesamt / 1e6, 1),
                 groesste=sorted(((os.path.getsize(os.path.join(ziel, str(s), f"{n}.json")) // 1024, f"{s}/{n}") for s, n in koerbe), reverse=True)[:5],
                 quelle="Mobilitätsverbünde Österreich OG – data.mobilitaetsverbuende.at", datensaetze=bericht)
    with open(os.path.join(ziel, "index.json"), "w", encoding="utf-8") as f: json.dump(index, f, ensure_ascii=False, indent=1)
    print(f"{len(koerbe)} Dateien, {gesamt / 1e6:.1f} MB")


def main():
    ziel, zips = sys.argv[1], sys.argv[2:]
    jetzt = int(os.environ.get("JETZT", time.time()))
    heute = dt.datetime.fromtimestamp(jetzt, WIEN).date()
    tage = [heute + dt.timedelta(days=d) for d in (-1, 0, 1, 2)]
    with tempfile.TemporaryDirectory() as tmp:
        dateien = [(os.path.basename(p), p) for p in zips] or lade(tmp, heute)
        # Eisenbahn zuerst: bei doppelten Fahrten zählt der erste Datensatz
        dateien.sort(key=lambda d: "Railway" not in d[0])
        muster, gesehen, bericht = defaultdict(set), {}, []
        for name, pfad in dateien:
            lies(pfad, tage, muster, gesehen, bericht)
            bericht[-1]["name"] = name
            print(f"  {name}: {bericht[-1]['fahrten']}")
    # Lieber den Stand von gestern behalten als große Lücken veröffentlichen
    try:
        alt = anfrage("https://raw.githubusercontent.com/spcapp1977-dev/unterwegs/fahrplan/index.json", frist=20) if not zips else None
    except OSError: alt = None
    if alt and len(alt["datensaetze"]) > len(dateien) and alt["abschnitte"][-1] > jetzt + 6 * 3600:
        sys.exit(f"Nur {len(dateien)} von {len(alt['datensaetze'])} Datensätzen geladen, der bisherige Stand bleibt.")
    if not muster: sys.exit("Keine Fahrten gefunden, die alten Dateien bleiben bestehen.")
    os.makedirs(ziel, exist_ok=True)
    muster = verbinde(muster)
    schreibe(ziel, muster, jetzt, bericht)


if __name__ == "__main__":
    main()
