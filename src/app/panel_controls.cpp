#include "panel_controls.h"

#include "battery_messages.h"
#include "board.h"
#include "canmanager_api.h"
#include "panel_button.h"

namespace params {
PanelSignals panel;
}  // namespace params

namespace {
PanelButton gHeaterButton(board::GPIO_DIN5, board::GPIO_DIN6, board::GPIO_PANEL1_LED, board::DIN_ACTIVE_LOW);
PanelButton gOverrideButton(board::GPIO_DIN7, board::GPIO_DIN8, board::GPIO_PANEL2_LED, board::DIN_ACTIVE_LOW);

bool gLastHeaterRequest = false;
uint32_t gHeaterRequestChangedMs = 0;

// Heater LED: slow blink while request and reported contactor differ, on/off once they agree,
// fast blink on a heater fault or without confirmation for PANEL_HEATER_CONFIRM_TIMEOUT_MS.
PanelLedMode heaterLedMode(uint32_t nowMs) {
    const bool request = params::heater.heater_request;
    if (request != gLastHeaterRequest) {
        gLastHeaterRequest = request;
        gHeaterRequestChangedMs = nowMs;
    }
    const bool fresh = rxFresh(RX_ZS_439, nowMs);
    if (fresh && params::battery.heater_fault) {
        return PANEL_LED_FAST;
    }
    if (fresh && params::battery.heater_contactor_closed == request) {
        return request ? PANEL_LED_ON : PANEL_LED_OFF;
    }
    if (!fresh && !request) {
        return PANEL_LED_OFF;  // nothing requested and no heater data: nothing to show
    }
    return nowMs - gHeaterRequestChangedMs >= PANEL_HEATER_CONFIRM_TIMEOUT_MS ? PANEL_LED_FAST : PANEL_LED_SLOW;
}
}  // namespace

void panelControlsBegin() {
    gHeaterButton.begin();
    gOverrideButton.begin();
}

void panelControlsUpdate(uint32_t nowMs) {
    params::PanelSignals &p = params::panel;

    // Button 1: heater request. The web API (/api/set?heater_request) may change it too, so the
    // latch follows the request and a press sets/clears the request.
    gHeaterButton.setLatched(params::heater.heater_request);
    const PanelEvent heaterEvent = gHeaterButton.update(nowMs);
    if (heaterEvent != PANEL_EVENT_NONE) {
        params::heater.heater_request = gHeaterButton.latched();
    }
    gHeaterButton.setLedMode(heaterLedMode(nowMs));

    // Button 2: charge plug override (0x43A bit 1), LED on while set.
    gOverrideButton.setLatched(p.charge_plug_override);
    if (gOverrideButton.update(nowMs) != PANEL_EVENT_NONE) {
        p.charge_plug_override = gOverrideButton.latched();
    }
    gOverrideButton.setLedMode(p.charge_plug_override ? PANEL_LED_ON : PANEL_LED_OFF);

    p.panel1_on_in = gHeaterButton.onClosed();
    p.panel1_off_in = gHeaterButton.offClosed();
    p.panel2_on_in = gOverrideButton.onClosed();
    p.panel2_off_in = gOverrideButton.offClosed();
    p.panel1_led_mode = gHeaterButton.ledMode();
    p.panel2_led_mode = gOverrideButton.ledMode();
}
