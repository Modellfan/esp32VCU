// Central hardware assignment of the VCU board (ESP32-S3-DevKitC-1, 8 MB flash).
// Every GPIO used anywhere in the firmware is defined here and nowhere else.
// A duplicate assignment fails the build (static_assert below).
#ifndef BOARD_H
#define BOARD_H

#include <stdint.h>

namespace board {

constexpr int GPIO_UNASSIGNED = -1;

// UART0 to the CH343 USB serial chip (COM10): text log, commands, GVRET (VCU-DEC-010).
// A GVRET frame takes up to 20 bytes: 1 Mbaud carries about 5000 frames/s. SavvyCAN opens serial GVRET
// with a fixed 1 000 000 baud (connections/gvretserial.cpp), so this rate must stay.
constexpr uint32_t SERIAL_BAUD = 1000000;

// SPI bus shared by the three MCP2515 CAN controllers (8 MHz crystal, 500 kbit/s).
// CAN1..CAN3 have a 120 ohm termination selectable by jumper; CAN0 has none.
constexpr int GPIO_SPI_SCK = 12;
constexpr int GPIO_SPI_MOSI = 11;
constexpr int GPIO_SPI_MISO = 13;
constexpr int GPIO_CAN1_CS = 10;   // vehicle CAN (Porsche 986)
constexpr int GPIO_CAN1_INT = 9;
constexpr int GPIO_CAN2_CS = 7;    // drive CAN (Tesla SDU / OpenInverter), confirmed 2026-10-28
constexpr int GPIO_CAN2_INT = 8;
constexpr int GPIO_CAN3_CS = 5;    // spare CAN, added on the board 2026-11-10 (user)
constexpr int GPIO_CAN3_INT = 6;

// CAN0 for BMS and charger via the ESP32-S3 TWAI controller (transceiver only).
// Pins of the built board (user 2026-11-09; main had 21/20, commented out). GPIO19/20 are
// USB D-/D+: the native USB port cannot be used; the text log runs on UART0 (vcu_log.cpp).
constexpr int GPIO_CAN0_TX = 20;
constexpr int GPIO_CAN0_RX = 19;

// X9C103S digital potentiometer (fuel gauge sender emulation). INC/UD were GPIO5/6, which
// CAN3 uses since 2026-11-10: the fuel gauge stays disabled until new pins are set (user).
// Schematic (documentation/hardware/Schematic_ESP32-VCU_2026-12-16.pdf) has AIN1 on GPIO4: the
// firmware never drives it while the digipot is disabled; move CS when the fuel gauge returns (#20).
constexpr int GPIO_DIGIPOT_CS = 4;
constexpr int GPIO_DIGIPOT_INC = GPIO_UNASSIGNED;
constexpr int GPIO_DIGIPOT_UD = GPIO_UNASSIGNED;

// Coolant fan relays, active high. Were DOUT1/DOUT2 (GPIO21/47) until 2026-12-16; those now drive
// the panel button LEDs (VCU-DEC-021). New outputs not decided yet (user): fan outputs disabled.
// DOUT3 shares GPIO48 with the status LED, DOUT4/DOUT5 share GPIO37/39 with the EEPROM.
constexpr int GPIO_FAN_STAGE1 = GPIO_UNASSIGNED;
constexpr int GPIO_FAN_STAGE2 = GPIO_UNASSIGNED;

// Panel buttons (Porsche rear window heater buttons, VCU-REQ-024): indicator LEDs on the low-side
// outputs DOUT1/DOUT2 (HIGH = LED on), contacts on DIN5..DIN8 (opto inputs active at +12 V).
constexpr int GPIO_PANEL1_LED = 21;  // DOUT1, button 1 (heater)
constexpr int GPIO_PANEL2_LED = 47;  // DOUT2, button 2 (charge plug override)
constexpr int GPIO_DIN5 = 42;        // button 1 ON
constexpr int GPIO_DIN6 = 41;        // button 1 OFF
constexpr int GPIO_DIN7 = 40;        // button 2 ON
constexpr int GPIO_DIN8 = 38;        // button 2 OFF
// Level at the GPIO while the contact is closed: the opto module output is assumed to pull low
// (open collector). OPEN: confirm on the bench with panel*_in in /api/live.
constexpr bool DIN_ACTIVE_LOW = true;

// AT24C I2C EEPROM (persistent data), added 2026-11-10 (user). GPIO37 is free: N8 module without PSRAM.
// The schematic labels GPIO39 SDA1 and GPIO37 SCL1 (swapped); the built board works as below
// (eeprom-test PASS 2026-12-16).
constexpr int GPIO_EEPROM_SCL = 39;
constexpr int GPIO_EEPROM_SDA = 37;

// On-board WS2812 RGB LED, driven as status LED (drivers/status_led.h). The schematic also routes
// GPIO48 to DOUT3: DOUT3 must stay unused, the LED data would switch it.
constexpr int GPIO_RGB_LED = 48;

// DIN1..DIN4 (GPIO15/16/1/2) react to ground, not used (schematic sheet 5).

constexpr bool CAN0_ENABLED = GPIO_CAN0_TX != GPIO_UNASSIGNED && GPIO_CAN0_RX != GPIO_UNASSIGNED;
constexpr bool DIGIPOT_ENABLED = GPIO_DIGIPOT_INC != GPIO_UNASSIGNED && GPIO_DIGIPOT_UD != GPIO_UNASSIGNED;
constexpr bool FAN_OUTPUTS_ENABLED = GPIO_FAN_STAGE1 != GPIO_UNASSIGNED && GPIO_FAN_STAGE2 != GPIO_UNASSIGNED;

constexpr int kAssignedPins[] = {
    GPIO_SPI_SCK, GPIO_SPI_MOSI, GPIO_SPI_MISO,
    GPIO_CAN1_CS, GPIO_CAN1_INT, GPIO_CAN2_CS, GPIO_CAN2_INT, GPIO_CAN3_CS, GPIO_CAN3_INT,
    GPIO_CAN0_TX, GPIO_CAN0_RX,
    GPIO_DIGIPOT_CS, GPIO_DIGIPOT_INC, GPIO_DIGIPOT_UD,
    GPIO_FAN_STAGE1, GPIO_FAN_STAGE2,
    GPIO_EEPROM_SCL, GPIO_EEPROM_SDA,
    GPIO_RGB_LED,
    GPIO_PANEL1_LED, GPIO_PANEL2_LED, GPIO_DIN5, GPIO_DIN6, GPIO_DIN7, GPIO_DIN8,
};

constexpr bool pinsUnique(const int *pins, int count) {
    for (int i = 0; i < count; i++) {
        if (pins[i] == GPIO_UNASSIGNED) {
            continue;
        }
        for (int j = i + 1; j < count; j++) {
            if (pins[i] == pins[j]) {
                return false;
            }
        }
    }
    return true;
}

static_assert(pinsUnique(kAssignedPins, sizeof(kAssignedPins) / sizeof(kAssignedPins[0])),
              "board.h: a GPIO is assigned twice");

}  // namespace board

// Text log and serial commands on UART0 (COM10) while GVRET is not in binary mode (VCU-DEC-010).
#ifndef VCU_LOG_ENABLED
#define VCU_LOG_ENABLED 1
#endif
#if VCU_LOG_ENABLED
#include "vcu_log.h"
#define VCU_LOG(...) vcuLogf(__VA_ARGS__)
#else
#define VCU_LOG(...) do { } while (0)
#endif

#endif  // BOARD_H
