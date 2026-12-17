// Energy per frame from the TeensyBMS counters 0x420 (issue #46, receiver contract in #46):
// two monotonic 24-bit counters in 0.01 kWh (discharged, charged incl. recuperation), not stored
// in the BMS. The first frame only sets the reference. If one counter is smaller than its last
// value the BMS restarted (or a counter wrapped): the new values themselves are the change.
// No hardware access, so it is tested on the PC.
#ifndef ENERGY_COUNTER_TRACKER_H
#define ENERGY_COUNTER_TRACKER_H

#include <stdint.h>

class EnergyCounterTracker {
public:
    // Counters in 0.01 kWh; returns the change since the previous frame in 0.01 kWh.
    void step(uint32_t discharged, uint32_t charged, uint32_t &dDischarged, uint32_t &dCharged) {
        dDischarged = 0;
        dCharged = 0;
        if (valid_) {
            if (discharged < lastDischarged_ || charged < lastCharged_) {
                dDischarged = discharged;  // BMS restart: counted from 0
                dCharged = charged;
                restarts_++;
            } else {
                dDischarged = discharged - lastDischarged_;
                dCharged = charged - lastCharged_;
            }
        }
        valid_ = true;
        lastDischarged_ = discharged;
        lastCharged_ = charged;
    }
    bool valid() const { return valid_; }
    uint32_t restarts() const { return restarts_; }

private:
    bool valid_ = false;
    uint32_t lastDischarged_ = 0;
    uint32_t lastCharged_ = 0;
    uint32_t restarts_ = 0;
};

#endif
