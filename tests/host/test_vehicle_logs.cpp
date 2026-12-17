// Host test (review A-06, issue #58): the 986 vehicle codecs against the logged CAN1 frames.
// stdin: one frame per line "ID b0 b1 ... b7" (hex), written by tools/run_host_tests.py from
// documentation/can_logs. Checks per frame: decode -> encode gives the logged bits back, and the
// decoded values stay in their physical range. Prints a summary per ID; exit code = failures.
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "986_vehicle_messages.h"

namespace {
int gFails = 0;
struct Stat {
    unsigned frames = 0, mismatches = 0;
    double lo = 1e9, hi = -1e9;
    unsigned nan = 0;
    void value(double v) {
        if (std::isnan(v)) { nan++; return; }
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
};
Stat s510, s4a1, s1a0, s0c0, s520;

bool sameBits(const CANMessage &a, const CANMessage &b, const uint8_t *mask) {
    for (int i = 0; i < 8; i++) {
        if ((a.data[i] & mask[i]) != (b.data[i] & mask[i])) return false;
    }
    return true;
}
}  // namespace

int main() {
    char id[16];
    unsigned b[8];
    while (scanf("%15s %x %x %x %x %x %x %x %x", id, &b[0], &b[1], &b[2], &b[3], &b[4], &b[5], &b[6], &b[7]) == 9) {
        CANMessage f;
        f.id = strtoul(id, nullptr, 16);
        f.len = f.id == 0xC0 ? 2 : 8;
        for (int i = 0; i < 8; i++) f.data[i] = (uint8_t)b[i];
        if (!decode986Vehicle(f)) continue;
        CANMessage e;
        const params::VehicleSignals &v = params::vehicle;
        switch (f.id) {
            case 0x510: {  // bits 0..14 (speed + valid bit) round trip
                static const uint8_t m[8] = {0xFF, 0x7F, 0, 0, 0, 0, 0, 0};
                encode986Vehicle0x510(e);
                s510.frames++; s510.mismatches += !sameBits(f, e, m); s510.value(v.vehicle_speed_510);
                break;
            }
            case 0x4A1: {  // all fields of the DBC (pulses, counter, init bit, time stamp)
                static const uint8_t m[8] = {0xFF, 0xE7, 0xFF, 0xE7, 0xFF, 0xE7, 0xFF, 0xE7};
                encode986Vehicle0x4A1(e);
                s4a1.frames++; s4a1.mismatches += !sameBits(f, e, m); s4a1.value(v.wheel_pulses_vl);
                break;
            }
            case 0x1A0: {  // byte 6 counter, byte 7 lateral acceleration
                static const uint8_t m[8] = {0, 0, 0, 0, 0, 0, 0xFF, 0xFF};
                encode986Vehicle0x1A0(e);
                s1a0.frames++; s1a0.mismatches += !sameBits(f, e, m); s1a0.value(v.lateral_acceleration);
                break;
            }
            case 0x0C0: {  // signed 11-bit steering angle (bits 5..15)
                static const uint8_t m[8] = {0xE0, 0xFF, 0, 0, 0, 0, 0, 0};
                encode986Vehicle0x00C0(e);
                s0c0.frames++; s0c0.mismatches += !sameBits(f, e, m); s0c0.value(v.lenkwinkel_rb);
                break;
            }
            case 0x520:
                s520.frames++; s520.value(v.odometer_slot0);
                break;
            default:
                break;
        }
    }
    auto report = [](const char *name, const Stat &s, double lo, double hi, const char *unit) {
        const bool rangeOk = s.frames == 0 || (s.lo >= lo && s.hi <= hi);
        printf("%s: %u frames, %u round-trip mismatches, %.2f..%.2f %s, NaN %u %s\n", name, s.frames, s.mismatches,
               s.lo, s.hi, unit, s.nan, (s.mismatches == 0 && rangeOk) ? "ok" : "FAIL");
        gFails += s.mismatches > 0 || !rangeOk;
    };
    report("0x510 speed", s510, 0.0, 300.0, "km/h");
    report("0x4A1 pulses VL", s4a1, 0.0, 2047.0, "");
    report("0x1A0 lateral", s1a0, -1.4, 1.4, "g");
    report("0x0C0 steering", s0c0, -600.0, 600.0, "deg");
    report("0x520 odometer slot 0", s520, 0.0, 63.0, "km");
    return gFails;
}
