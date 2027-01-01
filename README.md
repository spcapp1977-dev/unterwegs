# Unterwegs

Live-Karte der öffentlichen Verkehrsmittel in Österreich: Züge, S-Bahn, U-Bahn, Bim und Busse, filterbar nach Art, Betreiber, Linie, Ziel und Verspätung.

## Woher die Positionen kommen

| Quelle | Umfang | Art der Position |
| --- | --- | --- |
| Westbahn-ZugFinder | Westbahn | GPS |
| ÖBB-Auskunft (Scotty) | ÖBB, Postbus, Wiener Linien und die meisten anderen Betreiber | berechnet aus Fahrplan und Echtzeitdaten |
| Wiener Linien, Open Data (Stadt Wien – data.wien.gv.at, CC BY 4.0) | U-Bahn, Bim und Bus in Wien, nur als Ersatz | geschätzt aus Abfahrtszeiten |
| Mobilitätsverbünde Österreich OG – data.mobilitaetsverbuende.at | Fahrplan fast aller Öffis in Österreich, wo Live-Daten fehlen | berechnet nur aus dem Fahrplan |
| Transitous – transitous.org/sources | Züge in ganz Europa (Testversion) | berechnet aus Fahrplan und, wo vorhanden, Echtzeitdaten |
| OpenFreeMap (Daten: OpenStreetMap, ODbL) | Kartenhintergrund | |
| Natural Earth | Länderumrisse zum Filtern und Hervorheben (gemeinfrei), erzeugt mit `karte/europa.py` | |

Ein gefüllter Punkt beruht auf Echtzeitdaten, ein hohler nur auf dem Fahrplan. Ein Punkt mit Hof ist eine GPS-Position.

**Die MIT-Lizenz gilt für den Code, nicht für die Daten.** Die Schnittstellen von ÖBB und Westbahn sind keine öffentlichen Angebote. Wer die Karte betreibt, braucht die Zustimmung der ÖBB und der Westbahn. Deshalb enthält der Code keine Zugangskennung.

## Online stellen mit Vercel

1. Auf vercel.com „Add New“ und „Project“ wählen, dann dieses GitHub-Repo importieren.
2. Unter „Environment Variables“ eintragen:
   - `HAFAS_AID`: Zugangskennung für die ÖBB-Auskunft. Fehlt sie, gibt es keine Züge der ÖBB, und in Wien springen die offenen Daten der Wiener Linien ein.
   - `ZUGANGSCODE`: frei wählbares Wort für den kleinen Kreis. Leer heißt: für alle offen.
   - `KONTAKT`: E-Mail-Adresse, die den Betreibern bei jeder Abfrage mitgeschickt wird.
3. „Deploy“ drücken. Einstellungen am Build sind nicht nötig.

Einladen kannst du mit einem Link, der den Code schon enthält: `https://DEINE-ADRESSE/#code=DEINCODE`

Der Zugangscode hält Fremde fern, ist aber kein starker Schutz: Wer den Link hat, kann ihn weitergeben.

## Auf dem eigenen Rechner

Benötigt Node.js 22 oder neuer. Es müssen keine Pakete installiert werden.

```
npm run probe    # Karte mit erfundenen Fahrzeugen, ohne Zugang
npm start        # Karte mit echten Daten (.env.example als .env kopieren und ausfüllen)
npm test
```

## Ersatzquelle für Wien

Fehlt die ÖBB-Auskunft oder fällt sie aus, berechnet `lib/wienerlinien.js` die Fahrzeuge in Wien aus den offenen Abfahrtsprognosen. Sobald die ÖBB wieder liefert, tritt diese Quelle von selbst zurück und fragt nichts mehr ab.

Die Wiener Linien erlauben höchstens eine Abfrage alle 15 Sekunden und wünschen sich wenige Haltepunkte. Deshalb wird nur jeder dritte Halt abgefragt, verteilt auf Pakete zu rund 210 Halten, im Dauerbetrieb eines alle 40 Sekunden. Dazwischen rechnet die Karte mit den Prognosen weiter. Bis ganz Wien geladen ist, vergehen daher einige Minuten.

`/api/status` zeigt ohne Zugangscode, welche Quellen eingerichtet und erreichbar sind.

## Fahrplan für ganz Österreich

Wo es keine Live-Quelle gibt, zeigt die Karte hohle Punkte nach Fahrplan. Rangfolge: ÖBB live, dann Wiener Linien, dann Fahrplan. Sobald die ÖBB-Auskunft liefert, verschwindet der Fahrplan.

Die Daten bereitet GitHub einmal täglich auf (`.github/workflows/fahrplan.yml`, `fahrplan/baue.py`) und legt sie im Zweig `fahrplan` ab. Einrichtung:

1. Auf data.mobilitaetsverbuende.at ein kostenloses Konto anlegen und dort die Lizenz bestätigen.
2. Im GitHub-Repo unter „Settings“, „Secrets and variables“, „Actions“ zwei Secrets anlegen: `MVO_BENUTZER` und `MVO_PASSWORT`.
3. Unter „Actions“ den Ablauf „Fahrplan aufbereiten“ wählen und „Run workflow“ drücken.

## Züge in ganz Europa (Testversion)

`lib/transitous.js` holt Züge aus Transitous. Abgedeckt ist ganz Europa, Österreich bleibt ausgespart, dort gelten die eigenen Quellen. Fernzüge kommen für das ganze Gebiet, Regionalzüge und S-Bahnen erst beim Hineinzoomen.

Transitous erlaubt nur quelloffene, nicht kommerzielle Projekte. Vor einem Start mit vielen Besuchern die Betreiber fragen: https://transitous.org/api/. Antworten werden 90 Sekunden geteilt, je Serverinstanz gehen höchstens 15 Kartenabfragen pro Minute hinaus. `TRANSITOUS_AUS=1` schaltet die Quelle ab.

## Schonender Umgang mit den Quellen

- Alle Besucher teilen sich dieselbe Abfrage: ÖBB-Daten werden 25 Sekunden, Westbahn-Daten 9 Sekunden zwischengespeichert.
- Busse, Bim und U-Bahn werden nur für den sichtbaren Ausschnitt und erst ab Zoomstufe 10 geladen.
- Ist die Karte im Hintergrund, ruht sie.
- Mit `WESTBAHN_AUS=1` oder ohne `HAFAS_AID` ist die jeweilige Quelle abgeschaltet, mit `WIENERLINIEN_AUS=1` die Ersatzquelle.

## Aufbau

- `api/` Schnittstellen der Karte, `lib/` Abfrage und Übersetzung der Quellen
- `public/` die Karte selbst (Leaflet, ohne Build-Schritt)
- `lokal.js` Server für den eigenen Rechner, `test/` Tests und nachgebaute Quellen

Enthalten sind Leaflet (BSD-2-Clause), MapLibre GL (BSD-3-Clause), dessen Leaflet-Anbindung (ISC) und die Schrift Barlow (OFL); ihre Lizenztexte liegen bei.
