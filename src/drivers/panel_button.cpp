#include "panel_button.h"

PanelButton::PanelButton(int pinOn, int pinOff, int pinLed, bool inputActiveLow)
    : pinLed_(pinLed), activeLow_(inputActiveLow) {
    on_.pin = pinOn;
    off_.pin = pinOff;
}

void PanelButton::begin() {
    // Pull-up towards the idle level of an active-low input, pull-down otherwise.
    pinMode(on_.pin, activeLow_ ? INPUT_PULLUP : INPUT_PULLDOWN);
    pinMode(off_.pin, activeLow_ ? INPUT_PULLUP : INPUT_PULLDOWN);
    pinMode(pinLed_, OUTPUT);
    digitalWrite(pinLed_, LOW);  // MOSFET off: LED dark
    const uint32_t now = millis();
    for (Contact *c : {&on_, &off_}) {
        c->raw = readClosed(*c);
        c->stable = c->raw;  // a contact held at start-up is no new press
        c->rawSinceMs = now;
    }
}

bool PanelButton::readClosed(const Contact &contact) const {
    const bool level = digitalRead(contact.pin) == HIGH;
    return activeLow_ ? !level : level;
}

bool PanelButton::debounce(Contact &contact, uint32_t nowMs) {
    const bool raw = readClosed(contact);
    if (raw != contact.raw) {
        contact.raw = raw;
        contact.rawSinceMs = nowMs;
        return false;
    }
    if (raw != contact.stable && nowMs - contact.rawSinceMs >= DEBOUNCE_MS) {
        contact.stable = raw;
        return raw;
    }
    return false;
}

PanelEvent PanelButton::update(uint32_t nowMs) {
    const bool onPressed = debounce(on_, nowMs);
    const bool offPressed = debounce(off_, nowMs);
    PanelEvent event = PANEL_EVENT_NONE;
    if (offPressed) {  // OFF wins if both close in the same cycle
        latched_ = false;
        event = PANEL_EVENT_OFF;
    } else if (onPressed) {
        latched_ = true;
        event = PANEL_EVENT_ON;
    }
    driveLed(nowMs);
    return event;
}

void PanelButton::driveLed(uint32_t nowMs) {
    bool lit = false;
    switch (ledMode_) {
        case PANEL_LED_ON:
            lit = true;
            break;
        case PANEL_LED_SLOW:
            lit = (nowMs / SLOW_HALF_PERIOD_MS) % 2U == 0U;
            break;
        case PANEL_LED_FAST:
            lit = (nowMs / FAST_HALF_PERIOD_MS) % 2U == 0U;
            break;
        default:
            break;
    }
    digitalWrite(pinLed_, lit ? HIGH : LOW);  // HIGH = MOSFET on = LED cathode to ground
}
