# esp32VCU – Fahrzeugsteuergerät für den elektrifizierten Porsche 986

Die VCU ersetzt das Motorsteuergerät auf dem Fahrzeug-CAN, liest den Antriebsumrichter (Tesla SDU mit OpenInverter), passt das Kombiinstrument an den E-Antrieb an, steuert Kühlmittellüfter und Tankanzeige und liefert die Touch-Oberfläche für das Navi-Display (1024×600).

- Anforderungen: [requirements/REQUIREMENTS.md](requirements/REQUIREMENTS.md) · Entscheidungen: [requirements/DECISIONS.md](requirements/DECISIONS.md) · Tests: [requirements/TESTPLAN.md](requirements/TESTPLAN.md)
- Architektur: [documentation/architecture.svg](documentation/architecture.svg) · CAN-Signale: [documentation/can_messages.md](documentation/can_messages.md) · Porsche 986: [documentation/porsche_986_messages.md](documentation/porsche_986_messages.md) (Spiegel der DBC, `tools/generate_can_md.py`)

## Hardware
ESP32-S3-DevKitC-1 (8 MB), 3× MCP2515 an einem SPI-Bus (CAN1 Fahrzeug, CAN2 Umrichter, CAN3 Reserve), TWAI als CAN0 (Bus von TeensyBMS, Zombie-Slave und DC/DC, TX GPIO20, RX GPIO19), X9C103S (Tankgeber, zurzeit ohne Pins), AT24C256-EEPROM (I2C, SCL GPIO39, SDA GPIO37, Adresse 0x50; Ladeparameter, Lüftermodus und Bestzeiten bleiben über einen Neustart erhalten, VCU-REQ-020), zwei Lüfterrelais an DOUT1/DOUT2 (GPIO21/GPIO47), RGB-LED (blinkt grün/gelb/rot nach Zustand). Pinbelegung: [src/board.h](src/board.h).

Terminierung: CAN0 hat **keinen** 120-Ω-Abschlusswiderstand auf der Platine; CAN1 bis CAN3 sind je per Jumper zuschaltbar.

## Aufbau
| Ordner | Inhalt |
|---|---|
| `src/` | Firmware: `main.cpp` zeigt den Ablauf (Empfang aller Busse in `loop()`, ECU-Task alle 10 ms, VCU-DEC-015/-020); `app/` Kombi, `comms/` CAN-Codecs, `drivers/` Hardware (CAN-Manager mit öffentlicher Schnittstelle `canmanager_api.h`: Empfangsüberwachung, `params::can`), `services/` Webserver, Signaltabelle, GVRET, Log, serielle Befehle |
| `pwa/` | Touch-UI als PWA, Build und Tests ([pwa/README.md](pwa/README.md)) |
| `documentation/` | CAN-Signale, DBC-Dateien, Architekturbild, Protokoll |
| `tools/` | `canivore_py_test_tool/` (Submodul: CAN-Tests über den CANable-Stick, Start mit `tools\can_test.cmd`), `vcu_log.py` (Textlog/[DIAG] von COM10), `vcu_cmd.py` (serielle Befehle, Reset über RTS), `gvret_listen.py` (GVRET je Bus mitlesen, Sequenz/CRC), `savvy_csv_to_asc.py` (SavvyCAN-Log → ASC für die Wiedergabe), `pio_build_info.py` (aktuelles Build-Datum), `generate_can_md.py` (DBC → Markdown: Porsche 986 und VW PQ) |
| `documentation/can_logs/` | Mitschnitte: Stand am 986 (Fahrzeugbus), Fahrt mit Tesla SDU (SavvyCAN-CSV) |

## Build und Flashen
```bash
copy src\secrets.example.h src\secrets.h   # einmalig, Zugangsdaten eintragen
python pwa/tools/build.py                   # PWA nach pwa/dist
platformio run -e esp32s3                              # Firmware
platformio run --target upload --upload-port COM10     # Firmware flashen
platformio run --target uploadfs --upload-port COM10   # PWA ins SPIFFS
```
`platformio` liegt unter `%USERPROFILE%\.platformio\penv\Scripts\platformio.exe` (nicht im PATH), z. B. `C:\Users\Win11 Pro\.platformio\penv\Scripts\platformio.exe run --target upload --upload-port COM10`. COM10 ist UART0 des Boards (CH343). Der Firmware-Upload schreibt das SPIFFS nicht: Nach Änderungen an `pwa/src` sind `build.py` und `uploadfs` nötig, sonst liefert das Board die alte Oberfläche aus. Firmware-Version: `APP_VERSION` in `platformio.ini`.

PlatformIO aus PowerShell oder cmd starten, nicht aus Git Bash: Das Werkzeug-Setup der Plattform (`idf_tools.py`) bricht unter MSYS mit „MSys/Mingw is not supported“ ab, danach fehlt esptool.

**Bekanntes Problem (Windows, pioarduino 55.03.37):** Der Compiler `toolchain-xtensa-esp-elf` landet mit einer Ordnerebene zu viel (`xtensa-esp-elf/bin`). Abhilfe am 2026-10-28: Inhalt von `%USERPROFILE%\.platformio\tools\toolchain-xtensa-esp-elf\xtensa-esp-elf\` flach nach `...\packages\toolchain-xtensa-esp-elf\` kopiert, `package.json` und `.piopm` dazu.

**Bekanntes Problem (gemeinsamer Paketordner):** Andere Projekte mit `espressif32@6.x` installieren das alte Arduino-Framework 2.0.17 nach `%USERPROFILE%\.platformio\packages\framework-arduinoespressif32`. pioarduino braucht 3.3.7 und bricht dann mit `TypeError … NoneType` in `arduino.py` ab. Abhilfe am 2026-12-16: alten Ordner in `framework-arduinoespressif32@3.20017.241212+sha.dcc1105b` umbenannt, der nächste Build installiert 3.3.7. Meldet der Build „Failed to install Python dependencies into penv“, ist meist ein Paket in `penv\Lib\site-packages` defekt oder von laufenden „PIO Home“-Prozessen gesperrt: Prozesse beenden, Paket mit `penv\Scripts\python.exe -m pip install --force-reinstall` neu installieren.

## Schnittstellen
- `GET /` – Touch-UI (PWA)
- `GET /api/live[?fields=a,b]` – alle Werte; `stale` listet veraltete Felder
- `GET /api/signals` – Signalliste mit Typ, Quelle, Schreibrecht
- `GET /io` – Testseite für Ausgänge: Lüfterstufen, Tankanzeigen-Poti, Heizung per CAN (0x43A an den Zombie-Slave)
- `GET /can` – schlanke Testseite: Status, Zähler und Einstellungen aller CAN-Busse und der ECU-Task (`params::can`, Felder `can_*`, `can0_…can3_*`, `ecu_*` in `/api/live`)
- `POST /api/set?…` (Header `X-VCU: 1`, sonst 403; Review B-08) – Ladeparameter, Heizung (`heater_request=0|1`), Lüfter (`coolant_fan_level`, `coolant_fan_mode=auto|manual`), Poti, `rpm`/`coolant`/`oil` (Overrides)
- `POST /api/set-ecu?…` – schreibbare Motorsteuergerät-Signale; `auto` hebt einen Override auf
- `POST /api/set-cluster?activated=0|1`; `/api/set?reset_best_times=1` löscht die Bestzeiten
- WLAN: Zugangspunkt `eboxster` (http://192.168.4.1/) und Heimnetz aus `secrets.h` (Hostname `eboxster-vcu`, IP mit `vcu_cmd.py wifi-status`); Sendeleistung 8,5 dBm (mit voller Leistung scheiterte der Handshake mit dem Heimnetz)
- UART0 (COM10, 1 000 000 Baud, fest vorgegeben durch SavvyCAN): Textlog (`[VERSION]`, `[WIFI]`, `[DIAG]` jede Sekunde) und Befehle `help`, `version`, `wifi-status`, `wifi-scan`, `can0-status`, `can0-send`, `can0-pintest`, `eeprom-test`, `reset` (`tools/vcu_cmd.py`). Sobald SavvyCAN GVRET auf binär schaltet (0xE7), nur noch GVRET bis zum nächsten Reset; SavvyCAN-Bus 0–3 = CAN0–CAN3, Bus 4 = von der VCU gesendet (VCU-DEC-010). Der native USB-Port entfällt (GPIO19/20 = CAN0).

## Offene Punkte
Stand 2026-11-13, nach Priorität. Details in requirements/REQUIREMENTS.md, requirements/DECISIONS.md und [documentation/signalliste.md](documentation/signalliste.md) (Abschnitt 10).

**Fahrtest 2026-12-12 und Logs 2026-11-19** (Nutzer im Auto; Auswertung mit `tools/can_log_tool.py`, DBC-Befunde in Commit 58f794e). Übergeordnete Issues in Modellfan/eBoxster: [#58](https://github.com/Modellfan/eBoxster/issues/58) BMS-Energiezähler, [#59](https://github.com/Modellfan/eBoxster/issues/59) BMS verliert Module, [#60](https://github.com/Modellfan/eBoxster/issues/60) Zombie 0x438/0x439, [#61](https://github.com/Modellfan/eBoxster/issues/61) Zombie ERROR, [#62](https://github.com/Modellfan/eBoxster/issues/62) SDU-Konfiguration, [#63](https://github.com/Modellfan/eBoxster/issues/63) Pedal 100→0 %, [#64](https://github.com/Modellfan/eBoxster/issues/64) ASR-Momentenanforderung, [#65](https://github.com/Modellfan/eBoxster/issues/65) offene 986-DBC-Punkte, [#66](https://github.com/Modellfan/eBoxster/issues/66) Firmware-Dekodierung an die korrigierte DBC.
- **Akku – Sicherheit:** BMS-Gesamtspannung zu niedrig (Nutzer: ~200 V, Umrichter 300 V). Log fahrt1: bis 42 s BMS = SDU − 2 V, ab 48 s BMS = SDU − 46 V (etwa ein Modul), zugleich `BMS_State` FAULT und `DTC_BMS_PACK_FAULT` (49,4 s), fahrt2 zusätzlich `DTC_BMS_SHUNT_FAULT` bei −414 A. Das BMS verliert vermutlich Module. Im Fehlerzustand erlaubt es 50 A Entladen, der Umrichter zieht bis ~400 A; Grenzen werden nicht umgesetzt (bleibt so, Nutzer 2026-11-22).
- **Umrichter (SDU-Konfiguration):** `pot`/`pot2` (0x503) und `regenpreset` (0x504) sind in allen Logs 0, `potnom` läuft (−90…58 %); Daten fehlen in der CAN-Belegung des Umrichters. `uaux` konstant 16,4 V. `lasterr` = 12 (PWMSTUCK) seit fahrt1; Bedeutung von `lasterr` = 0 in der Enum-Tabelle von can_messages.md prüfen.
- **Vollgas:** Pedalwert springt von 100 % auf 0 % (Ursache offen, 0x503/potnom prüfen).
- **Fahrtrichtung:** vorwärts meldet der Umrichter `seldir` = −1 und `din_reverse` an; die Oberfläche zeigt Vorwärts als Rückwärts.
- **Verbrauch:** Die Emulation (~60 L/h) erreicht nach ~20 min die 20-L-Grenze, danach steht 0x4E0 still (fahrt2, Kombi ~11 720 µl); zurück nur per Neustart. Nutzer 2026-11-22: Grenze bleibt; nach Beobachtung erneut entscheiden.
- **Zombie-Slave:** 0x438 (Ladeleistung) und 0x439 (Heizung) fehlen in allen Logs, deshalb keine Heizungswerte; 0x43A der VCU erscheint nicht im GVRET-Mitschnitt. DC/DC-Werte erschienen im Auto erst nach einer Weile (Wackelkontakt?). Unbekannt auf CAN0: 0x500 alle 1,1 s, 0x620/0x7DE beim Start (vermutlich OpenInverter-Bootloader).
- **Firmware an die neue DBC anpassen (wartet auf OK):** 0x4A1 Gierrate/Beschleunigung falsch dekodiert (sind Radimpulse), Querbeschleunigung 0x1A0 Byte 7, Kilometerstand 0x520, 0x510 Bit 14 (Geschwindigkeit ~−4100 km/h in der ersten Sekunde), Lenkwinkel vorzeichenbehaftet (heute Mitte −720, Anschlag ~1200). Gesendete 0x280/0x289/0x298 an das Original-DME angleichen (DBC #6, #14; nur mit Mitschnitt). ASR-Momentenanforderung (0x1A0 Byte 4/5, bis 34 %) wird ignoriert – Sicherheitsentscheidung offen.
- **Touch-UI:**
  - Stecker-Symbol blinkt im Stand (alte Ersatzregel Stillstand + SDU-Strom < −1 A); Korrektur 2fecdad seit 2026-12-16 auf der VCU (Prüfstand), im Auto prüfen.
  - Live-Werte nur 1 Hz (`createPoller` 1000 ms); auf den Fahrseiten 200–250 ms prüfen.
  - Engine: Motordrehzahl und Aux Voltage nur noch im Engineering-Modus, „Last error“ in der Liste, doppelte SDU-Felder entfernt (503bf85; seit 2026-12-16 auf der VCU, `/api/live` ohne die Alias-Felder geprüft).
  - Battery: Zellspannung/-temperatur öffnen kein Diagramm; Diagramm für den Min-Wert (oder BMS-Durchschnitt, nicht selbst rechnen).
  - Vehicle: nur Außentemperatur plus Fahrdaten; Gang (emuliert), Blinker, PSM-Lampe, Handbremse, Bremslicht entfernen. Geschwindigkeit zeigt im Stand 0,2 km/h.
  - Trip ohne GPS: Strecke seit Start, Energie/Verbrauch aus BMS; Lap ausblenden; Acceleration bleibt.
  - Energie seit Start (kWh) gibt es auf keinem Bus: `BMS_RemainingEnergy` (0x41E) ist in allen Logs 0, `BMS_AverageEnergyPerHour` ist eine Leistung. Backlog (Nutzer 2026-12-12): Zähler im TeensyBMS ergänzen oder in der VCU aus Leistung integrieren (SDU U·I; BMS-Spannung derzeit zu niedrig). fahrt2: ∫ BMS_PackPower ≈ 2,7 kWh in 17 min.
  - Trip-Seite angelegt (Nutzer 2026-12-12): Distance, Driving time, Average consumption, Net energy, Energy out, Energy recuperated; zeigt „--“, bis die Firmware `trip_distance_km`, `trip_duration_s`, `trip_consumption_kwh_100km`, `trip_energy_net_kwh`, `trip_energy_out_kwh`, `trip_energy_regen_kwh` sendet. **Backlog BMS (TeensyBMS, übergeordnetes Projekt):** Energiezähler am Shunt getrennt nach Entladen (raus) und Laden/Rekuperation (rein), netto = raus − rein, über CAN0 senden; Rücksetzen bzw. Bezug auf Tripbeginn (Zündung) mit der VCU abstimmen, weil das BMS länger als die Zündung laufen kann.
  - Trip-Durchschnittsverbrauch (Konzept, Nutzer 2026-12-12, noch nicht bestätigt): Strecke und Energie zählt die VCU im selben Fenster, damit nichts auseinanderläuft. Tripbeginn = Zündung an; einen KL15-Eingang hat die VCU nicht, Ersatz: Fahrzeug-CAN (0x1A0/0x510 vom ABS bzw. Kombi) kommt nach mindestens X s Pause wieder (986start: CAN1 ab 14,7 s, VCU lief schon). Strecke aus den Radimpulszählern 0x4A1 (~42 mm, Überlauf 2048 beachten) oder ∫ BR1_Rad_kmh; Kilometerstand 0x520 nur 1-km-Auflösung, als Plausibilitätsprüfung. Energie ∫ U·I des Umrichters, nur solange die Zündung an ist (BMS kann länger laufen). Anzeige kWh/100 km erst ab z. B. 1 km. Offen: Pause X, Trip nach kurzem Aus fortsetzen, Speicherung über Neustart.
  - GPS: Geolocation braucht HTTPS; die VCU liefert per HTTP. Wege: `chrome://flags` „Insecure origins treated as secure“ am Radio, eigene WebView-App, HTTPS auf der VCU. Gilt auch für die PWA-Installation.
  - Engineering-Zugang trifft am Radio oft die Uhr: eigenes, größeres Antippfeld.
  - Nachtmodus: Lichtdimmer 0x520 über 80 dunkelt die ganze Oberfläche ab (Helligkeit 55 %; Nutzer 2026-12-12, Richtung „über 80 = Nacht“ bestätigt). Umgesetzt und getestet, seit 2026-12-16 auf der VCU; Schwelle und Helligkeit im Auto prüfen.

**Fahrzeug**
- **Erster Flash ins Fahrzeug:** Noch keine Anforderung ist `verified`, alles ist nur am Prüfstand geprüft. Es fehlt ein Ablauf für die Inbetriebnahme: Vorabprüfung, CAN-Mitschnitte, Rückweg auf den alten Stand.
- **DME-Emulation im Auto belegen:** Nimmt das Kombi die von der VCU gesendeten Botschaften ohne Warnungen an?
- **CAN-Empfang bei getrennten Bussen und realer Last nachmessen:**
  - Der Frameverlust auf CAN2 am Prüfstand (alle Busse parallel, VCU sendet mit) ist mit VCU-DEC-019 behoben: am 2026-11-12 0 Frames Verlust bei 2700 Burst-Frames, vorher 35–110.
  - Offen ist die Messung mit getrennten Bussen und realer Fahrzeug- und SDU-Last.
  - `EFLG` bleibt nach einem Überlauf gesetzt, bis der Controller neu startet.
- **986 vollständig reverse engineeren:**
  - Mitschnitte mit SavvyCAN; Busnummern siehe Schnittstellen.
  - DBC-Punkte 4, 7 und 12.
  - 0x440 (Gangwahl) und 0x560 fehlen im Mitschnitt; offen ist, ob das Fahrzeug ein Getriebesteuergerät hat.

**Hardware (Nutzerentscheidung)**
- Pins der Tankanzeige (X9C103S INC/UD; GPIO5/6 sind jetzt CAN3, die Tankanzeige ist abgeschaltet).
- Lüfterschwellen; Zuordnung DOUT1 = Stufe 1, DOUT2 = Stufe 2 am Relais prüfen.
- Rolle von CAN3.

**Akku, Laden, TCU**
- BMS- und Ladegerät-Botschaften auf CAN0; fehlende Signale (Stecker, Ladezustand, 12 V, Ziel-SoC/AC-Strom an den Zombie-Slave): [eBoxster#57](https://github.com/Modellfan/eBoxster/issues/57).
- Welche fehlenden Werte der Zombie-Slave sendet und welche die VCU berechnet (Signalliste, Abschnitt 9).
- Umrechnung Verbrauch.
- Werte der VCU für die TCU (VCU-REQ-013); ID-Konflikt 0x210 (TCU-Demo-Map `WakeCommand` gegen Tesla-DC/DC).

**Touch-UI**
- **GUI aufräumen und Signale festlegen:** je Signal Menü und Tab in der Spalte „UI Vorschlag“ der Signalliste entscheiden. Danach die PWA auf die Firmware-Namen umstellen.
  - Heute zeigen Home, Akku, Laden und Energiefluss Platzhalter (SoC 28 %, 193 kW) oder Ersatzrechnungen statt CAN0-Werten.
- **GUI-Worktree `esp32vcu_gui` angleichen:** Er steht auf f4e47a4 und ist damit hinter diesem Zweig; Konflikte in `app.js`, `index.html` und `app.css` sind zu erwarten.
- Browser des Navi-Displays.
- Zwei PWA-Tests schlagen sporadisch fehl (`test_rapid_slider_changes_coalesce`, `test_set_command_reaches_vcu`); Ursache unbekannt.

**Sonstiges**
- WLAN der VCU antwortete am 2026-11-12 zeitweise mit 0,4 bis 2,4 s. Wahrscheinliche Ursachen laut Review: Webserver wartet bis 5 s auf stumme Verbindungen (B-07, nur mit Webserver-Tausch lösbar) und Dauersuche nach dem Heimnetz (B-09, seit 2026-11-14 gedrosselt). Nachmessen.
- SavvyCAN mit 1 Mbaud und 5 Bussen: Verbindung geht (2026-11-15); Aufzeichnung brach nach 5 s ab (Host-Timeout, 2026-11-16 entfernt); `gvret_listen.py` ohne Host-Bytes 40 s ohne Abbruch, mit SavvyCAN erneut prüfen.
- Fable-Review ([FABLE_REVIEW.md](FABLE_REVIEW.md)): umgesetzt 2026-11-14 B-01, B-04, B-05, B-06, B-08 bis B-16, U-05, U-06, U-07, P-01. Offen: B-02 (negative SDU-Temperaturen, Mitschnitt bei Kälte), B-03, B-07/A-03, U-01/U-02 (beim GUI-Aufräumen), U-10, A-01 bis A-10, P-02 bis P-08.
- Zeitgrenze für veraltete Werte (heute 500 ms, 0x41D/0x41E 2,5 s).
- Doppelte Namen und LTE-Felder in der Signaltabelle aufräumen.

**Nächster Schritt nach fertiger Entwicklung**
- **Native Android-App mit serieller Anbindung an die VCU** als Nachfolger der PWA über WLAN. Anforderungen und Architektur sind noch nicht festgelegt.
