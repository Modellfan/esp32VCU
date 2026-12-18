#ifndef PORSCHE_986_ECU_MESSAGES_H
#define PORSCHE_986_ECU_MESSAGES_H

#include <Arduino.h>
#include <ACAN2515.h>

namespace params {

struct EcuSignals {
    // Fixed bit patterns and the 0x289 byte-0 sequence are compile-time constants in
    // 986_ecu_messages.cpp (issue #53); this struct holds only signal values.

    // PQ Motor_2 mapped to CAN ID 0x289 (30 ms).
    uint8_t motor2_multiplex_selector = 0;
    uint8_t motor2_can_version = 0;
    uint8_t motor2_engine_code = 0;
    uint8_t motor2_transmission_code = 0;
    float motor2_max_torque_nm = 510.0f;
    float motor2_coolant_temperature = -48.0f;
    bool motor2_brake_light_switch = false;
    bool motor2_brake_test_switch = false;
    bool motor2_coolant_temp_not_ok = true;
    bool motor2_ac_compressor_active = false;
    bool motor2_normal_operation_active = true;
    bool motor2_drivetrain_coordinator_active = false;
    uint8_t motor2_cruise_control_status = 0;
    bool motor2_speed_limiter_selected = false;
    bool motor2_cruise_control_regulating = true;
    bool motor2_sport_error = true;
    bool motor2_offroad_mode_active = true;
    float motor2_biodiesel_content_percent = 37.5f;
    float motor2_cruise_target_speed_kmh = 174.08f;
    float motor2_idle_target_speed_rpm = 1230.0f;
    float motor2_limited_torque_percent = 39.78f;
    float motor2_min_torque_ignition_retard_percent = 37.83f;

    float engine_speed_rpm = 0.0f;
    float throttle_position_280 = 37.5f;
    float pedal_position_1 = 1.0f;
    float pedal_position_2 = 28.0f;
    // 0x280 bit 0, byte 1, byte 6 (DBC MO1_Leergas, MO1_Mi_Moment, MO1_Verlustmoment, 2026-12-18).
    // Defaults reproduce the former fixed bytes 0x69 and 0x54 of the original DME.
    bool mo1_idle = false;
    float mo1_inner_torque_pct = 40.95f;  // raw 0x69
    float mo1_loss_torque_pct = 32.76f;   // raw 0x54

    float inlet_air_temperature = -47.25f;
    float throttle_position_1_298 = 37.890625f;
    float throttle_position_2_298 = 48.828125f;
    float barometric_pressure_mbar = 0.0f;
    uint8_t vehicle_speed_298_raw = 0;

    bool check_engine_light = false;
    bool check_engine_light_bit1 = false;
    bool engine_stat_bool2 = false;
    bool reduced_power = false;
    bool fan_error = false;
    bool engine_stat_bool5 = false;
    bool engine_stat_bool6 = false;
    bool engine_stat_bool7 = false;

    bool mo5_vorgluehen = false;
    bool mo5_e_gas = false;
    bool mo5_obd_2 = false;
    bool mo5_heissl = false;
    bool mo5_klimakompr = false;
    bool mo5_feld_kuehl = false;
    bool mo5_kliko_red = false;
    uint32_t mo5_verbrauch_ul = 0;
    bool mo5_ueberlverb = false;
    float mo5_oil_temp_c = -48.0f;  // 0x4E0 byte 5 (DBC MO5_Oeltemp), raw 0 like the 986 DME with the engine off

    uint8_t unknown_4f8[8] = {0};
    uint8_t unknown_7a0[8] = {0x85, 0x0C, 0x00, 0x03, 0x00, 0x00, 0xFF, 0x02};
};

extern EcuSignals ecu;

// Values set through /api/set-ecu that the cluster calculation would otherwise overwrite.
// Priority: override > calculation > default value (VCU-DEC-005). Applied at the end of
// updateCluster().
struct EcuOverrides {
    bool engine_speed_active = false;
    float engine_speed_rpm = 0.0f;
    bool coolant_temp_active = false;
    float coolant_temp_c = 0.0f;
    bool coolant_warning_active = false;
    bool coolant_warning = false;
    bool fuel_active = false;
    uint32_t fuel_ul = 0;
};

extern EcuOverrides ecu_override;

} // namespace params

bool decode986Ecu0x280(const CANMessage &frame);
bool decode986Ecu0x289(const CANMessage &frame);
bool decode986Ecu0x298(const CANMessage &frame);
bool decode986Ecu0x4E0(const CANMessage &frame);
bool decode986Ecu0x4F8(const CANMessage &frame);
bool decode986Ecu0x7A0(const CANMessage &frame);
bool decode986Ecu(const CANMessage &frame);

void encode986Ecu0x280(CANMessage &frame);
void encode986Ecu0x289(CANMessage &frame);
void encode986Ecu0x298(CANMessage &frame);
void encode986Ecu0x4E0(CANMessage &frame);
void encode986Ecu0x4F8(CANMessage &frame);
void encode986Ecu0x7A0(CANMessage &frame);

#endif
