# Technische Entscheidungen – esp32VCU

Hier stehen nur **wesentliche** Architektur- und Technologieentscheidungen. Keine Aufgabenlisten und keine Wiederholung der Anforderungen.

Status: `proposed` (Vorschlag), `accepted` (vom Nutzer bestätigt oder bestehende, bewusst weitergeführte Umsetzung), `superseded`. Stand 2026-10-28.

## VCU-DEC-001 – Plattform ESP32-S3 mit zwei MCP2515
- **Status:** accepted (Bestand)
- **Betroffene Requirements:** VCU-REQ-001, -003, -004
- **Entscheidung:** ESP32-S3-DevKitC-1 (8 MB Flash), zwei MCP2515 (8-MHz-Quarz, 500 kbit/s) an einem SPI-Bus, Arduino-Framework über PlatformIO (pioarduino-Plattform 55.03.37, Arduino-Core 3.3.7).
- **Konsequenzen:** Die Partitionstabelle `default_8MB.csv` lässt 1,5 MB für SPIFFS. Die pioarduino-Plattform installiert den Compiler auf Windows mit einer Ordnerebene zu viel (siehe README, Abschnitt Build).

## VCU-DEC-002 – Ebenenmodell nach AUTOSAR-Prinzip
- **Status:** accepted (Nutzerwunsch 2026-10-28)
- **Betroffene Requirements:** alle
- **Entscheidung:** Hardware → Treiber (`canmanager` mit CAN0/CAN1/CAN2, `coolant_fan_control`, `digipot_control`) → Kommunikation (Codecs `986_*_messages`, `tesla_sdu_messages`, `battery_messages`) → Daten (`params::*`) → Anwendung (`cluster_calc`). Dienste daneben: Webserver (`webinterface`, `signal_table`, `params_lock`), GVRET (`gvret_bridge`), Log (`vcu_log`). Bild: `documentation/architecture.svg`.
- **Regel:** Anwendung und Webserver lesen und schreiben nur Daten in `params`; nur die Treiberschicht berührt Hardware.
- **Geändert 2026-11-09 (VCU-DEC-015):** Keine eigene Datenschicht mehr: jedes Modul besitzt seine `params::*`-Gruppe; `vcu_rt`, `vcu_app` und `vcu_params` sind aufgelöst.

## VCU-DEC-003 – Echtzeit-Task getrennt von den Diensten
- **Status:** accepted (Vorschlag 1, Nutzer 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-001, VCU-REQ-002, VCU-REQ-014
- **Kontext:** Vorher lief alles in `loop()`. Der WLAN-Start blockierte bis 15 s, und jede Webanfrage verzögerte die Motorsteuergerät-Emulation.
- **Optionen:** A: FreeRTOS-Task mit festem Takt auf Kern 1, Dienste auf Kern 0; B: alles in `loop()` belassen und blockierende Stellen entfernen.
- **Entscheidung:** A. `vcu_rt` läuft alle 6 ms (`vTaskDelayUntil`) auf Kern 1 mit hoher Priorität: CAN empfangen, Anwendung rechnen, eine ECU-Botschaft senden, Ausgänge setzen. Webserver, GVRET und LED laufen in einer Task auf Kern 0. Die Task startet vor dem WLAN.
- **Geändert 2026-11-09 (VCU-DEC-015):** Die Task heißt `ecuTask()` in `src/main.cpp`; Kern, Priorität und Reihenfolge sind unverändert. Takt seit 2026-11-14 10 ms (VCU-DEC-020).
- **Konsequenzen:** `params` werden von zwei Kernen genutzt. Ein Mutex schützt sie; der Webserver kopiert sie in einen Schnappschuss und baut das JSON ohne Sperre. Laufzeitkennzahlen (`rt_cycles`, `rt_overruns`, `rt_max_cycle_us`) stehen in `/api/live`. Auf Hardware noch nicht gemessen.

## VCU-DEC-004 – Aktor-Sollwerte als Daten, Lüfterautomatik
- **Status:** accepted im Grundsatz (Vorschlag 2, Nutzer 2026-10-28); Schwellen und Fail-safe `proposed`
- **Betroffene Requirements:** VCU-REQ-008, VCU-REQ-009
- **Entscheidung:** Webserver und Anwendung schreiben nur Sollwerte in `params::fan` (Lüfter-Modus, Hand-Stufe) und `params::digipot` (Poti-Sollwert). `coolantFanAutoUpdate()` berechnet die Automatik-Stufe; der CAN-Task setzt die Ausgänge (Poti nur bei Änderung, ca. 2 ms).
- **Vorschläge (offen):** Schwellen Stufe 1 ab Motor 70 °C / Kühlkörper 50 °C, Stufe 2 ab 110 °C / 65 °C, Hysterese 5 K. Fehlen Umrichterdaten im Automatikbetrieb, gilt Stufe 2. Bis zur Bestätigung startet der Lüfter im Handbetrieb.
- **Konsequenzen:** Lüfterausgänge bleiben abgeschaltet, bis der Pin für Stufe 1 feststeht (VCU-DEC-009).

## VCU-DEC-005 – Override-Felder für Motorsteuergerät-Signale
- **Status:** accepted (Vorschlag 3, Nutzer 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-005, VCU-REQ-010
- **Kontext:** Kombi-Rechnung und `/api/set-ecu` schrieben dieselben Felder; Vorgaben aus der Oberfläche wurden alle 6 ms überschrieben.
- **Entscheidung:** Drehzahl, Kühlmitteltemperatur, Kühlmittelwarnung und Verbrauchszähler werden über `params::ecu_override` gesetzt. Vorrang: Override vor Rechnung vor Standardwert. Der Wert `auto` hebt den Override auf. Status in `/api/live` (`rpm_override` usw.).
- **Geändert 2026-11-16 (Nutzer):** Der Hauptschalter `cluster.activated` (`/api/set-cluster`) ist entfernt: Ausgeschaltet fror er die vier Werte auf dem letzten Stand ein. Die Rechnung läuft immer; einzelne Werte werden nur noch per Override festgesetzt.
- **Geändert 2026-11-17 (Nutzer):** Bedienung in ECU > Emulation über eine Checkbox „Override“: aus = alle Werte berechnet und nur angezeigt (Ausschalten setzt alle vier Overrides auf `auto`); an = jeder Wert hat sein Menü. Kritische Temperaturen und „Reset to defaults“ liegen ebenfalls dort.

## VCU-DEC-006 – Gültigkeit über Empfangszeitpunkte
- **Status:** accepted (Mechanismus Nutzer 2026-10-28, Zeitgrenze Nutzer 2026-12-17)
- **Betroffene Requirements:** VCU-REQ-013
- **Entscheidung:** Nach jeder erfolgreich dekodierten Botschaft wird ihr Empfangszeitpunkt gespeichert. Jedes Signal der Tabelle kennt seine Botschaft. `/api/live` listet veraltete oder nie empfangene Felder unter `stale` (Array). Nicht endliche Zahlen werden als `null` ausgegeben.
- **Zeitgrenze (2026-12-17, Issue #32):** 5 × Zykluszeit der Botschaft, mindestens 500 ms. Zykluszeiten aus der DBC (`GenMsgCycleTime`), sonst gemessen (fahrt2, 2026-11-19): CAN1 10–100 ms, Umrichter, TeensyBMS 0x41A–0x41F, Zombie-Slave und DC/DC 100 ms (auch 0x41D/0x41E, früher als 1 Hz angenommen), 0x420 1000 ms. Ergebnis: 500 ms für alle, 0x420 5 s. Tabelle `kRxTable` in `src/drivers/canmanager_api.cpp`, Test `test_rx_timeouts`.
- **Konsequenzen:** Die Werte bleiben für ältere Oberflächen unverändert im JSON; Oberflächen müssen `stale` auswerten, um „–“ zu zeigen (PWA seit 2026-12-16).
- **Regel (2026-12-17, Review A-01, Issue #49):** Keine Anwendungsfunktion liest empfangene CAN-Werte ohne Frischeprüfung. Dafür gibt es je Quelle eine Funktion in `canmanager_api.h` (`sduPowerValid`, `sduTempsValid`, `absValid`, `clusterSpeedValid`, `odometerValid`, `zombieStatusValid`, `heaterStatusValid`); fehlt eine, wird sie dort ergänzt. Werte pro Frame (z. B. 0x420 über `energy_frames`) gelten als geprüft, weil sie nur beim Empfang verarbeitet werden. Stand 2026-12-17: alle Lesestellen in `src/app` und `src/drivers` geprüft.

## VCU-DEC-007 – Zentrale Signaltabelle
- **Status:** accepted (Vorschlag 5, Nutzer 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-010
- **Entscheidung:** `src/services/signal_table.cpp` enthält je Signal Name, Datengruppe, Offset, Speichertyp, Ausgabeformat, Quellbotschaft und Schreibrecht. `/api/live`, `/api/set-ecu` und `/api/signals` (Liste aller Signale) entstehen daraus. Feldnamen sind unverändert zur alten `getLiveJson()`.
- **Konsequenzen:** Ein neues Signal braucht genau einen Tabelleneintrag; eine neue Datengruppe genau einen Eintrag in `SIGNAL_GROUPS` (`signal_table.h`). Zahlen werden beim Setzen auf Typ und Wertebereich geprüft; ungültige Schlüssel stehen in der Antwort unter `rejected`.

## VCU-DEC-008 – CAN0 über den TWAI-Controller
- **Status:** accepted im Grundsatz (Vorschlag 6, Nutzer 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-018
- **Optionen:** A: eingebauter TWAI-Controller des ESP32-S3 mit Transceiver; B: dritter MCP2515 am SPI-Bus.
- **Entscheidung:** A. Treibergerüst `can3_twai` und Codec `battery_messages` sind vorhanden, aber inaktiv, bis Pins und Botschaften feststehen.
- **Geändert 2026-11-09 (Nutzer):** Der TWAI-Bus heißt CAN0, die MCP2515 heißen `can1`/`can2`. CAN0 sitzt im `canmanager` (kein eigenes Modul) und nutzt die Bibliothek ACAN_ESP32 (pierremolinaro, ab 3.0.3; seit 2026-11-10, vorher ESP32-TWAI-CAN wie auf `main`), Pins laut gebauter Platine TX = GPIO20, RX = GPIO19 (korrigiert 2026-11-09; `main` hatte auskommentiert 21/20). GPIO19/20 sind USB D-/D+: Der native USB-Port entfällt, das Textlog läuft über UART0. Botschaften von BMS/Lader weiter offen.

## VCU-DEC-009 – Pinbelegung zentral in `board.h`
- **Status:** accepted (Vorschlag 7, Nutzer 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-008, alle Hardware-REQs
- **Entscheidung:** Alle GPIOs stehen in `src/board.h`; ein `static_assert` bricht den Build bei Doppelbelegung ab (geprüft: Lüfter auf GPIO7 → Build-Fehler). GPIO7 ist CAN2-CS (Nutzer 2026-10-28). Nicht zugewiesene Pins (`GPIO_UNASSIGNED`) schalten die zugehörige Funktion ab.

## VCU-DEC-010 – GVRET als Beobachter, Log auf eigener Schnittstelle
- **Status:** accepted (Vorschlag 8, Nutzer 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-012
- **Entscheidung:** Der CAN-Task legt jeden empfangenen und gesendeten Frame in eine Warteschlange (128 Einträge, bei Überlauf verworfen und gezählt); die Dienst-Task schreibt sie über UART0 an SavvyCAN, sobald GVRET im Binärmodus ist. Textausgaben gingen über den nativen USB-Port; seit 2026-11-09 (CAN0 auf GPIO20 = USB D+) laufen sie über UART0, solange GVRET nicht im Binärmodus ist. Ebenso Textbefehle (Version mit Build-Datum, WLAN-Status, Reset) wie in der CANivore-Firmware; Bytes, die GVRET nicht auswertet, gehen an `serial_console`.
- **Geändert 2026-11-14:** 1 000 000 Baud statt 2 000 000: SavvyCAN öffnet serielles GVRET fest mit 1 000 000 Baud (`connections/gvretserial.cpp`, nicht einstellbar) und konnte sich mit 2 Mbaud nicht verbinden (Nutzer). Reicht für etwa 5000 Frames/s.
- **Geändert 2026-11-12:** UART0 läuft mit 2 000 000 Baud (`board::SERIAL_BAUD`, CH343 an COM10). Bei 115200 Baud passten nur etwa 570 GVRET-Frames/s durch, am Prüfstand kommen etwa 1000/s an; jetzt etwa 10 000/s. SavvyCAN und Terminal müssen auf dieselbe Rate gestellt werden. Die Frage nach COM16/COM24 ist damit hinfällig (nur noch COM10).
- **Geändert 2026-11-16:** Der Rückfall in den Textmodus nach 5 s ohne Bytes vom PC (Review U-07, 2026-11-14) ist wieder entfernt: SavvyCAN sendet beim reinen Mitlesen nichts, jede Aufzeichnung brach nach genau 5 s ab. Der Binärmodus endet nur mit einem Reset. Zeitstempel entsteht beim Empfang (unverändert).
- **Geändert 2026-11-13 (Nutzer):** GVRET-Busnummer = CAN-Nummer der VCU: 0 = CAN0 Akku/BMS, 1 = CAN1 Fahrzeug, 2 = CAN2 SDU, 3 = CAN3 Reserve, 4 = von der VCU gesendet (DME-Emulation). Die VCU meldet SavvyCAN 5 Busse (`gvret_bridge.h`).

## VCU-DEC-011 – WLAN: Zugangspunkt plus Heimnetz, Zugangsdaten außerhalb von Git
- **Status:** accepted (Nutzerentscheidung 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-014, VCU-REQ-015, VCU-REQ-016
- **Entscheidung:** `WIFI_AP_STA`: eigener WPA2-Zugangspunkt (`eboxster`) immer an, Heim-WLAN zusätzlich, nicht blockierend mit automatischem Wiederverbinden. Zugangsdaten in `src/secrets.h` (git-ignoriert), Vorlage `src/secrets.example.h`. Wer im WLAN ist, darf Werte setzen.
- **Konsequenzen:** Das alte Heim-WLAN-Passwort bleibt in der Git-Historie (Repo laut Nutzer privat).

## VCU-DEC-012 – Touch-UI als PWA aus dem SPIFFS
- **Status:** accepted (Nutzerentscheidung 2026-10-28)
- **Betroffene Requirements:** VCU-REQ-011
- **Entscheidung:** Die Touch-UI liegt als PWA in `pwa/`, wird mit `pwa/tools/build.py` nach `pwa/dist` gebaut (WebP, gzip, Budget 1,1 MB) und ist das SPIFFS-Image (`data_dir = pwa/dist`). Die Firmware liefert sie unter `/` aus (eigener Handler: `.gz`-Varianten, WebP-MIME-Typ). Die Handy-UI (`data/index.html`) ist entfernt. Die frühere Touch-UI in `data/` ist seit 2026-11-09 entfernt (Nutzerentscheidung); `pwa/src` ist die einzige Quelle, Originalbilder liegen in `pwa/assets-src/`.
- **Offline-Cache (Nutzerentscheidung 2026-10-29):** Auf dem Android-Radio wird Chrome per Flag „Insecure origins treated as secure“ für `http://192.168.4.1` eingestellt; der Service Worker legt dann alle Dateien einschließlich aller Bilder im Cache ab (nacheinander, mit Wiederholung). Verworfene Alternativen: HTTPS auf der VCU mit eigener CA (TLS-Aufwand, Leistung, Radio-Kompatibilität), eigene Android-App (APK-Build und -Pflege). Zusätzlich tragen alle Dateiverweise einen Inhalts-Hash (`?v=`); die VCU liefert sie mit einem Jahr Cache-Dauer aus.
- **Konsequenzen:** Ohne das Flag läuft die PWA ohne Offline-Start. Das Flag ist Handarbeit am Radio und kann durch Chrome-Updates verloren gehen; die App zeigt den Zustand im Netzwerk-Fenster. Nach Änderungen an der UI: `build.py`, dann `uploadfs`.

## VCU-DEC-013 – VW-PQ-Codec bleibt im Repo
- **Status:** accepted (Nutzer 2026-10-28)
- **Entscheidung:** `src/vw_pq_messages.*` (ca. 10 000 Zeilen, ungenutzt) bleibt zum Abgleich mit den 986-Botschaften erhalten.

## VCU-DEC-014 – Software-in-the-Loop mit unverändertem Firmware-Code
- **Status:** aufgehoben (Nutzer 2026-11-14: SIL-Umgebung `sil/` entfernt; Nachweise aus SIL bleiben als historische Evidenz in REQUIREMENTS/TESTPLAN stehen)
- **Betroffene Requirements:** VCU-REQ-005, -006, -007 (Demo-Prüfling Kombi-Funktion), künftig alle Anwendungsfunktionen
- **Optionen:** A: einzelne Komponenten unverändert als PC-Bibliothek, Stubs für Arduino/FreeRTOS, C-Shim + Python (ctypes), Kopplung über die Signaltabelle, Tests auf Applikationsebene ohne CAN (Nutzervorgabe 2026-11-05); B: Funktion in Python nachbauen; C: `pio test -e native` (Unity, ohne Umgebungsmodell).
- **Entscheidung:** A, Ordner `sil/`. Compiler: Clang aus dem PyPI-Paket `ziglang` (kein Visual Studio/MinGW nötig).
- **Begründung:** Getestet wird der echte Code; die Signaltabelle ist bereits die Datenschnittstelle aller Module; ein Python-Modell erlaubt geschlossene Szenarien (Beschleunigung, Thermik).
- **Konsequenzen:** Komponenten, die in SIL laufen sollen, dürfen nur über `Arduino.h`-Grundfunktionen (Zeit) und den FreeRTOS-Mutex von der Plattform abhängen und tauschen Daten nur über `params` aus. CAN-Kodierung wird in SIL nicht geprüft. Zeit- und Treiberverhalten auf dem ESP32 bleiben Prüfstandsthema.

## VCU-DEC-015 – Ursprünglicher Aufbau mit eigener CAN-Task
- **Status:** accepted (Nutzerentscheidung 2026-11-09)
- **Betroffene Requirements:** VCU-REQ-001, -002, -008, -009, -010, -013, -014
- **Kontext:** Seit dem Umbau am 2026-10-28 (VCU-DEC-002/003) verteilte sich der Ablauf auf `vcu_rt`, `vcu_app` und `vcu_params`; Datengruppen lagen teils in den Modulen, teils zentral. Das war schwer zu überblicken und erzeugte Doppelungen.
- **Optionen:** A: zurück zum ursprünglichen Stil (bis 2026-10-27: `main.cpp` zeigt den Ablauf, Module besitzen ihre Daten), aber die CAN-Schleife bleibt eine eigene Task auf Kern 1; B: ganz zurück zu einem `loop()` mit TaskScheduler (Webanfragen und WLAN-Start könnten den 6-ms-Takt stören); C: Zwei-Task-Aufbau behalten, nur innen aufräumen.
- **Entscheidung:** A. `src/main.cpp` enthält `pollVehicleCAN()`, `pollTeslaCAN()`, `pollBatteryCAN()`, `emulateECUCAN()` und `ecuTask()` (Kern 1; Takt siehe VCU-DEC-020). Jedes Modul definiert seine `params::*`-Gruppe: Overrides im ECU-Codec, Batterie und Ladeparameter im Batterie-Codec, Lüfter (mit Automatik) und Poti in ihren Treibern, Empfangsüberwachung in `comms/can_rx_monitor` (seit 2026-11-10 in `drivers/canmanager_api`, öffentliche Schnittstelle des CAN-Managers). Lock, Snapshot und Signaltabelle gehören zum Webserver (`src/services/`). Ordner: `app/`, `comms/`, `drivers/`, `services/`.
- **Geändert 2026-11-09 (Nutzer):** Empfang und Rechnung getrennt: `loop()` (Kern 1) pollt CAN0/1/2 ständig (1 ms Pause), setzt alle 100 ms die Ausgänge (`updateOutputs`: Lüfter, Tankanzeige) und liest alle 300 ms die Fehlerzähler; `ecuTask` (6 ms, höhere Priorität) rechnet nur `updateCluster()` und sendet eine ECU-Botschaft. Fehlerzähler (TEC/REC/EFLG/Bus-off) und Rx-Zähler je Bus im `canmanager`, Textlog mit `[DIAG]`-Zeile auf COM10, solange GVRET nicht binär ist.
- **Konsequenzen:** Reihenfolge und Takt je Zyklus sind unverändert (empfangen → Kombi → Overrides → Lüfter → eine ECU-Botschaft → Ausgänge). PC-Vergleich über 20 000 Zyklen: gesendete Frames, Lüfterstufe und Poti-Sollwert bitgleich zum Stand davor. Auf Hardware nicht gemessen; vor dem Einsatz im Fahrzeug CAN-Mitschnitt nötig.

## VCU-DEC-016 – CAN3 und CAN-Start vor dem WLAN
- **Status:** accepted (Nutzerentscheidung 2026-11-10)
- **Betroffene Requirements:** VCU-REQ-001, -002, -009, -018
- **Kontext:** Auf der Platine sitzt ein dritter MCP2515 (CAN3, CS GPIO5, INT GPIO6, gemeinsamer SPI-Bus). GPIO5/6 waren INC/UD des Tankanzeige-Potis. CAN0 lief beim Start über (Puffer 32), weil `setup()` erst nach dem WLAN-Start zurückkehrte und `loop()` so lange nicht pollte.
- **Entscheidung:** CAN3 wird gestartet, gezählt und an GVRET (Bus 4, seit 2026-11-13 Bus 3) gespiegelt; Rolle offen. Poti abgeschaltet, bis neue Pins feststehen. Alle CAN-Busse starten in `setup()`; WLAN, SPIFFS und Webserver startet die Web-Task selbst (Kern 0, Priorität 1 = niedrigste Anwendungspriorität). Einstellungen (Bitrate, SPI-Takt, Puffer, Budget, Perioden, Prioritäten) und Status aller Busse und der ECU-Task stehen in `params::can` (`src/drivers/canmanager_api.h`) und damit in `/api/live`; Testseite `/can` in der Firmware.
- **Konsequenzen:** Tankanzeige ohne Funktion. CAN0-Empfangspuffer 64. Die JSON-Felder `rt_*`, `can0_active`, `can1_error`/`can2_error` entfallen zugunsten von `ecu_*`, `canN_up`, `canN_error`. Die Einstellungen werden nur beim Start gelesen (nicht schreibbar).

## VCU-DEC-017 – Persistenz im AT24C mit Slot-Umlauf
- **Status:** accepted (Nutzerentscheidung 2026-11-10)
- **Betroffene Requirements:** VCU-REQ-017, -020
- **Kontext:** Auf der Platine sitzt ein AT24C256 (I2C, SCL GPIO39, SDA GPIO37). TeensyVCU hat bereits eine erprobte Speicherlogik (`src/persistent_data_storage.h`).
- **Entscheidung:** Die Logik wird übernommen: Datensatz mit Magic `EVCU`, Version, Länge, Sequenznummer und FNV-1a-Prüfsumme in 16 Slots ab Adresse 0 (je 32 Byte), reihum beschrieben; beim Start gilt der gültige Datensatz mit der höchsten Sequenz. Erst die Daten, dann der Kopf schreiben. Der Dienst prüft in der Web-Task einmal pro Sekunde auf Änderungen und schreibt nur dann. Bibliothek `robtillaart/I2C_EEPROM`; nach dem Schreiben 6 ms warten, weil das ACK-Polling der Bibliothek am ESP32-S3 zu früh „bereit“ meldet.
- **Geändert 2026-11-17 (Nutzer):** Version 3 = Version 2 plus „Drive offset“ (bisher fest `NEEDLE_LAG` = 30, Aufschlag auf die Nadel bei Antrieb mit Leistung) im bisher freien Feld; Version-2-Datensätze werden mit Standardwert 30 gelesen. Prüfstand 2026-11-17: Übernahme, 45 über Neustart erhalten, Zurücksetzen auf 30.
- **Geändert 2026-11-16 (Nutzer):** Version 2 speichert zusätzlich die fünf Nadelwerte und die kritischen Temperaturen (Kühlkörper, Motor); 16 Slots zu 48 Byte ab Adresse 1024. Ohne Version-2-Datensatz wird der Version-1-Datensatz (ab Adresse 0) übernommen, Kalibrierung = Standardwerte. Standardwerte stehen in der Firmware (`params::ClusterSignals`); `/api/set?reset_calibration=1` setzt sie wieder (und speichert sie). Prüfstand 2026-11-16: Übernahme aus Version 1, Werte über Neustart erhalten, Zurücksetzen.
- **Konsequenzen:** Layout-Änderung → `kVersion` erhöhen, alte Datensätze gelten dann als ungültig (Standardwerte). Ein Schreibvorgang dauert etwa 15 ms in der Web-Task, nicht in der CAN-Task. Bei 16 Slots und Schreiben nur bei Änderung ist die Lebensdauer (1 Mio. Zyklen je Zelle) unkritisch.

## VCU-DEC-018 – CAN0 am Bus von TeensyBMS und Zombie-Slave
- **Status:** accepted (Nutzerentscheidung 2026-11-10)
- **Betroffene Requirements:** VCU-REQ-013, -018, -021
- **Kontext:** CAN0 der VCU wird in den Bus von TeensyBMS, Zombie-Slave (und Tesla-DC/DC) gehängt. Die Botschaften stehen in der DBC des Zombie-Slave; TeensyVCU (TeensyBMS) dokumentiert dieselben in `CAN_Message_Packing.md`.
- **Entscheidung:** Die VCU liest mit und sendet nur 0x43A (mVCU-Heizungsanforderung, 100 ms, immer, Standard „aus“). Die DBC wird nach `documentation/` kopiert (Projekt bleibt eigenständig). Empfangene Frames mit Zähler/CRC werden bei falscher CRC verworfen, der Zähler wird nicht geprüft. 1-Hz-Botschaften (0x41D/0x41E) gelten erst nach 2,5 s als veraltet (`rxTimeoutMs()`), alle anderen nach 500 ms. Werte, die nur intern im Zombie-Slave liegen (Stecker, Ladeart, 12 V, Ladeparameter zum Lader), werden nicht geschätzt, sondern als fehlend gemeldet.
- **Konsequenzen:** Erste Sendebotschaft der VCU auf CAN0. Fällt die VCU aus, schaltet der Zombie-Slave die Heizung nach 500 ms ab. 0x210 (DC/DC) kollidiert mit der TCU-Demo-ID, falls die TCU an diesen Bus kommt.

## VCU-DEC-019 – MCP2515-Treiber: Tasks auf Kern 1, SPI-Blockübertragung
- **Status:** accepted (Nutzerentscheidung 2026-11-12)
- **Betroffene Requirements:** VCU-REQ-001, -002, -009
- **Kontext:** Am Prüfstand (alle drei MCP2515 am selben Bus, VCU sendet die DME-Frames) verlor CAN2 35–110 von 2700 Frames (RX-Überlauf, EFLG 0x40). Ohne eigenes Senden gab es keinen Verlust, so wie beim CAN-Grabber mit derselben Bibliothek. Messung: Jeder MCP2515 hat eine eigene Treiber-Task (Priorität 16, ohne festen Kern) am gemeinsamen SPI-Mutex. Kommt ein Frame bei allen gleichzeitig an, wartet der letzte Controller 0,3–0,9 ms; zwei Empfangspuffer reichen bei aufeinanderfolgenden Frames aber nur für etwa 0,25–0,46 ms.
- **Optionen:** A: nur Kern und Priorität der Treiber-Tasks ändern (Verlust noch 8–19); B: nur schneller auslesen (Verlust 0); C: beides.
- **Entscheidung:** C. Im Fork `Modellfan/ACAN2515`, Branch `esp32-task-priority` (in `platformio.ini` auf einen Commit festgelegt): Build-Optionen `ACAN2515_ESP32_TASK_PRIORITY` und `ACAN2515_ESP32_TASK_CORE`, für die VCU 24 und Kern 1 (über der ECU-Task, Priorität 23). Ein Frame wird in einem SPI-Block gelesen bzw. geschrieben; das Lesen mit READ RX BUFFER löscht das Empfangsflag selbst, der zusätzliche Bit-Modify-Befehl entfällt. Die Standardwerte des Forks bleiben unverändert (CAN-Grabber nutzt `master`).
- **Konsequenzen:** Prüfstand: 0 Frames Verlust bei 2700 Burst-Frames und bei 300 Einzelframes, Sequenz/CRC ohne Fehler, gesendete DME-Frames unverändert (IDs, DLC, 30-ms-Takt). Die Treiber-Tasks unterbrechen die ECU-Task für jeweils ein paar Dutzend µs. Kein CAN-Mitschnitt im Fahrzeug; Messung mit getrennten Bussen offen.
- **Nachtrag 2026-12-17 (Issue #50, Review A-05):** Die Parametersperre umfasst nicht mehr das Abholen per SPI/TWAI, sondern nur noch Dekodieren und Empfangszeitpunkt je Frame (`poll…CAN()` in `src/main.cpp`). Reihenfolge, Budget je Bus und Treiber bleiben gleich. Prüfstand ohne CAN-Verkehr: ECU-Task 100 Zyklen/s, keine Überläufe, max. 1,5 ms unter Weblast. Burst-Test (0 Frames Verlust wie oben) steht aus, bis der CANable wieder angeschlossen ist.

## VCU-DEC-020 – DME-Emulation: alle 5 Botschaften alle 10 ms
- **Status:** accepted (Nutzer 2026-11-14)
- **Betroffene Requirements:** VCU-REQ-001, VCU-REQ-006
- **Kontext:** Die VCU sendete jede DME-Botschaft alle 30 ms (eine Botschaft alle 6 ms reihum). Der Wert stammte aus alten Notizen („Time slice: 30ms“), nicht aus einer Messung. Der Standmitschnitt des Originalfahrzeugs (`can_logs/986_log_stand.csv`) zeigt: Die DME sendet 0x280, 0x289, 0x298, 0x7A0, 0x4E0 alle 10 ms als Block innerhalb von etwa 1,5 ms.
- **Optionen:** A: wie das Original, 10-ms-Block; B: 10 ms, eine Botschaft alle 2 ms reihum; C: 30 ms behalten.
- **Entscheidung:** A. `ecuTask` läuft alle 10 ms (`params::can_cfg.ecu_period_ms`), rechnet die Kombi-Werte und sendet die 5 Botschaften in der Reihenfolge des Originals. Die Verbrauchssimulation rechnet zeitbasiert (0,5 ml je 30 ms wie bisher). DBC: `GenMsgCycleTime` 10 ms.
- **Konsequenzen:** CAN1-Last durch die VCU etwa 500 statt 167 Frames/s. Prüfstand 2026-11-14: Median 10,00 ms je ID auf CAN0/CAN2/CAN3 (min 7,7 ms, max 12,3 ms), ECU-Zyklus max. 2,8 ms, keine Sendefehler, Testmuster ohne Verlust. Im Fahrzeug nicht geprüft.

## VCU-DEC-021 – Bedientaster an DIN5–8/DOUT1–2, Stecker-Override in 0x43A
- **Status:** accepted (Nutzer 2026-12-16)
- **Betroffene Requirements:** VCU-REQ-008, -021, -024
- **Kontext:** Zwei Porsche-Heckscheibentaster sollen Heizung und Stecker-Override schalten. Ihre Kontakte liefern +12 V (gemeinsamer Pin 4 = Verbraucherabschaltung), die Kontroll-LED leuchtet, wenn Pin 5 nach Masse geht. Laut VCU-Schaltplan (`documentation/hardware/`) reagieren DIN1–4 auf Masse, DIN5–8 auf +12 V; DOUT1–6 schalten nach Masse (FR120N). DOUT1/2 trugen die Lüfterrelais, DOUT4/5 teilen sich GPIO37/39 mit dem EEPROM.
- **Optionen:** A: LEDs auf DOUT3/6, Lüfter bleiben (DOUT3 = GPIO48 = Status-LED); B: LEDs auf DOUT1/2, Lüfter woanders; Override: Bit 1 in 0x43A oder eigene Botschaft.
- **Entscheidung:** B. Eingänge DIN5–8 (GPIO42/41/40/38): Taster 1 EIN/AUS, Taster 2 EIN/AUS. LEDs auf DOUT1 (GPIO21) und DOUT2 (GPIO47). Die Lüfterausgänge sind vorerst nicht zugewiesen; die RGB-Status-LED an GPIO48 bleibt, DOUT3 bleibt deshalb ungenutzt. Der Stecker-Override wird als Bit 1 von 0x43A Byte 0 gesendet (Zähler/CRC unverändert); Vorschlag an das übergeordnete Projekt, bis dahin ignoriert der Zombie-Slave das Bit.
- **Konsequenzen:** Lüfter sind bis zur Festlegung neuer Ausgänge ohne Ansteuerung (Relais an DOUT1/2 abklemmen). Änderung einer gesendeten Botschaft auf CAN0: mit GVRET-Mitschnitt prüfen. DIN1–4 bleiben frei.

## VCU-DEC-022 – Trip-Gesamtwerte in eigenem EEPROM-Bereich
- **Status:** accepted (Nutzer 2026-12-16)
- **Betroffene Requirements:** VCU-REQ-020, -025
- **Kontext:** Die Einstellungen (VCU-DEC-017) werden nur bei Änderung geschrieben. Der Gesamt-Trip ändert sich beim Fahren laufend; der Strom der VCU kann jederzeit wegfallen.
- **Optionen:** A: Trip in den Einstellungs-Datensatz (neue Version, jede Minute ein Einstellungs-Slot); B: eigener Datensatz mit demselben Slot-Verfahren an eigener Adresse.
- **Entscheidung:** B. Eigener Datensatz („TRIP“, 16 Slots, ab Adresse 4096) mit Magic, Version, Sequenznummer und FNV-1a-Prüfsumme; geschrieben alle 60 s und beim Anhalten, wenn sich etwas geändert hat, sowie sofort nach einem Reset. Gespeichert werden Strecke, Fahrzeit und Energiezähler-Summen.
- **Konsequenzen:** Etwa 500 000 Schreibvorgänge in 10 Jahren (2 h Fahrt pro Tag), verteilt auf 16 Slots: unkritisch für den AT24C256 (1 Mio. Zyklen je Seite). Bei Stromausfall geht höchstens eine Minute Fahrt verloren. Die Einstellungen bleiben unverändert.

## VCU-DEC-023 – HTTP-Server esp_http_server, Live-Werte per WebSocket
- **Status:** accepted (Nutzer 2026-12-17, Issues #48, #56)
- **Betroffene Requirements:** VCU-REQ-010, -011, -014
- **Kontext:** Der Arduino-WebServer bediente eine Verbindung nach der anderen im Service-Task. Eine Verbindung ohne Daten (Vorab-Verbindung des Browsers, schwaches WLAN) hielt alle Anfragen bis zu 5 s auf (`HTTP_MAX_DATA_WAIT`), und mit ihnen GVRET, Persistenz und Trip. Die PWA fragt alle 250 ms ab.
- **Optionen:** A: `esp_http_server` aus ESP-IDF (im Framework, mehrere Verbindungen, WebSocket); B: ESPAsyncWebServer (Fremdbibliothek, SSE/WebSocket, Kompatibilitätsrisiko mit pioarduino); C: beibehalten.
- **Entscheidung:** A. Eigener Server-Task auf Kern 0 mit der Priorität des Service-Tasks, höchstens 7 Verbindungen (die am längsten unbenutzte wird geschlossen), angefangene Anfragen brechen nach 2 s ab. Endpunkte, JSON und Header bleiben gleich. Danach (#56) schickt die VCU über WebSocket `/ws` die von der Seite angeforderten Felder im Takt der Seite; Abfrage über `/api/live` bleibt Rückfall, Sollwerte bleiben POST.
- **Konsequenzen:** Der Service-Task hängt nicht mehr am HTTP-Verkehr. Handler laufen im Server-Task; gemeinsame Daten nur unter der Params-Sperre (wie bisher). Statische Dateien werden in 4-KB-Stücken (chunked) gesendet. Firmware rund 10 KB kleiner. Eine stumme Verbindung blockiert nichts mehr (Prüfstand 2026-12-17: `/api/live` mit 3 offenen leeren Verbindungen max. 194 ms); eine halb gesendete Anfrage hält den Server-Task bis zum 2-s-Timeout auf (vorher 5 s), weil der IDF-Server den Header blockierend liest.

## VCU-DEC-024 – Negative Umrichter-Temperaturen über Offset in der CAN-Map
- **Status:** accepted (Nutzer 2026-12-17, Issue #47); Umrichter noch nicht umgestellt
- **Betroffene Requirements:** VCU-REQ-004, -008
- **Kontext:** `tmphs` und `tmpm` (0x504) kommen als 8 bit ohne Vorzeichen. Bei Frost liest die VCU −5 °C als 251 °C: Kühlmittelwarnung und Lüfter Stufe 2. Ein vorzeichenbehaftetes Feld würde Werte über 127 °C abschneiden (Motor bis 160 °C).
- **Optionen:** A: Offset +40 in der CAN-Map des Umrichters (libopeninv `AddSend(…, gain, offset)`), VCU zieht 40 ab; B: VCU deutet Rohwerte 216–255 als −40…−1 °C (nur VCU, setzt Zweierkomplement-Byte voraus); C: 16 bit.
- **Entscheidung:** A. Bereich −40…215 °C, eindeutig dokumentiert.
- **Konsequenzen:** Umrichter (CAN-Map, Firmware mit Offset-Unterstützung) und VCU (`SDU_TEMP_OFFSET_C` = 40) müssen gleichzeitig umgestellt werden; bis dahin bleibt der Offset 0 und das Frostproblem besteht. Die Werte sind in der VCU jetzt `int16_t` (in `/api/signals` Typ `i16`). Nachweis: Kaltstart-Mitschnitt (Fahrtest T14).

## VCU-DEC-025 – Fehlerspeicher in der VCU (EEPROM-Ring)
- **Status:** accepted (Nutzer 2026-12-18, Issue #61)
- **Betroffene Requirements:** VCU-REQ-027, -020
- **Kontext:** Fehler sollen auch erfasst werden, wenn kein Display verbunden ist, und einen Neustart überstehen.
- **Optionen:** A: VCU erkennt und speichert im EEPROM, PWA zeigt an und exportiert; B: nur die PWA im Browser-Speicher; C: beides.
- **Entscheidung:** A. 64 Einträge zu einer EEPROM-Seite (64 Byte) ab Adresse 8256 als Ring (höchste Sequenznummer = neuester), davor ein Boot-Zähler in zwei Slots (8192). Erkennung alle 100 ms im Service-Task mit 1 s Entprellung; neue Einträge sofort, Zähler und letzte Zeit spätestens nach 60 s geschrieben. Start der Fahrt = Start der VCU. Uhrzeit von der PWA (`clock_epoch`), sonst Boot-Nummer + Laufzeit. Laden des Speichers beim ersten Service-Aufruf, nicht in `setup()` (ECU-Start ≤ 1 s, VCU-REQ-002). Codes fest (1xx Warnung, 2xx Fehler); Erklärungstexte in der PWA.
- **Konsequenzen:** Etwa 4,1 KB EEPROM. Ein dauernd flatternder Zustand schreibt höchstens einmal je Minute. Am Prüfstand ohne Bus entsteht bei jedem Start der Fehler 260 (DME-Botschaften werden nicht quittiert).
