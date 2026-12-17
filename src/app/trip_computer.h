// Trip computer (VCU-REQ-025): trip "since start" and trip "total" (kept in the EEPROM,
// VCU-DEC-022). Distance from the cluster odometer (0x520 slot 0, +1 per km), driving time while
// the ABS reference speed is above 1 km/h, energy from the TeensyBMS energy counters 0x420 (issue
// #46; NaN = "--" until a frame was received; not counted while the Zombie-Slave reports CHARGE).
#ifndef TRIP_COMPUTER_H
#define TRIP_COMPUTER_H

#include <Arduino.h>

namespace params {
struct TripSignals {
    float trip_distance_km = 0.0f;           // since start
    uint32_t trip_duration_s = 0;
    float trip_avg_speed_kmh = NAN;
    float trip_energy_net_kwh = NAN;
    float trip_energy_regen_kwh = NAN;
    float trip_consumption_kwh_100km = NAN;
    float trip_total_distance_km = 0.0f;     // since the last reset, kept over a restart
    uint32_t trip_total_duration_s = 0;
    float trip_total_avg_speed_kmh = NAN;
    float trip_total_energy_net_kwh = NAN;
    float trip_total_energy_regen_kwh = NAN;
    float trip_total_consumption_kwh_100km = NAN;
};
extern TripSignals trip;
}  // namespace params

constexpr float TRIP_MOVING_KMH = 1.0f;
constexpr uint32_t TRIP_SAVE_PERIOD_MS = 60000;

// setup(), after eepromBegin(): loads the total trip.
void tripBegin();
// Every 100 ms from loop() with the params lock held: counts distance, time, energy.
void tripUpdate(uint32_t nowMs);
// /api/set?trip_reset=1 (params lock held): clears the total trip and saves it.
void tripRequestReset();
// Web task (EEPROM access), without the lock: saves the total every 60 s, when the car stops
// and after a reset, if something changed.
void tripService(uint32_t nowMs);

#endif
