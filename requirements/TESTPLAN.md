# Testplan – esp32VCU

Legt fest, **wie** die Anforderungen aus [REQUIREMENTS.md](REQUIREMENTS.md) nachgewiesen werden. Ein Requirement wird erst `verified`, wenn die zugeordneten Testfälle mit Evidenz (Pfad, Lauf, Datum) bestanden sind.

Stand 2026-11-14: Firmware- und SPIFFS-Build grün; PWA-Suite 32/32. Prüfstandsnachweise stehen in der Tabelle; im Fahrzeug ist noch nichts geprüft.

## 1. Teststufen

| Stufe | Kürzel | Gegenstand | Werkzeug |
|---|---|---|---|
| Build | B | Firmware, SPIFFS-Image, Pin-Prüfung | `platformio run -e esp32s3`, `platformio run --target buildfs`, `python pwa/tools/build.py` |
| Web | W | PWA gegen VCU-ähnlichen Mock mit Fehlereinspeisung | `python -m pytest pwa/tests` (Chromium, 1024×600) |
| SIL | S | entfernt 2026-11-14 (VCU-DEC-014 aufgehoben); frühere S-Nachweise sind historisch | – |
| Prüfstand | P | VCU mit beiden CAN-Bussen, Mitschnitt, Messgeräte | SavvyCAN/CAN-Adapter, Multimeter, Browser |
| Fahrzeug | F | VCU im 986 | Sichtprüfung Kombiinstrument, Mitschnitt |

Firmware-Tests auf dem PC gibt es seit dem Entfernen der SIL-Umgebung (2026-11-14) nicht mehr; Firmware-Verhalten wird am Prüfstand (P) und im Fahrzeug (F) nachgewiesen.

## 2. Zuordnung

| REQ | Testfall | Stufe | Stand |
|---|---|---|---|
| VCU-REQ-001 | TC-ECU-01: 10 s Mitschnitt, 5 IDs je 10 ms ± 3 ms, Inhalt nach DBC | P/F | P bestanden 2026-11-14 (`gvret_listen.py --cycles`, 12 s: Median 10,00 ms, min 7,7, max 12,3 ms); Inhalt und F offen |
| VCU-REQ-002 | TC-ECU-02: Einschalten ohne Heim-WLAN, erste 0x280 ≤ 1 s | P | offen |
| VCU-REQ-003 | TC-RX-01: Mitschnitt einspielen, `/api/live` gegen DBC | P | offen |
| VCU-REQ-004 | TC-RX-02: Umrichter-Mitschnitt, `sdu_*` gegen OpenInverter-Werte | P | offen |
| VCU-REQ-005 | TC-CL-01: Leistung 0/50/100 % und Rekuperation → Zeigerstellung; 160 °C → Warnung | S/P/F | SIL TC-SIL-01…15 bestanden 2026-11-05 (`sil/tests`); Befund Richtung (TC-SIL-02b/c); P/F offen |
| VCU-REQ-006 | TC-CL-02: Verbrauch über Fahrt gegen Antriebsenergie | S/F | SIL: TC-SIL-17 xfail (Verbrauch noch simuliert); Umrechnung offen |
| VCU-REQ-007 | TC-CL-03: Geschwindigkeitsverlauf einspielen, Zeiten ± 0,1 s | S/P | SIL TC-SIL-11…13 bestanden 2026-11-05; P offen |
| VCU-REQ-008 | TC-OUT-01: Stufen 0/1/2 an den Ausgängen, CAN 2 läuft weiter; Automatik mit Hysterese | B/P | Pin-Doppelbelegung → Build-Fehler: bestanden 2026-10-28; Rest offen |
| VCU-REQ-009 | TC-OUT-02: 0/50/100 % → Widerstand am Schleifer | P | offen |
| VCU-REQ-010 | TC-API-01: `fields`-Filter, Setzen mit Antwort, `rejected`, `/api/signals` | W/P | Format im Mock geprüft (W); Firmware offen |
| VCU-REQ-011 | TC-UI-01..: alle Seiten 1024×600, Fehlerfälle, Setzbefehle, Langlauf | W | 28/28 bestanden (`pwa/tests/test_pwa.py`), nur Chromium |
| VCU-REQ-012 | TC-GVRET-01: SavvyCAN zeigt Frames beider Busse und gesendete Frames | P | offen |
| VCU-REQ-013 | TC-STALE-01: CAN 2 trennen → `sdu_*` nach 1 s in `stale` | P | offen |
| VCU-REQ-014 | TC-NET-01: ohne Heim-WLAN AP ≤ 5 s sichtbar, `/` erreichbar; mit Heim-WLAN zusätzlich erreichbar | P | offen |
| VCU-REQ-015 | TC-SEC-01: `git grep` nach Heim-Passwort leer; frischer Klon baut mit Vorlage | B | `git grep` leer 2026-10-28; Klon-Build offen |
| VCU-REQ-016 | TC-SEC-02: ohne Passwort keine Verbindung zum AP | P | offen |
| VCU-REQ-017 | TC-CHG-01: Ladeparameter wirken am Ladegerät | F | blockiert (kein Ladegerät angebunden) |
| VCU-REQ-018 | TC-BAT-01: BMS-/Zombie-Frames mit gültiger CRC über den Stick einspielen → Werte in `/api/live` mit gültigem Alter; Frame mit falscher CRC wird verworfen | P | bestanden 2026-11-10 (Stick-Wiedergabe mit erzeugten Frames; ohne echtes BMS/Zombie-Slave; Stecker nicht auf dem Bus) |
| VCU-REQ-019 | TC-LED-01: Sichtprüfung 1 Hz grün | P | offen |
| VCU-REQ-021 | TC-HEAT-01: `heater_request` 0/1 → 0x43A alle 100 ms, CRC gültig, Byte 0 folgt; Zombie-Slave meldet die Anforderung in 0x439 | P | teilweise: Senden bestanden 2026-11-10, Zombie-Slave nicht am Prüfstand |
| VCU-REQ-020 | TC-PERS-01: Werte setzen, Reset, Werte wieder da; 17 Änderungen (Slot-Umlauf), Reset lädt den neuesten Datensatz; 4 s ohne Änderung kein Schreibvorgang | P | bestanden 2026-11-10 (über seriellen Testbefehl, nicht über die Weboberfläche); 2026-11-16 Nadel/Temperatur über `/api/set-ecu` gesetzt, über Neustart erhalten, `reset_calibration` stellt Standard her |
| VCU-REQ-027 | TC-FAULT-01: Ereignis 2 s → Eintrag mit Freeze Frame, Overlay einmal (Warnung) bzw. je Auftreten (Fehler); Neustart → Eintrag bleibt, neue Fahrt neuer Eintrag; Löschen leert | H/W/P | H `test_fault_log` bestanden 2026-12-18; W `test_fault_*` (3) bestanden; P 2026-12-18: Fehler 260 ohne Bus, Eintrag über Reset erhalten, Löschen, Uhrzeit, Overlay und Liste in Chromium von der VCU; mit echten BMS-/Umrichter-Fehlern offen |
| VCU-REQ-022 | TC-UI-SIG-01: Engineering-Modus, Seite „Signals“: jedes Feld aus `/api/signals` und `/api/live` genau einmal in einer Kategorie; `stale` markiert; nur Felder der Kategorie abgefragt; ohne Engineering-Modus ausgeblendet | W/P | W bestanden 2026-11-12 (`pwa/tests/test_pwa.py::test_signals_page_lists_every_field_once`); P: 301 Felder je einmal, `stale` markiert (Prüfstand 2026-11-12) |

## 3. Abnahmeregeln
- Prüfstand und Fahrzeug: Mitschnitt oder Foto mit Datum im Implementierungsprotokoll verlinken.
- Vor jedem Flashen ins Fahrzeug: TC-ECU-01 auf dem Prüfstand bestanden.

## 4. Flashen ins Fahrzeug (Issue #16)
- Nur committeten Stand flashen: `fw_version` (`/api/live`, PWA-Popup „Firmware“, Bootlog) zeigt Version, Git-Commit und Build-Datum, z. B. `0.1.0 7c2c801 Dec 17 2026`; `+dirty` = nicht committete Änderungen, so nicht ins Auto.
- Ablauf: VCU per USB, `upload` und `uploadfs` wie am Prüfstand. Danach im Stand mit Zündung: Commit in der PWA prüfen, Kombi ohne Warnlampen, 2 min SavvyCAN-Aufzeichnung.
- Abbruch: Warnlampe im Kombi, Nadelzucken, VCU startet neu, keine 0x280 im Mitschnitt.
- Rückweg: vorherigen Commit (aus `fw_version` vor dem Flashen notiert) auschecken, bauen, flashen.
