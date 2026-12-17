# Vorlage: Porsche-Stil-Referenzseite

Aus `pwa/src/js/app.js` ausgelagert am 2026-12-17 (Issue #52, Nutzerentscheidung): Die Elemente bleiben als Vorlage für künftige Seiten erhalten, gehören aber nicht zur produktiven Oberfläche. Der Ordner liegt außerhalb von `pwa/src/`, wird also nicht gebaut und nicht auf die VCU geladen.

| Tab | Inhalt | Bild |
|---|---|---|
| Drive | Fahrmodus, Batterieleistung (mit Diagramm), Ladeziel-Popup mit senkrechtem Regler, Fahrwerk-Popup mit Optionen, Lenkunterstützung mit waagerechtem Regler, Checkboxen (Sound, Bremskomfort, Simulation „Verbindung verloren“ und „Stecker“) | [drive.png](img/drive.png) |
| Assistance | Schalterliste im Porsche-Stil (Porsche Active Ride) | [assistance.png](img/assistance.png) |
| Trip | Trip-Karte mit Abschnittsüberschriften und Fahrzeuggrafik (Zahlen fest eingetragen) | [trip.png](img/trip.png) |
| Comfort | Klima: Luftverteilung, Temperatur-Wippen, Sitzsymbole | [comfort.png](img/comfort.png) |

`porsche-style-template.js`:
1. die Markup-Funktionen wörtlich aus `app.js` (sie benutzen dessen Hilfsfunktionen wie `porscheRows`, `porscheValue`, `porscheCheckbox`, `porscheVerticalSliderVars`)
2. die damaligen Haken in `app.js` als Kommentar: Zustand `styleTestControls`, Klick-, Regler- und Tastatur-Handler, Simulation in der Kopfzeile, Abfragefelder

Wiederverwenden: Funktionen in ein Seitenmodul unter `pwa/src/js/pages/` übernehmen (Fabrik `window.VcuPages.<name>(ui)`, siehe `stopwatch.js`) und die benötigten Handler-Teile wieder einsetzen. Fest eingetragene Werte durch Live-Felder ersetzen.

## Stilregeln

Aus `documentation/touch-ui-reference/` übernommen (Ordner am 2026-12-17 gelöscht, Nutzer). Weitere Gestaltungswünsche des Nutzers: Navbar, Uhrzeit-Kasten, Popups und Engineering-Modus wie in der PWA umgesetzt.

**Aufbau (1024×600)**
- Feste Leiste links mit Symbolen und kompaktem Aktiv-Zustand.
- Tableiste oben mit vier großen Beschriftungen; aktiver Tab: cyan Text, cyan Unterstrich, leicht dunkelblaue Fläche.
- Uhrzeit als quadratischer Kasten rechts oben neben den Tabs.
- Inhalt geteilt: links Information/Bedienung, rechts Visualisierung.

**Bildsprache**
- Hintergrund reines Schwarz, sehr zurückhaltendes Leuchten, Punktraster hinter dem Fahrzeugbild.
- Zeilen durch dünne, kontrastarme Linien getrennt, keine Karten.
- Akzentfarbe Cyan/Eisblau: aktive Tabs, gewählte Zeilen, Schalterknöpfe, Radio-Füllung.
- Schrift hoch, leicht, schmal wirkend; große Zeilenbeschriftungen, Nebenwerte kleiner und grauweiß.
- Kompakte Bedienelemente: Radio-Kreise, Pillen-Schalter, quadratische Checkboxen, Overlay-Menüs, kleine quadratische Tasten.

**Checkbox**
- Kleines Quadrat, kein Desktop-Knopf; aus: dünner weißer Rahmen auf Schwarz.
- An: weißer Rahmen bleibt, innen cyan Füllung mit schmalem schwarzem Abstand zum Rahmen.
- Keine Radio-Kreise für binäre Zustände.
