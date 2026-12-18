# Requirements – esp32VCU (Porsche 986 Elektro-Umbau)

Dies ist der **Soll-Zustand** der VCU. Nur Anforderungen dokumentieren, keine Implementierungsaufgaben oder ausformulierten Architekturbegründungen.

## Konvention
- Stabile IDs: `VCU-REQ-001`, `VCU-REQ-002` …; IDs nie wiederverwenden.
- Status: `draft` (Vorschlag), `approved` (bestätigt), `implemented` (umgesetzt), `verified` (Akzeptanzkriterium nachweislich geprüft).
- Jede Anforderung beschreibt **was**, nicht detailliert **wie**. CAN-Bitlayouts stehen in `documentation/can_messages.md` und den DBC-Dateien, nicht hier.
- Mindestens ein überprüfbares Akzeptanzkriterium pro Requirement.
- Offene Annahmen und Einschränkungen explizit ausweisen.
- Bei `verified`: Test/Prüfung mit Pfad oder genauer Fundstelle benennen.
- **Umsetzung:** Stand des Codes nach dem Architektur-Umbau vom 2026-10-28 (VCU-DEC-002 bis -012). „Umgesetzt“ heißt nicht „verifiziert“; auf Hardware ist nichts davon geprüft.

Quellen: aus Code, dem damaligen Änderungsprotokoll (entfernt 2026-11-14) und `documentation/can_messages.md` rückwirkend abgeleitet am 2026-10-28, ergänzt um Nutzerentscheidungen vom 2026-10-28. Alle Einträge stehen auf `draft`, bis der Nutzer sie bestätigt.

## Systemkontext
Die VCU ersetzt im elektrifizierten Porsche 986 das Verbrennungs-Motorsteuergerät auf dem Fahrzeug-CAN, liest den Antriebsumrichter (Tesla SDU mit OpenInverter stm32-sine) über einen zweiten CAN-Bus, passt das Kombiinstrument an die E-Maschine an, steuert Kühlmittellüfter und ein Digitalpotentiometer und liefert eine Touch-Oberfläche für das Navi-Display (1024×600). Das Projekt ist eigenständig; es gibt keine Abhängigkeit zu TCU, Backend oder App anderer Projekte (Nutzerentscheidung 2026-10-28).

## Anforderungen

### Fahrzeug-CAN und Motorsteuergerät-Ersatz

### VCU-REQ-001 – Emulation des Motorsteuergeräts
- **Typ:** funktional / Sicherheit
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Die VCU muss auf dem Fahrzeug-CAN (500 kbit/s) die Botschaften des Motorsteuergeräts senden, die die übrigen Steuergeräte (Kombiinstrument, ABS/PSM, Getriebe) erwarten: 0x280 (Motor_1), 0x289 (Motor_2), 0x298 (Motor_3), 0x4E0 (MO5) und 0x7A0. Jede Botschaft wird alle 10 ms gesendet, alle fünf als Block wie bei der Original-DME (VCU-DEC-020). Nicht genutzte Bits tragen die in `can_messages.md` dokumentierten Standardwerte.
- **Akzeptanz:** Gegeben eine laufende VCU am Fahrzeug-CAN; wenn 10 s mitgeschnitten werden; dann erscheint jede der fünf IDs mit 10 ms ± 3 ms Abstand, die Inhalte entsprechen der DBC, und das Kombiinstrument zeigt keine Motorsteuergeräte-Störung.
- **Abhängigkeiten:** keine
- **Umsetzung:** vorhanden (`ecuTask()` in `src/main.cpp`, 10-ms-Block; `src/comms/986_ecu_messages.cpp`). Prüfstand 2026-11-14: Median 10,00 ms je ID. Fahrzeugreaktion nicht belegt.
- **Offen:** zulässige Zykluszeittoleranz; ob 0x4F8 (definiert, aber nicht gesendet) benötigt wird.

### VCU-REQ-002 – Schneller Start der Emulation
- **Typ:** Laufzeit / Sicherheit
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Nach dem Einschalten muss die VCU die Botschaften aus VCU-REQ-001 spätestens nach 1 s senden, unabhängig vom Zustand von WLAN, Dateisystem oder Weboberfläche.
- **Akzeptanz:** Gegeben eine VCU ohne erreichbares Heim-WLAN; wenn sie eingeschaltet wird; dann erscheint die erste 0x280-Botschaft spätestens 1 s nach Anlegen der Versorgung.
- **Abhängigkeiten:** VCU-REQ-001, VCU-REQ-014
- **Umsetzung:** umgesetzt 2026-10-28: CAN-Task startet vor dem WLAN, WLAN-Aufbau blockiert nicht (`src/main.cpp`, VCU-DEC-003). Startzeit nicht gemessen. Vorher: bis 15 s Blockade.
- **Nutzerentscheidung 2026-10-28:** Grenzwert 1 s bestätigt.

### VCU-REQ-003 – Dekodierung des Fahrzeug-CAN
- **Typ:** funktional
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Die VCU muss die Fahrzeugbotschaften 0x1A0 (Bremse_1), 0x2A8 (Raddrehzahlen), 0x4A1, 0x510 und 0x520 (Kombiinstrument), 0x560, 0x440 (Getriebe) und 0x0C0 (Lenkwinkel) gemäß `can_messages.md` dekodieren und als Live-Werte bereitstellen.
- **Akzeptanz:** Gegeben ein CAN-Mitschnitt mit bekannten Werten; wenn er eingespielt wird; dann liefert `/api/live` für jedes dokumentierte Signal den nach DBC erwarteten Wert.
- **Abhängigkeiten:** keine
- **Umsetzung:** vorhanden (`src/comms/986_vehicle_messages.cpp`).

### VCU-REQ-004 – Dekodierung des Antriebsumrichters
- **Typ:** funktional
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Die VCU muss auf dem zweiten CAN-Bus (500 kbit/s) die Botschaften 0x500–0x508 des OpenInverter stm32-sine (Tesla SDU) dekodieren: Spannungen, Ströme, Drehzahl, Richtung, Temperaturen, Betriebsart, Fehler, digitale Eingänge und Laufzeit.
- **Akzeptanz:** Gegeben ein Mitschnitt des Umrichters; wenn er eingespielt wird; dann stimmen die Werte unter `sdu_*` in `/api/live` mit den Parametern des Umrichters (OpenInverter-Weboberfläche) überein.
- **Abhängigkeiten:** keine
- **Umsetzung:** vorhanden (`src/comms/tesla_sdu_messages.cpp`).

### VCU-REQ-005 – Kombiinstrument für den Elektroantrieb
- **Typ:** funktional
- **Priorität:** should
- **Status:** draft
- **Anforderung:** Ist die Kombiinstrument-Anpassung aktiv, muss die VCU
  - im Drehzahlmesser die relative Antriebsleistung anzeigen: Rückwärtsgang und Neutral als feste Zeigerstellungen, Antrieb von der Mittelstellung bis Vollausschlag, Rekuperation unterhalb der Mittelstellung, ±5 % um null als Mittelstellung;
  - in der Kühlmitteltemperaturanzeige die Motortemperatur zeigen;
  - die Kühlmittelwarnung setzen, sobald Kühlkörper ≥ 80 °C oder Motor ≥ 160 °C erreicht.
  Die Anpassung lässt sich über die Oberfläche ein- und ausschalten und ist nach dem Start eingeschaltet.
- **Akzeptanz:** Gegeben die Anpassung ist aktiv; wenn der Umrichter 0 %, 50 % und 100 % Antriebsleistung sowie Rekuperation meldet; dann zeigt der Drehzahlmesser jeweils die zugeordnete Stellung, und bei 160 °C Motortemperatur leuchtet die Kühlmittelwarnung.
- **Abhängigkeiten:** VCU-REQ-001, VCU-REQ-004
- **Umsetzung:** vorhanden (`src/app/cluster_calc.cpp`); Bezugsleistung fest 348 V × 300 A (Antrieb) bzw. 100 A (Rekuperation).
- **Nutzerentscheidung 2026-10-28:** Der Schalter wird vorerst nicht gespeichert; nach jedem Start ist die Anpassung aktiv.
- **Nachweis (SIL, 2026-11-05):** `sil/tests/test_cluster_sil.py` TC-SIL-01…15 bestanden. Nicht im Fahrzeug geprüft.
- **Befund (SIL TC-SIL-02b/c):** Die Firmware wertet `sdu_seldir > 0` als Rückwärtsgang und `< 0` als Fahrt. OpenInverter und die Touch-UI definieren 1 = vorwärts, −1 = rückwärts. Klären, ob die Richtung im Fahrzeug invertiert ist oder `needleFromPercent()` korrigiert werden muss.

### VCU-REQ-006 – Verbrauchssignal für das Kombiinstrument
- **Typ:** funktional
- **Priorität:** could
- **Status:** draft
- **Anforderung:** Die VCU muss im MO5-Verbrauchssignal den tatsächlichen Energieverbrauch des Antriebs abbilden, sodass der Bordcomputer einen echten Verbrauch anzeigt. Im Stand ohne Leistungsabgabe steigt der Zähler nicht.
- **Akzeptanz:** Gegeben die Kombiinstrument-Anpassung ist aktiv; wenn eine Strecke mit bekannter Antriebsenergie (aus `sdu_udc` × `sdu_idc`) gefahren wird; dann entspricht der Verbrauch im Bordcomputer dieser Energie nach dem festgelegten Umrechnungsfaktor (± 5 %), und im Stand bleibt der Zählerstand gleich.
- **Abhängigkeiten:** VCU-REQ-005
- **Umsetzung:** Simulation: der Zähler steigt unabhängig vom Fahrzustand um 0,5 ml alle 30 ms (60 l/h) bis 60 l, danach steht 0x4E0 still bis zum Neustart (`src/app/cluster_calc.cpp`; bis 2026-12-17 20 l).
- **Nutzerentscheidung 2026-10-28:** echten Verbrauch zeigen. Die heutige Simulation erfüllt das nicht.
- **Nutzerentscheidung 2026-12-17 (Issues #24, #42):** Simulation bleibt, Grenze 60 l statt 20 l. Echter Verbrauch (Vorschlag: BMS-Energiezähler 0x420, 1 kWh = 1 l, netto) vorerst nicht.

### VCU-REQ-007 – Beschleunigungsmessung
- **Typ:** funktional
- **Priorität:** could
- **Status:** draft
- **Anforderung:** Die VCU muss die Zeiten 0–50 km/h und 0–100 km/h automatisch messen und je Disziplin den letzten und den besten Wert bereitstellen. Ein Lauf startet, wenn die Geschwindigkeit zuvor ≤ 0,5 km/h war und 1 km/h überschreitet; er endet bei 100 km/h oder bei erneutem Stillstand.
- **Akzeptanz:** Gegeben ein Geschwindigkeitsverlauf mit bekannter Zeit bis 50 und 100 km/h; wenn er eingespielt wird; dann weichen die gemeldeten Zeiten höchstens 0,1 s ab, und ein Lauf ohne vorherigen Stillstand wird nicht gewertet.
- **Abhängigkeiten:** VCU-REQ-003 (Geschwindigkeit aus 0x510)
- **Umsetzung:** vorhanden (`src/app/cluster_calc.cpp`, Anzeige Touch-UI „Stopwatch“).
- **Nutzerentscheidung 2026-10-28:** Bestwerte werden vorerst nicht gespeichert. Überholt: VCU-REQ-020 speichert sie. Seit 2026-11-14 (Review B-04): Läufe unter 1 s (0–50) bzw. 2 s (0–100) werden verworfen, ein Lauf bricht ab, wenn die Geschwindigkeit 5 km/h unter das Maximum fällt oder 0x510 fehlt; `/api/set?reset_best_times=1` löscht die Bestzeiten.
- **Nachweis (SIL, 2026-11-05):** TC-SIL-11…13 (Abweichung < 0,01 s gegen das Modell, Bestwert, fliegender Start).

### Ausgänge

### VCU-REQ-008 – Kühlmittellüfter zweistufig
- **Typ:** funktional
- **Priorität:** should
- **Status:** draft
- **Anforderung:** Die VCU muss den Kühlmittellüfter in den Stufen Aus, Stufe 1 und Stufe 2 ansteuern. Die Stufe wird automatisch aus Motor- und Kühlkörpertemperatur bestimmt (mit Hysterese). Über die Oberfläche lässt sich die Stufe manuell übersteuern und die Automatik wieder einschalten.
- **Akzeptanz:** Gegeben eine VCU am Prüfstand; wenn Stufe 0, 1 und 2 manuell gesetzt werden; dann führen die Ausgänge Stufe 1/Stufe 2 die Pegel 0/0, 1/0, 1/1, und der CAN-Bus 2 arbeitet dabei ungestört weiter. Wenn im Automatikbetrieb die Temperatur die Schwelle für Stufe 1 überschreitet; dann schaltet Stufe 1 ein und erst unterhalb der Schwelle minus Hysterese wieder aus.
- **Abhängigkeiten:** keine
- **Umsetzung:** Hand- und Automatikbetrieb in `src/drivers/coolant_fan_control.cpp` (Schwellen als Entwurf, Start im Handbetrieb), Ausgänge über `params::fan` bzw. `params::digipot` (VCU-DEC-004). Der frühere Konflikt (Stufe 1 auf GPIO7 = CAN2-CS) ist beseitigt: Stufe 1 ist in `src/board.h` nicht zugewiesen, die Lüfterausgänge bleiben bis zur Klärung abgeschaltet.
- **Nutzerentscheidung 2026-10-28:** automatisch und manuell übersteuerbar. GPIO7 ist der Chip-Select von CAN 2; der Lüfter-Pin ist falsch.
- **Offen:** Schalt- und Hysteresewerte.
- **Geändert 2026-12-16 (Nutzer):** DOUT1/2 bekommen die Kontroll-LEDs der Bedientaster (VCU-REQ-024, VCU-DEC-021). Neue Lüfterausgänge sind noch nicht festgelegt; bis dahin sind die Lüfterausgänge abgeschaltet.
- **Offen:** Ausgänge für Stufe 1/2 (DOUT3 teilt GPIO48 mit der Status-LED, DOUT4/5 GPIO37/39 mit dem EEPROM, DOUT7/8 ohne MOSFET-Modul auf der Platine).
- **Übertemperaturschutz im Handbetrieb (Review B-03, 2026-12-17):** Melden frische Umrichterdaten die Schwelle für Stufe 2 (Motor ≥ 110 °C oder Kühlkörper ≥ 65 °C, Entwurfswerte), läuft der Lüfter auch im Handbetrieb auf Stufe 2; ohne Umrichterdaten gilt die Handstufe (Prüfstand). PC-Test `coolant_fan_control.cpp`: 6/6 Fälle.

### VCU-REQ-009 – Digitales Potentiometer
- **Typ:** funktional
- **Priorität:** should
- **Status:** draft
- **Anforderung:** Die VCU muss über ein digitales Potentiometer (X9C103S, 10 kΩ) den Tankgeber des Kombiinstruments nachbilden und in 1-%-Schritten von 0 bis 100 % einstellen. Vorerst wird der Wert manuell über die Oberfläche gesetzt.
- **Akzeptanz:** Gegeben das Potentiometer am Prüfstand; wenn 0 %, 50 % und 100 % gesetzt werden; dann misst man am Schleifer ca. 0 Ω, 5 kΩ und 10 kΩ gegen das Fußende (± 20 % Bauteiltoleranz).
- **Abhängigkeiten:** keine
- **Umsetzung:** vorhanden (`src/drivers/digipot_control.cpp`, `lib/X9C103S`); Sollwert über `params::fan` bzw. `params::digipot`, Ausgabe im CAN-Task nur bei Änderung.
- **Nutzerentscheidung 2026-10-28:** Tankanzeige, vorerst manuell; Wert wird nicht gespeichert.
- **Offen:** spätere Kopplung an SoC (VCU-REQ-018); Zuordnung Prozent → Zeigerstellung der Tankanzeige.
- **Geändert 2026-11-10 (Nutzer):** GPIO5/6 (INC/UD) belegt jetzt CAN3; die Ansteuerung ist abgeschaltet (`board::DIGIPOT_ENABLED`), bis neue Pins feststehen (VCU-DEC-016).

### Oberfläche und Schnittstellen

### VCU-REQ-010 – Lokale Live-Schnittstelle
- **Typ:** Schnittstelle
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Die VCU muss alle dekodierten, berechneten und gesetzten Werte als JSON unter `GET /api/live` bereitstellen; mit `fields=` lässt sich die Antwort auf einzelne Felder beschränken. Sollwerte werden per POST mit Header `X-VCU: 1` über `/api/set`, `/api/set-ecu` und `/api/set-cluster` gesetzt (seit 2026-11-14, Review B-08); die Antwort enthält den neuen Live-Stand (mit `fields=` gekürzt).
- **Akzeptanz:** Gegeben eine laufende VCU; wenn `/api/live?fields=sdu_udc,rpm` abgerufen wird; dann enthält die Antwort genau diese Felder als gültiges JSON. Wenn `/api/set?coolant_fan_level=1` aufgerufen wird; dann meldet die Antwort `coolant_fan_level` 1.
- **Abhängigkeiten:** VCU-REQ-003, VCU-REQ-004
- **Umsetzung:** HTTP-Server `esp_http_server` mit eigenem Task, mehrere Verbindungen (VCU-DEC-023, seit 2026-12-17); Push über WebSocket `/ws` (Text-Nachricht `fields=…&period=…`, danach dasselbe JSON wie `/api/live` im Takt, 100–5000 ms), die PWA fragt nur ab, solange keine Push-Nachrichten kommen; Antworten aus der zentralen Signaltabelle `src/services/signal_table.cpp` erzeugt (VCU-DEC-007); zusätzlich `/api/signals` (Name, Typ, Gruppe, Quelle, schreibbar), `rejected` für ungültige Setzwerte, `null` statt `nan`.
- **Lücke:** Die Touch-UI fordert Felder an, die die Firmware nicht liefert (`soc`, `range_km`, Ladestecker-/Ladezustand, `cluster_trip_distance_km`) und ruft im Editor-Modus `POST /api/energy-flow-layout` auf, das es nur im Python-Testserver gibt.

### VCU-REQ-011 – Touch-Oberfläche für das Navi-Display
- **Typ:** funktional / Bedienung
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Die VCU muss eine Oberfläche für das Navi-Display mit 1024×600 Pixeln ausliefern; sie ist die einzige Oberfläche der VCU und unter `/` erreichbar. Inhalte: Startseite mit Akku- und Fahrzeugdarstellung, Energiefluss, Fahrzeug (Antrieb, Akku, Lader), Einstellungen (Ziel-Ladestand, AC-Ladestrom, Potentiometer), Belüftung, Kühlung, Kombiinstrument und Stoppuhr. Beim Start läuft ein Intro-Video von etwa 1 s. Elemente ohne Datenquelle sind als Muster gekennzeichnet und schreiben keine Werte.
- **Akzeptanz:** Gegeben ein Browser mit 1024×600; wenn `/` und jede Hauptseite geöffnet wird; dann passt der Inhalt ohne Scrollbalken, Live-Werte aktualisieren sich, und die PWA-Tests (`pwa/tests`, Playwright 1024×600) laufen ohne Fehler.
- **Abhängigkeiten:** VCU-REQ-010
- **Umsetzung:** PWA in `pwa/` (Stand 2026-10-28): Build `pwa/dist` 0,49 MB statt 18 MB, Manifest, Icons, Service Worker (nur HTTPS/localhost), gehärtete Netzwerkschicht; automatische Tests in `pwa/tests` (2026-11-14: 32 grün). Seit 2026-10-28 ist `pwa/dist` das SPIFFS-Image und die Firmware liefert die PWA unter `/` aus (VCU-DEC-012); auf Hardware nicht geprüft. Handy-UI entfernt. Die frühere Touch-UI in `data/` ist entfernt (2026-11-09); Originalbilder in `pwa/assets-src/`. Die Seite `styleTest` enthält Musterbedienelemente ohne Funktion (Fahrwerkshöhe, Lenkunterstützung, Sound, Simulationsschalter).
- **Offline (Nutzerwunsch 2026-10-29):** Auf dem Android-Radio (Chrome) startet die Oberfläche auch ohne VCU aus dem Cache, mit allen Bildern; Live-Werte zeigen dann den Verbindungsverlust. Akzeptanz: Cache einmal gefüllt, VCU aus, neu laden → alle Seiten ohne fehlendes Bild. Nachweis (emuliert, Chromium mit Flag): `pwa/tests/test_pwa.py::test_android_radio_chrome_flag_offline`. Auf dem Radio nicht geprüft.
- **Offen:** Welche Musterelemente echte Funktionen werden sollen.

### VCU-REQ-012 – CAN-Diagnose über USB
- **Typ:** Diagnose
- **Priorität:** could
- **Status:** draft
- **Anforderung:** Die VCU muss über die USB-Schnittstelle das GVRET-Protokoll sprechen, sodass SavvyCAN beide CAN-Busse mitlesen kann; gesendete Frames werden von empfangenen unterscheidbar markiert.
- **Akzeptanz:** Gegeben SavvyCAN über USB verbunden; wenn die VCU läuft; dann zeigt SavvyCAN die Frames beider Busse und die emulierten Motorsteuergeräte-Frames.
- **Abhängigkeiten:** VCU-REQ-001
- **Umsetzung:** umgesetzt 2026-10-28 (`src/services/gvret_bridge.cpp`, VCU-DEC-010): alle empfangenen und gesendeten Frames über eine Warteschlange, sobald SavvyCAN den Binärmodus aktiviert; Textlog und Textbefehle (`help`, `version`, `wifi-status`, `reset`; `src/services/serial_console.h`) auf demselben UART0, solange GVRET nicht binär ist. Nicht mit SavvyCAN geprüft.

### VCU-REQ-013 – Gültigkeit und Alter der Werte
- **Typ:** funktional / Datenqualität
- **Priorität:** must
- **Status:** draft
- **Anforderung:** Für jedes CAN-Signal muss die VCU erkennen, ob es innerhalb einer festgelegten Zeit empfangen wurde. Fehlende oder veraltete Werte werden als ungültig gekennzeichnet und weder als 0 noch als letzter Wert ausgegeben.
- **Akzeptanz:** Gegeben der Umrichter-CAN ist getrennt; wenn 1 s vergeht; dann kennzeichnet `/api/live` alle `sdu_*`-Werte als ungültig, und die Oberfläche zeigt „–“ statt 0.
- **Abhängigkeiten:** VCU-REQ-003, VCU-REQ-004
- **Umsetzung:** Firmware umgesetzt 2026-10-28 (VCU-DEC-006): Empfangszeit je Botschaft, `stale`-Liste in `/api/live`, Zeitgrenze 500 ms (Entwurf). PWA seit 2026-11-17 (Nutzer): Jeder Wert in `stale` erscheint auf allen Seiten als „--“ mit Einheit (z. B. „-- V“), auch Ein/Aus- und Enum-Werte, nie als letzte Zahl oder 0; keine graue Durchstreichung mehr. Prüfstand 2026-11-17: ohne Umrichter zeigt Engine „-- kW/V/A/rpm/%“. Test `test_missing_values_show_dash`.
- **Zeitgrenze (Nutzer 2026-12-17, Issue #32):** 5 × Zykluszeit, mindestens 500 ms (VCU-DEC-006).

### Netzwerk und Sicherheit

### VCU-REQ-014 – WLAN im Fahrzeug und zu Hause
- **Typ:** funktional
- **Priorität:** must
- **Status:** approved (Nutzerentscheidung 2026-10-28)
- **Anforderung:** Die VCU muss immer einen eigenen WLAN-Zugangspunkt bereitstellen, über den die Oberfläche erreichbar ist. Ist das Heim-WLAN erreichbar, verbindet sie sich zusätzlich damit. Der Verbindungsaufbau blockiert weder die CAN-Verarbeitung noch die Emulation.
- **Akzeptanz:** Gegeben kein Heim-WLAN in Reichweite; wenn die VCU startet; dann ist der eigene Zugangspunkt nach spätestens 5 s sichtbar und `/` erreichbar. Gegeben Heim-WLAN erreichbar; dann ist die VCU zusätzlich unter ihrer Heimnetz-Adresse erreichbar.
- **Abhängigkeiten:** VCU-REQ-002, VCU-REQ-015
- **Umsetzung:** umgesetzt 2026-10-28 (`WIFI_AP_STA`, `src/services/webinterface.cpp`, VCU-DEC-011): Zugangspunkt `eboxster` mit WPA2, Heim-WLAN nicht blockierend. Nicht auf Hardware geprüft.
- **Hinweis:** Passwort des Zugangspunkts steht in der lokalen `src/secrets.h` (zufällig erzeugt 2026-10-28).

### VCU-REQ-015 – Keine Zugangsdaten im Repository
- **Typ:** Sicherheit
- **Priorität:** must
- **Status:** approved (Nutzerentscheidung 2026-10-28)
- **Anforderung:** WLAN-Passwörter und andere Zugangsdaten dürfen nicht in versionierten Dateien stehen.
- **Akzeptanz:** `git grep` nach dem Heim-WLAN-Passwort im aktuellen Stand findet nichts; ein frischer Klon baut mit einer Vorlagedatei für die Zugangsdaten.
- **Abhängigkeiten:** keine
- **Umsetzung:** umgesetzt 2026-10-28: `src/secrets.h` (git-ignoriert), Vorlage `src/secrets.example.h`; `git grep` findet das Passwort im aktuellen Stand nicht mehr. Die Git-Historie (seit `48a13b7`) enthält es weiterhin; das Repo ist laut Nutzer privat.

### VCU-REQ-016 – Schutz der Schreibzugriffe
- **Typ:** Sicherheit
- **Priorität:** should
- **Status:** approved (Nutzerentscheidung 2026-10-28)
- **Anforderung:** Werte, die das Fahrzeugverhalten beeinflussen (emulierte Motorsteuergeräte-Signale, Warnlampen, Lüfter, Potentiometer, Ladeparameter), dürfen nur von berechtigten Geräten gesetzt werden.
- **Akzeptanz:** Gegeben ein Gerät ohne WLAN-Passwort; dann kann es sich nicht mit dem Zugangspunkt verbinden und keinen Setz-Endpunkt erreichen.
- **Abhängigkeiten:** VCU-REQ-014
- **Umsetzung:** über das WPA2-Passwort des Zugangspunkts (VCU-REQ-014). Im Heimnetz sind die Setz-Endpunkte für alle Geräte dieses Netzes erreichbar.
- **Nutzerentscheidung 2026-10-28:** Ein WPA2-Passwort am Zugangspunkt genügt; wer im WLAN ist, darf setzen. Gilt mit VCU-REQ-014 als erfüllt.

### Laden und Batterie

### VCU-REQ-017 – Ladeparameter
- **Typ:** funktional
- **Priorität:** should
- **Status:** draft
- **Anforderung:** Die VCU muss den Ziel-Ladestand (50–100 % in 5-%-Schritten) und das AC-Ladestromlimit (6–32 A in 1-A-Schritten) annehmen und beim Laden anwenden.
- **Akzeptanz:** Gegeben Ziel 80 % und 10 A; wenn geladen wird; dann überschreitet der AC-Strom 10 A nicht, und das Laden endet bei 80 %.
- **Abhängigkeiten:** VCU-REQ-018
- **Umsetzung:** teilweise. Werte lassen sich in der Touch-UI setzen und werden begrenzt (`src/services/webinterface.cpp`). Seit 2026-12-17 (Issue #23) sendet die VCU sie in 0x43A Byte 2 (Ziel %) und Byte 3 (Strom A) an den Zombie-Slave; der wertet sie noch nicht aus (eBoxster#57), daher wirken sie noch auf kein Ladegerät.
- **Nutzerentscheidung 2026-10-28:** Werte werden vorerst nicht über einen Neustart gespeichert.
- **Geändert 2026-11-10 (Nutzer):** Werte bleiben über einen Neustart erhalten (VCU-REQ-020).

### VCU-REQ-018 – Batterie- und Ladedaten
- **Typ:** Schnittstelle
- **Priorität:** should
- **Status:** draft
- **Anforderung:** Die VCU muss über einen eigenen, dritten CAN-Bus Ladestand (SoC), Batteriespannung, Batteriestrom, Ladestecker verbunden, Ladeart und Ladeleistung von BMS und Ladegerät empfangen und in der Oberfläche anzeigen.
- **Akzeptanz:** Gegeben BMS und Ladegerät am Bus; wenn geladen wird; dann liefert `/api/live` SoC, Batteriestrom und Steckerstatus mit gültigem Alter, und die Startseite zeigt sie an.
- **Abhängigkeiten:** VCU-REQ-013
- **Umsetzung:** CAN0 (TWAI, ACAN_ESP32, TX GPIO20 / RX GPIO19) hängt mitlesend am Bus von TeensyBMS, Zombie-Slave und Tesla-DC/DC (VCU-DEC-018). Codec `src/comms/battery_messages.cpp` nach `documentation/ZombieSlave_teensybms_dcdc_mvcu.dbc` (0x41A–0x41E, 0x437–0x439, 0x210, CRC-Prüfung); Felder `battery_*`, `heater_*`, `dcdc_*` in `/api/live`. Ladestand, Spannung, Strom, Ladeleistung und „lädt“ (Zustand CHARGE) kommen vom Bus; **Ladestecker und Ladeart fehlen** (nur intern im Zombie-Slave, an eBoxster Master gemeldet 2026-11-10). Die Touch-UI erwartet andere Feldnamen (`soc`, `range_km`, …).
- **Nutzerentscheidung 2026-10-28:** eigener dritter CAN-Bus (zusätzlicher Controller nötig).
- **Offen:** Steckerstatus und Ladeart vom Zombie-Slave; ob die Reichweite in der VCU berechnet wird. Prüfstand 2026-11-10: alle Werte aus Stick-Frames korrekt, Frames mit falscher CRC verworfen.

### Sonstiges
- **Erweitert 2026-12-16 (Nutzer, Issue #2):** Die VCU dekodiert die Schützdiagnose 0x41F des TeensyBMS (Managerzustand, Positiv- und Vorladeschütz mit Zustand und DTC, Negativschütz, Rückmeldungen, Versorgung) mit Empfangsüberwachung (500 ms). Die Battery-Seite zeigt sie als Zeile „Contactor detail“, ohne Empfang „--“. Prüfstand: Felder in `/api/live`; Empfang eines echten 0x41F-Frames nicht geprüft (CAN0 nicht am Prüfstand).

### VCU-REQ-019 – Betriebsanzeige
- **Typ:** Diagnose
- **Priorität:** could
- **Status:** draft
- **Anforderung:** Die eingebaute RGB-LED blinkt im Betrieb grün mit 1 Hz und geringer Helligkeit, solange die Hauptschleife läuft.
- **Akzeptanz:** Sichtprüfung nach dem Start.
- **Abhängigkeiten:** keine
- **Umsetzung:** vorhanden (Dienst-Task in `src/services/webinterface.cpp`, 10 % Helligkeit).

### VCU-REQ-020 – Dauerhaft gespeicherte Einstellungen
- **Typ:** funktional
- **Priorität:** should
- **Status:** implemented
- **Anforderung:** Die VCU muss Ziel-Ladestand, AC-Ladestromlimit, Lüftermodus mit manueller Stufe, die Bestzeiten 0–50 und 0–100 km/h sowie die Nadelkalibrierung und die kritischen Temperaturen (seit 2026-11-16) im EEPROM speichern und nach einem Neustart wiederherstellen. Gespeichert wird nur bei einer Änderung; ein beschädigter Datensatz darf nicht geladen werden.
- **Akzeptanz:** Gegeben geänderte Werte; wenn die VCU neu startet; dann gelten die geänderten Werte. Ohne Änderung schreibt die VCU nicht ins EEPROM. Ohne gültigen Datensatz gelten die Standardwerte.
- **Abhängigkeiten:** VCU-REQ-008, VCU-REQ-017; VCU-DEC-017
- **Umsetzung:** `src/services/persistence.cpp` mit `persistent_data_storage.h` (aus TeensyVCU) auf dem AT24C256 (`src/drivers/eeprom_at24c.cpp`). Prüfstand 2026-11-10: Speichern, Laden nach Reset, Umlauf über 16 Slots, kein Schreiben ohne Änderung.
- **Nutzerentscheidung 2026-11-10:** Inhalt Ladeparameter, Bestzeiten, Lüftermodus. 2026-11-16: dazu Nadel- und Temperaturkalibrierung; „Auf Standard zurücksetzen“ stellt die Firmware-Werte wieder her.

### VCU-REQ-021 – Heizung per CAN
- **Typ:** funktional
- **Priorität:** could
- **Status:** implemented
- **Anforderung:** Die VCU muss als mVCU die Heizungsanforderung (0x43A `Heater_CloseRequest`) alle 100 ms mit fortlaufendem Zähler und CRC an den Zombie-Slave senden. Die Anforderung ist nach dem Start aus und wird über `/api/set?heater_request=0|1` (Testseite `/io`) gesetzt; sie wird nicht gespeichert.
- **Akzeptanz:** Gegeben CAN0 am Bus; wenn `heater_request=1` gesetzt wird; dann sendet die VCU 0x43A mit Byte 0 = 1, gültiger CRC und lückenlosem Zähler alle 100 ms, und der Zombie-Slave meldet `Heater_CanContactorRequest` = 1 in 0x439. Ohne Senden der VCU fällt die Anforderung nach 500 ms weg.
- **Abhängigkeiten:** VCU-REQ-018; VCU-DEC-018
- **Umsetzung:** `encodeHeaterControl()` in `src/comms/battery_messages.cpp`, gesendet in `updateOutputs()` (`src/main.cpp`). Prüfstand 2026-11-10: 0x43A von CAN1 empfangen, CRC fehlerfrei, Byte 0 folgt der API; Reaktion des Zombie-Slave nicht geprüft (nicht am Prüfstand).
- **Nutzerentscheidung 2026-11-10:** Heizung auf einer Testseite per CAN schaltbar.
- **Erweitert 2026-12-16 (Nutzer):** Die Anforderung wird auch über Bedientaster 1 gesetzt und gelöscht (VCU-REQ-024). 0x43A Byte 0 Bit 1 trägt den Stecker-Override (Vorschlag an das übergeordnete Projekt, VCU-DEC-021).

### VCU-REQ-022 – Engineering-Seite mit allen Signalen
- **Typ:** funktional / Bedienung
- **Priorität:** should
- **Status:** implemented (Nutzerwunsch 2026-11-12)
- **Geändert 2026-11-16 (Nutzer):** Die Seite „Signals“ ist aufgelöst. Im Engineering-Modus zeigen Engine, Battery, Charger und Vehicle unter den normalen Zeilen alle übrigen Signale ihrer Gruppe; Zombie-Slave (inkl. Heizung, Stecker) und DC-DC haben eine eigene Seite (Steckersymbol); CAN-Diagnose (mit Klartextnamen), Wi-Fi/System, Emulation und Nadel liegen auf der Seite ECU (Brain-Symbol). Jeder Wert erscheint auf genau einer Seite (`pwa/src/js/signals.js`, Test `test_every_field_on_one_engineering_page`). Einstellwerte (Nadel, Emulation, Ladeparameter) öffnen Popups im Stil von „Target charge“.
- **Anforderung:** Im Engineering-Modus muss die Touch-Oberfläche eine Seite „Signals“ anbieten, die jeden Wert der Live-Schnittstelle mit seinem API-Namen, Wert und Einheit zeigt, nach Kategorien gegliedert: Fahrzeug (CAN1 und DME-Sendung), Antrieb (CAN2), Akku (CAN0 einschließlich Heizung) und VCU (interne Funktionen, CAN-Diagnose, Systemstatus). Neue Signale der Firmware erscheinen ohne Änderung der Oberfläche. Ohne Engineering-Modus ist die Seite nicht erreichbar.
- **Akzeptanz:** Gegeben die VCU (oder der Testserver) und der Engineering-Modus; wenn die Seite „Signals“ geöffnet wird; dann erscheint jeder Name aus `/api/signals` und jedes weitere Feld aus `/api/live` genau einmal in genau einer Kategorie, ein veralteter Wert (in `stale`) ist erkennbar markiert, abgefragt werden nur die Werte der angezeigten Kategorie, und ohne Engineering-Modus ist das Symbol ausgeblendet.
- **Abhängigkeiten:** VCU-REQ-010, -011, -013
- **Hinweis:** Bezeichnungen und Kategorien folgen `documentation/signalliste.md`; keine CAN-IDs in der Oberfläche.
- **Umsetzung:** `pwa/src/js/signals.js` (Katalog aus `/api/signals` und einer vollständigen `/api/live`-Abfrage, Kategorie aus der Firmware-Gruppe, Einheit aus dem Namensende), eingehängt in `pwa/src/js/app.js`; Tabs Vehicle/Drive/Battery/VCU, Untertitel = Kategorie, veraltete Werte grau durchgestrichen. Testserver liest die Signaltabelle aus der Firmware-Quelle (`pwa/tools/mock_api.py`).

### VCU-REQ-023 – Verlaufsdiagramm beim Antippen eines Werts
- **Typ:** funktional / Bedienung
- **Priorität:** should
- **Status:** implemented (Nutzerwunsch 2026-11-15, Befund Testfahrt 2026-11-14; umgesetzt 2026-11-17)
- **Anforderung:** Tippt der Nutzer auf einen Zahlenwert der Touch-Oberfläche, muss ein Diagramm mit dem Verlauf dieses Werts seit dem Öffnen der Seite erscheinen; es aktualisiert sich mit jeder Abfrage und lässt sich wieder schließen. Werte mit Bedienelement (z. B. Regler) öffnen stattdessen ihr Bedienelement.
- **Akzeptanz:** Gegeben die Touch-Oberfläche auf dem Navi-Display (Chrome) mit laufender VCU; wenn ein Zahlenwert ohne Bedienelement angetippt wird; dann erscheint innerhalb von 1 s ein Diagramm dieses Werts, das bei jeder neuen Abfrage einen Punkt ergänzt, und es schließt sich per Schließen-Schaltfläche.
- **Befund 2026-11-14:** Auf dem Radio öffnet das Antippen keine Diagramme mehr. Ursache: Die Seiten im Porsche-Stil banden den Diagrammcode nur für „Battery power“ an.
- **Umsetzung 2026-11-17:** Jede Zahlenzeile ohne eigenes Menü (Fahrzeugseiten, Engineering-Signale) öffnet beim Antippen das Diagramm bildschirmfüllend mit Schließen-Knopf; fehlende Werte werden nicht eingezeichnet (`openValueChart` in `pwa/src/js/app.js`). Test `test_value_tap_opens_graph`; auf dem Radio noch nicht geprüft.
- **Abhängigkeiten:** VCU-REQ-010, -011

### VCU-REQ-024 – Bedientaster für Heizung und Stecker-Override
- **Typ:** funktional / Bedienung
- **Priorität:** should
- **Status:** approved (Nutzer 2026-12-16)
- **Anforderung:** Die VCU muss zwei Porsche-Taster (Heckscheibenheizung, je Kontakt EIN und AUS, Kontroll-LED) auswerten. Jeder Taster führt einen internen Merker: EIN setzt ihn, AUS löscht ihn; nach dem Start sind beide Merker aus und werden nicht gespeichert. Die Kontroll-LED jedes Tasters kennt die Zustände aus, an, langsam blinkend und schnell blinkend.
  - Taster 1 schaltet die Heizungsanforderung (VCU-REQ-021). Die LED blinkt langsam, solange Anforderung und gemeldeter Schützzustand nicht übereinstimmen, leuchtet bei bestätigt geschlossenem Schütz und ist bei bestätigt offenem Schütz aus. Fehlt die Bestätigung länger als 5 s oder meldet der Zombie-Slave einen Heizungsfehler, blinkt sie schnell.
  - Taster 2 schaltet den Stecker-Override des Zombie-Slave; die LED leuchtet, solange der Merker gesetzt ist.
- **Akzeptanz:** Gegeben die VCU mit angeschlossenen Tastern. Wenn EIN von Taster 1 betätigt wird, dann ist `heater_request` = 1 und die LED blinkt langsam; meldet der Zombie-Slave das Schütz geschlossen, leuchtet sie dauerhaft; bleibt die Meldung 5 s aus, blinkt sie schnell. Wenn AUS betätigt wird, ist `heater_request` = 0, die LED blinkt bis zur Meldung „offen“ und erlischt dann. Wenn EIN/AUS von Taster 2 betätigt wird, folgt `charge_plug_override` und Bit 1 von 0x43A Byte 0, die LED leuchtet bzw. ist aus. Ein Prellen des Kontakts (< 30 ms) ändert nichts. Merker und Rohzustände der Kontakte sind in `/api/live` sichtbar.
- **Abhängigkeiten:** VCU-REQ-008, -021; VCU-DEC-018, -021
- **Hinweis:** Taster-Belegung (Stromlaufplan 986 Modell '00, Blatt 6): 1 EIN, 2 AUS, 3 Kathode Suchbeleuchtung, 4 +12 V (Verbraucherabschaltung), 5 Kathode Kontroll-LED. Die Kontakte liefern +12 V, die LED leuchtet, wenn Pin 5 nach Masse geschaltet wird.
- **Umsetzung:** Klasse `PanelButton` (`src/drivers/panel_button.*`: Entprellung 30 ms, Merker, LED-Modi 1 Hz/4 Hz), Logik in `src/app/panel_controls.*` (alle 10 ms aus `loop()`), Bit 1 in `encodeHeaterControl()`, Signale der Gruppe `panel` in `/api/live`, `/api/set?charge_plug_override=0|1`. 0x43A wird zusätzlich auf GVRET-Bus 4 gespiegelt. Prüfstand 2026-12-16 (GVRET): Byte 0 = 0/2/3/0 für aus/Override/Override+Heizung/aus, CRC und 100-ms-Takt korrekt; Heizungs-LED Modus 2 (langsam), nach 5 s ohne 0x439 Modus 3 (schnell); Override-LED Modus 1. Taster selbst nicht angeschlossen, Eingänge nicht geprüft.
- **Offen:** Auswertung von Bit 1 in 0x43A durch die Zombie-Firmware (übergeordnetes Projekt); Pegel der DIN5–8-Optokoppler (aktiv high oder low) am Prüfstand bestätigen; Rückmeldung des Heizungsschützes fehlt bis eBoxster#60 gelöst ist.

### VCU-REQ-025 – Trip-Rechner seit Start und gesamt
- **Typ:** funktional / Bedienung
- **Priorität:** should
- **Status:** approved (Nutzer 2026-12-16, Issue #41)
- **Anforderung:** Die VCU muss zwei Trips führen: „seit Start“ und „gesamt“. Beide zählen Strecke, Fahrzeit, Durchschnittsgeschwindigkeit, Netto-Energie, rekuperierte Energie und Durchschnittsverbrauch im selben Takt.
  - „Seit Start“ beginnt bei null, wenn die VCU startet oder der vom Zombie-Slave gemeldete Fahrzeugzustand SLEEP verlässt.
  - „Gesamt“ zählt über Neustarts weiter, bis der Nutzer ihn zurücksetzt; die VCU speichert ihn spätestens alle 60 s und beim Anhalten im EEPROM.
  - Strecke = Zuwachs des Kilometerzählers des Kombis (1 km Auflösung). Fahrzeit = Zeit mit mehr als 1 km/h (ABS-Referenzgeschwindigkeit). Durchschnittsgeschwindigkeit = Strecke ÷ Fahrzeit.
  - Energie aus den Energiezählern des TeensyBMS (0x420, Differenz der Zähler je Frame; fällt ein Zähler, ist das BMS neu gestartet und die neuen Werte zählen selbst; Issue #46). Während der Zombie-Slave CHARGE meldet, zählt die Änderung nicht (der Zähler „Charged“ enthält das Ladegerät). Ohne empfangenes 0x420 sind die Energiewerte leer.
- **Akzeptanz:** Gegeben die VCU mit Fahrzeug-CAN. Wenn der Kilometerzähler (0x520 Slot 0) um 1 steigt, dann steigen beide Strecken um 1 km. Wenn die Referenzgeschwindigkeit über 1 km/h liegt, zählt die Fahrzeit, darunter nicht. Nach einem Neustart sind „seit Start“ = 0 und „gesamt“ höchstens 60 s Fahrt hinter dem Stand vor dem Neustart. Nach „Gesamt zurücksetzen“ ist „gesamt“ = 0, auch nach einem Neustart. Ohne BMS-Energiezähler zeigt die Oberfläche bei Energie und Verbrauch „--“.
- **Abhängigkeiten:** VCU-REQ-020; VCU-DEC-017, -022
- **Umsetzung:** `src/app/trip_computer.*` (alle 100 ms aus `updateOutputs()`), Speicherung `src/services/trip_storage.h` (Web-Task), Signale `trip_*`/`trip_total_*`, `/api/set?trip_reset=1`. Prüfstand 2026-12-16: Felder in `/api/live`, Energie `null`; Reset gespeichert und nach Neustart geladen (`[TRIP] total loaded … seq 1`). Zählen von Strecke und Fahrzeit nicht geprüft (kein Fahrzeug-CAN am Prüfstand).
- **Energie (Issue #46, 2026-12-17):** `EnergyCounterTracker` (`src/app/energy_counter_tracker.h`), 0x420 in `decodeBattery()` mit CRC, Empfangsüberwachung 2,5 s. PC-Test mit dem echten Decoder: Fahrt mit Reku und BMS-Neustart während des Trips ohne Verlust und ohne Doppelzählung (Abweichung 0,00 kWh), falsche CRC verworfen. Empfang im Auto offen (TeensyVCU@995d873).

### VCU-REQ-026 – Trip-Seite der Oberfläche
- **Typ:** Bedienung
- **Priorität:** should
- **Status:** approved (Nutzer 2026-12-16)
- **Anforderung:** Die Trip-Seite zeigt in zwei Tabs „Since start“ und „Total“ (Nutzer 2026-12-18) je Strecke, Fahrzeit, Durchschnittsgeschwindigkeit, Durchschnittsverbrauch, Netto-Energie und rekuperierte Energie (ohne „Energy out“) und bietet im Tab „Total“ „Gesamt zurücksetzen“ mit Bestätigung.
- **Akzeptanz:** Die Seite zeigt beide Blöcke mit diesen Zeilen; „Energy out“ fehlt; nach „Reset“ im Bestätigungsdialog sendet die Oberfläche `trip_reset=1`.
- **Abhängigkeiten:** VCU-REQ-011, -025

### VCU-REQ-027 – Fehlerspeicher mit Freeze Frame und Meldung
- **Typ:** funktional / Diagnose
- **Priorität:** should
- **Status:** approved (Nutzer 2026-12-18, Issue #61)
- **Anforderung:** Die VCU erkennt Warnungen und Fehler von BMS, Umrichter, DC/DC, Heizung, Zombie-Slave und CAN-Bussen selbst (auch ohne Display; Zustand mindestens 1 s) und speichert sie mit Freeze Frame (Geschwindigkeit, SoC, Akkuspannung und -strom, Zellspannung und -temperatur min/max, Umrichter- und Motortemperatur, Zwischenkreisspannung, Fahrzeugzustand, Gesamtstrecke) dauerhaft (64 Einträge, der älteste wird überschrieben). Derselbe Code in derselben Fahrt (Start der VCU) erhöht nur Zähler und letzte Zeit. Die Oberfläche zeigt den Speicher als Liste (neueste oben) mit Erklärungstext je Code, exportiert ihn als Datei und löscht ihn nach Bestätigung. Beim Auftreten erscheint ein Overlay über dem Menü: Fehler bei jedem neuen Auftreten, dieselbe Warnung höchstens einmal je Fahrt; es schließt mit X oder Tippen daneben. Die Oberfläche übergibt der VCU die Uhrzeit.
- **Akzeptanz:** Gegeben ein BMS-Zellwarnbit für 2 s; dann steht ein Warnungseintrag mit Freeze Frame in `/api/faults`, und das Overlay erscheint einmal. Nach einem Neustart ist der Eintrag noch da; ein erneutes Auftreten in der neuen Fahrt ergibt einen neuen Eintrag. Nach „Löschen“ ist die Liste leer.
- **Abhängigkeiten:** VCU-REQ-010, -011, -013, -020
- **Umsetzung:** Firmware `src/app/fault_log.cpp`, `src/services/fault_storage.h` (VCU-DEC-025), `/api/faults`, `/api/faults-clear`, `/api/set?clock_epoch=`; Codes in `fault_log.h`. PWA: vierter Tab „Faults“ im Energiefluss-Bereich und Overlay (`pwa/src/js/pages/faults.js`), Texte je Code in `pwa/src/js/faults.js` (englisch wie die UI). Tabelle aller Codes: `documentation/fault_codes.md`.

