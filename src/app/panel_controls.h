// Panel buttons (VCU-REQ-024, VCU-DEC-021): button 1 switches the heater request (0x43A bit 0)
// with feedback of the heater contactor on its LED, button 2 the charge plug override of the
// Zombie-Slave (0x43A bit 1). Both latches are off after a restart and not stored.
#ifndef PANEL_CONTROLS_H
#define PANEL_CONTROLS_H

#include <Arduino.h>

namespace params {
struct PanelSignals {
    bool charge_plug_override = false;  // latch of button 2, sent in 0x43A bit 1
    bool panel1_on_in = false;          // debounced contacts (true = closed)
    bool panel1_off_in = false;
    bool panel2_on_in = false;
    bool panel2_off_in = false;
    uint8_t panel1_led_mode = 0;        // PanelLedMode: 0 off, 1 on, 2 slow, 3 fast
    uint8_t panel2_led_mode = 0;
};
extern PanelSignals panel;
}  // namespace params

// Heater LED blinks fast when the contactor does not confirm the request within this time.
constexpr uint32_t PANEL_HEATER_CONFIRM_TIMEOUT_MS = 5000;

void panelControlsBegin();
// Every 10 ms from loop(), params lock held: inputs, heater/override logic, LEDs.
void panelControlsUpdate(uint32_t nowMs);

#endif
