// Host test (issue #61): fault log detection (1 s debounce, count per boot, lost message), ring
// buffer in the EEPROM (oldest entry overwritten), boot counter, wall clock, clear.
#include <stdio.h>
#include <string.h>

#include "986_vehicle_messages.h"
#include "battery_messages.h"
#include "canmanager_api.h"
#include "cluster_calc.h"
#include "fault_log.h"
#include "tesla_sdu_messages.h"
#include "trip_computer.h"

// --- stubs
static uint32_t gNow = 1000;
uint32_t millis() { return gNow; }
void paramsLock() {}
void paramsUnlock() {}
static uint8_t gEeprom[32768];
bool eepromReady() { return true; }
uint32_t eepromSize() { return sizeof gEeprom; }
bool eepromRead(uint32_t a, void *d, size_t n) { memcpy(d, gEeprom + a, n); return a + n <= sizeof gEeprom; }
bool eepromWrite(uint32_t a, const void *d, size_t n) { memcpy(gEeprom + a, d, n); return a + n <= sizeof gEeprom; }
namespace params {
BatterySignals battery;
TeslaSduSignals tesla_sdu;
VehicleSignals vehicle;
ClusterSignals cluster;
TripSignals trip;
}  // namespace params

static int fails = 0;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL: " __VA_ARGS__); printf("\n"); } } while (0)

// Runs the service for ms milliseconds in 100 ms steps; marks the given frames as received.
static void run(uint32_t ms, uint32_t id1 = 0, uint32_t id2 = 0) {
    for (uint32_t t = 0; t < ms; t += 100) {
        gNow += 100;
        if (id1) rxMark(BUS_BATTERY, id1);
        if (id2) rxMark(BUS_BATTERY, id2);
        faultService(gNow);
    }
}

static size_t entries(FaultRecord *out, bool *active) { return faultLogCopy(out, active, kFaultSlots); }

int main() {
    // older boots filled all 64 slots: seq 1..64, slot 63 newest
    for (size_t i = 0; i < kFaultSlots; ++i) {
        FaultRecord r;
        memset(&r, 0, sizeof r);
        r.seq = (uint32_t)i + 1;
        r.code = FC_DCDC_FAULT;
        r.severity = FAULT_SEVERITY_FAULT;
        r.count = 1;
        r.boot = 7;
        FaultStorage::writeSlot(i, r);
    }
    static FaultRecord log[kFaultSlots];
    static bool active[kFaultSlots];

    // 1. start: boot counted, old entries loaded
    run(100);
    CHECK(params::faults.fault_boot == 1, "boot %u", params::faults.fault_boot);
    CHECK(entries(log, active) == 64, "old entries");

    // 2. BMS warning shorter than 1 s: nothing; longer: one entry with freeze frame in slot 0
    params::battery.soc_pct = 55.5f;
    params::battery.warn_cell_overvoltage = true;
    run(500, 0x41C);
    CHECK(params::faults.fault_seq == 0, "debounce");
    run(800, 0x41C);
    CHECK(params::faults.fault_seq == 1 && params::faults.fault_active_warnings == 1, "warning set");
    size_t n = entries(log, active);
    CHECK(n == 64 && log[0].code == FC_BMS_WARN_CELL_OVERVOLTAGE && log[0].severity == FAULT_SEVERITY_WARNING &&
          log[0].count == 1 && log[0].soc_x10 == 555 && active[0], "new entry newest");
    FaultRecord slot0;
    CHECK(FaultStorage::readSlot(0, slot0) && slot0.code == FC_BMS_WARN_CELL_OVERVOLTAGE && slot0.seq == 65,
          "ring: oldest slot overwritten at once");

    // 3. gone for 1.5 s, back: same entry, count 2 (written with the 60 s flush)
    params::battery.warn_cell_overvoltage = false;
    run(1500, 0x41C);
    CHECK(params::faults.fault_active_warnings == 0, "warning cleared");
    params::battery.warn_cell_overvoltage = true;
    run(1500, 0x41C);
    entries(log, active);
    CHECK(params::faults.fault_seq == 2 && log[0].count == 2, "count %u", log[0].count);
    run(60000, 0x41C);
    CHECK(FaultStorage::readSlot(0, slot0) && slot0.count == 2, "count flushed");

    // 4. BMS frames lost after being received: warning FC_LOST_BMS (500 ms timeout + 1 s)
    run(500, 0x41A, 0x41C);
    run(1800, 0x41C);
    entries(log, active);
    CHECK(log[0].code == FC_LOST_BMS && active[0], "lost BMS");

    // 5. clock from the PWA: entries of this boot get their wall clock
    faultSetClock(1765000000UL, gNow);
    entries(log, active);
    CHECK(log[0].epoch > 1765000000UL - 200 && log[0].epoch <= 1765000000UL && params::faults.fault_clock_set, "epoch %lu",
          (unsigned long)log[0].epoch);

    // 6. clear: empty log, EEPROM erased; a still active condition comes back after 1 s
    faultRequestClear();
    run(100, 0x41C);
    CHECK(entries(log, active) == 0 && !FaultStorage::readSlot(5, slot0), "cleared");
    run(1200, 0x41C);
    n = entries(log, active);
    // both still active conditions (overvoltage, BMS lost) come back as new entries
    CHECK(n == 2 && ((log[0].code == FC_LOST_BMS && log[1].code == FC_BMS_WARN_CELL_OVERVOLTAGE)), "back after clear (%u)", (unsigned)n);

    // 6b. DME frames not sent: ecu_tx_failed rises, but the status block refreshes it every 300 ms only
    for (int k = 0; k < 20; ++k) {
        if (k % 3 == 0) params::can.ecu_tx_failed += 30;
        run(100, 0x41C);
    }
    entries(log, active);
    CHECK(log[0].code == FC_ECU_TX_FAILED && log[0].severity == FAULT_SEVERITY_FAULT && params::faults.fault_active_faults == 1,
          "ecu tx failed (%u)", log[0].code);

    // 7. next boot number
    CHECK(FaultStorage::nextBoot() == 2, "next boot");

    printf(fails ? "%d FAILED\n" : "all passed\n", fails);
    return fails ? 1 : 0;
}
