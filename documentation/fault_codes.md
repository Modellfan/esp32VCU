# Fehlercodes des Fehlerspeichers

Fehlerspeicher der VCU (VCU-REQ-027, VCU-DEC-025, Issue #61). 1xx = Warnung (gelb), 2xx = Fehler (rot).

**Ablauf**
- **Erkennung:** alle 100 ms im Service-Task; ein Zustand muss 1 s anliegen, um gesetzt zu werden, und 1 s fehlen, um zu gehen.
- **Wiederholung:** derselbe Code in derselben Fahrt (Start der VCU) erhöht nur Zähler und letzte Zeit.
- **Overlay:** Fehler bei jedem Auftreten, dieselbe Warnung einmal je Fahrt.
- **Detail:** der Zusatzwert, der im Eintrag gespeichert wird.

**Quellen**
- Codes und Erkennung: `src/app/fault_log.h` / `fault_log.cpp`.
- Texte der Oberfläche (englisch): `pwa/src/js/faults.js`.
- Neue Codes immer an allen drei Stellen nachziehen: Code und Erkennung, Text, diese Tabelle.

## Warnungen

| Code | Titel (UI) | Bedingung | Detail | Quelle |
|---:|---|---|---|---|
| 101 | Cell overvoltage | Zellwarnung Überspannung (höchste Zelle > 4,15 V für 1 s, Laden 0 A) | höchste Zelle in mV | TeensyBMS 0x41C Byte 6 Bit 4 |
| 102 | Cell undervoltage | Zellwarnung Unterspannung (niedrigste Zelle < 2,70 V für 1 s, Entladen 50 A) | niedrigste Zelle in mV | TeensyBMS 0x41C Byte 6 Bit 5 |
| 103 | Cell overtemperature | Zellwarnung Übertemperatur (heißester Fühler > 60 °C für 1 s) | höchste Zelltemperatur °C | TeensyBMS 0x41C Byte 6 Bit 6 |
| 110 | Inverter power limited | `lasterr` = 11 TMPHSMAX, 12 CURRENTLIMIT oder 18 TMPMMAX (Drosselung) | `lasterr` | Umrichter 0x505 |
| 120 | Inverter temperature high | Kühlkörper ≥ kritische Temperatur (`cluster_heatsink_critical_c`, Standard 80 °C) | `tmphs` °C | Umrichter 0x504 |
| 121 | Motor temperature high | Motor ≥ kritische Temperatur (`cluster_motor_critical_c`, Standard 160 °C) | `tmpm` °C | Umrichter 0x504 |
| 130 | BMS messages lost | 0x41A in dieser Fahrt empfangen, dann veraltet (500 ms) | – | CAN0 |
| 131 | Inverter messages lost | 0x500 in dieser Fahrt empfangen, dann veraltet | – | CAN2 |
| 132 | Vehicle CAN lost | 0x1A0 (ABS/PSM) in dieser Fahrt empfangen, dann veraltet | – | CAN1 |
| 133 | Zombie-Slave messages lost | 0x437 in dieser Fahrt empfangen, dann veraltet | – | CAN0 |

## Fehler

| Code | Titel (UI) | Bedingung | Detail | Quelle |
|---:|---|---|---|---|
| 200 | BMS CAN send error | DTC-Bit 0 | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 201 | BMS CAN init error | DTC-Bit 1 | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 202 | Battery pack fault | DTC-Bit 2 | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 203 | Contactor fault | DTC-Bit 3 | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 204 | Current sensor fault | DTC-Bit 4 (Shunt) | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 205 | Pack voltage mismatch | DTC-Bit 5 | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 206 | Pack voltage invalid | DTC-Bit 6 | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 207 | Cell limit exceeded | DTC-Bit 7: Zelle > 4,25 V oder Fühler > 65 °C für 1 s, BMS bis Neustart in FAULT | DTC-Byte | TeensyBMS 0x41C Byte 5 |
| 210 | BMS fault state | BMS-Zustand 3 FAULT | Zustand | TeensyBMS 0x41D |
| 211 | Contactor manager fault | Schützablauf 7 FAULT | Zustand | TeensyBMS 0x41C Byte 4 |
| 212 | Contactor diagnostic code | DTC des Schützmanagers, Plus- oder Vorladeschützes ≠ 0 | Manager << 16, Plus << 8, Vorladen | TeensyBMS 0x41F |
| 220 | Inverter error | `lasterr` ≠ 0 und keine Drosselung (siehe 110) | `lasterr` | Umrichter 0x505 |
| 230 | DC/DC fault | Fehlerbits ≠ 0 | Fehlerbits | Tesla-DC/DC 0x210 |
| 231 | Heater fault | Heizungsfehler | – | Zombie-Slave 0x439 |
| 240 | Vehicle error state | Fahrzeugzustand 8 ERROR | Zustand | Zombie-Slave 0x437 |
| 241 | Forced shutdown | Zwangsabschaltung | – | Zombie-Slave 0x437 |
| 250 | CAN0 bus off | Bus-off (Controller läuft) | TEC | CAN0 (TWAI) |
| 251 | CAN1 bus off | Bus-off | TEC | CAN1 (MCP2515, Fahrzeug) |
| 252 | CAN2 bus off | Bus-off | TEC | CAN2 (MCP2515, Umrichter) |
| 253 | CAN3 bus off | Bus-off | TEC | CAN3 (MCP2515, Reserve) |
| 260 | Engine messages not sent | `ecu_tx_failed` stieg in der letzten Sekunde: DME-Botschaften auf CAN1 nicht quittiert | `ecu_tx_failed` | VCU, ECU-Task |

**Hinweise**
- Die BMS-, DC/DC-, Heizungs- und Zombie-Codes setzen voraus, dass die jeweilige Botschaft frisch ist (VCU-DEC-006).
- Bei `lasterr` und den Schütz-DTCs zählt jeder Wechsel auf einen anderen Wert ungleich 0 als neues Auftreten.
- Am Prüfstand ohne Bus entsteht bei jedem Start Code 260. Im Fahrzeug bedeutet 260 Abbruch (Testplan Abschnitt 4).
