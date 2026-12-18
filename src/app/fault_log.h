// Fault log (issue #61, VCU-REQ-027, VCU-DEC-025): the VCU detects warnings and faults of the
// BMS, inverter, DC/DC, heater, Zombie-Slave and CAN buses itself, also without a display, and
// keeps them with a freeze frame in the EEPROM (fault_storage.h). Same code again in the same boot:
// count and last time only. The PWA shows the log (/api/faults), the overlay and the texts.
#ifndef FAULT_LOG_H
#define FAULT_LOG_H

#include <stddef.h>
#include <stdint.h>

#include "fault_storage.h"

// Stable numbers: the PWA keeps the texts per code (pwa/src/js/faults.js), table of all codes in
// documentation/fault_codes.md. 1xx warning, 2xx fault.
enum FaultCode : uint16_t {
    FC_BMS_WARN_CELL_OVERVOLTAGE = 101,
    FC_BMS_WARN_CELL_UNDERVOLTAGE = 102,
    FC_BMS_WARN_CELL_OVERTEMP = 103,
    FC_INVERTER_DERATE = 110,        // lasterr TMPHSMAX, CURRENTLIMIT, TMPMMAX
    FC_HEATSINK_TEMP_CRITICAL = 120,
    FC_MOTOR_TEMP_CRITICAL = 121,
    FC_LOST_BMS = 130,               // received in this boot, then missing (stale)
    FC_LOST_INVERTER = 131,
    FC_LOST_VEHICLE = 132,
    FC_LOST_ZOMBIE = 133,
    FC_BMS_DTC_BASE = 200,           // 200..207: BMS DTC bit 0..7 (0x41C byte 5)
    FC_BMS_STATE_FAULT = 210,
    FC_CONTACTOR_FAULT = 211,
    FC_CONTACTOR_DTC = 212,          // 0x41F manager / positive / precharge DTC
    FC_INVERTER_ERROR = 220,         // other lasterr values
    FC_DCDC_FAULT = 230,
    FC_HEATER_FAULT = 231,
    FC_ZOMBIE_ERROR = 240,
    FC_ZOMBIE_FORCE_SHUTDOWN = 241,
    FC_CAN_BUS_OFF_BASE = 250,       // 250..253: CAN0..CAN3
    FC_ECU_TX_FAILED = 260,          // DME frames not sent on CAN1
};

constexpr uint8_t FAULT_SEVERITY_WARNING = 1;
constexpr uint8_t FAULT_SEVERITY_FAULT = 2;

namespace params {
// Live state for /api/live (signal table, group "faults").
struct FaultSignals {
    uint32_t fault_seq = 0;         // +1 per occurrence (new entry or count); the PWA reloads the log
    uint16_t fault_boot = 0;        // boot number of this run
    uint8_t fault_active_faults = 0;
    uint8_t fault_active_warnings = 0;
    bool fault_clock_set = false;   // the PWA has given the wall clock (clock_epoch)
};
extern FaultSignals faults;
}  // namespace params

// Service task, about every 100 ms: detection (params lock taken inside), EEPROM outside the lock.
// The first call loads the log and counts the boot (not in setup(): keeps the ECU start fast).
void faultService(uint32_t nowMs);
// Wall clock from the PWA (/api/set?clock_epoch=), caller holds the params lock.
void faultSetClock(uint32_t epochS, uint32_t nowMs);
// Clears the log at the next faultService() call (caller holds the params lock).
void faultRequestClear();
// Copy of the valid entries, newest first, and whether each is active now (params lock taken inside).
size_t faultLogCopy(FaultRecord *out, bool *active, size_t max);

#endif
