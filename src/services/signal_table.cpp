#include "signal_table.h"

#include "params_lock.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include <type_traits>

namespace {

// Storage type from the C++ member type (int and int32_t differ on Xtensa, so map by size).
template <typename T> constexpr SigStorage storageOf() {
    static_assert(sizeof(T) <= 4, "signal wider than 32 bit");
    return std::is_same<T, bool>::value ? S_BOOL
         : std::is_floating_point<T>::value ? S_F32
         : std::is_signed<T>::value ? (sizeof(T) == 1 ? S_I8 : sizeof(T) == 2 ? S_I16 : S_I32)
                                    : (sizeof(T) == 1 ? S_U8 : sizeof(T) == 2 ? S_U16 : S_U32);
}

}  // namespace

#define SIG(name, group, Struct, member, format, decimals, rx, flags) \
    { name, group, (uint16_t)offsetof(Struct, member), storageOf<decltype(Struct::member)>(), format, decimals, rx, flags }

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Winvalid-offsetof"
const SignalDef kSignals[] = {
    // Generated 2026-10-28 from the former getLiveJson(); short aliases removed 2026-12-17 (issue #33).
    SIG("thr1_298_pct", G_ECU, params::EcuSignals, throttle_position_1_298, F_NUM, 2, RX_NONE, 0),
    SIG("thr2_298_pct", G_ECU, params::EcuSignals, throttle_position_2_298, F_NUM, 2, RX_NONE, 0),
    SIG("v298_raw", G_ECU, params::EcuSignals, vehicle_speed_298_raw, F_UINT, 0, RX_NONE, 0),
    SIG("wfl_legacy_kmh", G_VEHICLE, params::VehicleSignals, wheel_speed_fl_legacy, F_NUM, 2, RX_VEH_2A8, 0),
    SIG("wfr_legacy_kmh", G_VEHICLE, params::VehicleSignals, wheel_speed_fr_legacy, F_NUM, 2, RX_VEH_2A8, 0),
    SIG("wrl_legacy_kmh", G_VEHICLE, params::VehicleSignals, wheel_speed_rl_legacy, F_NUM, 2, RX_VEH_2A8, 0),
    SIG("wrr_legacy_kmh", G_VEHICLE, params::VehicleSignals, wheel_speed_rr_legacy, F_NUM, 2, RX_VEH_2A8, 0),
    SIG("tcs", G_VEHICLE, params::VehicleSignals, tcs_intervention, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("msr", G_VEHICLE, params::VehicleSignals, msr_request, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("abs", G_VEHICLE, params::VehicleSignals, abs_intervention, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("abd", G_VEHICLE, params::VehicleSignals, abd_intervention, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("fdr", G_VEHICLE, params::VehicleSignals, fdr_intervention, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("asr_mode", G_VEHICLE, params::VehicleSignals, asr_control_mode, F_UINT, 0, RX_VEH_1A0, 0),
    SIG("abs_lamp", G_VEHICLE, params::VehicleSignals, abs_warning_lamp, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("brake_lamp", G_VEHICLE, params::VehicleSignals, brake_warning_lamp, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("brake_sw", G_VEHICLE, params::VehicleSignals, brake_switch, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("brake_sw_inv", G_VEHICLE, params::VehicleSignals, brake_switch_inverted, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("handbrake", G_VEHICLE, params::VehicleSignals, handbrake_switch, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("vref_kmh", G_VEHICLE, params::VehicleSignals, vehicle_reference_speed, F_NUM, 2, RX_VEH_1A0, 0),
    SIG("tcs_slow_pct", G_VEHICLE, params::VehicleSignals, tcs_intervention_slow, F_NUM, 2, RX_VEH_1A0, 0),
    SIG("tcs_fast_pct", G_VEHICLE, params::VehicleSignals, tcs_intervention_fast, F_NUM, 2, RX_VEH_1A0, 0),
    SIG("lat_g", G_VEHICLE, params::VehicleSignals, lateral_acceleration, F_NUM, 2, RX_VEH_1A0, 0),
    SIG("br1_counter", G_VEHICLE, params::VehicleSignals, br1_counter, F_UINT, 0, RX_VEH_1A0, 0),
    SIG("check_engine_light", G_ECU, params::EcuSignals, check_engine_light, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("check_engine_light_bit1", G_ECU, params::EcuSignals, check_engine_light_bit1, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("engine_stat_bool2", G_ECU, params::EcuSignals, engine_stat_bool2, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("reduced_power", G_ECU, params::EcuSignals, reduced_power, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("fan_error", G_ECU, params::EcuSignals, fan_error, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("engine_stat_bool5", G_ECU, params::EcuSignals, engine_stat_bool5, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("engine_stat_bool6", G_ECU, params::EcuSignals, engine_stat_bool6, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("engine_stat_bool7", G_ECU, params::EcuSignals, engine_stat_bool7, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_vorgluehen", G_ECU, params::EcuSignals, mo5_vorgluehen, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_e_gas", G_ECU, params::EcuSignals, mo5_e_gas, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_obd_2", G_ECU, params::EcuSignals, mo5_obd_2, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_heissl", G_ECU, params::EcuSignals, mo5_heissl, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_klimakompr", G_ECU, params::EcuSignals, mo5_klimakompr, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_feld_kuehl", G_ECU, params::EcuSignals, mo5_feld_kuehl, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_kliko_red", G_ECU, params::EcuSignals, mo5_kliko_red, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_verbrauch_ul", G_ECU, params::EcuSignals, mo5_verbrauch_ul, F_UINT, 0, RX_NONE, OVR_FUEL),
    SIG("mo5_ueberlverb", G_ECU, params::EcuSignals, mo5_ueberlverb, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo5_oil_temp_c", G_ECU, params::EcuSignals, mo5_oil_temp_c, F_NUM, 2, RX_NONE, W_ECU),
    SIG("ambient_c", G_VEHICLE, params::VehicleSignals, ambient_temperature, F_NUM, 2, RX_VEH_520, 0),
    SIG("oil_pressure_bar", G_VEHICLE, params::VehicleSignals, oil_pressure, F_NUM, 2, RX_VEH_520, 0),
    SIG("light_dimmer", G_VEHICLE, params::VehicleSignals, light_dimmer, F_UINT, 0, RX_VEH_520, 0),
    SIG("odometer_slot0", G_VEHICLE, params::VehicleSignals, odometer_slot0, F_UINT, 0, RX_VEH_520, 0),
    SIG("odometer_slot1", G_VEHICLE, params::VehicleSignals, odometer_slot1, F_UINT, 0, RX_VEH_520, 0),
    SIG("odometer_slot2", G_VEHICLE, params::VehicleSignals, odometer_slot2, F_UINT, 0, RX_VEH_520, 0),
    SIG("odometer_slot3", G_VEHICLE, params::VehicleSignals, odometer_slot3, F_UINT, 0, RX_VEH_520, 0),
    SIG("lenkwinkel_rb", G_VEHICLE, params::VehicleSignals, lenkwinkel_rb, F_NUM, 2, RX_VEH_0C0, 0),
    SIG("lws_ok_rb", G_VEHICLE, params::VehicleSignals, lws_ok_rb, F_BOOL, 0, RX_VEH_0C0, 0),
    SIG("lws_abgleich_rb", G_VEHICLE, params::VehicleSignals, lws_abgleich_rb, F_BOOL, 0, RX_VEH_0C0, 0),
    SIG("frei_lenkwinkel_1_1_rb", G_VEHICLE, params::VehicleSignals, frei_lenkwinkel_1_1_rb, F_BOOL, 0, RX_VEH_0C0, 0),
    SIG("fine_check_rb", G_VEHICLE, params::VehicleSignals, fine_check_rb, F_BOOL, 0, RX_VEH_0C0, 0),
    SIG("coarse_check_rb", G_VEHICLE, params::VehicleSignals, coarse_check_rb, F_BOOL, 0, RX_VEH_0C0, 0),
    SIG("fdr_lamp", G_VEHICLE, params::VehicleSignals, fdr_lamp, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("fdr_lamp2", G_VEHICLE, params::VehicleSignals, fdr_lamp2, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("rough_road_suppression", G_VEHICLE, params::VehicleSignals, rough_road_suppression, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("rough_road_suppression_status", G_VEHICLE, params::VehicleSignals, rough_road_suppression_status, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("psm_button_lamp", G_VEHICLE, params::VehicleSignals, psm_button_lamp, F_BOOL, 0, RX_VEH_1A0, 0),
    SIG("wheel_pulses_vl", G_VEHICLE, params::VehicleSignals, wheel_pulses_vl, F_UINT, 0, RX_VEH_4A1, 0),
    SIG("wheel_pulses_vr", G_VEHICLE, params::VehicleSignals, wheel_pulses_vr, F_UINT, 0, RX_VEH_4A1, 0),
    SIG("wheel_pulses_hl", G_VEHICLE, params::VehicleSignals, wheel_pulses_hl, F_UINT, 0, RX_VEH_4A1, 0),
    SIG("wheel_pulses_hr", G_VEHICLE, params::VehicleSignals, wheel_pulses_hr, F_UINT, 0, RX_VEH_4A1, 0),
    SIG("abs2_counter", G_VEHICLE, params::VehicleSignals, abs2_counter, F_UINT, 0, RX_VEH_4A1, 0),
    SIG("abs2_init_ok", G_VEHICLE, params::VehicleSignals, abs2_init_ok, F_BOOL, 0, RX_VEH_4A1, 0),
    SIG("abs2_time_ms", G_VEHICLE, params::VehicleSignals, abs2_time_ms, F_UINT, 0, RX_VEH_4A1, 0),
    SIG("vehicle_speed_510", G_VEHICLE, params::VehicleSignals, vehicle_speed_510, F_NUM, 2, RX_VEH_510, 0),
    SIG("vehicle_speed_510_valid", G_VEHICLE, params::VehicleSignals, vehicle_speed_510_valid, F_BOOL, 0, RX_VEH_510, 0),
    SIG("indicator_left", G_VEHICLE, params::VehicleSignals, indicator_left, F_BOOL, 0, RX_VEH_510, 0),
    SIG("indicator_right", G_VEHICLE, params::VehicleSignals, indicator_right, F_BOOL, 0, RX_VEH_510, 0),
    SIG("tempomat_button", G_VEHICLE, params::VehicleSignals, tempomat_button, F_BOOL, 0, RX_VEH_510, 0),
    SIG("steeringwheel_button_up", G_VEHICLE, params::VehicleSignals, steeringwheel_button_up, F_BOOL, 0, RX_VEH_510, 0),
    SIG("steeringwheel_button_down", G_VEHICLE, params::VehicleSignals, steeringwheel_button_down, F_BOOL, 0, RX_VEH_510, 0),
    SIG("prnd_pos", G_VEHICLE, params::VehicleSignals, prnd_pos, F_UINT, 0, RX_VEH_440, 0),
    SIG("sdu_opmode", G_SDU, params::TeslaSduSignals, opmode, F_INT, 0, RX_SDU_505, 0),
    SIG("sdu_lasterr", G_SDU, params::TeslaSduSignals, lasterr, F_INT, 0, RX_SDU_505, 0),
    SIG("sdu_status", G_SDU, params::TeslaSduSignals, status, F_UINT, 0, RX_SDU_505, 0),
    SIG("sdu_udc", G_SDU, params::TeslaSduSignals, udc, F_NUM, 3, RX_SDU_500, 0),
    SIG("sdu_idc", G_SDU, params::TeslaSduSignals, idc, F_NUM, 3, RX_SDU_500, 0),
    SIG("sdu_power_kw", G_SDU, params::TeslaSduSignals, power_kw, F_NUM, 2, RX_SDU_500, 0),
    SIG("sdu_il1", G_SDU, params::TeslaSduSignals, il1, F_NUM, 2, RX_SDU_500, 0),
    SIG("sdu_il2", G_SDU, params::TeslaSduSignals, il2, F_NUM, 2, RX_SDU_500, 0),
    SIG("sdu_fstat", G_SDU, params::TeslaSduSignals, fstat, F_NUM, 2, RX_SDU_501, 0),
    SIG("sdu_speed", G_SDU, params::TeslaSduSignals, speed, F_INT, 0, RX_SDU_501, 0),
    SIG("sdu_cruisespeed", G_SDU, params::TeslaSduSignals, cruisespeed, F_INT, 0, RX_SDU_507, 0),
    SIG("sdu_turns", G_SDU, params::TeslaSduSignals, turns, F_INT, 0, RX_SDU_508, 0),
    SIG("sdu_amp", G_SDU, params::TeslaSduSignals, amp, F_NUM, 2, RX_SDU_503, 0),
    SIG("sdu_angle", G_SDU, params::TeslaSduSignals, angle, F_NUM, 1, RX_SDU_503, 0),
    SIG("sdu_pot", G_SDU, params::TeslaSduSignals, pot, F_INT, 0, RX_SDU_503, 0),
    SIG("sdu_pot2", G_SDU, params::TeslaSduSignals, pot2, F_INT, 0, RX_SDU_503, 0),
    SIG("sdu_potnom", G_SDU, params::TeslaSduSignals, potnom, F_NUM, 2, RX_SDU_503, 0),
    SIG("sdu_regenpreset", G_SDU, params::TeslaSduSignals, regenpreset, F_NUM, 2, RX_SDU_504, 0),
    SIG("sdu_din_ocur", G_SDU, params::TeslaSduSignals, din_ocur, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_bms", G_SDU, params::TeslaSduSignals, din_bms, F_INT, 0, RX_SDU_507, 0),
    SIG("sdu_seldir", G_SDU, params::TeslaSduSignals, seldir, F_INT, 0, RX_SDU_504, 0),
    SIG("sdu_rotordir", G_SDU, params::TeslaSduSignals, rotordir, F_INT, 0, RX_SDU_504, 0),
    SIG("sdu_tmphs", G_SDU, params::TeslaSduSignals, tmphs, F_NUM, 2, RX_SDU_504, 0),
    SIG("sdu_tmpm", G_SDU, params::TeslaSduSignals, tmpm, F_NUM, 2, RX_SDU_504, 0),
    SIG("sdu_uaux", G_SDU, params::TeslaSduSignals, uaux, F_NUM, 2, RX_SDU_504, 0),
    SIG("sdu_pwmio", G_SDU, params::TeslaSduSignals, pwmio, F_UINT, 0, RX_SDU_505, 0),
    SIG("sdu_canio", G_SDU, params::TeslaSduSignals, canio, F_UINT, 0, RX_SDU_505, 0),
    SIG("sdu_din_cruise", G_SDU, params::TeslaSduSignals, din_cruise, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_start", G_SDU, params::TeslaSduSignals, din_start, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_brake", G_SDU, params::TeslaSduSignals, din_brake, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_mprot", G_SDU, params::TeslaSduSignals, din_mprot, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_forward", G_SDU, params::TeslaSduSignals, din_forward, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_reverse", G_SDU, params::TeslaSduSignals, din_reverse, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_emcystop", G_SDU, params::TeslaSduSignals, din_emcystop, F_INT, 0, RX_SDU_506, 0),
    SIG("sdu_din_desat", G_SDU, params::TeslaSduSignals, din_desat, F_INT, 0, RX_SDU_507, 0),
    SIG("sdu_uptime", G_SDU, params::TeslaSduSignals, uptime, F_UINT, 0, RX_SDU_508, 0),
    SIG("sdu_uptime_s", G_SDU, params::TeslaSduSignals, uptime_s, F_NUM, 2, RX_SDU_508, 0),
    SIG("sdu_cpuload", G_SDU, params::TeslaSduSignals, cpuload, F_NUM, 1, RX_SDU_505, 0),
    SIG("sdu_ilmax", G_SDU, params::TeslaSduSignals, ilmax, F_NUM, 2, RX_SDU_501, 0),
    SIG("sdu_uac", G_SDU, params::TeslaSduSignals, uac, F_NUM, 2, RX_SDU_501, 0),
    SIG("sdu_il1rms", G_SDU, params::TeslaSduSignals, il1rms, F_NUM, 2, RX_SDU_502, 0),
    SIG("sdu_il2rms", G_SDU, params::TeslaSduSignals, il2rms, F_NUM, 2, RX_SDU_502, 0),
    SIG("sdu_boostcalc", G_SDU, params::TeslaSduSignals, boostcalc, F_NUM, 2, RX_SDU_502, 0),
    SIG("sdu_fweakcalc", G_SDU, params::TeslaSduSignals, fweakcalc, F_NUM, 2, RX_SDU_502, 0),
    SIG("cluster_power_percent_max", G_CLUSTER, params::ClusterSignals, power_percent_max, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_power_percent_dyn", G_CLUSTER, params::ClusterSignals, power_percent_dyn, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_needle_position", G_CLUSTER, params::ClusterSignals, needle_position, F_INT, 0, RX_NONE, 0),
    SIG("cluster_total_fuel_l", G_CLUSTER, params::ClusterSignals, total_fuel, F_NUM, 6, RX_NONE, 0),
    SIG("cluster_heatsink_temp_critical", G_CLUSTER, params::ClusterSignals, heatsink_temp_critical, F_BOOL, 0, RX_NONE, 0),
    SIG("cluster_motor_temp_critical", G_CLUSTER, params::ClusterSignals, motor_temp_critical, F_BOOL, 0, RX_NONE, 0),
    SIG("cluster_acceleration_run_active", G_CLUSTER, params::ClusterSignals, acceleration_run_active, F_BOOL, 0, RX_NONE, 0),
    SIG("cluster_acceleration_run_time_s", G_CLUSTER, params::ClusterSignals, acceleration_run_time_s, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_acceleration_0_50_last_s", G_CLUSTER, params::ClusterSignals, acceleration_0_50_last_s, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_acceleration_0_50_best_s", G_CLUSTER, params::ClusterSignals, acceleration_0_50_best_s, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_acceleration_0_100_last_s", G_CLUSTER, params::ClusterSignals, acceleration_0_100_last_s, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_acceleration_0_100_best_s", G_CLUSTER, params::ClusterSignals, acceleration_0_100_best_s, F_NUM, 3, RX_NONE, 0),
    SIG("cluster_acceleration_0_50_valid", G_CLUSTER, params::ClusterSignals, acceleration_0_50_valid, F_BOOL, 0, RX_NONE, 0),
    SIG("cluster_acceleration_0_100_valid", G_CLUSTER, params::ClusterSignals, acceleration_0_100_valid, F_BOOL, 0, RX_NONE, 0),
    SIG("cluster_sdu_data_ok", G_CLUSTER, params::ClusterSignals, sdu_data_ok, F_BOOL, 0, RX_NONE, 0),
    SIG("cluster_needle_reverse", G_CLUSTER, params::ClusterSignals, needle_reverse, F_UINT, 0, RX_NONE, W_ECU),
    SIG("cluster_needle_neutral", G_CLUSTER, params::ClusterSignals, needle_neutral, F_UINT, 0, RX_NONE, W_ECU),
    SIG("cluster_needle_offset", G_CLUSTER, params::ClusterSignals, needle_offset, F_UINT, 0, RX_NONE, W_ECU),
    SIG("cluster_needle_drive_max", G_CLUSTER, params::ClusterSignals, needle_drive_max, F_UINT, 0, RX_NONE, W_ECU),
    SIG("cluster_needle_regen_min", G_CLUSTER, params::ClusterSignals, needle_regen_min, F_UINT, 0, RX_NONE, W_ECU),
    SIG("cluster_needle_drive_offset", G_CLUSTER, params::ClusterSignals, needle_drive_offset, F_INT, 0, RX_NONE, W_ECU),
    SIG("cluster_heatsink_critical_c", G_CLUSTER, params::ClusterSignals, heatsink_critical_c, F_INT, 0, RX_NONE, W_ECU),
    SIG("cluster_motor_critical_c", G_CLUSTER, params::ClusterSignals, motor_critical_c, F_INT, 0, RX_NONE, W_ECU),
    SIG("target_charge_pct", G_CHARGING, params::ChargingSignals, target_charge_pct, F_NUM, 0, RX_NONE, 0),
    SIG("ac_current_limit_a", G_CHARGING, params::ChargingSignals, ac_current_limit_a, F_NUM, 0, RX_NONE, 0),
    SIG("digital_pot_pct", G_DIGIPOT, params::DigipotSignals, digipot_applied_pct, F_UINT, 0, RX_NONE, 0),
    SIG("digital_pot_wiper", G_DIGIPOT, params::DigipotSignals, digipot_wiper, F_UINT, 0, RX_NONE, 0),
    SIG("digital_pot_enabled", G_DIGIPOT, params::DigipotSignals, digipot_enabled, F_BOOL, 0, RX_NONE, 0),
    SIG("coolant_fan_level", G_FAN, params::FanSignals, fan_level, F_UINT, 0, RX_NONE, 0),
    SIG("coolant_fan_low_output", G_FAN, params::FanSignals, fan_stage1, F_BOOL, 0, RX_NONE, 0),
    SIG("coolant_fan_high_output", G_FAN, params::FanSignals, fan_stage2, F_BOOL, 0, RX_NONE, 0),
    SIG("motor2_coolant_temperature", G_ECU, params::EcuSignals, motor2_coolant_temperature, F_NUM, 2, RX_NONE, OVR_COOLANT_TEMP),
    SIG("motor2_brake_light_switch", G_ECU, params::EcuSignals, motor2_brake_light_switch, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_brake_test_switch", G_ECU, params::EcuSignals, motor2_brake_test_switch, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_coolant_temp_not_ok", G_ECU, params::EcuSignals, motor2_coolant_temp_not_ok, F_BOOL, 0, RX_NONE, OVR_COOLANT_WARNING),
    SIG("motor2_ac_compressor_active", G_ECU, params::EcuSignals, motor2_ac_compressor_active, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_normal_operation_active", G_ECU, params::EcuSignals, motor2_normal_operation_active, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_drivetrain_coordinator_active", G_ECU, params::EcuSignals, motor2_drivetrain_coordinator_active, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_cruise_control_status", G_ECU, params::EcuSignals, motor2_cruise_control_status, F_UINT, 0, RX_NONE, W_ECU),
    SIG("motor2_speed_limiter_selected", G_ECU, params::EcuSignals, motor2_speed_limiter_selected, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_cruise_control_regulating", G_ECU, params::EcuSignals, motor2_cruise_control_regulating, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_sport_error", G_ECU, params::EcuSignals, motor2_sport_error, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_offroad_mode_active", G_ECU, params::EcuSignals, motor2_offroad_mode_active, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("motor2_cruise_target_speed_kmh", G_ECU, params::EcuSignals, motor2_cruise_target_speed_kmh, F_NUM, 2, RX_NONE, W_ECU),
    SIG("motor2_idle_target_speed_rpm", G_ECU, params::EcuSignals, motor2_idle_target_speed_rpm, F_NUM, 2, RX_NONE, W_ECU),
    SIG("motor2_limited_torque_percent", G_ECU, params::EcuSignals, motor2_limited_torque_percent, F_NUM, 2, RX_NONE, W_ECU),
    SIG("motor2_min_torque_ignition_retard_percent", G_ECU, params::EcuSignals, motor2_min_torque_ignition_retard_percent, F_NUM, 2, RX_NONE, W_ECU),
    SIG("engine_speed_rpm", G_ECU, params::EcuSignals, engine_speed_rpm, F_NUM, 2, RX_NONE, OVR_ENGINE_SPEED),
    SIG("throttle_position_280", G_ECU, params::EcuSignals, throttle_position_280, F_NUM, 2, RX_NONE, W_ECU),
    SIG("pedal_position_1", G_ECU, params::EcuSignals, pedal_position_1, F_NUM, 2, RX_NONE, W_ECU),
    SIG("pedal_position_2", G_ECU, params::EcuSignals, pedal_position_2, F_NUM, 2, RX_NONE, W_ECU),
    SIG("mo1_idle", G_ECU, params::EcuSignals, mo1_idle, F_BOOL, 0, RX_NONE, W_ECU),
    SIG("mo1_inner_torque_pct", G_ECU, params::EcuSignals, mo1_inner_torque_pct, F_NUM, 2, RX_NONE, W_ECU),
    SIG("mo1_loss_torque_pct", G_ECU, params::EcuSignals, mo1_loss_torque_pct, F_NUM, 2, RX_NONE, W_ECU),
    SIG("inlet_air_temperature", G_ECU, params::EcuSignals, inlet_air_temperature, F_NUM, 2, RX_NONE, W_ECU),
    SIG("barometric_pressure_mbar", G_ECU, params::EcuSignals, barometric_pressure_mbar, F_NUM, 2, RX_NONE, W_ECU),
    // Fan control (VCU-REQ-008)
    SIG("coolant_fan_mode", G_FAN, params::FanSignals, fan_mode, F_UINT, 0, RX_NONE, 0),
    SIG("coolant_fan_level_manual", G_FAN, params::FanSignals, fan_level_manual, F_UINT, 0, RX_NONE, 0),
    SIG("coolant_fan_level_auto", G_FAN, params::FanSignals, fan_level_auto, F_UINT, 0, RX_NONE, 0),
    SIG("coolant_fan_outputs_enabled", G_FAN, params::FanSignals, fan_outputs_enabled, F_BOOL, 0, RX_NONE, 0),
    SIG("digital_pot_request_pct", G_DIGIPOT, params::DigipotSignals, digipot_pct, F_UINT, 0, RX_NONE, 0),
    // CAN0: TeensyBMS, Zombie-Slave, Tesla DC/DC (VCU-REQ-018, documentation/ZombieSlave_teensybms_dcdc_mvcu.dbc)
    SIG("battery_pack_voltage_v", G_BATTERY, params::BatterySignals, pack_voltage_v, F_NUM, 1, RX_BMS_41A, 0),
    SIG("battery_pack_current_a", G_BATTERY, params::BatterySignals, pack_current_a, F_NUM, 1, RX_BMS_41A, 0),
    SIG("battery_cell_v_min", G_BATTERY, params::BatterySignals, cell_v_min, F_NUM, 2, RX_BMS_41A, 0),
    SIG("battery_cell_v_max", G_BATTERY, params::BatterySignals, cell_v_max, F_NUM, 2, RX_BMS_41A, 0),
    SIG("battery_cell_t_min_c", G_BATTERY, params::BatterySignals, cell_t_min_c, F_INT, 0, RX_BMS_41B, 0),
    SIG("battery_cell_t_max_c", G_BATTERY, params::BatterySignals, cell_t_max_c, F_INT, 0, RX_BMS_41B, 0),
    SIG("battery_balancing_v", G_BATTERY, params::BatterySignals, balancing_v, F_NUM, 2, RX_BMS_41B, 0),
    SIG("battery_cell_delta_mv", G_BATTERY, params::BatterySignals, cell_delta_mv, F_UINT, 0, RX_BMS_41B, 0),
    SIG("battery_pack_power_kw", G_BATTERY, params::BatterySignals, pack_power_kw, F_NUM, 2, RX_BMS_41B, 0),
    SIG("battery_max_discharge_a", G_BATTERY, params::BatterySignals, max_discharge_a, F_NUM, 1, RX_BMS_41C, 0),
    SIG("battery_max_charge_a", G_BATTERY, params::BatterySignals, max_charge_a, F_NUM, 1, RX_BMS_41C, 0),
    SIG("battery_contactor_state", G_BATTERY, params::BatterySignals, contactor_state, F_UINT, 0, RX_BMS_41C, 0),
    SIG("battery_cm_state", G_BATTERY, params::BatterySignals, cm_state, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_cm_dtc", G_BATTERY, params::BatterySignals, cm_dtc, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_precharge_strategy", G_BATTERY, params::BatterySignals, precharge_strategy, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_positive_state", G_BATTERY, params::BatterySignals, positive_state, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_positive_dtc", G_BATTERY, params::BatterySignals, positive_dtc, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_precharge_state", G_BATTERY, params::BatterySignals, precharge_state, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_precharge_dtc", G_BATTERY, params::BatterySignals, precharge_dtc, F_UINT, 0, RX_BMS_41F, 0),
    SIG("battery_negative_closed", G_BATTERY, params::BatterySignals, negative_closed, F_BOOL, 0, RX_BMS_41F, 0),
    SIG("battery_contactor_supply_ok", G_BATTERY, params::BatterySignals, contactor_supply_ok, F_BOOL, 0, RX_BMS_41F, 0),
    SIG("battery_positive_feedback", G_BATTERY, params::BatterySignals, positive_feedback, F_BOOL, 0, RX_BMS_41F, 0),
    SIG("battery_precharge_feedback", G_BATTERY, params::BatterySignals, precharge_feedback, F_BOOL, 0, RX_BMS_41F, 0),
    SIG("battery_positive_can_open", G_BATTERY, params::BatterySignals, positive_can_open, F_BOOL, 0, RX_BMS_41F, 0),
    SIG("battery_energy_discharged_cwh", G_BATTERY, params::BatterySignals, energy_discharged_cwh, F_UINT, 0, RX_BMS_420, 0),
    SIG("battery_energy_charged_cwh", G_BATTERY, params::BatterySignals, energy_charged_cwh, F_UINT, 0, RX_BMS_420, 0),
    SIG("battery_dtc_flags", G_BATTERY, params::BatterySignals, dtc_flags, F_UINT, 0, RX_BMS_41C, 0),
    SIG("battery_warn_cell_overvoltage", G_BATTERY, params::BatterySignals, warn_cell_overvoltage, F_BOOL, 0, RX_BMS_41C, 0),
    SIG("battery_warn_cell_undervoltage", G_BATTERY, params::BatterySignals, warn_cell_undervoltage, F_BOOL, 0, RX_BMS_41C, 0),
    SIG("battery_warn_cell_overtemp", G_BATTERY, params::BatterySignals, warn_cell_overtemp, F_BOOL, 0, RX_BMS_41C, 0),
    SIG("battery_soc_pct", G_BATTERY, params::BatterySignals, soc_pct, F_NUM, 1, RX_BMS_41D, 0),
    SIG("battery_soh_pct", G_BATTERY, params::BatterySignals, soh_pct, F_NUM, 1, RX_BMS_41D, 0),
    SIG("battery_balancing_status", G_BATTERY, params::BatterySignals, balancing_status, F_UINT, 0, RX_BMS_41D, 0),
    SIG("battery_bms_state", G_BATTERY, params::BatterySignals, bms_state, F_UINT, 0, RX_BMS_41D, 0),
    SIG("battery_avg_power_kw", G_BATTERY, params::BatterySignals, avg_power_kw, F_NUM, 2, RX_BMS_41E, 0),
    SIG("battery_remaining_time_s", G_BATTERY, params::BatterySignals, remaining_time_s, F_UINT, 0, RX_BMS_41E, 0),
    SIG("battery_remaining_energy_kwh", G_BATTERY, params::BatterySignals, remaining_energy_kwh, F_NUM, 3, RX_BMS_41E, 0),
    SIG("battery_vehicle_state", G_BATTERY, params::BatterySignals, vehicle_state, F_UINT, 0, RX_ZS_437, 0),
    SIG("battery_force_shutdown", G_BATTERY, params::BatterySignals, force_shutdown, F_BOOL, 0, RX_ZS_437, 0),
    SIG("battery_hv_request", G_BATTERY, params::BatterySignals, hv_request, F_UINT, 0, RX_ZS_437, 0),
    SIG("battery_charging_active", G_BATTERY, params::BatterySignals, charging_active, F_BOOL, 0, RX_ZS_437, 0),
    SIG("battery_charge_power_w", G_BATTERY, params::BatterySignals, charge_power_w, F_UINT, 0, RX_ZS_438, 0),
    SIG("battery_charge_power_max_w", G_BATTERY, params::BatterySignals, charge_power_max_w, F_UINT, 0, RX_ZS_438, 0),
    SIG("heater_active", G_BATTERY, params::BatterySignals, heater_active, F_BOOL, 0, RX_ZS_439, 0),
    SIG("heater_contactor_closed", G_BATTERY, params::BatterySignals, heater_contactor_closed, F_BOOL, 0, RX_ZS_439, 0),
    SIG("heater_fault", G_BATTERY, params::BatterySignals, heater_fault, F_BOOL, 0, RX_ZS_439, 0),
    SIG("heater_thermal_ok", G_BATTERY, params::BatterySignals, heater_thermal_ok, F_BOOL, 0, RX_ZS_439, 0),
    SIG("heater_contactor_out", G_BATTERY, params::BatterySignals, heater_contactor_out, F_BOOL, 0, RX_ZS_439, 0),
    SIG("heater_can_request", G_BATTERY, params::BatterySignals, heater_can_request, F_BOOL, 0, RX_ZS_439, 0),
    SIG("dcdc_output_v", G_BATTERY, params::BatterySignals, dcdc_output_v, F_NUM, 1, RX_DCDC_210, 0),
    SIG("dcdc_output_a", G_BATTERY, params::BatterySignals, dcdc_output_a, F_UINT, 0, RX_DCDC_210, 0),
    SIG("dcdc_input_w", G_BATTERY, params::BatterySignals, dcdc_input_w, F_UINT, 0, RX_DCDC_210, 0),
    SIG("dcdc_coolant_c", G_BATTERY, params::BatterySignals, dcdc_coolant_c, F_NUM, 1, RX_DCDC_210, 0),
    SIG("dcdc_fault_bits", G_BATTERY, params::BatterySignals, dcdc_fault_bits, F_UINT, 0, RX_DCDC_210, 0),
    SIG("dcdc_coolant_request", G_BATTERY, params::BatterySignals, dcdc_coolant_request, F_BOOL, 0, RX_DCDC_210, 0),
    SIG("battery_plug_connected", G_BATTERY, params::BatterySignals, plug_connected, F_BOOL, 0, RX_BATTERY, 0),
    SIG("battery_crc_errors", G_BATTERY, params::BatterySignals, crc_errors, F_UINT, 0, RX_NONE, 0),
    SIG("heater_request", G_HEATER, params::HeaterSignals, heater_request, F_BOOL, 0, RX_NONE, 0),
    SIG("charge_plug_override", G_PANEL, params::PanelSignals, charge_plug_override, F_BOOL, 0, RX_NONE, 0),
    SIG("panel1_on_in", G_PANEL, params::PanelSignals, panel1_on_in, F_BOOL, 0, RX_NONE, 0),
    SIG("panel1_off_in", G_PANEL, params::PanelSignals, panel1_off_in, F_BOOL, 0, RX_NONE, 0),
    SIG("panel2_on_in", G_PANEL, params::PanelSignals, panel2_on_in, F_BOOL, 0, RX_NONE, 0),
    SIG("panel2_off_in", G_PANEL, params::PanelSignals, panel2_off_in, F_BOOL, 0, RX_NONE, 0),
    SIG("panel1_led_mode", G_PANEL, params::PanelSignals, panel1_led_mode, F_UINT, 0, RX_NONE, 0),
    SIG("panel2_led_mode", G_PANEL, params::PanelSignals, panel2_led_mode, F_UINT, 0, RX_NONE, 0),
    SIG("trip_distance_km", G_TRIP, params::TripSignals, trip_distance_km, F_NUM, 1, RX_NONE, 0),
    SIG("trip_duration_s", G_TRIP, params::TripSignals, trip_duration_s, F_UINT, 0, RX_NONE, 0),
    SIG("trip_avg_speed_kmh", G_TRIP, params::TripSignals, trip_avg_speed_kmh, F_NUM, 1, RX_NONE, 0),
    SIG("trip_energy_net_kwh", G_TRIP, params::TripSignals, trip_energy_net_kwh, F_NUM, 2, RX_NONE, 0),
    SIG("trip_energy_regen_kwh", G_TRIP, params::TripSignals, trip_energy_regen_kwh, F_NUM, 2, RX_NONE, 0),
    SIG("trip_consumption_kwh_100km", G_TRIP, params::TripSignals, trip_consumption_kwh_100km, F_NUM, 1, RX_NONE, 0),
    SIG("trip_total_distance_km", G_TRIP, params::TripSignals, trip_total_distance_km, F_NUM, 1, RX_NONE, 0),
    SIG("trip_total_duration_s", G_TRIP, params::TripSignals, trip_total_duration_s, F_UINT, 0, RX_NONE, 0),
    SIG("trip_total_avg_speed_kmh", G_TRIP, params::TripSignals, trip_total_avg_speed_kmh, F_NUM, 1, RX_NONE, 0),
    SIG("trip_total_energy_net_kwh", G_TRIP, params::TripSignals, trip_total_energy_net_kwh, F_NUM, 2, RX_NONE, 0),
    SIG("trip_total_energy_regen_kwh", G_TRIP, params::TripSignals, trip_total_energy_regen_kwh, F_NUM, 2, RX_NONE, 0),
    SIG("trip_total_consumption_kwh_100km", G_TRIP, params::TripSignals, trip_total_consumption_kwh_100km, F_NUM, 1, RX_NONE, 0),
    // Fault log (issue #61): the PWA reloads /api/faults when fault_seq changes
    SIG("fault_seq", G_FAULT, params::FaultSignals, fault_seq, F_UINT, 0, RX_NONE, 0),
    SIG("fault_boot", G_FAULT, params::FaultSignals, fault_boot, F_UINT, 0, RX_NONE, 0),
    SIG("fault_active_faults", G_FAULT, params::FaultSignals, fault_active_faults, F_UINT, 0, RX_NONE, 0),
    SIG("fault_active_warnings", G_FAULT, params::FaultSignals, fault_active_warnings, F_UINT, 0, RX_NONE, 0),
    SIG("fault_clock_set", G_FAULT, params::FaultSignals, fault_clock_set, F_BOOL, 0, RX_NONE, 0),
    // CAN manager settings (params::can_cfg, constant) and status (params::can), src/drivers/canmanager_api.h
    SIG("can_bitrate", G_CAN_CFG, params::CanConfig, bitrate, F_UINT, 0, RX_NONE, 0),
    SIG("can_spi_clock_hz", G_CAN_CFG, params::CanConfig, spi_clock_hz, F_UINT, 0, RX_NONE, 0),
    SIG("can_mcp2515_quartz_hz", G_CAN_CFG, params::CanConfig, mcp2515_quartz_hz, F_UINT, 0, RX_NONE, 0),
    SIG("can_mcp2515_rx_buffer", G_CAN_CFG, params::CanConfig, mcp2515_rx_buffer, F_UINT, 0, RX_NONE, 0),
    SIG("can_mcp2515_tx_buffer", G_CAN_CFG, params::CanConfig, mcp2515_tx_buffer, F_UINT, 0, RX_NONE, 0),
    SIG("can_can0_rx_buffer", G_CAN_CFG, params::CanConfig, can0_rx_buffer, F_UINT, 0, RX_NONE, 0),
    SIG("can_can0_tx_buffer", G_CAN_CFG, params::CanConfig, can0_tx_buffer, F_UINT, 0, RX_NONE, 0),
    SIG("can_rx_budget_per_bus", G_CAN_CFG, params::CanConfig, rx_budget_per_bus, F_UINT, 0, RX_NONE, 0),
    SIG("can_ecu_period_ms", G_CAN_CFG, params::CanConfig, ecu_period_ms, F_UINT, 0, RX_NONE, 0),
    SIG("can_error_refresh_ms", G_CAN_CFG, params::CanConfig, error_refresh_ms, F_UINT, 0, RX_NONE, 0),
    SIG("can_ecu_task_priority", G_CAN_CFG, params::CanConfig, ecu_task_priority, F_UINT, 0, RX_NONE, 0),
    SIG("can_web_task_priority", G_CAN_CFG, params::CanConfig, web_task_priority, F_UINT, 0, RX_NONE, 0),
    SIG("can0_up", G_CAN, params::CanManagerSignals, can0.up, F_BOOL, 0, RX_NONE, 0),
    SIG("can0_error", G_CAN, params::CanManagerSignals, can0.error, F_UINT, 0, RX_NONE, 0),
    SIG("can0_rx_frames", G_CAN, params::CanManagerSignals, can0.rx_frames, F_UINT, 0, RX_NONE, 0),
    SIG("can0_tec", G_CAN, params::CanManagerSignals, can0.tec, F_UINT, 0, RX_NONE, 0),
    SIG("can0_rec", G_CAN, params::CanManagerSignals, can0.rec, F_UINT, 0, RX_NONE, 0),
    SIG("can0_eflg", G_CAN, params::CanManagerSignals, can0.eflg, F_UINT, 0, RX_NONE, 0),
    SIG("can0_bus_off", G_CAN, params::CanManagerSignals, can0.bus_off, F_BOOL, 0, RX_NONE, 0),
    SIG("can1_up", G_CAN, params::CanManagerSignals, can1.up, F_BOOL, 0, RX_NONE, 0),
    SIG("can1_error", G_CAN, params::CanManagerSignals, can1.error, F_UINT, 0, RX_NONE, 0),
    SIG("can1_rx_frames", G_CAN, params::CanManagerSignals, can1.rx_frames, F_UINT, 0, RX_NONE, 0),
    SIG("can1_tec", G_CAN, params::CanManagerSignals, can1.tec, F_UINT, 0, RX_NONE, 0),
    SIG("can1_rec", G_CAN, params::CanManagerSignals, can1.rec, F_UINT, 0, RX_NONE, 0),
    SIG("can1_eflg", G_CAN, params::CanManagerSignals, can1.eflg, F_UINT, 0, RX_NONE, 0),
    SIG("can1_bus_off", G_CAN, params::CanManagerSignals, can1.bus_off, F_BOOL, 0, RX_NONE, 0),
    SIG("can2_up", G_CAN, params::CanManagerSignals, can2.up, F_BOOL, 0, RX_NONE, 0),
    SIG("can2_error", G_CAN, params::CanManagerSignals, can2.error, F_UINT, 0, RX_NONE, 0),
    SIG("can2_rx_frames", G_CAN, params::CanManagerSignals, can2.rx_frames, F_UINT, 0, RX_NONE, 0),
    SIG("can2_tec", G_CAN, params::CanManagerSignals, can2.tec, F_UINT, 0, RX_NONE, 0),
    SIG("can2_rec", G_CAN, params::CanManagerSignals, can2.rec, F_UINT, 0, RX_NONE, 0),
    SIG("can2_eflg", G_CAN, params::CanManagerSignals, can2.eflg, F_UINT, 0, RX_NONE, 0),
    SIG("can2_bus_off", G_CAN, params::CanManagerSignals, can2.bus_off, F_BOOL, 0, RX_NONE, 0),
    SIG("can3_up", G_CAN, params::CanManagerSignals, can3.up, F_BOOL, 0, RX_NONE, 0),
    SIG("can3_error", G_CAN, params::CanManagerSignals, can3.error, F_UINT, 0, RX_NONE, 0),
    SIG("can3_rx_frames", G_CAN, params::CanManagerSignals, can3.rx_frames, F_UINT, 0, RX_NONE, 0),
    SIG("can3_tec", G_CAN, params::CanManagerSignals, can3.tec, F_UINT, 0, RX_NONE, 0),
    SIG("can3_rec", G_CAN, params::CanManagerSignals, can3.rec, F_UINT, 0, RX_NONE, 0),
    SIG("can3_eflg", G_CAN, params::CanManagerSignals, can3.eflg, F_UINT, 0, RX_NONE, 0),
    SIG("can3_bus_off", G_CAN, params::CanManagerSignals, can3.bus_off, F_BOOL, 0, RX_NONE, 0),
    SIG("ecu_cycles", G_CAN, params::CanManagerSignals, ecu_cycles, F_UINT, 0, RX_NONE, 0),
    SIG("ecu_overruns", G_CAN, params::CanManagerSignals, ecu_overruns, F_UINT, 0, RX_NONE, 0),
    SIG("ecu_max_cycle_us", G_CAN, params::CanManagerSignals, ecu_max_cycle_us, F_UINT, 0, RX_NONE, 0),
    SIG("ecu_tx_failed", G_CAN, params::CanManagerSignals, ecu_tx_failed, F_UINT, 0, RX_NONE, 0),
    SIG("ecu_started_ms", G_CAN, params::CanManagerSignals, ecu_started_ms, F_UINT, 0, RX_NONE, 0),
    SIG("can0_rx_peak", G_CAN, params::CanManagerSignals, can0_rx_peak, F_UINT, 0, RX_NONE, 0),
    SIG("can0_rx_overflow", G_CAN, params::CanManagerSignals, can0_rx_overflow, F_BOOL, 0, RX_NONE, 0),
};
#pragma GCC diagnostic pop

const size_t kSignalCount = sizeof(kSignals) / sizeof(kSignals[0]);

const SignalDef *findSignal(const char *name) {
    for (size_t i = 0; i < kSignalCount; i++) {
        if (strcmp(kSignals[i].name, name) == 0) {
            return &kSignals[i];
        }
    }
    return nullptr;
}

void takeSnapshot(ParamsSnapshot &snap) {
    ParamsGuard guard;
#define SIGNAL_GROUP_COPY(id, Type, name) snap.name = params::name;
    SIGNAL_GROUPS(SIGNAL_GROUP_COPY)
#undef SIGNAL_GROUP_COPY
    rxSnapshot(snap.last_rx_ms);
}

const uint8_t *snapshotGroupBase(const ParamsSnapshot &snap, SigGroup group) {
    switch (group) {
#define SIGNAL_GROUP_CASE(id, Type, name) case id: return reinterpret_cast<const uint8_t *>(&snap.name);
        SIGNAL_GROUPS(SIGNAL_GROUP_CASE)
#undef SIGNAL_GROUP_CASE
        case G_CAN_CFG: return reinterpret_cast<const uint8_t *>(&params::can_cfg);
        default: return nullptr;
    }
}

uint8_t *liveGroupBase(SigGroup group) {
    switch (group) {
#define SIGNAL_GROUP_CASE(id, Type, name) case id: return reinterpret_cast<uint8_t *>(&params::name);
        SIGNAL_GROUPS(SIGNAL_GROUP_CASE)
#undef SIGNAL_GROUP_CASE
        default: return nullptr;
    }
}

double readSignal(const SignalDef &def, const uint8_t *base) {
    const uint8_t *p = base + def.offset;
    switch (def.storage) {
        case S_BOOL: { bool v; memcpy(&v, p, sizeof v); return v ? 1.0 : 0.0; }
        case S_U8: { uint8_t v; memcpy(&v, p, sizeof v); return v; }
        case S_I8: { int8_t v; memcpy(&v, p, sizeof v); return v; }
        case S_U16: { uint16_t v; memcpy(&v, p, sizeof v); return v; }
        case S_I16: { int16_t v; memcpy(&v, p, sizeof v); return v; }
        case S_U32: { uint32_t v; memcpy(&v, p, sizeof v); return v; }
        case S_I32: { int32_t v; memcpy(&v, p, sizeof v); return v; }
        case S_F32: { float v; memcpy(&v, p, sizeof v); return v; }
    }
    return 0.0;
}

bool parseSignalBool(const String &text, bool &out) {
    if (text == "1" || text.equalsIgnoreCase("true") || text.equalsIgnoreCase("on")) {
        out = true;
        return true;
    }
    if (text == "0" || text.equalsIgnoreCase("false") || text.equalsIgnoreCase("off")) {
        out = false;
        return true;
    }
    return false;
}

bool parseSignalNumber(const String &text, double &out) {
    if (text.length() == 0 || text.length() > 24) {
        return false;
    }
    char *end = nullptr;
    out = strtod(text.c_str(), &end);
    return end != nullptr && *end == '\0' && isfinite(out);
}

template <typename T> static bool storeInt(uint8_t *p, double v, double lo, double hi) {
    if (v < lo || v > hi) {
        return false;
    }
    const T value = (T)lround(v);
    memcpy(p, &value, sizeof value);
    return true;
}

bool writeSignal(const SignalDef &def, const String &text) {
    uint8_t *base = liveGroupBase(def.group);
    if (base == nullptr) {
        return false;
    }
    uint8_t *p = base + def.offset;
    if (def.storage == S_BOOL) {
        bool value;
        if (!parseSignalBool(text, value)) {
            return false;
        }
        memcpy(p, &value, sizeof value);
        return true;
    }
    double v;
    if (!parseSignalNumber(text, v)) {
        return false;
    }
    switch (def.storage) {
        case S_U8: return storeInt<uint8_t>(p, v, 0, 255);
        case S_I8: return storeInt<int8_t>(p, v, -128, 127);
        case S_U16: return storeInt<uint16_t>(p, v, 0, 65535);
        case S_I16: return storeInt<int16_t>(p, v, -32768, 32767);
        case S_U32: return storeInt<uint32_t>(p, v, 0, 4294967295.0);
        case S_I32: return storeInt<int32_t>(p, v, -2147483648.0, 2147483647.0);
        case S_F32: {
            if (fabs(v) > 1.0e9) {
                return false;
            }
            const float value = (float)v;
            memcpy(p, &value, sizeof value);
            return true;
        }
        default: return false;
    }
}

const char *sigGroupName(SigGroup group) {
#define SIGNAL_GROUP_NAME(id, Type, name)     case id: return #name;
    switch (group) {
        SIGNAL_GROUPS(SIGNAL_GROUP_NAME)
        case G_CAN_CFG: return "can";
        default: break;
    }
#undef SIGNAL_GROUP_NAME
    return "?";
}

const char *sigStorageName(SigStorage storage) {
    switch (storage) {
        case S_BOOL: return "bool";
        case S_U8: return "u8";
        case S_I8: return "i8";
        case S_U16: return "u16";
        case S_I16: return "i16";
        case S_U32: return "u32";
        case S_I32: return "i32";
        case S_F32: return "f32";
    }
    return "?";
}
