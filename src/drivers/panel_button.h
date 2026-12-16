// Porsche push button with ON and OFF contact and an indicator LED (VCU-REQ-024).
// Contacts: debounced inputs, ON sets and OFF clears an internal latch. LED: low-side output
// (DOUT, FR120N) with the modes off, on, slow blink and fast blink.
#ifndef PANEL_BUTTON_H
#define PANEL_BUTTON_H

#include <Arduino.h>

enum PanelLedMode : uint8_t {
    PANEL_LED_OFF = 0,
    PANEL_LED_ON = 1,
    PANEL_LED_SLOW = 2,  // 1 Hz
    PANEL_LED_FAST = 3,  // 4 Hz
};

enum PanelEvent : uint8_t {
    PANEL_EVENT_NONE = 0,
    PANEL_EVENT_ON,   // ON contact closed: latch set
    PANEL_EVENT_OFF,  // OFF contact closed: latch cleared
};

class PanelButton {
public:
    static constexpr uint32_t DEBOUNCE_MS = 30;
    static constexpr uint32_t SLOW_HALF_PERIOD_MS = 500;
    static constexpr uint32_t FAST_HALF_PERIOD_MS = 125;

    // inputActiveLow: the input reads LOW while the contact is closed.
    PanelButton(int pinOn, int pinOff, int pinLed, bool inputActiveLow);

    void begin();
    // Call every few ms: reads and debounces the contacts, drives the LED. Returns the event
    // of a newly closed contact.
    PanelEvent update(uint32_t nowMs);

    bool latched() const { return latched_; }
    void setLatched(bool value) { latched_ = value; }  // e.g. when the web API changed the function
    bool onClosed() const { return on_.stable; }
    bool offClosed() const { return off_.stable; }
    PanelLedMode ledMode() const { return ledMode_; }
    void setLedMode(PanelLedMode mode) { ledMode_ = mode; }

private:
    struct Contact {
        int pin;
        bool stable = false;   // debounced: contact closed
        bool raw = false;
        uint32_t rawSinceMs = 0;
    };
    bool readClosed(const Contact &contact) const;
    bool debounce(Contact &contact, uint32_t nowMs);  // true when it just closed
    void driveLed(uint32_t nowMs);

    Contact on_;
    Contact off_;
    int pinLed_;
    bool activeLow_;
    bool latched_ = false;
    PanelLedMode ledMode_ = PANEL_LED_OFF;
};

#endif
