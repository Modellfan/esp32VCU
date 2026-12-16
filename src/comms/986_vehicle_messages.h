#ifndef PORSCHE_986_VEHICLE_MESSAGES_H
#define PORSCHE_986_VEHICLE_MESSAGES_H

#include <Arduino.h>
#include <ACAN2515.h>

namespace params {

struct VehicleSignals {
    bool frei_bremse_3_1 = false;
    float wheel_speed_fl_legacy = 0.0f;
    bool frei_bremse_3_2 = false;
    float wheel_speed_fr_legacy = 0.0f;
    bool frei_bremse_3_3 = false;
    float wheel_speed_rl_legacy = 0.0f;
    bool frei_bremse_3_4 = false;
    float wheel_speed_rr_legacy = 0.0f;

    bool tcs_intervention = false;
    bool msr_request = false;
    bool abs_intervention = false;
    bool abd_intervention = false;
    bool fdr_intervention = false;
    uint8_t asr_control_mode = 0;
    bool fdr_lamp = false;
    bool abs_warning_lamp = false;
    bool fdr_lamp2 = false;
    bool brake_warning_lamp = false;
    bool brake_switch = false;
    bool brake_switch_inverted = false;
    bool rough_road_suppression = false;
    bool rough_road_suppression_status = false;
    bool handbrake_switch = false;
    bool psm_button_lamp = false;
    float vehicle_reference_speed = 0.0f;
    float tcs_intervention_slow = 0.0f;
    float tcs_intervention_fast = 0.0f;
    uint8_t br1_counter = 0;              // byte 6: 8-bit message counter (DBC BR1_Zaehler)
    // byte 7 (DBC BR1_Querbeschl, issue #12): raw*0.1-12.8 m/s2 shown in g, + = left turn;
    // NAN while the ABS initialises (raw 0 for ~0.4 s after ignition on).
    float lateral_acceleration = 0.0f;

    float ambient_temperature = 0.0f;
    float oil_pressure = 0.0f;        // NAN for raw 0xFF (DBC: not available, all logs)
    uint8_t light_dimmer = 0;
    // 0x520 byte 5 (DBC Kombi_Mux 40|2 + Odometer_km_0..3 42|6, issue #13): one 6-bit slot per
    // frame. Slot 0 counts +1 per km; weights of slots 1-3 OPEN (986 #5), so only raw slots here.
    uint8_t odometer_slot0 = 0;
    uint8_t odometer_slot1 = 0;
    uint8_t odometer_slot2 = 0;
    uint8_t odometer_slot3 = 0;

    // 0x0C0 (DBC Lenkwinkel__RB_ 5|11 signed, 2.5 deg, issue #15): + = right turn (logs 2026-12-16).
    float lenkwinkel_rb = 0.0f;
    bool lws_ok_rb = false;
    bool lws_abgleich_rb = false;
    bool frei_lenkwinkel_1_1_rb = false;
    bool fine_check_rb = false;
    bool coarse_check_rb = false;

    // 0x4A1 ABS_2 (DBC, issue #11): four 11-bit wheel pulse counters (~41.8 mm per count, wrap
    // at 2048; front/rear assignment OPEN 986 #3), frame counter and 8-bit ms time stamp.
    uint16_t wheel_pulses_vl = 0;
    uint16_t wheel_pulses_vr = 0;
    uint16_t wheel_pulses_hl = 0;
    uint16_t wheel_pulses_hr = 0;
    uint8_t abs2_counter = 0;
    bool abs2_init_ok = false;
    uint8_t abs2_time_ms = 0;

    // 0x510 (DBC, issue #14): VehicleSpeed 0|14 x 0.25 km/h, bit 14 = valid (0 for ~1 s after start).
    float vehicle_speed_510 = 0.0f;
    bool vehicle_speed_510_valid = false;
    bool indicator_left = false;
    bool indicator_right = false;
    bool tempomat_button = false;
    bool steeringwheel_button_up = false;
    bool steeringwheel_button_down = false;

    uint8_t prnd_pos = 0;

    uint8_t unknown_560[8] = {0};
};

extern VehicleSignals vehicle;

} // namespace params

bool decode986Vehicle0x2A8(const CANMessage &frame);
bool decode986Vehicle0x1A0(const CANMessage &frame);
bool decode986Vehicle0x520(const CANMessage &frame);
bool decode986Vehicle0x00C0(const CANMessage &frame);
bool decode986Vehicle0x4A1(const CANMessage &frame);
bool decode986Vehicle0x510(const CANMessage &frame);
bool decode986Vehicle0x440(const CANMessage &frame);
bool decode986Vehicle0x560(const CANMessage &frame);
bool decode986Vehicle(const CANMessage &frame);

void encode986Vehicle0x2A8(CANMessage &frame);
void encode986Vehicle0x1A0(CANMessage &frame);
void encode986Vehicle0x520(CANMessage &frame);
void encode986Vehicle0x00C0(CANMessage &frame);
void encode986Vehicle0x4A1(CANMessage &frame);
void encode986Vehicle0x510(CANMessage &frame);
void encode986Vehicle0x440(CANMessage &frame);
void encode986Vehicle0x560(CANMessage &frame);

#endif
