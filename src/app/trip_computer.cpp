#include "trip_computer.h"

#include <string.h>

#include "986_vehicle_messages.h"
#include "battery_messages.h"
#include "board.h"
#include "canmanager_api.h"
#include "eeprom_at24c.h"
#include "params_lock.h"
#include "energy_counter_tracker.h"
#include "trip_storage.h"

namespace params {
TripSignals trip;
}  // namespace params

namespace {
using Record = TripStorage::TripRecord;

constexpr uint32_t ODOMETER_SETTLE_MS = 500;  // 0x520 cycles its 4 slots every 400 ms
constexpr uint8_t ODOMETER_MAX_STEP_KM = 5;   // larger jumps (e.g. slot 0 not yet decoded) are ignored

TripStorage gStorage;
bool gStorageReady = false;

// All below: params lock held.
Record gSince;
Record gTotal;
bool gDirty = false;        // total changed since the last save
bool gSaveNow = false;      // car stopped or reset: save at the next service call
uint32_t gLastUpdateMs = 0;
bool gMoving = false;
bool gOdometerValid = false;
uint8_t gLastOdometer = 0;
uint32_t gOdometerFreshSinceMs = 0;
bool gOdometerWasFresh = false;
uint8_t gLastVehicleState = 0;
EnergyCounterTracker gEnergy;  // BMS counters 0x420 (issue #46)
uint32_t gLastEnergyFrame = 0;

float avgSpeed(const Record &r) {
    return r.driving_ms > 0U ? r.distance_km / ((float)r.driving_ms / 3600000.0f) : NAN;
}

void publish() {
    params::TripSignals &t = params::trip;
    t.trip_distance_km = gSince.distance_km;
    t.trip_duration_s = gSince.driving_ms / 1000U;
    t.trip_avg_speed_kmh = avgSpeed(gSince);
    t.trip_total_distance_km = gTotal.distance_km;
    t.trip_total_duration_s = gTotal.driving_ms / 1000U;
    t.trip_total_avg_speed_kmh = avgSpeed(gTotal);
    if (gEnergy.valid()) {  // energy only once 0x420 was received since the start
        t.trip_energy_net_kwh = gSince.energy_out_kwh - gSince.energy_regen_kwh;
        t.trip_energy_regen_kwh = gSince.energy_regen_kwh;
        t.trip_consumption_kwh_100km = gSince.distance_km >= 1.0f ? t.trip_energy_net_kwh * 100.0f / gSince.distance_km : NAN;
        t.trip_total_energy_net_kwh = gTotal.energy_out_kwh - gTotal.energy_regen_kwh;
        t.trip_total_energy_regen_kwh = gTotal.energy_regen_kwh;
        t.trip_total_consumption_kwh_100km =
            gTotal.distance_km >= 1.0f ? t.trip_total_energy_net_kwh * 100.0f / gTotal.distance_km : NAN;
    }
}

// Odometer slot 0 counts +1 per km and wraps at 64. Returns the km driven since the last call.
uint8_t odometerStep(uint32_t nowMs) {
    const bool fresh = rxFresh(RX_VEH_520, nowMs);
    if (!fresh) {
        gOdometerWasFresh = false;
        gOdometerValid = false;
        return 0;
    }
    if (!gOdometerWasFresh) {
        gOdometerWasFresh = true;
        gOdometerFreshSinceMs = nowMs;
    }
    if (nowMs - gOdometerFreshSinceMs < ODOMETER_SETTLE_MS) {
        return 0;  // slot 0 may not be decoded yet
    }
    const uint8_t now = params::vehicle.odometer_slot0 & 0x3FU;
    if (!gOdometerValid) {
        gOdometerValid = true;
        gLastOdometer = now;
        return 0;
    }
    const uint8_t step = (uint8_t)((now - gLastOdometer) & 0x3FU);
    gLastOdometer = now;
    return step <= ODOMETER_MAX_STEP_KM ? step : 0;
}
}  // namespace

void tripBegin() {
    Record loaded;
    const bool found = eepromReady() && gStorage.begin(loaded);
    gStorageReady = eepromReady();
    ParamsGuard guard;
    if (found) {
        gTotal = loaded;
    }
    publish();
    VCU_LOG("[TRIP] total %s: %.0f km, %lu s (slot %u, seq %lu)\n", found ? "loaded" : "empty", gTotal.distance_km,
            (unsigned long)(gTotal.driving_ms / 1000U), (unsigned)gStorage.slot(), (unsigned long)gStorage.sequence());
}

void tripUpdate(uint32_t nowMs) {
    const uint32_t dt = gLastUpdateMs == 0U ? 0U : nowMs - gLastUpdateMs;
    gLastUpdateMs = nowMs;

    // Trip "since start" restarts when the Zombie-Slave leaves SLEEP (vehicle_state 0).
    if (rxFresh(RX_ZS_437, nowMs)) {
        const uint8_t state = params::battery.vehicle_state;
        if (gLastVehicleState == 0U && state != 0U) {
            gSince = Record{};
        }
        gLastVehicleState = state;
    }

    const uint8_t km = odometerStep(nowMs);
    if (km > 0U) {
        gSince.distance_km += km;
        gTotal.distance_km += km;
        gDirty = true;
    }

    // Energy: each 0x420 frame once; the change of both counters goes into both trips.
    const params::BatterySignals &b = params::battery;
    if (b.energy_frames != gLastEnergyFrame) {
        gLastEnergyFrame = b.energy_frames;
        uint32_t dOut = 0;
        uint32_t dIn = 0;
        gEnergy.step(b.energy_discharged_cwh, b.energy_charged_cwh, dOut, dIn);
        // "Charged" includes the charger: while the Zombie-Slave reports CHARGE the change is not
        // trip energy (the reference still follows, so nothing is counted later).
        const bool charging = rxFresh(RX_ZS_437, nowMs) && b.charging_active;
        if (!charging && (dOut > 0U || dIn > 0U)) {
            const float out = (float)dOut * 0.01f;
            const float in = (float)dIn * 0.01f;
            gSince.energy_out_kwh += out;
            gSince.energy_regen_kwh += in;
            gTotal.energy_out_kwh += out;
            gTotal.energy_regen_kwh += in;
            gDirty = true;
        }
    }

    const bool moving = rxFresh(RX_VEH_1A0, nowMs) && params::vehicle.vehicle_reference_speed > TRIP_MOVING_KMH;
    if (moving) {
        gSince.driving_ms += dt;
        gTotal.driving_ms += dt;
        gDirty = true;
    } else if (gMoving && gDirty) {
        gSaveNow = true;  // car stopped: keep what was driven
    }
    gMoving = moving;
    publish();
}

void tripRequestReset() {
    gTotal = Record{};
    gDirty = true;
    gSaveNow = true;
    publish();
}

void tripService(uint32_t nowMs) {
    static uint32_t lastSave = 0;
    if (!gStorageReady) {
        return;
    }
    Record total;
    {
        ParamsGuard guard;
        if (!gDirty || (!gSaveNow && nowMs - lastSave < TRIP_SAVE_PERIOD_MS)) {
            return;
        }
        total = gTotal;
        gDirty = false;
        gSaveNow = false;
    }
    lastSave = nowMs;
    // EEPROM write outside the lock.
    if (!gStorage.save(total)) {
        ParamsGuard guard;
        gDirty = true;  // try again later
        VCU_LOG("[TRIP] save FAILED\n");
    }
}
