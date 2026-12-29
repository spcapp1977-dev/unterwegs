# Unterwegs

Live-Karte der öffentlichen Verkehrsmittel in Österreich: Züge, S-Bahn, U-Bahn, Bim und Busse, filterbar nach Art, Betreiber, Linie, Ziel und Verspätung.

## Woher die Positionen kommen

| Quelle | Umfang | Art der Position |
| --- | --- | --- |
| Westbahn-ZugFinder | Westbahn | GPS |
| ÖBB-Auskunft (Scotty) | ÖBB, Postbus, Wiener Linien und die meisten anderen Betreiber | berechnet aus Fahrplan und Echtzeitdaten |
| basemap.at | Kartenhintergrund (CC BY 4.0) | |
| Natural Earth | Umriss Österreichs (gemeinfrei) | |

Ein gefüllter Punkt beruht auf Echtzeitdaten, ein hohler nur auf dem Fahrplan. Ein Punkt mit Hof ist eine GPS-Position.

**Die MIT-Lizenz gilt für den Code, nicht für die Daten.** Beide Schnittstellen sind keine öffentlichen Angebote. Wer die Karte betreibt, braucht die Zustimmung der ÖBB und der Westbahn. Deshalb enthält der Code keine Zugangskennung.

## Online stellen mit Vercel

1. Auf vercel.com „Add New“ und „Project“ wählen, dann dieses GitHub-Repo importieren.
2. Unter „Environment Variables“ eintragen:
   - `HAFAS_AID`: Zugangskennung für die ÖBB-Auskunft. Fehlt sie, zeigt die Karte nur die Westbahn.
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

## Schonender Umgang mit den Quellen

- Alle Besucher teilen sich dieselbe Abfrage: ÖBB-Daten werden 25 Sekunden, Westbahn-Daten 9 Sekunden zwischengespeichert.
- Busse, Bim und U-Bahn werden nur für den sichtbaren Ausschnitt und erst ab Zoomstufe 10 geladen.
- Ist die Karte im Hintergrund, ruht sie.
- Mit `WESTBAHN_AUS=1` oder ohne `HAFAS_AID` ist die jeweilige Quelle abgeschaltet.

## Aufbau

- `api/` Schnittstellen der Karte, `lib/` Abfrage und Übersetzung der Quellen
- `public/` die Karte selbst (Leaflet, ohne Build-Schritt)
- `lokal.js` Server für den eigenen Rechner, `test/` Tests und nachgebaute Quellen

Enthalten sind Leaflet (BSD-2-Clause) und die Schrift Barlow (OFL); ihre Lizenztexte liegen bei.
