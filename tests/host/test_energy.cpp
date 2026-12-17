// Host test (review A-06, issue #58): 0x420 decoding with CRC and the trip energy counters
// (issue #46): drive with recuperation, BMS restart during a trip, one counter falling.
#include "battery_messages.h"
#include "panel_controls.h"
#include "energy_counter_tracker.h"
#include <cstdio>
#include <cmath>
namespace params { PanelSignals panel; }

static uint8_t crc8(const uint8_t *data) {  // same as stm32Crc8 in battery_messages.cpp
    uint32_t w[2] = {(uint32_t)data[0] | (uint32_t)data[1] << 8 | (uint32_t)data[2] << 16 | (uint32_t)data[3] << 24,
                     (uint32_t)data[4] | (uint32_t)data[5] << 8 | (uint32_t)data[6] << 16};
    uint32_t crc = 0xFFFFFFFFUL;
    for (uint32_t x : w) { crc ^= x; for (int b = 0; b < 32; b++) crc = (crc & 0x80000000UL) ? (crc << 1) ^ 0x04C11DB7UL : crc << 1; }
    return (uint8_t)crc;
}
static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } } while (0)

static CANMessage frame420(uint32_t out, uint32_t in, uint8_t ctr, bool badCrc = false) {
    CANMessage f; f.id = 0x420; f.len = 8;
    f.data[0] = out; f.data[1] = out >> 8; f.data[2] = out >> 16; f.data[3] = in; f.data[4] = in >> 8; f.data[5] = in >> 16;
    f.data[6] = ctr & 0x0F; f.data[7] = crc8(f.data) ^ (badCrc ? 0x5A : 0);
    return f;
}

// One trip: BMS counters (true energy in 0.01 kWh) fed frame by frame through decode + tracker.
struct Trip { EnergyCounterTracker t; double out = 0, in = 0; uint8_t ctr = 0;
    void frame(uint32_t o, uint32_t i) {
        CANMessage f = frame420(o, i, ctr++);
        uint32_t before = params::battery.energy_frames;
        if (!decodeBattery(f) || params::battery.energy_frames != before + 1) { fails++; printf("FAIL: decode\n"); return; }
        uint32_t dOut, dIn; t.step(params::battery.energy_discharged_cwh, params::battery.energy_charged_cwh, dOut, dIn);
        out += dOut * 0.01; in += dIn * 0.01; } };

int main() {
    // 1. decode and CRC
    CANMessage f = frame420(0xABCDEF, 0x012345, 3);
    CHECK(decodeBattery(f), "valid frame rejected");
    CHECK(params::battery.energy_discharged_cwh == 0xABCDEF && params::battery.energy_charged_cwh == 0x012345, "decode values");
    uint32_t frames = params::battery.energy_frames, crcErr = params::battery.crc_errors;
    CHECK(!decodeBattery(frame420(1, 1, 4, true)), "bad CRC accepted");
    CHECK(params::battery.energy_frames == frames && params::battery.crc_errors == crcErr + 1, "bad CRC changed state");

    // 2. drive with recuperation, BMS already at 52.00/7.00 kWh when the VCU starts (baseline)
    { Trip trip; uint32_t o = 5200, i = 700; double tOut = 0, tIn = 0;
      trip.frame(o, i);
      for (int s = 0; s < 900; s++) { uint32_t dO = (s % 7) ? 1 : 0, dI = (s % 11 == 0) ? 1 : 0; o += dO; i += dI; tOut += dO * 0.01; tIn += dI * 0.01; trip.frame(o, i); }
      printf("drive: trip out %.2f in %.2f net %.2f | true out %.2f in %.2f\n", trip.out, trip.in, trip.out - trip.in, tOut, tIn);
      CHECK(fabs(trip.out - tOut) <= 0.02 && fabs(trip.in - tIn) <= 0.02, "drive totals"); }

    // 3. BMS restart during the trip: counters fall to 0 and continue; nothing lost, nothing doubled
    { Trip trip; uint32_t o = 3000, i = 400; double tOut = 0, tIn = 0;
      trip.frame(o, i);
      for (int s = 0; s < 300; s++) { o += 2; i += (s % 4 == 0); tOut += 0.02; tIn += (s % 4 == 0) * 0.01; trip.frame(o, i); }
      // restart: the BMS has already counted 0.03/0.01 kWh since it came back when the first new frame arrives
      o = 3; i = 1; tOut += 0.03; tIn += 0.01; trip.frame(o, i);
      for (int s = 0; s < 300; s++) { o += 2; i += (s % 3 == 0); tOut += 0.02; tIn += (s % 3 == 0) * 0.01; trip.frame(o, i); }
      printf("restart: trip out %.2f in %.2f (restarts %u) | true out %.2f in %.2f\n", trip.out, trip.in, trip.t.restarts(), tOut, tIn);
      CHECK(trip.t.restarts() == 1, "restart not detected");
      CHECK(fabs(trip.out - tOut) <= 0.02 && fabs(trip.in - tIn) <= 0.02, "restart totals"); }

    // 4. only one counter falls (charged reset, discharged higher) also counts as restart
    { Trip trip; trip.frame(100, 50); trip.frame(120, 0); CHECK(trip.t.restarts() == 1 && fabs(trip.out - 1.20) < 1e-6, "one counter falls"); }

    // 5b. 0x41C: cell warnings in byte 6 bits 4-6 (bits 0-3 counter), DTC bit 7 cell limit (issue #62)
    { CANMessage w; w.id = 0x41C; w.len = 8;
      uint8_t raw[8] = {0x10, 0x27, 0x00, 0x00, 4, 0x88, 0x50 | 0x07, 0};
      for (int k = 0; k < 8; k++) w.data[k] = raw[k];
      w.data[7] = crc8(w.data);
      CHECK(decodeBattery(w), "0x41C rejected");
      const params::BatterySignals &b = params::battery;
      printf("0x41C: dtc %02X warn ov %d uv %d ot %d\n", b.dtc_flags, b.warn_cell_overvoltage, b.warn_cell_undervoltage, b.warn_cell_overtemp);
      CHECK(b.dtc_flags == 0x88 && b.warn_cell_overvoltage && !b.warn_cell_undervoltage && b.warn_cell_overtemp, "0x41C warnings"); }

    // 5. 0x43A carries target SoC and AC current limit in bytes 2/3 (issue #23), CRC over the frame
    { params::charging.target_charge_pct = 85; params::charging.ac_current_limit_a = 10;
      params::heater.heater_request = true; params::panel.charge_plug_override = false;
      CANMessage h; encodeHeaterControl(h);
      printf("0x43A: %02X %02X %02X %02X %02X %02X %02X %02X\n", h.data[0], h.data[1], h.data[2], h.data[3], h.data[4], h.data[5], h.data[6], h.data[7]);
      CHECK(h.id == 0x43A && h.data[0] == 0x01 && h.data[2] == 85 && h.data[3] == 10, "0x43A bytes");
      CHECK(h.data[7] == crc8(h.data), "0x43A crc"); }

    printf(fails ? "%d FAILED\n" : "all passed\n", fails);
    return fails ? 1 : 0;
}
