(function () {
  "use strict";
  const INTRO_PROGRESS_MS = 2400;  // time base of the progress until the first data arrive
  const INTRO_MAX_MS = 6000;  // hide at the latest (VCU not reachable: app shows the error)
  const SET_GUARD_MS = 1500;
  const ERROR_AFTER_FAILURES = 2;
  const net = window.VcuNet;

  window.addEventListener("error", function (event) {
    console.error("touch ui error", event.error || event.message);
  });
  window.addEventListener("unhandledrejection", function (event) {
    console.error("touch ui unhandled rejection", event.reason);
  });

  const pageHeading = document.getElementById("pageHeading");
  const statusText = document.getElementById("statusText");
  const heroImage = document.getElementById("heroImage");
  const heroTitle = document.getElementById("heroTitle");
  const heroSubtitle = document.getElementById("heroSubtitle");
  const heroMetrics = document.getElementById("heroMetrics");
  const homeStage = document.getElementById("homeStage");
  const homeBatteryMount = document.getElementById("homeBatteryMount");
  const homeHeroImage = document.getElementById("homeHeroImage");
  const coolantStage = document.getElementById("coolantStage");
  const coolantStageMount = document.getElementById("coolantStageMount");
  const styleTestStage = document.getElementById("styleTestStage");
  const tableHead = document.querySelector(".table-head");
  const tableScroll = document.getElementById("tableScroll");
  const valueTable = document.querySelector(".value-table");
  const valueRows = document.getElementById("valueRows");
  const metricBoard = document.getElementById("metricBoard");
  const introSplash = document.getElementById("introSplash");
  const introReveal = document.getElementById("introReveal");
  const introPct = document.getElementById("introPct");
  const introStatus = document.getElementById("introStatus");
  const introWordmark = document.getElementById("introWordmark");
  const screenRoot = document.getElementById("screenRoot");
  const topbarTime = document.getElementById("topbarTime");
  const l1Icons = Array.from(document.querySelectorAll(".l1-icon"));
  const tabs = Array.from(document.querySelectorAll(".tab"));
  const urlParams = new URLSearchParams(window.location.search);
  const energyFlowEditorEnabled = urlParams.get("energyEditor") === "1";
  let homeBattery = null;
  let coolantStageView = null;
  let batterySettingsModal = null;
  const ENGINEERING_STORAGE_KEY = "touchEngineeringMode";
  const ENGINEERING_SECTIONS = ["ecu", "devices", "flow"];
  const bootState = {
    dataReady: false,
    windowLoaded: document.readyState === "complete",
    hidden: false,
    progress: 0,
    startedAt: Date.now(),
    timer: 0
  };

  // Start screen (user 2026-12-16, from the my Porsche app): the progress follows the real
  // loading (page loaded and first live data), runs to 90 % on its own until then and then
  // quickly to 100 %; hidden at 100 %, at the latest after INTRO_MAX_MS. Tap skips.
  function introReady() {
    return bootState.windowLoaded && bootState.dataReady;
  }

  function tickIntroSplash() {
    const ready = introReady();
    const p = bootState.progress;
    if (ready) {
      bootState.progress = Math.min(100, p + Math.max(2.5, (100 - p) * 0.15));
    } else {
      const t = (Date.now() - bootState.startedAt) / INTRO_PROGRESS_MS;
      const target = Math.min(90, 90 * (1 - Math.exp(-2.2 * t)));
      bootState.progress = Math.max(p, p + (target - p) * 0.12);
    }
    const progress = bootState.progress;
    const pct = Math.round(progress / 5) * 5;
    if (introReveal) {
      introReveal.style.clipPath = "inset(-30% 0 -30% " + (100 - progress).toFixed(2) + "%)";
    }
    if (introPct) {
      introPct.textContent = pct + " %";
    }
    if (introStatus) {
      introStatus.textContent = pct >= 100 ? "Ready" : progress < 35 ? "Starting …" : "Loading vehicle data …";
    }
    if (ready && progress >= 100) {
      hideIntroSplash();
    }
  }

  function hideIntroSplash() {
    if (bootState.hidden) {
      return;
    }
    bootState.hidden = true;
    window.clearInterval(bootState.timer);
    if (screenRoot) {
      screenRoot.hidden = false;
    }
    document.body.classList.remove("is-booting");
    if (!introSplash) {
      return;
    }
    introSplash.classList.add("is-hidden");
    window.setTimeout(function () {
      if (introSplash && introSplash.parentNode) {
        introSplash.parentNode.removeChild(introSplash);
      }
    }, 220);
  }

  if (introWordmark) {
    // The wordmark is not in git; without it the start screen shows only the car.
    introWordmark.addEventListener("error", function () {
      introWordmark.hidden = true;
    }, { once: true });
  }
  if (introSplash) {
    introSplash.addEventListener("click", hideIntroSplash);
  }
  bootState.timer = window.setInterval(tickIntroSplash, 16);

  window.addEventListener("load", function () {
    bootState.windowLoaded = true;
  });

  function toNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function clampNumber(value, min, max, fallback) {
    const numeric = toNumber(value);
    if (numeric === null) {
      return fallback;
    }
    return Math.max(min, Math.min(max, numeric));
  }

  function readEngineeringMode() {
    try {
      return window.localStorage.getItem(ENGINEERING_STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function persistEngineeringMode(enabled) {
    try {
      window.localStorage.setItem(ENGINEERING_STORAGE_KEY, enabled ? "1" : "0");
    } catch (_) {
      // Keep the in-memory state even when storage is unavailable.
    }
  }

  function isStaleField(live, key) {
    return !!(live && Array.isArray(live.stale) && live.stale.indexOf(key) !== -1);
  }

  function firstNumericField(live, keys) {
    if (!live) {
      return null;
    }
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (!Object.prototype.hasOwnProperty.call(live, key) || isStaleField(live, key)) {
        continue;
      }
      const numeric = toNumber(live[key]);
      if (numeric !== null) {
        return numeric;
      }
    }
    return null;
  }

  function resolveBatteryLevel(live) {
    return firstNumericField(live, [
      "battery_soc_pct",
      "battery_level",
      "battery_percent",
      "battery_soc",
      "battery_soc_pct",
      "soc",
      "hv_soc",
      "state_of_charge"
    ]);
  }

  function resolveBatteryRangeKm(live, batteryLevel) {
    const rangeKm = firstNumericField(live, [
      "range_km",
      "estimated_range_km",
      "battery_range_km"
    ]);
    if (rangeKm !== null) {
      return rangeKm;
    }
    const rangeMi = firstNumericField(live, [
      "range_mi",
      "estimated_range_mi",
      "battery_range_mi"
    ]);
    if (rangeMi !== null) {
      return rangeMi * 1.60934;
    }
    const resolvedLevel = batteryLevel === null || batteryLevel === undefined ? resolveBatteryLevel(live) : batteryLevel;
    return resolvedLevel === null ? 85 : resolvedLevel * 3.05;
  }

  function resolveBatteryPowerKw(live, batteryLevel) {
    const powerKw = firstNumericField(live, [
      "battery_pack_power_kw",
      "charge_power_kw",
      "battery_power_kw",
      "battery_pack_power_kw",
      "hv_power_kw"
    ]);
    if (powerKw !== null) {
      return powerKw;
    }
    const voltage = firstNumericField(live, ["sdu_udc"]);
    const current = firstNumericField(live, ["sdu_idc"]);
    if (voltage !== null && current !== null) {
      return (voltage * current) / 1000;
    }
    const resolvedLevel = batteryLevel === null || batteryLevel === undefined ? resolveBatteryLevel(live) : batteryLevel;
    return resolvedLevel === null ? 193 : 120 + (resolvedLevel / 100) * 260;
  }

  function firstBooleanField(live, keys) {
    if (!live) {
      return null;
    }
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (!Object.prototype.hasOwnProperty.call(live, key) || isStaleField(live, key)) {
        continue;
      }
      return !!live[key];
    }
    return null;
  }

  // Charging only from the Zombie-Slave (0x437 state CHARGE, 0x438 charge power). The former
  // fallback "standstill and inverter current < -1 A" lit the plug at every stop: the SDU reads
  // about -4 A at standstill (logs 2026-11-19).
  function resolveChargePowerKw(live) {
    const chargePowerW = firstNumericField(live, ["battery_charge_power_w"]);
    if (chargePowerW !== null && chargePowerW > 0) {
      return chargePowerW / 1000;
    }
    return 0;
  }

  function resolveChargeActive(live) {
    const explicitState = firstBooleanField(live, ["battery_charging_active"]);
    if (explicitState !== null) {
      return explicitState;
    }
    return resolveChargePowerKw(live) > 0.1;
  }

  function resolveChargeCableConnected(live) {
    const explicitState = firstBooleanField(live, ["battery_plug_connected"]);
    if (explicitState !== null) {
      return explicitState;
    }
    return resolveChargeActive(live);
  }

  function estimateChargeFinishTimestamp(live, batteryLevel) {
    if (!resolveChargeActive(live)) {
      return null;
    }

    const currentLevel = batteryLevel === null || batteryLevel === undefined ? resolveBatteryLevel(live) : batteryLevel;
    const resolvedLevel = currentLevel === null ? 28 : currentLevel;
    const targetCharge = state.batteryControls.targetChargePct;
    if (targetCharge <= resolvedLevel) {
      return Date.now();
    }

    let chargePowerKw = resolveChargePowerKw(live);
    if (chargePowerKw <= 0.1) {
      chargePowerKw = state.batteryControls.acCurrentLimitA * 230 * 0.92 / 1000;
    }
    if (chargePowerKw <= 0.1) {
      return null;
    }

    const batteryCapacityKwh = firstNumericField(live, [
      "battery_capacity_kwh",
      "hv_battery_capacity_kwh"
    ]) || 82;
    const remainingEnergyKwh = batteryCapacityKwh * ((targetCharge - resolvedLevel) / 100);
    const remainingMs = Math.max(0, (remainingEnergyKwh / chargePowerKw) * 3600000);
    return Date.now() + remainingMs;
  }

  function batteryLevelField() {
    const render = customField(function (live) {
      const value = resolveBatteryLevel(live);
      return formatInteger(value === null ? 28 : value, "%");
    });
    render.chartKey = "battery_level_pct";
    render.chartUnit = "%";
    render.chartValue = function (live) {
      const value = resolveBatteryLevel(live || {});
      return value === null ? 28 : Number(value);
    };
    return render;
  }

  function batteryRangeKmField() {
    const render = customField(function (live) {
      const level = resolveBatteryLevel(live);
      return formatInteger(resolveBatteryRangeKm(live, level), "km");
    });
    render.chartKey = "battery_range_km";
    render.chartUnit = "km";
    render.chartValue = function (live) {
      const level = resolveBatteryLevel(live || {});
      return Number(resolveBatteryRangeKm(live || {}, level));
    };
    return render;
  }

  function batteryPowerKwField() {
    const render = customField(function (live) {
      const level = resolveBatteryLevel(live);
      return formatFixed(resolveBatteryPowerKw(live, level), 1, "kW");
    });
    render.chartKey = "battery_power_kw";
    render.chartUnit = "kW";
    render.chartValue = function (live) {
      const level = resolveBatteryLevel(live || {});
      return Number(resolveBatteryPowerKw(live || {}, level));
    };
    return render;
  }

  function batteryTargetChargeField() {
    const render = customField(function () {
      return formatInteger(state.batteryControls.targetChargePct, "%");
    });
    render.chartKey = "target_charge_pct";
    render.chartUnit = "%";
    render.chartValue = function () {
      return Number(state.batteryControls.targetChargePct);
    };
    return render;
  }

  function batteryAcCurrentLimitField() {
    const render = customField(function () {
      return formatInteger(state.batteryControls.acCurrentLimitA, "A");
    });
    render.chartKey = "ac_current_limit_a";
    render.chartUnit = "A";
    render.chartValue = function () {
      return Number(state.batteryControls.acCurrentLimitA);
    };
    return render;
  }

  function digitalPotField() {
    const render = customField(function () {
      return formatInteger(state.batteryControls.digitalPotPct, "%");
    });
    render.chartKey = "digital_pot_pct";
    render.chartUnit = "%";
    render.chartValue = function () {
      return Number(state.batteryControls.digitalPotPct);
    };
    return render;
  }

  function formatFixed(value, digits, unit) {
    const numeric = toNumber(value);
    if (numeric === null) {
      return "--";
    }
    const body = numeric.toFixed(digits);
    return unit ? body + " " + unit : body;
  }

  function formatInteger(value, unit) {
    const numeric = toNumber(value);
    if (numeric === null) {
      return "--";
    }
    const body = String(Math.round(numeric));
    return unit ? body + " " + unit : body;
  }

  function formatBoolValue(live, key, onLabel, offLabel) {
    if (!live || !Object.prototype.hasOwnProperty.call(live, key)) {
      return "--";
    }
    return live[key] ? onLabel : offLabel;
  }

  function formatPrndValue(value) {
    const numeric = Math.round(Number(value));
    if (!Number.isFinite(numeric)) {
      return "--";
    }
    const labels = { 0: "P", 1: "R", 2: "N", 3: "D" };
    return labels[numeric] || String(numeric);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function textField(key, fallback) {
    const render = function (live) {
      if (!live || live[key] == null || live[key] === "") {
        return fallback || "--";
      }
      return String(live[key]);
    };
    render.liveKeys = [key];
    return render;
  }

  function fixedField(key, digits, unit) {
    const render = function (live) {
      return formatFixed(live ? live[key] : null, digits, unit || "");
    };
    render.chartKey = key;
    render.chartUnit = unit || "";
    render.chartValue = function (live) {
      return live ? Number(live[key]) : NaN;
    };
    return render;
  }

  function accelerationTimeField(key, validKey) {
    return function (live) {
      if (!live || !live[validKey]) {
        return "--";
      }
      return formatFixed(live[key], 2, "s");
    };
  }

  function intField(key, unit) {
    const render = function (live) {
      return formatInteger(live ? live[key] : null, unit || "");
    };
    render.chartKey = key;
    render.chartUnit = unit || "";
    render.chartValue = function (live) {
      return live ? Number(live[key]) : NaN;
    };
    return render;
  }

  function boolField(key, onLabel, offLabel) {
    const render = function (live) {
      return formatBoolValue(live, key, onLabel || "ON", offLabel || "OFF");
    };
    render.liveKeys = [key];
    return render;
  }

  function coolantFanField() {
    return customField(function (live) {
      const level = Math.max(0, Math.min(2, Math.round(Number(live.coolant_fan_level) || 0)));
      return ["Off", "Low", "High"][level];
    });
  }

  function customField(render) {
    return function (live) {
      return render(live || {});
    };
  }

  function field(label, render, options) {
    const row = { label: label, render: render };
    if (options && options.controlKey) {
      row.controlKey = options.controlKey;
    }
    if (options && options.chartKey) {
      row.chartKey = options.chartKey;
      row.chartUnit = options.chartUnit || "";
    }
    if (!row.chartKey && render && render.chartKey) {
      row.chartKey = render.chartKey;
      row.chartUnit = render.chartUnit || "";
    }
    if (render && render.chartValue) {
      row.chartValue = render.chartValue;
    }
    return row;
  }

  function numericField(label, key, render, unit) {
    return field(label, render, {
      chartKey: key,
      chartUnit: unit || ""
    });
  }

  const SDU_ENUMS = {
    OPMODES: {
      "0": "Off",
      "1": "Run",
      "2": "ManualRun",
      "3": "Boost",
      "4": "Buck",
      "5": "Sine",
      "6": "AcHeat"
    },
    ERRORS: {
      "0": "OVERCURRENT",
      "1": "THROTTLE1",
      "2": "THROTTLE2",
      "3": "CANTIMEOUT",
      "4": "EMCYSTOP",
      "5": "MPROT",
      "6": "DESAT",
      "7": "OVERVOLTAGE",
      "8": "ENCODER",
      "9": "PRECHARGE",
      "10": "TMPHSMAX",
      "11": "CURRENTLIMIT",
      "12": "PWMSTUCK",
      "13": "HICUROFS1",
      "14": "HICUROFS2",
      "15": "HIRESOFS",
      "16": "LORESAMP",
      "17": "TMPMMAX",
      "18": "CANCRC",
      "19": "CANCOUNTER"
    },
    DIRS: {
      "-1": "Reverse",
      "0": "Neutral",
      "1": "Forward"
    },
    // Vehicle view of seldir: in this car the inverter reports -1 when driving forward
    // (drive test 2026-12-12, logs 2026-11-19); same rule as needleFromPercent() in cluster_calc.cpp.
    VEHICLE_DIRS: {
      "-1": "Drive",
      "0": "Neutral",
      "1": "Reverse"
    },
    ONOFF: {
      "0": "Off",
      "1": "On",
      "2": "na"
    },
    OKERR: {
      "0": "Error",
      "1": "Ok",
      "2": "na"
    },
    adjust: {
      image: "a/adjust.svg",
      tabs: [
        {
          label: "Setup",
          title: "Adjust Setup",
          subtitle: "Adjustment shortcuts and display calibration values.",
          rows: [
            field("Light Dimmer", intField("light_dimmer", "")),
            field("Target Charge", batteryTargetChargeField(), { controlKey: "target_charge_pct" }),
            field("AC Current Limit", batteryAcCurrentLimitField(), { controlKey: "ac_current_limit_a" }),
            field("Digital Potentiometer", digitalPotField(), { controlKey: "digital_pot_pct" }),
            field("Access Point IP", textField("ap_ip", "--"))
          ],
          hero: [
            field("Dimmer", intField("light_dimmer", "")),
            field("Target", batteryTargetChargeField()),
            field("AC Limit", batteryAcCurrentLimitField())
          ]
        },
        {
          label: "Drive",
          title: "Adjust Drive",
          subtitle: "Drive-related controls and live reference values.",
          rows: [
            field("Vehicle Speed", fixedField("vehicle_speed_510", 1, "km/h")),
            field("Pedal Position 1", fixedField("pedal_position_1", 1, "%")),
            field("Pedal Position 2", fixedField("pedal_position_2", 1, "%")),
            field("Throttle Position", fixedField("throttle_position_280", 1, "%")),
            field("Brake Offset", fixedField("brake_normal_or_offset", 2, "%"))
          ],
          hero: [
            field("Speed", fixedField("vehicle_speed_510", 1, "km/h")),
            field("Pedal", fixedField("pedal_position_1", 1, "%")),
            field("Brake", fixedField("brake_normal_or_offset", 2, "%"))
          ]
        },
        {
          label: "Power",
          title: "Adjust Power",
          subtitle: "Power calibration values for battery and SDU context.",
          rows: [
            field("Battery Charge", batteryLevelField()),
            field("Estimated Range", batteryRangeKmField()),
            field("Battery Power", batteryPowerKwField()),
            field("DC Bus Voltage", fixedField("sdu_udc", 2, "V")),
            field("DC Bus Current", fixedField("sdu_idc", 2, "A"))
          ],
          hero: [
            field("Charge", batteryLevelField()),
            field("Power", batteryPowerKwField()),
            field("UDC", fixedField("sdu_udc", 2, "V"))
          ]
        },
        {
          label: "Info",
          title: "Adjust Info",
          subtitle: "Reference state used by the adjustment page.",
          rows: [
            field("AP SSID", textField("ap_ssid", "eboxster")),
            field("Cluster Counter", intField("cluster_counter", "")),
            field("ACC Receipt", boolField("receipt_for_acc_message", "YES", "NO")),
            field("Tempomat Button", boolField("tempomat_button", "PRESSED", "IDLE")),
            field("Driver Braking", boolField("driver_braking", "YES", "NO"))
          ],
          hero: [
            field("SSID", textField("ap_ssid", "eboxster")),
            field("Counter", intField("cluster_counter", "")),
            field("ACC", boolField("receipt_for_acc_message", "YES", "NO"))
          ]
        }
      ]
    },
    ventilation: {
      image: "a/vent.svg",
      tabs: [
        {
          label: "Active",
          title: "Active Ventilation",
          subtitle: "Cabin ventilation and thermal context.",
          rows: [
            field("Ambient Temperature", fixedField("ambient_c", 1, "C")),
            field("Inlet Air", fixedField("inlet_air_temperature", 1, "C")),
            field("ECU Coolant", fixedField("motor2_coolant_temperature", 1, "C")),
            field("AC Compressor", boolField("motor2_ac_compressor_active", "ON", "OFF")),
            field("Fan Level", coolantFanField())
          ],
          hero: [
            field("Ambient", fixedField("ambient_c", 1, "C")),
            field("Inlet", fixedField("inlet_air_temperature", 1, "C")),
            field("Fan", coolantFanField())
          ]
        },
        {
          label: "Thermal",
          title: "Ventilation Thermal",
          subtitle: "Temperature channels that influence cabin ventilation decisions.",
          rows: [
            field("SDU Heatsink", fixedField("sdu_tmphs", 2, "C")),
            field("SDU Motor", fixedField("sdu_tmpm", 2, "C")),
            field("Motor Critical", boolField("cluster_motor_temp_critical", "YES", "NO")),
            field("Heatsink Critical", boolField("cluster_heatsink_temp_critical", "YES", "NO")),
            field("Oil Pressure", fixedField("oil_pressure_bar", 2, "bar"))
          ],
          hero: [
            field("Heatsink", fixedField("sdu_tmphs", 2, "C")),
            field("Motor", fixedField("sdu_tmpm", 2, "C")),
            field("Oil", fixedField("oil_pressure_bar", 2, "bar"))
          ]
        },
        {
          label: "Outputs",
          title: "Ventilation Outputs",
          subtitle: "Cooling and auxiliary output states.",
          rows: [
            field("Coolant Fan Low", boolField("coolant_fan_low_output", "ON", "OFF")),
            field("Coolant Fan High", boolField("coolant_fan_high_output", "ON", "OFF")),
            field("Fan Error", boolField("fan_error", "YES", "NO")),
            field("Auxiliary Voltage", fixedField("sdu_uaux", 2, "V")),
            field("Light Dimmer", intField("light_dimmer", ""))
          ],
          hero: [
            field("Fan Low", boolField("coolant_fan_low_output", "ON", "OFF")),
            field("Fan High", boolField("coolant_fan_high_output", "ON", "OFF")),
            field("UAux", fixedField("sdu_uaux", 2, "V"))
          ]
        },
        {
          label: "Cabin",
          title: "Cabin State",
          subtitle: "Driver input and cabin-related state overview.",
          rows: [
            field("Indicator Left", boolField("indicator_left", "ON", "OFF")),
            field("Indicator Right", boolField("indicator_right", "ON", "OFF")),
            field("Tempomat Button", boolField("tempomat_button", "PRESSED", "IDLE")),
            field("Wheel Up Button", boolField("steeringwheel_button_up", "PRESSED", "IDLE")),
            field("Wheel Down Button", boolField("steeringwheel_button_down", "PRESSED", "IDLE"))
          ],
          hero: [
            field("Left", boolField("indicator_left", "ON", "OFF")),
            field("Right", boolField("indicator_right", "ON", "OFF")),
            field("Tempomat", boolField("tempomat_button", "PRESSED", "IDLE"))
          ]
        }
      ]
    },
    stopwatch: {
      image: "a/stopwatch.svg",
      tabs: [
        {
          label: "Timer",
          title: "Stopwatch Timer",
          subtitle: "Timing context derived from live counters and speed.",
          rows: [
            field("SDU Uptime", intField("sdu_uptime", "10ms")),
            field("Cluster Counter", intField("cluster_counter", "")),
            field("Vehicle Speed", fixedField("vehicle_speed_510", 1, "km/h")),
            field("Reference Speed", fixedField("vref_kmh", 1, "km/h")),
            field("Acceleration", fixedField("acceleration", 3, "g"))
          ],
          hero: [
            field("Uptime", intField("sdu_uptime", "10ms")),
            field("Speed", fixedField("vehicle_speed_510", 1, "km/h")),
            field("Accel", fixedField("acceleration", 3, "g"))
          ]
        },
        {
          label: "Lap",
          title: "Stopwatch Lap",
          subtitle: "Lap-style signal snapshot for drivetrain timing.",
          rows: [
            field("Motor Speed", intField("sdu_speed", "rpm")),
            field("Cruise Speed", intField("sdu_cruisespeed", "rpm")),
            field("Turns", intField("sdu_turns", "")),
            field("Angle", fixedField("sdu_angle", 1, "deg")),
            field("Frequency", fixedField("sdu_fstat", 2, "Hz"))
          ],
          hero: [
            field("Speed", intField("sdu_speed", "rpm")),
            field("Turns", intField("sdu_turns", "")),
            field("Freq", fixedField("sdu_fstat", 2, "Hz"))
          ]
        },
        {
          label: "Trip",
          title: "Stopwatch Trip",
          subtitle: "Trip timing reference values.",
          rows: [
            field("Battery Charge", batteryLevelField()),
            field("Estimated Range", batteryRangeKmField()),
            field("Battery Power", batteryPowerKwField()),
            field("Consumption", intField("mo5_verbrauch_ul", "uL")),
            field("Cluster Power Dyn", fixedField("cluster_power_percent_dyn", 3, "%"))
          ],
          hero: [
            field("Charge", batteryLevelField()),
            field("Range", batteryRangeKmField()),
            field("Dyn", fixedField("cluster_power_percent_dyn", 3, "%"))
          ]
        },
        {
          label: "Status",
          title: "Stopwatch Status",
          subtitle: "Status and warning context for timed runs.",
          rows: [
            field("TCS", boolField("tcs", "ACTIVE", "OFF")),
            field("ABS", boolField("abs", "ACTIVE", "OFF")),
            field("FDR", boolField("fdr", "ACTIVE", "OFF")),
            field("FDR Lamp", boolField("fdr_lamp", "ON", "OFF")),
            field("PSM Lamp", boolField("psm_button_lamp", "ON", "OFF"))
          ],
          hero: [
            field("TCS", boolField("tcs", "ACTIVE", "OFF")),
            field("ABS", boolField("abs", "ACTIVE", "OFF")),
            field("FDR", boolField("fdr", "ACTIVE", "OFF"))
          ]
        }
      ]
    }
  };

  const SDU_BITFIELDS = {
    CANIOS: {
      "1": "Cruise",
      "2": "Start",
      "4": "Brake",
      "8": "Fwd",
      "16": "Rev",
      "32": "Bms"
    },
    STATUS: {
      "1": "UdcLow",
      "2": "UdcHigh",
      "4": "UdcBelowUdcSw",
      "8": "UdcLim",
      "16": "EmcyStop",
      "32": "MProt",
      "64": "PotPressed",
      "128": "TmpHs",
      "256": "WaitStart",
      "512": "BrakeCheck"
    }
  };

  function integerValue(value) {
    const numeric = toNumber(value);
    return numeric === null ? null : Math.round(numeric);
  }

  function enumText(enumDef, value) {
    const numeric = integerValue(value);
    if (numeric === null) {
      return "--";
    }
    const key = String(numeric);
    return Object.prototype.hasOwnProperty.call(enumDef, key) ? enumDef[key] : key;
  }

  function bitfieldText(bitfieldDef, value) {
    const numeric = integerValue(value);
    if (numeric === null) {
      return "--";
    }
    const labels = [];
    let knownMask = 0;
    Object.keys(bitfieldDef).map(Number).sort(function (a, b) { return a - b; }).forEach(function (flag) {
      knownMask |= flag;
      if ((numeric & flag) === flag) {
        labels.push(bitfieldDef[String(flag)]);
      }
    });
    const unknownMask = numeric & ~knownMask;
    if (unknownMask) {
      labels.push(String(unknownMask));
    }
    return labels.length ? labels.join(" | ") : "None";
  }

  function enumField(key, enumDef) {
    const render = function (live) {
      return enumText(enumDef, live ? live[key] : null);
    };
    render.liveKeys = [key];
    return render;
  }

  function bitfieldField(key, bitfieldDef) {
    const render = function (live) {
      return bitfieldText(bitfieldDef, live ? live[key] : null);
    };
    render.liveKeys = [key];
    return render;
  }

  const sduDriveTileFields = [
    field("opmode", enumField("sdu_opmode", SDU_ENUMS.OPMODES)),
    field("lasterr", enumField("sdu_lasterr", SDU_ENUMS.ERRORS)),
    field("status", bitfieldField("sdu_status", SDU_BITFIELDS.STATUS)),
    numericField("udc", "sdu_udc", fixedField("sdu_udc", 3, "V"), "V"),
    numericField("idc", "sdu_idc", fixedField("sdu_idc", 3, "A"), "A"),
    numericField("il1", "sdu_il1", fixedField("sdu_il1", 2, "A"), "A"),
    numericField("il2", "sdu_il2", fixedField("sdu_il2", 2, "A"), "A"),
    numericField("fstat", "sdu_fstat", fixedField("sdu_fstat", 2, "Hz"), "Hz"),
    numericField("speed", "sdu_speed", intField("sdu_speed", "rpm"), "rpm"),
    numericField("cruisespeed", "sdu_cruisespeed", intField("sdu_cruisespeed", "rpm"), "rpm"),
    numericField("turns", "sdu_turns", intField("sdu_turns", ""), ""),
    numericField("amp", "sdu_amp", fixedField("sdu_amp", 2, ""), ""),
    numericField("angle", "sdu_angle", fixedField("sdu_angle", 1, "deg"), "deg"),
    numericField("pot", "sdu_pot", intField("sdu_pot", ""), ""),
    numericField("pot2", "sdu_pot2", intField("sdu_pot2", ""), ""),
    numericField("potnom", "sdu_potnom", fixedField("sdu_potnom", 2, "%"), "%"),
    numericField("regenpreset", "sdu_regenpreset", fixedField("sdu_regenpreset", 2, "%"), "%"),
    field("seldir", enumField("sdu_seldir", SDU_ENUMS.DIRS)),
    field("rotordir", enumField("sdu_rotordir", SDU_ENUMS.DIRS)),
    numericField("tmphs", "sdu_tmphs", fixedField("sdu_tmphs", 2, "\u00B0C"), "\u00B0C"),
    numericField("tmpm", "sdu_tmpm", fixedField("sdu_tmpm", 2, "\u00B0C"), "\u00B0C"),
    numericField("uaux", "sdu_uaux", fixedField("sdu_uaux", 2, "V"), "V"),
    numericField("pwmio", "sdu_pwmio", intField("sdu_pwmio", ""), ""),
    field("canio", bitfieldField("sdu_canio", SDU_BITFIELDS.CANIOS)),
    field("din_cruise", enumField("sdu_din_cruise", SDU_ENUMS.ONOFF)),
    field("din_start", enumField("sdu_din_start", SDU_ENUMS.ONOFF)),
    field("din_brake", enumField("sdu_din_brake", SDU_ENUMS.ONOFF)),
    field("din_mprot", enumField("sdu_din_mprot", SDU_ENUMS.OKERR)),
    field("din_forward", enumField("sdu_din_forward", SDU_ENUMS.ONOFF)),
    field("din_reverse", enumField("sdu_din_reverse", SDU_ENUMS.ONOFF)),
    field("din_emcystop", enumField("sdu_din_emcystop", SDU_ENUMS.OKERR)),
    field("din_ocur", enumField("sdu_din_ocur", SDU_ENUMS.OKERR)),
    field("din_desat", enumField("sdu_din_desat", SDU_ENUMS.OKERR)),
    field("din_bms", enumField("sdu_din_bms", SDU_ENUMS.ONOFF)),
    numericField("uptime", "sdu_uptime", intField("sdu_uptime", "10ms"), "10ms"),
    numericField("cpuload", "sdu_cpuload", fixedField("sdu_cpuload", 1, "%"), "%"),
    numericField("ilmax", "sdu_ilmax", fixedField("sdu_ilmax", 2, "A"), "A"),
    numericField("uac", "sdu_uac", fixedField("sdu_uac", 2, "V"), "V"),
    numericField("il1rms", "sdu_il1rms", fixedField("sdu_il1rms", 2, "A"), "A"),
    numericField("il2rms", "sdu_il2rms", fixedField("sdu_il2rms", 2, "A"), "A"),
    numericField("boostcalc", "sdu_boostcalc", fixedField("sdu_boostcalc", 2, ""), ""),
    numericField("fweakcalc", "sdu_fweakcalc", fixedField("sdu_fweakcalc", 2, "Hz"), "Hz")
  ];

  const sections = {
    home: {
      image: "i/front-lit.webp",  // rendering with headlights on (user 2026-12-16)
      tabs: [
        {
          label: "",
          title: "",
          subtitle: "",
          rows: [],
          hero: []
        }
      ]
    },
    vehicle: {
      image: "a/i_ecu.svg",
      tabs: [
        {
          label: "Engine",
          title: "Engine",
          subtitle: "Primary vehicle speed summary with the full SDU dashboard rendered as live tiles.",
          rows: [
            field("Vehicle Speed 510", fixedField("vehicle_speed_510", 1, "km/h")),
            field("Reference Speed", fixedField("vref_kmh", 1, "km/h")),
            field("Acceleration", fixedField("acceleration", 3, "g")),
            field("Gear Position", customField(function (live) { return formatPrndValue(live.prnd_pos); })),
            field("Pedal Position 1", fixedField("pedal_position_1", 1, "%")),
            field("Pedal Position 2", fixedField("pedal_position_2", 1, "%")),
            field("Throttle Position", fixedField("throttle_position_280", 1, "%")),
            field("Brake Offset", fixedField("brake_normal_or_offset", 2, "%"))
          ],
          tileBoard: {
            columns: 4,
            tiles: sduDriveTileFields
          },
          hero: [
            field("Vehicle Speed", fixedField("vehicle_speed_510", 1, "km/h")),
            field("Acceleration", fixedField("acceleration", 3, "g")),
            field("PRND", customField(function (live) { return formatPrndValue(live.prnd_pos); }))
          ]
        },
        {
          label: "Battery",
          title: "Vehicle Battery",
          subtitle: "High-voltage battery status, range, and drive-unit electrical values.",
          rows: [
            field("Battery Charge", batteryLevelField()),
            field("Estimated Range", batteryRangeKmField()),
            field("Target Charge", batteryTargetChargeField(), { controlKey: "target_charge_pct" }),
            field("AC Current Limit", batteryAcCurrentLimitField(), { controlKey: "ac_current_limit_a" }),
            field("Digital Potentiometer", digitalPotField(), { controlKey: "digital_pot_pct" }),
            field("Battery Power", batteryPowerKwField()),
            field("DC Bus Voltage", fixedField("sdu_udc", 2, "V")),
            field("DC Bus Current", fixedField("sdu_idc", 2, "A")),
            field("Auxiliary Voltage", fixedField("sdu_uaux", 2, "V")),
            field("Cluster Power Max", fixedField("cluster_power_percent_max", 3, "%")),
            field("Cluster Power Dyn", fixedField("cluster_power_percent_dyn", 3, "%"))
          ],
          hero: [
            field("Charge", batteryLevelField()),
            field("Range", batteryRangeKmField()),
            field("Power", batteryPowerKwField())
          ]
        },
        {
          label: "Charger",
          title: "Charger",
          subtitle: "ABS, TCS, FDR, and yaw-related intervention data.",
          rows: [
            field("TCS Intervention", boolField("tcs", "ACTIVE", "OFF")),
            field("MSR Request", boolField("msr", "ACTIVE", "OFF")),
            field("ABS Intervention", boolField("abs", "ACTIVE", "OFF")),
            field("ABD Intervention", boolField("abd", "ACTIVE", "OFF")),
            field("FDR Intervention", boolField("fdr", "ACTIVE", "OFF")),
            field("ASR Control Mode", intField("asr_mode", "")),
            field("TCS Slow", fixedField("tcs_slow_pct", 2, "%")),
            field("TCS Fast", fixedField("tcs_fast_pct", 2, "%")),
            field("MSR Torque Inverse", fixedField("msr_inv_pct", 2, "%")),
            field("Intervention Torque", fixedField("itq_pct", 2, "%")),
            field("Yaw Rate", fixedField("yaw_rate", 4, "deg/s"))
          ],
          hero: [
            field("TCS", boolField("tcs", "ACTIVE", "OFF")),
            field("FDR", boolField("fdr", "ACTIVE", "OFF")),
            field("Yaw Rate", fixedField("yaw_rate", 4, "deg/s"))
          ]
        },
        {
          label: "Vehicle",
          title: "Vehicle",
          subtitle: "Steering wheel inputs, angle validity, and driver commands.",
          rows: [
            field("Steering Angle", fixedField("lenkwinkel_rb", 2, "deg")),
            field("Angle Valid", boolField("lws_ok_rb", "YES", "NO")),
            field("Fine Check", boolField("fine_check_rb", "PASS", "FAIL")),
            field("Coarse Check", boolField("coarse_check_rb", "PASS", "FAIL")),
            field("Indicator Left", boolField("indicator_left", "ON", "OFF")),
            field("Indicator Right", boolField("indicator_right", "ON", "OFF")),
            field("Tempomat Button", boolField("tempomat_button", "PRESSED", "IDLE")),
            field("Wheel Up Button", boolField("steeringwheel_button_up", "PRESSED", "IDLE")),
            field("Wheel Down Button", boolField("steeringwheel_button_down", "PRESSED", "IDLE")),
            field("Lateral Accel", fixedField("lat_g", 3, "g"))
          ],
          hero: [
            field("Steering Angle", fixedField("lenkwinkel_rb", 2, "deg")),
            field("Lateral Accel", fixedField("lat_g", 3, "g")),
            field("Tempomat", boolField("tempomat_button", "PRESSED", "IDLE"))
          ]
        }
      ]
    },
    coolant: {
      image: "a/i_car.svg",
      tabs: [
        { label: "Energy Flow", title: "Energy Flow", subtitle: "", rows: [], hero: [], link: "ventilation", linkTab: 0 },
        {
          label: "Coolant",
          title: "Coolant System",
          subtitle: "Animated coolant loop overview for the touch display.",
          rows: [
            field("Fan Level", coolantFanField(), { controlKey: "coolant_fan_level" }),
            field("Low Output", boolField("coolant_fan_low_output", "ON", "OFF")),
            field("High Output", boolField("coolant_fan_high_output", "ON", "OFF"))
          ],
          hero: []
        }
      ]
    },
    styleTest: {
      image: "a/i_sdu.svg",
      tabs: [
        {
          label: "Drive",
          title: "Porsche Drive Reference",
          subtitle: "Reference recreation test page.",
          rows: [],
          hero: []
        }
      ]
    },
    sdu: {
      image: "a/i_sdu.svg",
      tabs: [
        {
          label: "Power",
          title: "SDU Power",
          subtitle: "Electrical drive unit power signals for the wide touch layout.",
          rows: [
            field("DC Bus Voltage", fixedField("sdu_udc", 2, "V")),
            field("DC Bus Current", fixedField("sdu_idc", 2, "A")),
            field("Auxiliary Voltage", fixedField("sdu_uaux", 2, "V")),
            field("Last Error", intField("sdu_lasterr", ""))
          ],
          hero: [
            field("UDC", fixedField("sdu_udc", 2, "V")),
            field("IDC", fixedField("sdu_idc", 2, "A")),
            field("UAux", fixedField("sdu_uaux", 2, "V"))
          ]
        },
        {
          label: "Drive",
          title: "SDU Drive",
          subtitle: "Complete SDU signal board with drive, input, power, and thermal telemetry.",
          rows: [
            field("Operating Mode", intField("sdu_opmode", "")),
            field("Status", intField("sdu_status", "")),
            field("Motor Speed", intField("sdu_speed", "rpm")),
            field("Cruise Speed", intField("sdu_cruisespeed", "rpm")),
            field("Selected Direction", intField("sdu_seldir", "")),
          ],
          tileBoard: {
            columns: 4,
            tiles: sduDriveTileFields
          },
          hero: [
            field("Opmode", intField("sdu_opmode", "")),
            field("Speed", intField("sdu_speed", "rpm")),
            field("Direction", intField("sdu_seldir", ""))
          ]
        },
        {
          label: "Inputs",
          title: "SDU Inputs",
          subtitle: "Pedal and digital input states feeding the drive unit.",
          rows: [
            field("Pedal Input 1", intField("sdu_pot", "counts")),
            field("Pedal Input 2", intField("sdu_pot2", "counts")),
            field("Digital Input OCUR", intField("sdu_din_ocur", "")),
            field("Digital Input BMS", intField("sdu_din_bms", "")),
            field("Last Error", intField("sdu_lasterr", ""))
          ],
          hero: [
            field("POT", intField("sdu_pot", "")),
            field("POT2", intField("sdu_pot2", "")),
            field("BMS", intField("sdu_din_bms", ""))
          ]
        },
        {
          label: "Thermal",
          title: "SDU Thermal",
          subtitle: "Thermal channels from the drive unit with cluster critical overlays.",
          rows: [
            field("tmphs", fixedField("sdu_tmphs", 2, "C")),
            field("tmpm", fixedField("sdu_tmpm", 2, "C")),
            field("Cluster Heatsink Critical", boolField("cluster_heatsink_temp_critical", "YES", "NO")),
            field("Cluster Motor Critical", boolField("cluster_motor_temp_critical", "YES", "NO"))
          ],
          hero: [
            field("Heatsink", fixedField("sdu_tmphs", 2, "C")),
            field("Motor", fixedField("sdu_tmpm", 2, "C")),
            field("Critical", customField(function (live) {
              const heatsink = formatBoolValue(live, "cluster_heatsink_temp_critical", "HS", "-");
              const motor = formatBoolValue(live, "cluster_motor_temp_critical", "M", "-");
              return heatsink + " / " + motor;
            }))
          ]
        }
      ]
    }
  };

  // Engineering pages (2026-11-16): ECU state and the devices behind the Zombie slave.
  sections.ecu = {
    image: "a/i_brain.svg",
    tabs: [
      { label: "Wi-Fi", title: "Wi-Fi", subtitle: "Access point, home network and system.", rows: [], hero: [] },
      { label: "Emulation", title: "Emulation", subtitle: "Engine (DME) values sent to the vehicle.", rows: [], hero: [] },
      { label: "Needle", title: "Needle", subtitle: "Power needle and critical temperatures (stored).", rows: [], hero: [] },
      { label: "CAN bus", title: "CAN bus", subtitle: "Bus state, counters and timing.", rows: [], hero: [] }
    ]
  };
  sections.flow = {
    image: "a/i_calc.svg",
    tabs: [
      { label: "Needle", title: "Needle calculation", subtitle: "Live block diagram of the power needle.", rows: [], hero: [] },
      { label: "Fuel", title: "Fuel calculation", subtitle: "Live block diagram of the fuel counter.", rows: [], hero: [] }
    ]
  };
  sections.devices = {
    image: "a/zombie.svg",
    tabs: [
      { label: "Zombie VCU", title: "Zombie VCU", subtitle: "Zombie slave, heater and plug.", rows: [], hero: [] },
      { label: "DC-DC", title: "DC-DC", subtitle: "DC/DC converter.", rows: [], hero: [] }
    ]
  };
  sections.ventilation = {
    image: "a/i_car.svg",
    tabs: [
      {
        label: "Energy Flow",
        title: "Energy Flow",
        subtitle: "Energy flow visualization.",
        rows: [],
        hero: []
      },
      // own section with its own stage; the tab switches to it (and back via its first tab)
      { label: "Coolant", title: "Coolant System", subtitle: "", rows: [], hero: [], link: "coolant", linkTab: 1 }
    ]
  };
  sections.stopwatch = SDU_ENUMS.stopwatch;
  sections.stopwatch.tabs = [
    {
      label: "Trip",
      title: "Stopwatch Trip",
      subtitle: "Trip timer and distance timing in Porsche-style layout.",
      rows: [],
      hero: []
    },
    {
      label: "Acceleration",
      title: "Stopwatch Acceleration",
      subtitle: "Acceleration timing in Porsche-style layout.",
      rows: [],
      hero: []
    },
    {
      label: "Lap",
      title: "Stopwatch Lap",
      subtitle: "Lap timing in Porsche-style layout.",
      rows: [],
      hero: []
    },
    {
      label: "",
      title: "Stopwatch",
      subtitle: "",
      rows: [],
      hero: [],
      placeholder: true
    }
  ];

  const state = {
    section: "home",
    tabIndex: 0,
    engineeringMode: readEngineeringMode(),
    valueDraft: {},
    valueDragUntil: 0,
    emulationManual: null,
    scrollActiveSince: 0,
    renderPending: false,
    touching: false,
    lastScrollAt: 0,
    batteryControls: {
      acCurrentLimitA: 16,
      digitalPotPct: 0,
      targetChargePct: 80
    },
    styleTestControls: {
      brakeComfort: false,
      chassisLevel: "Medium",
      electricSportSound: true,
      powerSteeringAssist: 72,
      simulateHostLost: false,
      simulatePlugConnected: false,
      targetChargePct: 85
    },
    energyFlowLayout: null,
    energyFlowEditorActiveId: "",
    energyFlowEditorDrag: null,
    energyFlowEditorDirty: false,
    energyFlowEditorSaving: false,
    energyFlowEditorMessage: "",
    networkPopupOpen: false,
    styleTestPopup: null,
    styleTestScroll: {},
    live: null,
    lastUpdated: "",
    lastSuccessAt: 0,
    failures: 0,
    setGuard: {},
    setError: "",
    error: "",
    chart: {
      tile: null,
      samples: [],
      hover: null
    }
  };

  const batteryControlDefs = {
    ac_current_limit_a: {
      description: "Set the maximum AC charging current for the on-board charger.",
      formatValue: function (value) { return String(Math.round(value)) + " A"; },
      label: "AC Current Limit",
      max: 32,
      min: 6,
      step: 1,
      title: "AC Current Limit",
      unit: "A"
    },
    target_charge_pct: {
      description: "Set the target state of charge where AC charging should stop.",
      formatValue: function (value) { return String(Math.round(value)) + " %"; },
      label: "Target Charge",
      max: 100,
      min: 50,
      step: 1,
      title: "Target Charge",
      unit: "%"
    },
    digital_pot_pct: {
      description: "Set the X9C103S digital potentiometer wiper position.",
      formatValue: function (value) { return String(Math.round(value)) + " %"; },
      label: "Digital Potentiometer",
      max: 100,
      min: 0,
      step: 1,
      title: "Digital Potentiometer",
      unit: "%"
    }
  };

  function currentSection() {
    return sections[state.section];
  }

  function isStageSection(sectionName) {
    return sectionName === "home" || sectionName === "coolant";
  }

  function currentTab() {
    return currentSection().tabs[state.tabIndex];
  }

  function syncBatteryControlsFromLive(live) {
    const targetCharge = firstNumericField(live, ["target_charge_pct"]);
    const acCurrentLimit = firstNumericField(live, ["ac_current_limit_a"]);
    const digitalPotPct = firstNumericField(live, ["digital_pot_pct"]);
    if (targetCharge !== null) {
      state.batteryControls.targetChargePct = clampNumber(targetCharge, 50, 100, state.batteryControls.targetChargePct);
    }
    if (acCurrentLimit !== null) {
      state.batteryControls.acCurrentLimitA = clampNumber(acCurrentLimit, 6, 32, state.batteryControls.acCurrentLimitA);
    }
    if (digitalPotPct !== null) {
      state.batteryControls.digitalPotPct = clampNumber(digitalPotPct, 0, 100, state.batteryControls.digitalPotPct);
    }
  }

  function updateNav() {
    l1Icons.forEach(function (button) {
      const engineeringOnly = button.dataset.engineeringOnly === "true";
      const visible = !engineeringOnly || state.engineeringMode;
      button.hidden = !visible;
      button.disabled = !visible;
      const navSection = state.section === "coolant" ? "ventilation" : state.section;  // coolant is a tab of Energy Flow
      button.classList.toggle("active", visible && button.dataset.section === navSection);
    });
  }

  function updateTabs() {
    const activeSection = currentSection();
    const keepEmptySlots = false;  // Energy Flow has real tabs now (Coolant)
    tabs.forEach(function (button, index) {
      const tab = activeSection.tabs[index];
      const hasTab = !!tab;
      if (keepEmptySlots) {
        const isCaptionSlot = index === 0 && hasTab;
        button.hidden = false;
        button.disabled = true;
        button.textContent = isCaptionSlot ? tab.label : "";
        button.setAttribute("aria-hidden", isCaptionSlot ? "false" : "true");
        button.classList.toggle("is-placeholder", !isCaptionSlot);
        button.classList.toggle("active", isCaptionSlot);
        return;
      }
      // Always four slots: a missing tab is a grey line without text, the clock stays right.
      const isPlaceholder = !hasTab || !!tab.placeholder;
      button.hidden = false;
      button.disabled = !hasTab || isPlaceholder || keepEmptySlots;
      button.textContent = keepEmptySlots ? "" : hasTab && !isPlaceholder ? tab.label : "";
      button.setAttribute("aria-hidden", isPlaceholder || keepEmptySlots ? "true" : "false");
      button.classList.toggle("is-placeholder", isPlaceholder);
      button.classList.toggle("active", !keepEmptySlots && hasTab && !isPlaceholder && index === state.tabIndex);
    });
  }

  function isEngineeringSection(sectionName) {
    return ENGINEERING_SECTIONS.indexOf(sectionName) !== -1;
  }

  function setEngineeringMode(enabled) {
    state.engineeringMode = !!enabled;
    persistEngineeringMode(state.engineeringMode);
    if (!state.engineeringMode && isEngineeringSection(state.section)) {
      state.section = "vehicle";
      state.tabIndex = 0;
      closeMetricChart();
    }
    if (screenRoot) {
      screenRoot.classList.toggle("is-engineering-mode", state.engineeringMode);
    }
    renderView();
  }

  function toggleEngineeringMode() {
    setEngineeringMode(!state.engineeringMode);
  }

  function isCurrentTabTileBoard() {
    const activeTab = currentTab();
    return !!(
      activeTab &&
      activeTab.tileBoard &&
      Array.isArray(activeTab.tileBoard.tiles) &&
      activeTab.tileBoard.tiles.length
    );
  }

  function findCurrentChartTile(chartKey) {
    const activeTab = currentTab();
    if (state.section === "styleTest" && chartKey === "battery_power_kw") {
      return porscheBatteryPowerTile();
    }
    const boardTiles = activeTab.tileBoard && Array.isArray(activeTab.tileBoard.tiles) ? activeTab.tileBoard.tiles : [];
    const tile = boardTiles.find(function (item) {
      return item.chartKey === chartKey;
    });
    if (tile) {
      return tile;
    }
    const rows = Array.isArray(activeTab.rows) ? activeTab.rows : [];
    return rows.find(function (item) {
      return item.chartKey === chartKey;
    }) || null;
  }

  function numericChartValue(tile) {
    if (!tile) {
      return null;
    }
    if (typeof tile.chartValue === "function") {
      const value = Number(tile.chartValue(state.live || {}));
      return Number.isFinite(value) ? value : null;
    }
    if (!tile.chartKey) {
      return null;
    }
    const value = state.live ? Number(state.live[tile.chartKey]) : NaN;
    return Number.isFinite(value) ? value : null;
  }

  function isCurrentChartStillAvailable() {
    if (!state.chart.tile || !state.chart.tile.chartKey) {
      return false;
    }
    return !!findCurrentChartTile(state.chart.tile.chartKey);
  }

  function hasCurrentTabChartableRows() {
    const activeTab = currentTab();
    const rows = activeTab && Array.isArray(activeTab.rows) ? activeTab.rows : [];
    return rows.some(function (row) {
      return !!row.chartKey;
    });
  }

  function isCurrentTabChartable() {
    return isCurrentTabTileBoard() || hasCurrentTabChartableRows() || state.section === "styleTest";
  }

  /* A row with a settable control opens the setting dialog; the chart is secondary.
     (The legacy UI let the chart win, which made the controls unreachable.) */
  function rowCanOpenControl(row) {
    return !!(row && row.controlKey && batteryControlDefs[row.controlKey]);
  }

  function rowCanOpenChart(row) {
    return !!(row && row.chartKey && !rowCanOpenControl(row));
  }

  function numericLiveValue(key) {
    if (state.chart.tile && state.chart.tile.chartKey === key) {
      return numericChartValue(state.chart.tile);
    }
    const activeTab = currentTab();
    const boardTiles = activeTab.tileBoard && Array.isArray(activeTab.tileBoard.tiles) ? activeTab.tileBoard.tiles : [];
    const rows = Array.isArray(activeTab.rows) ? activeTab.rows : [];
    const tile = boardTiles.concat(rows).find(function (item) {
      return item.chartKey === key;
    });
    if (tile) {
      return numericChartValue(tile);
    }
    const value = state.live ? Number(state.live[key]) : NaN;
    return Number.isFinite(value) ? value : null;
  }

  function appendChartSample() {
    if (!state.chart.tile) {
      return;
    }
    const value = numericLiveValue(state.chart.tile.chartKey);
    if (value === null) {
      return;
    }
    state.chart.samples.push({
      time: Date.now(),
      value: value
    });
    if (state.chart.samples.length > 240) {
      state.chart.samples.splice(0, state.chart.samples.length - 240);
    }
  }

  // Live graph of one value of a Porsche-style page (row tap, VCU-REQ-023).
  function openValueChart(chartKey, label, unit) {
    state.chart.tile = {
      chartKey: chartKey,
      chartUnit: unit,
      label: label,
      source: "styleTest",
      generic: true,
      chartValue: function (live) {
        const value = firstNumericField(live || {}, [chartKey]);
        return value === null ? NaN : value;
      },
      render: function (live) {
        const value = firstNumericField(live || {}, [chartKey]);
        return (value === null ? "--" : String(Math.round(value * 100) / 100)) + (unit ? " " + unit : "");
      }
    };
    state.chart.samples = [];
    state.chart.hover = null;
    appendChartSample();
    renderView();
  }

  function closeMetricChart() {
    state.chart.tile = null;
    state.chart.samples = [];
    state.chart.hover = null;
  }

  function openMetricChart(chartKey) {
    const tile = findCurrentChartTile(chartKey);
    if (!tile) {
      return;
    }
    state.chart.tile = tile;
    state.chart.samples = [];
    state.chart.hover = null;
    appendChartSample();
    renderView();
  }

  function setChartHoverFromPointer(event) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    state.chart.hover = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
    drawMetricChart();
  }

  function clearChartHover() {
    state.chart.hover = null;
    drawMetricChart();
  }

  function bindMetricChartPointer(canvas) {
    canvas.addEventListener("pointerdown", function (event) {
      canvas.setPointerCapture(event.pointerId);
      setChartHoverFromPointer(event);
    });
    canvas.addEventListener("pointermove", setChartHoverFromPointer);
    canvas.addEventListener("pointerup", function (event) {
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      setChartHoverFromPointer(event);
    });
    canvas.addEventListener("pointercancel", clearChartHover);
    canvas.addEventListener("pointerleave", clearChartHover);
  }

  function renderMetricChart() {
    if (!metricBoard || !state.chart.tile) {
      return;
    }
    const tile = state.chart.tile;
    const latest = tile.render(state.live);
    metricBoard.innerHTML =
      "<section class=\"metric-chart-panel\">" +
        "<div class=\"metric-chart-head\">" +
          "<div>" +
            "<div class=\"metric-chart-label\">" + escapeHtml(tile.label) + "</div>" +
          "</div>" +
          "<div class=\"metric-chart-latest\">" + escapeHtml(latest) + "</div>" +
        "</div>" +
        "<canvas class=\"metric-chart-canvas\" id=\"metricChartCanvas\"></canvas>" +
      "</section>";
    bindMetricChartPointer(document.getElementById("metricChartCanvas"));
    window.requestAnimationFrame(drawMetricChart);
  }

  function drawMetricChart() {
    const canvas = document.getElementById("metricChartCanvas");
    if (!canvas || !state.chart.tile) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext("2d");
    const samples = state.chart.samples.slice();
    if (samples.length === 1) {
      samples.unshift({
        time: samples[0].time - 1000,
        value: samples[0].value
      });
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    const padLeft = 58;
    const padRight = 22;
    const padTop = 24;
    const padBottom = 42;
    const plotW = Math.max(1, w - padLeft - padRight);
    const plotH = Math.max(1, h - padTop - padBottom);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);

    const values = samples.map(function (sample) { return sample.value; });
    const actualMin = values.length ? Math.min.apply(null, values) : 0;
    const actualMax = values.length ? Math.max.apply(null, values) : 1;
    const actualAvg = values.length
      ? values.reduce(function (sum, value) { return sum + value; }, 0) / values.length
      : 0;
    let axisMin = actualMin;
    let axisMax = actualMax;
    if (axisMin === axisMax) {
      axisMin -= 1;
      axisMax += 1;
    }
    const range = axisMax - axisMin;
    axisMin -= range * 0.12;
    axisMax += range * 0.12;

    ctx.strokeStyle = "#1c1c1c";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#6f6f6f";
    ctx.font = "15px Arial";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i += 1) {
      const y = padTop + (plotH / 4) * i;
      const value = axisMax - ((axisMax - axisMin) / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.fillText(value.toFixed(1), padLeft - 10, y);
    }

    ctx.strokeStyle = "#2a2a2a";
    ctx.beginPath();
    ctx.moveTo(padLeft, padTop);
    ctx.lineTo(padLeft, padTop + plotH);
    ctx.lineTo(padLeft + plotW, padTop + plotH);
    ctx.stroke();

    if (samples.length > 0) {
      const firstTime = samples[0].time;
      const lastTime = samples[samples.length - 1].time;
      const timeRange = Math.max(1, lastTime - firstTime);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      samples.forEach(function (sample, index) {
        const x = padLeft + ((sample.time - firstTime) / timeRange) * plotW;
        const y = padTop + ((axisMax - sample.value) / (axisMax - axisMin)) * plotH;
        if (index === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      const latest = samples[samples.length - 1];
      const latestX = padLeft + ((latest.time - firstTime) / timeRange) * plotW;
      const latestY = padTop + ((axisMax - latest.value) / (axisMax - axisMin)) * plotH;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(latestX, latestY, 4, 0, Math.PI * 2);
      ctx.fill();

      const hover = state.chart.hover;
      if (hover && hover.x >= padLeft && hover.x <= padLeft + plotW && hover.y >= padTop && hover.y <= padTop + plotH) {
        let nearestIndex = 0;
        let nearestDistance = Infinity;
        samples.forEach(function (sample, index) {
          const x = padLeft + ((sample.time - firstTime) / timeRange) * plotW;
          const distance = Math.abs(x - hover.x);
          if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestIndex = index;
          }
        });
        const nearest = samples[nearestIndex];
        const hoverX = padLeft + ((nearest.time - firstTime) / timeRange) * plotW;
        const hoverY = padTop + ((axisMax - nearest.value) / (axisMax - axisMin)) * plotH;
        const valueText = nearest.value.toFixed(3).replace(/\.?0+$/, "") + (state.chart.tile.chartUnit ? " " + state.chart.tile.chartUnit : "");
        ctx.font = "17px Arial";
        const tooltipWidth = Math.max(96, ctx.measureText(valueText).width + 24);
        const tooltipHeight = 40;
        const tooltipX = Math.min(Math.max(hoverX - tooltipWidth / 2, padLeft), padLeft + plotW - tooltipWidth);
        const tooltipY = hoverY > padTop + tooltipHeight + 14 ? hoverY - tooltipHeight - 12 : hoverY + 12;

        ctx.fillStyle = "#00b7ff";
        ctx.beginPath();
        ctx.arc(hoverX, hoverY, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#111111";
        ctx.strokeStyle = "#1c1c1c";
        ctx.lineWidth = 1;
        ctx.fillRect(tooltipX, tooltipY, tooltipWidth, tooltipHeight);
        ctx.strokeRect(tooltipX, tooltipY, tooltipWidth, tooltipHeight);

        ctx.fillStyle = "#ffffff";
        ctx.font = "17px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(valueText, tooltipX + tooltipWidth / 2, tooltipY + tooltipHeight / 2);
      }
    }

    ctx.fillStyle = "#7c7c7c";
    ctx.font = "15px Arial";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const unit = state.chart.tile.chartUnit ? " " + state.chart.tile.chartUnit : "";
    const summary = String(samples.length) + " samples" +
      "   min " + actualMin.toFixed(2).replace(/\.?0+$/, "") + unit +
      "   max " + actualMax.toFixed(2).replace(/\.?0+$/, "") + unit +
      "   avg " + actualAvg.toFixed(2).replace(/\.?0+$/, "") + unit;
    ctx.fillText(summary, padLeft, h - 14);
    ctx.restore();
  }

  function renderRows() {
    if (state.section === "styleTest" || state.section === "stopwatch" || state.section === "vehicle" || state.section === "ecu" || state.section === "devices") {
      if (valueTable) {
        valueTable.hidden = true;
      }
      if (metricBoard) {
        metricBoard.hidden = true;
        metricBoard.classList.remove("is-chart-view");
        metricBoard.innerHTML = "";
      }
      if (tableScroll) {
        tableScroll.classList.remove("is-metric-board");
        tableScroll.classList.remove("is-chart-view");
      }
      valueRows.innerHTML = "";
      return;
    }
    const activeTab = currentTab();
    const boardConfig = activeTab.tileBoard;
    const boardTiles = boardConfig && Array.isArray(boardConfig.tiles) ? boardConfig.tiles : null;
    const hasMetricBoard = !!(boardTiles && boardTiles.length);
    const hasChart = !!(state.chart.tile && isCurrentChartStillAvailable());

    if (valueTable) {
      valueTable.hidden = hasMetricBoard || hasChart;
    }
    if (metricBoard) {
      metricBoard.hidden = !hasMetricBoard && !hasChart;
      metricBoard.classList.toggle("is-chart-view", hasChart);
    }
    if (tableScroll) {
      tableScroll.classList.toggle("is-metric-board", hasMetricBoard);
      tableScroll.classList.toggle("is-chart-view", hasChart);
    }

    if (hasChart) {
      valueRows.innerHTML = "";
      renderMetricChart();
      return;
    }

    if (hasMetricBoard) {
      valueRows.innerHTML = "";
      metricBoard.innerHTML = boardTiles.map(function (tile) {
        const attrs = tile.chartKey
          ? " data-chart-key=\"" + escapeHtml(tile.chartKey) + "\" role=\"button\" tabindex=\"0\""
          : "";
        const classes = "metric-tile" + (tile.chartKey ? " is-chartable" : "");
        return "<article class=\"" + classes + "\"" + attrs + "><div class=\"metric-tile-label\">" +
          escapeHtml(tile.label) +
          "</div><div class=\"metric-tile-value\">" +
          escapeHtml(tile.render(state.live)) +
          "</div></article>";
      }).join("");
      return;
    }

    if (metricBoard) {
      metricBoard.innerHTML = "";
    }
    valueRows.innerHTML = activeTab.rows.map(function (row, index) {
      const value = escapeHtml(row.render(state.live));
      const classes = [];
      const attrs = [];
      if (index === 0) {
        classes.push("selected");
      }
      if (rowCanOpenChart(row)) {
        classes.push("is-actionable");
        attrs.push("data-chart-key=\"" + escapeHtml(row.chartKey) + "\"");
        attrs.push("role=\"button\"");
        attrs.push("tabindex=\"0\"");
      }
      if (rowCanOpenControl(row)) {
        classes.push("is-actionable");
        attrs.push("data-control-key=\"" + escapeHtml(row.controlKey) + "\"");
        attrs.push("role=\"button\"");
        attrs.push("tabindex=\"0\"");
      }
      if (classes.length > 0) {
        attrs.unshift("class=\"" + classes.join(" ") + "\"");
      }
      return "<tr " + attrs.join(" ") + "><td>" + escapeHtml(row.label) + "</td><td>" + value + "</td></tr>";
    }).join("");
  }

  function renderHeroMetrics() {
    const activeTab = currentTab();
    heroMetrics.innerHTML = activeTab.hero.map(function (item) {
      return "<div class=\"hero-card\"><span class=\"hero-card-label\">" +
        escapeHtml(item.label) +
        "</span><span class=\"hero-card-value\">" +
        escapeHtml(item.render(state.live)) +
        "</span></div>";
    }).join("");
  }

  function renderStatus() {
    const activeTab = currentTab();
    if (isStageSection(state.section)) {
      statusText.textContent = "";
      return;
    }
    const base = activeTab.title + " | " + activeTab.label;
    if (state.error) {
      statusText.textContent = base + " | VCU connection lost (" + state.error + ")";
      return;
    }
    if (!state.lastUpdated) {
      statusText.textContent = base + " | waiting for /api/live";
      return;
    }
    statusText.textContent = base + " | updated " + state.lastUpdated + (state.setError ? " | set failed (" + state.setError + ")" : "");
  }

  function getHomeBatteryConfig() {
    const live = state.live || {};
    const batteryLevel = resolveBatteryLevel(live);
    const rangeKm = resolveBatteryRangeKm(live, batteryLevel);
    const isCharging = resolveChargeActive(live);
    const chargePowerKw = resolveChargePowerKw(live);
    const powerKw = isCharging && chargePowerKw > 0.1 ? chargePowerKw : resolveBatteryPowerKw(live, batteryLevel);
    return {
      level: batteryLevel === null ? 28 : batteryLevel,
      rangeValue: rangeKm,
      rangeUnit: "km",
      powerValue: powerKw
    };
  }

  function currentBatteryControlValue(controlKey) {
    if (controlKey === "target_charge_pct") {
      return state.batteryControls.targetChargePct;
    }
    if (controlKey === "ac_current_limit_a") {
      return state.batteryControls.acCurrentLimitA;
    }
    if (controlKey === "digital_pot_pct") {
      return state.batteryControls.digitalPotPct;
    }
    return 0;
  }

  function guardSetKey(key) {
    state.setGuard[key] = Date.now() + SET_GUARD_MS;
  }

  function isGuarded(key) {
    if (net.isSetPending(key)) {
      return true;
    }
    const until = state.setGuard[key];
    if (!until) {
      return false;
    }
    if (until > Date.now()) {
      return true;
    }
    delete state.setGuard[key];
    return false;
  }

  function mergeLive(incoming) {
    const next = Object.assign({}, state.live || {});
    Object.keys(incoming).forEach(function (key) {
      const value = incoming[key];
      if (key === "stale") {  // names of values received too long ago (VCU-REQ-013)
        next.stale = Array.isArray(value) ? value.filter(function (name) { return typeof name === "string"; }) : [];
        return;
      }
      if (value !== null && typeof value === "object") {
        return;
      }
      if (isGuarded(key)) {
        return;
      }
      next[key] = value;
    });
    state.live = next;
  }

  function markLiveSuccess() {
    bootState.dataReady = true;
    state.failures = 0;
    state.error = "";
    state.lastSuccessAt = Date.now();
    state.lastUpdated = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  net.onSetResult(function (result) {
    if (result.ok) {
      guardSetKey(result.key);
      state.live = Object.assign({}, state.live || {});
      state.live[result.key] = result.value;
      mergeLive(result.data);
      markLiveSuccess();
      state.setError = "";
    } else {
      delete state.setGuard[result.key];
      state.setError = result.key + ": " + (result.error && result.error.message ? result.error.message : "failed");
      console.warn("set failed", state.setError);
    }
    syncBatteryControlsFromLive(state.live);
    renderView();
  });

  function updateCoolantFanLevel(nextLevel) {
    const level = clampNumber(Math.round(Number(nextLevel) || 0), 0, 2, 0);
    state.live = Object.assign({}, state.live || {}, { coolant_fan_level: level });
    guardSetKey("coolant_fan_level");
    renderView();
    net.set("coolant_fan_level", level);
  }

  function updateBatteryControl(controlKey, nextValue) {
    const rounded = Math.round(Number(nextValue) || 0);
    if (controlKey === "target_charge_pct") {
      state.batteryControls.targetChargePct = clampNumber(rounded, 50, 100, state.batteryControls.targetChargePct);
    } else if (controlKey === "ac_current_limit_a") {
      state.batteryControls.acCurrentLimitA = clampNumber(rounded, 6, 32, state.batteryControls.acCurrentLimitA);
    } else if (controlKey === "digital_pot_pct") {
      state.batteryControls.digitalPotPct = clampNumber(rounded, 0, 100, state.batteryControls.digitalPotPct);
    } else {
      return;
    }
    const value = currentBatteryControlValue(controlKey);
    state.live = Object.assign({}, state.live || {});
    state.live[controlKey] = value;
    guardSetKey(controlKey);
    renderView();
    net.set(controlKey, value);
  }

  function porscheSwitch(on) {
    return "<span class=\"pt-switch" + (on ? " is-on" : "") + "\"><span></span></span>";
  }

  function porscheRadio(on) {
    return "<span class=\"pt-radio" + (on ? " is-on" : "") + "\"></span>";
  }

  function porscheSeatIcon() {
    return "<span class=\"pt-seat-icon\"><span></span><span></span></span>";
  }

  // chartKey: tapping the row opens the live graph of this value (VCU-REQ-023).
  function porscheValue(value, unit, chartKey) {
    return "<span class=\"pt-live-value\"" + (chartKey ? " data-chart-key=\"" + escapeHtml(chartKey) + "\" data-chart-unit=\"" + escapeHtml(unit || "") + "\"" : "") +
      "><strong>" + escapeHtml(value) + "</strong>" +
      (unit ? "<small>" + escapeHtml(unit) + "</small>" : "") +
      "</span>";
  }

  function porscheBatteryPowerTile() {
    return {
      chartKey: "battery_power_kw",
      chartUnit: "kW",
      label: "Battery power",
      source: "styleTest",
      chartValue: function (live) {
        const level = resolveBatteryLevel(live || {});
        return Number(resolveBatteryPowerKw(live || {}, level));
      },
      render: function (live) {
        const level = resolveBatteryLevel(live || {});
        return formatFixed(resolveBatteryPowerKw(live || {}, level), 1, "kW");
      }
    };
  }

  function porscheCheckbox(key, checked) {
    return "<button class=\"pt-checkbox" + (checked ? " is-on" : "") + "\" type=\"button\" data-pt-checkbox=\"" +
      escapeHtml(key) +
      "\" aria-pressed=\"" + (checked ? "true" : "false") + "\"></button>";
  }

  function porscheMenuValue(value, hasSubmenu) {
    return "<span class=\"pt-menu-value\"><span>" + escapeHtml(value) + "</span>" +
      (hasSubmenu ? "<span class=\"pt-chevron\">&gt;</span>" : "") +
      "</span>";
  }

  function porscheStatusValue(value) {
    return "<span class=\"pt-menu-value\"><span>" + escapeHtml(value) + "</span></span>";
  }

  function porscheEnumValue(key, enumDef) {
    const live = state.live || {};
    return porscheStatusValue(isStaleField(live, key) ? "--" : enumText(enumDef, live[key]));
  }

  function porscheBitfieldValue(key, bitfieldDef) {
    const live = state.live || {};
    return porscheStatusValue(isStaleField(live, key) ? "--" : bitfieldText(bitfieldDef, live[key]));
  }

  function porscheRows(rows) {
    return rows.filter(function (row) {
      return !row.engineeringOnly || state.engineeringMode;
    }).map(function (row) {
      const detail = row.detail ? "<small>" + escapeHtml(row.detail) + "</small>" : "";
      const icon = row.icon ? "<span class=\"pt-row-icon\">" + row.icon + "</span>" : "";
      const value = row.control || row.value || "";
      const attrs = [];
      if (row.chartKey) {
        attrs.push("data-pt-chart-key=\"" + escapeHtml(row.chartKey) + "\"");
        attrs.push("role=\"button\"");
        attrs.push("tabindex=\"0\"");
      }
      if (row.menuKey) {
        attrs.push("data-pt-menu-key=\"" + escapeHtml(row.menuKey) + "\"");
        attrs.push("role=\"button\"");
        attrs.push("tabindex=\"0\"");
      }
      const classes = "pt-row" +
        (row.active ? " is-active" : "") +
        (row.chartKey ? " is-chartable" : "") +
        (row.menuKey ? " is-menu-action" : "") +
        (row.engineeringOnly ? " is-engineering-only" : "") +
        (!row.icon ? " is-no-icon" : "") +
        (!row.detail ? " is-no-detail" : "");
      return "<article class=\"" + classes + "\"" + (attrs.length ? " " + attrs.join(" ") : "") + ">" +
        icon +
        "<div class=\"pt-row-copy\"><strong>" + escapeHtml(row.label) + "</strong>" + detail + "</div>" +
        "<div class=\"pt-row-value\">" + value + "</div>" +
      "</article>";
    }).join("");
  }

  function porscheVehicleGraphic(mode) {
    const battery = mode === "trip" || mode === "comfort";
    const airflow = mode === "climate";
    const side = mode === "level";
    return "<div class=\"pt-car-scene pt-car-scene-" + escapeHtml(mode) + "\">" +
      "<div class=\"pt-dot-grid\"></div>" +
      "<svg class=\"pt-car\" viewBox=\"0 0 520 240\" role=\"img\" aria-label=\"Vehicle reference illustration\">" +
        "<defs>" +
          "<linearGradient id=\"ptCarPaint\" x1=\"0\" x2=\"1\"><stop offset=\"0\" stop-color=\"#15191c\"/><stop offset=\"0.46\" stop-color=\"#dce2e5\"/><stop offset=\"1\" stop-color=\"#6f777b\"/></linearGradient>" +
          "<linearGradient id=\"ptGreen\" x1=\"0\" x2=\"1\"><stop offset=\"0\" stop-color=\"#17d64d\"/><stop offset=\"1\" stop-color=\"#69ff77\"/></linearGradient>" +
        "</defs>" +
        "<g class=\"pt-car-shadow\"><ellipse cx=\"265\" cy=\"198\" rx=\"205\" ry=\"22\"/></g>" +
        "<path class=\"pt-car-body\" d=\"M60 160 C92 104 151 80 246 82 C332 84 411 111 466 148 C489 164 480 184 444 188 L118 189 C73 188 43 179 60 160 Z\"/>" +
        "<path class=\"pt-car-cabin\" d=\"M193 92 C241 76 318 82 370 126 L247 128 C217 126 194 115 193 92 Z\"/>" +
        "<path class=\"pt-car-line\" d=\"M88 160 C168 151 312 151 444 164\"/>" +
        "<circle class=\"pt-wheel\" cx=\"153\" cy=\"184\" r=\"34\"/><circle class=\"pt-wheel\" cx=\"394\" cy=\"184\" r=\"34\"/>" +
        "<circle class=\"pt-rim\" cx=\"153\" cy=\"184\" r=\"20\"/><circle class=\"pt-rim\" cx=\"394\" cy=\"184\" r=\"20\"/>" +
        (battery ? "<path class=\"pt-battery\" d=\"M239 137 h91 l-10 45 h-94 z\"/>" : "") +
        (side ? "<path class=\"pt-suspension\" d=\"M94 177 h340\"/><path class=\"pt-suspension\" d=\"M206 202 h150\"/><path class=\"pt-arrow\" d=\"M260 160 l18 18 h-36 z M260 221 l-18-18 h36 z\"/>" : "") +
        (airflow ? "<path class=\"pt-air\" d=\"M155 96 C211 40 319 45 390 96 M113 139 C193 91 323 93 428 135 M182 165 C238 135 314 136 369 163\"/>" : "") +
      "</svg>" +
    "</div>";
  }

  function porscheStyleChartMarkup(tile, modifier) {
    const latest = tile.render(state.live);
    return "<section class=\"pt-style-chart" + (modifier ? " " + escapeHtml(modifier) : "") + "\" aria-label=\"" + escapeHtml(tile.label) + " live graph\">" +
      "<div class=\"metric-chart-panel\">" +
        "<div class=\"metric-chart-head\">" +
          "<div class=\"metric-chart-label\">" + escapeHtml(tile.label) + "</div>" +
          "<div class=\"metric-chart-latest\">" + escapeHtml(latest) + "</div>" +
          "<button type=\"button\" class=\"pt-chart-close\" data-chart-close=\"1\" aria-label=\"Close graph\">&times;</button>" +
        "</div>" +
        "<canvas class=\"metric-chart-canvas\" id=\"metricChartCanvas\"></canvas>" +
      "</div>" +
    "</section>";
  }

  function porscheChassisPopupMarkup() {
    const options = ["Lift", "Medium", "Lowered", "Low"];
    return "<section class=\"pt-popup-layer\" aria-label=\"Chassis level options\">" +
      "<div class=\"pt-popup-panel\">" +
        "<div class=\"pt-popup-title\">Chassis level</div>" +
        options.map(function (option) {
          const selected = state.styleTestControls.chassisLevel === option;
          return "<button class=\"pt-popup-option\" type=\"button\" data-pt-option-key=\"chassisLevel\" data-pt-option-value=\"" +
            escapeHtml(option) +
            "\" aria-pressed=\"" + (selected ? "true" : "false") + "\">" +
              "<span>" + escapeHtml(option) + "</span>" +
              porscheRadio(selected) +
            "</button>";
        }).join("") +
      "</div>" +
    "</section>";
  }

  function porschePowerSteeringPopupMarkup() {
    const value = Math.round(state.styleTestControls.powerSteeringAssist);
    return "<section class=\"pt-popup-layer\" aria-label=\"Power steering assist\">" +
      "<div class=\"pt-popup-panel pt-popup-panel-slider\">" +
        "<div class=\"pt-popup-title\">Power steering</div>" +
        "<div class=\"pt-slider-content\">" +
          "<div class=\"pt-slider-readout\">" +
            "<span>Steering assist</span>" +
            "<strong id=\"ptPowerSteeringValue\">" + escapeHtml(String(value)) + "</strong>" +
            "<small>%</small>" +
          "</div>" +
          "<input class=\"pt-slider\" type=\"range\" min=\"0\" max=\"100\" step=\"1\" value=\"" +
            escapeHtml(String(value)) +
            "\" style=\"--pt-slider-fill: " + escapeHtml(String(value)) + "%\" data-pt-slider-key=\"powerSteeringAssist\" aria-label=\"Power steering assist\">" +
          "<div class=\"pt-slider-scale\"><span>Light</span><span>Firm</span></div>" +
        "</div>" +
      "</div>" +
    "</section>";
  }

  function porscheVerticalSliderVars(value, min, max) {
    const bounded = clampNumber(value, min, max, min);
    const range = Math.max(1, max - min);
    const y = ((max - bounded) / range) * 100;
    return {
      fill: 100 - y,
      y: y
    };
  }

  function porscheTargetChargePopupMarkup() {
    const min = 25;
    const max = 100;
    const value = Math.round(clampNumber(state.styleTestControls.targetChargePct, min, max, 85));
    const vars = porscheVerticalSliderVars(value, min, max);
    return "<section class=\"pt-popup-layer\" aria-label=\"Target charge setting\">" +
      "<div class=\"pt-popup-panel pt-popup-panel-vertical-slider\">" +
        "<div class=\"pt-popup-title\">General charging profile</div>" +
        "<div class=\"pt-vertical-slider-content\">" +
          "<div class=\"pt-vertical-slider-copy\">" +
            "<strong>Minimum charge</strong>" +
            "<p>Set charging target that the vehicle should reach as quickly as possible while charging.</p>" +
          "</div>" +
          "<div class=\"pt-vertical-slider-wrap\">" +
            "<div class=\"pt-vertical-slider\" role=\"slider\" tabindex=\"0\" aria-label=\"Target charge\" aria-valuemin=\"" +
              String(min) +
              "\" aria-valuemax=\"" +
              String(max) +
              "\" aria-valuenow=\"" +
              escapeHtml(String(value)) +
              "\" data-pt-vertical-slider-key=\"targetChargePct\" data-min=\"" +
              String(min) +
              "\" data-max=\"" +
              String(max) +
              "\" style=\"--pt-vertical-slider-y: " +
              escapeHtml(vars.y.toFixed(2)) +
              "%; --pt-vertical-slider-fill: " +
              escapeHtml(vars.fill.toFixed(2)) +
              "%\">" +
                "<div class=\"pt-vertical-slider-track\"></div>" +
                "<div class=\"pt-vertical-slider-line\"></div>" +
                "<div class=\"pt-vertical-slider-badge\"><strong id=\"ptTargetChargeValue\">" +
                  escapeHtml(String(value)) +
                  "</strong><span>%</span></div>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
    "</section>";
  }

  function porscheDriveMarkup() {
    const batteryTile = porscheBatteryPowerTile();
    const batteryValue = numericChartValue(batteryTile);
    const batteryText = batteryValue === null ? "--" : String(Math.round(batteryValue));
    const isBatteryChartActive = state.chart.tile && state.chart.tile.source === "styleTest" && state.chart.tile.chartKey === batteryTile.chartKey;
    const isChassisPopupActive = state.styleTestPopup === "chassisLevel";
    const isPowerSteeringPopupActive = state.styleTestPopup === "powerSteeringAssist";
    const isTargetChargePopupActive = state.styleTestPopup === "targetChargePct";
    return "<div class=\"pt-layout pt-layout-drive" + (state.styleTestPopup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" +
        porscheRows([
          { active: true, label: "Drive mode", detail: "Driving setup", control: porscheMenuValue("Normal") },
          { active: isBatteryChartActive, label: "Battery power", detail: "Live value", control: porscheValue(batteryText, "kW"), chartKey: batteryTile.chartKey },
          { active: isTargetChargePopupActive, label: "Target charge", detail: "Charge target", control: porscheMenuValue(String(Math.round(state.styleTestControls.targetChargePct)) + "%", true), menuKey: "targetChargePct" },
          { active: isChassisPopupActive, label: "Chassis level", detail: "Ride height", control: porscheMenuValue(state.styleTestControls.chassisLevel, true), menuKey: "chassisLevel" },
          { label: "Recuperation", detail: "Energy recovery", control: porscheMenuValue("On"), engineeringOnly: true },
          { label: "Electric Sport Sound", detail: "Sound profile", control: porscheCheckbox("electricSportSound", state.styleTestControls.electricSportSound) },
          { active: isPowerSteeringPopupActive, label: "Power steering", detail: "Steering assist", control: porscheMenuValue(String(Math.round(state.styleTestControls.powerSteeringAssist)) + "%", true), menuKey: "powerSteeringAssist" },
          { label: "Traction control", detail: "Wheel slip", control: porscheMenuValue("Normal") },
          { label: "Brake comfort", detail: "Pedal response", control: porscheCheckbox("brakeComfort", state.styleTestControls.brakeComfort) },
          { label: "Sport response", control: porscheMenuValue("Off") },
          { label: "Simulate host lost", detail: "Warning test", control: porscheCheckbox("simulateHostLost", state.styleTestControls.simulateHostLost) },
          { label: "Simulate plug connected", detail: "Plug test", control: porscheCheckbox("simulatePlugConnected", state.styleTestControls.simulatePlugConnected) }
        ]) +
      "</section>" +
      "<section class=\"pt-front-stage\" aria-label=\"Front vehicle image\">" +
        "<img src=\"i/front.webp\" alt=\"Front vehicle reference\">" +
      "</section>" +
      (isBatteryChartActive ? porscheStyleChartMarkup(batteryTile, "is-full") : "") +
      (isChassisPopupActive ? porscheChassisPopupMarkup() : "") +
      (isPowerSteeringPopupActive ? porschePowerSteeringPopupMarkup() : "") +
      (isTargetChargePopupActive ? porscheTargetChargePopupMarkup() : "") +
    "</div>";
  }

  function porscheLiveNumber(keys, digits, unit, fallback) {
    const value = firstNumericField(state.live || {}, keys);
    // only trailing zeros after a decimal point (before: 100 km/h became "1")
    const fixed = value === null ? "" : value.toFixed(digits);
    const text = value === null ? (fallback || "--") : (fixed.indexOf(".") === -1 ? fixed : fixed.replace(/0+$/, "").replace(/\.$/, ""));
    return porscheValue(text, unit || "", keys[0]);
  }

  function porscheLiveInteger(keys, unit, fallback) {
    const value = firstNumericField(state.live || {}, keys);
    const text = value === null ? (fallback || "--") : String(Math.round(value));
    return porscheValue(text, unit || "", keys[0]);
  }

  // "35 - 42" from two live fields (min/max), e.g. cell temperatures.
  function porscheLiveRange(minKey, maxKey, digits, unit) {
    const live = state.live || {};
    const low = firstNumericField(live, [minKey]);
    const high = firstNumericField(live, [maxKey]);
    if (low === null || high === null) {
      return porscheValue("--", unit);
    }
    return porscheValue(low.toFixed(digits) + " \u2013 " + high.toFixed(digits), unit);
  }

  // TeensyBMS BMS_ContactorState (ZombieSlave_teensybms_dcdc_mvcu.dbc, VAL_ 1052)
  const CONTACTOR_STATES = {
    0: "Init", 1: "Open", 2: "Precharging", 3: "Closing", 4: "Closed", 5: "Opening", 6: "Opening precharge", 7: "Fault"
  };

  function porscheContactorValue() {
    const value = firstNumericField(state.live || {}, ["battery_contactor_state"]);
    if (value === null) {
      return porscheStatusValue("--");
    }
    return porscheStatusValue(CONTACTOR_STATES[value] || ("State " + value));
  }

  // Yaw rate: magnitude plus sign bit (986 DBC YawRate/YawRateSign; sign 1 shown as negative).
  function porscheYawRateValue() {
    const live = state.live || {};
    const value = firstNumericField(live, ["yaw_rate"]);
    if (value === null) {
      return porscheValue("--", "rad/s");
    }
    return porscheValue((live.yaw_rate_sign ? -value : value).toFixed(3), "rad/s");
  }

  function porscheSduUptimeValue() {
    const live = state.live || {};
    const seconds = firstNumericField(live, ["sdu_uptime_s"]);
    if (seconds !== null) {
      return porscheValue(seconds.toFixed(2).replace(/\.?0+$/, ""), "s");
    }
    const raw10ms = firstNumericField(live, ["sdu_uptime"]);
    if (raw10ms !== null) {
      return porscheValue((raw10ms / 100).toFixed(2).replace(/\.?0+$/, ""), "s");
    }
    return porscheValue("--", "");
  }

  function porscheLiveBool(keys, onLabel, offLabel, fallback) {
    const live = state.live || {};
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      if (Object.prototype.hasOwnProperty.call(live, key)) {
        return porscheStatusValue(isStaleField(live, key) ? "--" : live[key] ? onLabel : offLabel);
      }
    }
    return porscheMenuValue(fallback || "--");
  }

  function porscheTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) {
      return "--";
    }
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  }

  function porscheReferencePhoto(src, alt) {
    return "<section class=\"pt-front-stage pt-reference-stage\" aria-label=\"" + escapeHtml(alt) + "\">" +
      "<img src=\"" + escapeHtml(src) + "\" alt=\"" + escapeHtml(alt) + "\">" +
    "</section>";
  }

  function porscheVehicleEngineMarkup() {
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("engine", [
          { label: "Motor power", detail: "Inverter DC power", control: porscheLiveNumber(["sdu_power_kw"], 1, "kW") },
          { label: "DC voltage", detail: "Bus voltage", control: porscheLiveNumber(["sdu_udc"], 1, "V") },
          { label: "DC current", detail: "Bus current", control: porscheLiveNumber(["sdu_idc"], 1, "A") },
          { label: "Regen preset", detail: "Recovery level", control: porscheLiveNumber(["sdu_regenpreset"], 0, "%") },
          { label: "Pedal nominal", detail: "Pedal demand", control: porscheLiveNumber(["sdu_potnom"], 0, "%") },
          { label: "Selected direction", detail: "Drive direction", control: porscheEnumValue("sdu_seldir", SDU_ENUMS.VEHICLE_DIRS) },
          { label: "Heatsink temp", detail: "Thermal state", control: porscheLiveNumber(["sdu_tmphs"], 0, "\u00B0C") },
          { label: "Motor temp", detail: "Thermal state", control: porscheLiveNumber(["sdu_tmpm"], 0, "\u00B0C") },
          { label: "Operating mode", detail: "Drive state", control: porscheEnumValue("sdu_opmode", SDU_ENUMS.OPMODES) },
          { label: "Last error", detail: "Inverter fault", control: porscheEnumValue("sdu_lasterr", SDU_ENUMS.ERRORS) },
          { label: "Phase current 1", detail: "Phase current", control: porscheLiveNumber(["sdu_il1"], 1, "A"), engineeringOnly: true },
          { label: "Phase current 2", detail: "Phase current", control: porscheLiveNumber(["sdu_il2"], 1, "A"), engineeringOnly: true },
          { label: "Frequency", detail: "Output freq", control: porscheLiveNumber(["sdu_fstat"], 1, "Hz"), engineeringOnly: true },
          { label: "AC voltage", detail: "Motor output", control: porscheLiveNumber(["sdu_uac"], 1, "V"), engineeringOnly: true },
          { label: "Current limit", detail: "Phase limit", control: porscheLiveNumber(["sdu_ilmax"], 1, "A"), engineeringOnly: true },
          { label: "RMS current 1", detail: "RMS current", control: porscheLiveNumber(["sdu_il1rms"], 1, "A"), engineeringOnly: true },
          { label: "RMS current 2", detail: "RMS current", control: porscheLiveNumber(["sdu_il2rms"], 1, "A"), engineeringOnly: true },
          { label: "Boost calc", detail: "Boost value", control: porscheLiveInteger(["sdu_boostcalc"], "dig"), engineeringOnly: true },
          { label: "Field weak calc", detail: "Weakening calc", control: porscheLiveNumber(["sdu_fweakcalc"], 1, "Hz"), engineeringOnly: true },
          { label: "Potentiometer 1", detail: "Pedal raw", control: porscheLiveInteger(["sdu_pot"], "dig"), engineeringOnly: true },
          { label: "Potentiometer 2", detail: "Pedal raw", control: porscheLiveInteger(["sdu_pot2"], "dig"), engineeringOnly: true },
          { label: "Amp request", detail: "Request value", control: porscheLiveInteger(["sdu_amp"], "dig"), engineeringOnly: true },
          { label: "Angle", detail: "Rotor angle", control: porscheLiveNumber(["sdu_angle"], 1, "deg"), engineeringOnly: true },
          { label: "Rotor direction", detail: "Rotor direction", control: porscheEnumValue("sdu_rotordir", SDU_ENUMS.DIRS), engineeringOnly: true },
          { label: "Last error", detail: "Fault memory", control: porscheEnumValue("sdu_lasterr", SDU_ENUMS.ERRORS), engineeringOnly: true },
          { label: "PWM I/O", detail: "PWM state", control: porscheLiveInteger(["sdu_pwmio"], ""), engineeringOnly: true },
          { label: "CAN I/O", detail: "Input flags", control: porscheBitfieldValue("sdu_canio", SDU_BITFIELDS.CANIOS), engineeringOnly: true },
          { label: "Status", detail: "Status flags", control: porscheBitfieldValue("sdu_status", SDU_BITFIELDS.STATUS), engineeringOnly: true },
          { label: "CPU load", detail: "Processor load", control: porscheLiveNumber(["sdu_cpuload"], 0, "%"), engineeringOnly: true },
          { label: "DIN cruise", detail: "Digital input", control: porscheEnumValue("sdu_din_cruise", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN start", detail: "Digital input", control: porscheEnumValue("sdu_din_start", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN brake", detail: "Digital input", control: porscheEnumValue("sdu_din_brake", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN motor protect", detail: "Digital input", control: porscheEnumValue("sdu_din_mprot", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN forward", detail: "Digital input", control: porscheEnumValue("sdu_din_forward", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN reverse", detail: "Digital input", control: porscheEnumValue("sdu_din_reverse", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN emergency stop", detail: "Digital input", control: porscheEnumValue("sdu_din_emcystop", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN overcurrent", detail: "Digital input", control: porscheEnumValue("sdu_din_ocur", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN desat", detail: "Digital input", control: porscheEnumValue("sdu_din_desat", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN BMS", detail: "Digital input", control: porscheEnumValue("sdu_din_bms", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "Cruise speed", detail: "Speed target", control: porscheLiveInteger(["sdu_cruisespeed"], "rpm"), engineeringOnly: true },
          { label: "Turns", detail: "Motor turns", control: porscheLiveInteger(["sdu_turns"], "turns"), engineeringOnly: true },
          { label: "Uptime", detail: "Run time", control: porscheSduUptimeValue(), engineeringOnly: true }
        ])) +
      "</section>" +
      porscheReferencePhoto("i/drive.webp", "Drive unit reference") +
    "</div>";
  }

  function porscheVehicleBatteryMarkup() {
    const level = resolveBatteryLevel(state.live || {});
    const power = resolveBatteryPowerKw(state.live || {}, level);
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("battery", [
          { label: "Battery power", detail: "Pack power", control: porscheValue(power === null ? "--" : power.toFixed(1), "kW") },
          { label: "Pack voltage", detail: "Battery pack", control: porscheLiveNumber(["battery_pack_voltage_v"], 1, "V") },
          { label: "Pack current", detail: "Battery pack", control: porscheLiveNumber(["battery_pack_current_a"], 1, "A") },
          { label: "Cell voltage", detail: "Min \u2013 max", control: porscheLiveRange("battery_cell_v_min", "battery_cell_v_max", 2, "V") },
          { label: "Cell temperature", detail: "Min \u2013 max", control: porscheLiveRange("battery_cell_t_min_c", "battery_cell_t_max_c", 0, "\u00B0C") },
          { label: "Contactors", detail: "Contactor state", control: porscheContactorValue() },
          { label: "Battery charge", detail: "State level", control: porscheValue(level === null ? "--" : String(Math.round(level)), level === null ? "" : "%") },
          { label: "Range", detail: "Estimated range", control: porscheLiveInteger(["battery_range_km"], "km", String(Math.round(resolveBatteryRangeKm(state.live || {}, level) || 0))) }
        ])) +
      "</section>" +
      porscheReferencePhoto("i/battery.webp", "High-voltage battery reference") +
    "</div>";
  }

  // Charger page empty for now: the Zombie slave forwards no charger values (2026-11-16).
  // Charger page: no charger values on the bus (2026-11-16); in engineering mode the VCU's
  // charge settings (popup like Target charge) and the remaining signals.
  function porscheVehicleChargerMarkup() {
    const popup = state.styleTestPopup || "";
    const key = popup.indexOf("val:") === 0 ? popup.slice(4) : "";
    const popupMarkup = CHARGE_SETTING_KEYS.indexOf(key) !== -1 ? ecuValuePopupMarkup(key) : "";
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference" + (popupMarkup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("charger", [
          { label: "No charger data", detail: "Not sent on the bus", control: porscheStatusValue("--") }
        ].concat(CHARGE_SETTING_KEYS.map(ecuValueRow)))) +
      "</section>" +
      porscheReferencePhoto("i/charger.webp", "Charger reference") +
      popupMarkup +
    "</div>";
  }


  function porscheVehicleVehicleMarkup() {
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("vehicle", [
          { label: "Vehicle speed", detail: "Wheel speed", control: porscheLiveNumber(["vehicle_speed_510"], 1, "km/h") },
          { label: "Steering angle", detail: "Wheel angle", control: porscheLiveNumber(["lenkwinkel_rb"], 1, "deg") },
          { label: "Acceleration", detail: "Body sensor", control: porscheLiveNumber(["acceleration"], 3, "g") },
          { label: "Yaw rate", detail: "Body sensor", control: porscheYawRateValue() },
          { label: "Brake light switch", detail: "Brake pedal", control: porscheLiveBool(["brake_sw"], "On", "Off", "--") },
          { label: "Handbrake", detail: "Parking brake", control: porscheLiveBool(["handbrake"], "On", "Off", "--") },
          { label: "PSM lamp", detail: "Stability control", control: porscheLiveBool(["psm_button_lamp"], "On", "Off", "--") },
          { label: "Indicator left", detail: "Lamp state", control: porscheLiveBool(["indicator_left"], "On", "Off", "--") },
          { label: "Indicator right", detail: "Lamp state", control: porscheLiveBool(["indicator_right"], "On", "Off", "--") },
          { label: "Outside temperature", detail: "Ambient air", control: porscheLiveNumber(["ambient_c"], 1, "\u00B0C") },
          { label: "Light dimmer", detail: "Instrument lighting", control: porscheLiveInteger(["light_dimmer"], "") },
          { label: "Gear position", detail: "Drive state", control: porscheStatusValue(formatPrndValue((state.live || {}).prnd_pos)) }
        ])) +
      "</section>" +
      // Rear half with tail lights on (user 2026-12-16), framed like the home front view.
      "<section class=\"pt-front-stage\" aria-label=\"Vehicle rear view\"><img src=\"i/rear.webp\" alt=\"Vehicle rear view\"></section>" +
    "</div>";
  }

  // ---------------------------------------------------------------- engineering pages
  // ECU (Wi-Fi, Emulation, Needle, CAN bus) and Devices (Zombie VCU, DC-DC), 2026-11-16.
  // Settable values use the Porsche menu style: row -> popup with the vertical slider of
  // "Target charge", radio options like "Chassis level", checkboxes for on/off.
  const ECU_VALUES = {
    cluster_needle_reverse: { label: "Reverse", detail: "Needle in R", min: 0, max: 9000, step: 10, unit: "", text: "Needle position while reverse is selected." },
    cluster_needle_neutral: { label: "Neutral", detail: "Needle in N, no data", min: 0, max: 9000, step: 10, unit: "", text: "Needle position in neutral and when inverter data is missing." },
    cluster_needle_offset: { label: "Zero power", detail: "Drive, 0 %", min: 0, max: 9000, step: 10, unit: "", text: "Needle position in drive without power." },
    cluster_needle_drive_max: { label: "Full power", detail: "Drive, 100 %", min: 0, max: 9000, step: 10, unit: "", text: "Needle position at full drive power." },
    cluster_needle_regen_min: { label: "Full regen", detail: "Drive, -100 %", min: 0, max: 9000, step: 10, unit: "", text: "Needle position at full regeneration." },
    cluster_needle_drive_offset: { label: "Drive offset", detail: "Added in drive with power", min: -500, max: 500, step: 5, unit: "", text: "Added to the needle in drive with power (limited to full power). Firmware value before: 30." },
    cluster_heatsink_critical_c: { label: "Heatsink critical", detail: "Coolant warning from", min: 40, max: 120, step: 1, unit: "°C", text: "Inverter heatsink temperature that switches the coolant warning on." },
    cluster_motor_critical_c: { label: "Motor critical", detail: "Coolant warning from", min: 60, max: 200, step: 1, unit: "°C", text: "Motor temperature that switches the coolant warning on." },
    engine_speed_rpm: { label: "Engine speed", detail: "Needle value", min: 0, max: 9000, step: 10, unit: "rpm", override: "rpm_override", text: "Fixed needle value. Auto: calculated from the power." },
    motor2_coolant_temperature: { label: "Coolant temperature", detail: "Gauge", min: -48, max: 142, step: 1, unit: "°C", override: "coolant_override", text: "Fixed coolant gauge value. Auto: motor temperature." },
    mo5_verbrauch_ul: { label: "Fuel consumption", detail: "Fuel gauge counter", min: 0, max: 32000, step: 100, unit: "µl", override: "fuel_override", text: "Fixed consumption counter. Auto: simulated consumption." },
    inlet_air_temperature: { label: "Inlet air temperature", detail: "Intake air", min: -48, max: 142, step: 1, unit: "°C", text: "Inlet air temperature sent by the engine emulation." },
    throttle_position_280: { label: "Throttle position", detail: "Throttle", min: 0, max: 100, step: 1, unit: "%", text: "Throttle position sent by the engine emulation." },
    pedal_position_1: { label: "Pedal position 1", detail: "Pedal sensor", min: 0, max: 100, step: 1, unit: "%", text: "Pedal position 1 sent by the engine emulation." },
    pedal_position_2: { label: "Pedal position 2", detail: "Pedal sensor", min: 0, max: 100, step: 1, unit: "%", text: "Pedal position 2 sent by the engine emulation." },
    barometric_pressure_mbar: { label: "Barometric pressure", detail: "Ambient pressure", min: 500, max: 1275, step: 5, unit: "mbar", text: "Barometric pressure sent by the engine emulation." },
    motor2_cruise_target_speed_kmh: { label: "Cruise target speed", detail: "Cruise control", min: 0, max: 250, step: 1, unit: "km/h", text: "Cruise control target speed." },
    motor2_idle_target_speed_rpm: { label: "Idle target speed", detail: "Idle", min: 0, max: 2000, step: 10, unit: "rpm", text: "Idle target speed." },
    motor2_limited_torque_percent: { label: "Limited torque", detail: "Torque limit", min: 0, max: 100, step: 1, unit: "%", text: "Limited torque." },
    motor2_min_torque_ignition_retard_percent: { label: "Min. torque ignition retard", detail: "Torque", min: 0, max: 100, step: 1, unit: "%", text: "Minimum torque with ignition retard." }
  };
  // VCU charge settings (charger page, engineering mode); /api/set, stored in the EEPROM.
  ECU_VALUES.target_charge_pct = { label: "Target charge", detail: "Charge target", min: 50, max: 100, step: 1, unit: "%", endpoint: "/api/set", text: "Charge level at which charging stops." };
  ECU_VALUES.ac_current_limit_a = { label: "AC current limit", detail: "Charge current", min: 6, max: 32, step: 1, unit: "A", endpoint: "/api/set", text: "Maximum AC charging current." };
  ECU_VALUES.digital_pot_pct = { label: "Fuel gauge", detail: "Digital potentiometer", min: 0, max: 100, step: 1, unit: "%", endpoint: "/api/set", text: "Fuel gauge output (X9C103S)." };
  const CHARGE_SETTING_KEYS = ["target_charge_pct", "ac_current_limit_a", "digital_pot_pct"];
  const ECU_OPTIONS = {
    motor2_coolant_temp_not_ok: { label: "Coolant warning", detail: "Warning lamp", override: "coolant_warning_override", options: [["auto", "Auto"], ["1", "On"], ["0", "Off"]] },
    motor2_cruise_control_status: { label: "Cruise control status", detail: "Status value", options: [["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"]] },
    reset_calibration: { label: "Reset to defaults", detail: "Needle and temperatures", endpoint: "/api/set", options: [["1", "Reset"], ["0", "Cancel"]] }
  };
  const ECU_BOOLS = [
    ["check_engine_light", "Check engine light"], ["check_engine_light_bit1", "Check engine light bit 1"],
    ["reduced_power", "Reduced power"], ["fan_error", "Fan error"], ["mo5_heissl", "Hot light"],
    ["mo5_obd_2", "OBD lamp"], ["mo5_vorgluehen", "Glow plug lamp"], ["mo5_e_gas", "E-gas lamp"],
    ["mo5_klimakompr", "A/C compressor"], ["mo5_feld_kuehl", "Cooling field"], ["mo5_kliko_red", "A/C reduction"],
    ["mo5_ueberlverb", "Consumption overflow"], ["engine_stat_bool2", "Engine status bit 2"],
    ["engine_stat_bool5", "Engine status bit 5"], ["engine_stat_bool6", "Engine status bit 6"],
    ["engine_stat_bool7", "Engine status bit 7"], ["motor2_brake_light_switch", "Brake light switch"],
    ["motor2_brake_test_switch", "Brake test switch"], ["motor2_ac_compressor_active", "A/C compressor active"],
    ["motor2_normal_operation_active", "Normal operation"], ["motor2_drivetrain_coordinator_active", "Drivetrain coordinator"],
    ["motor2_speed_limiter_selected", "Speed limiter selected"], ["motor2_cruise_control_regulating", "Cruise control regulating"],
    ["motor2_sport_error", "Sport error"], ["motor2_offroad_mode_active", "Offroad mode"]
  ];
  const NEEDLE_KEYS = ["cluster_needle_reverse", "cluster_needle_neutral", "cluster_needle_offset",
    "cluster_needle_drive_max", "cluster_needle_regen_min", "cluster_needle_drive_offset"];
  const CRITICAL_KEYS = ["cluster_heatsink_critical_c", "cluster_motor_critical_c"];
  const OVERRIDE_FLAGS = { engine_speed_rpm: "rpm_override", motor2_coolant_temperature: "coolant_override",
    motor2_coolant_temp_not_ok: "coolant_warning_override", mo5_verbrauch_ul: "fuel_override" };
  const EMULATION_VALUE_KEYS = ["engine_speed_rpm", "motor2_coolant_temperature", "mo5_verbrauch_ul", "inlet_air_temperature",
    "throttle_position_280", "pedal_position_1", "pedal_position_2", "barometric_pressure_mbar",
    "motor2_cruise_target_speed_kmh", "motor2_idle_target_speed_rpm", "motor2_limited_torque_percent",
    "motor2_min_torque_ignition_retard_percent"];
  const WIFI_ROWS = [
    ["ap_ssid", "Access point", "SSID"], ["ap_ip", "Access point", "IP address"], ["ap_clients", "Access point", "Connected devices"],
    ["sta_ssid", "Home network", "SSID"], ["sta_connected", "Home network", "Connected"], ["sta_ip", "Home network", "IP address"],
    ["uptime_ms", "Uptime", "Since restart"], ["reset_reason", "Reset reason", "Last restart"], ["free_heap", "Free memory", "Heap"]
  ];
  const VEHICLE_TAB_PAGES = { Engine: "engine", Battery: "battery", Charger: "charger", Vehicle: "vehicle" };

  function loadSignalsCatalog() {
    if (window.VcuSignals.loaded()) {
      return;
    }
    window.VcuSignals.load(function (path) {
      return net.getJson(path, { timeoutMs: 6000 });
    }).then(function () {
      renderView();
    }).catch(function () {
      // retried on the next render
    });
  }

  function valueDragging() {
    return state.valueDragUntil > Date.now();
  }

  function ecuNumber(key) {
    if ((valueDragging() || isGuarded(key)) && Object.prototype.hasOwnProperty.call(state.valueDraft, key)) {
      return state.valueDraft[key];
    }
    const value = Number((state.live || {})[key]);
    return Number.isFinite(value) ? value : null;
  }

  function ecuText(key, def) {
    const value = ecuNumber(key);
    const text = value === null ? "--" : String(Math.round(value)) + (def.unit ? " " + def.unit : "");
    if (def.override && (state.live || {})[def.override] !== true) {
      return "Auto" + (value === null ? "" : " (" + text + ")");
    }
    return text;
  }

  function sendEcu(key, value, endpoint) {
    const def = ECU_VALUES[key] || ECU_OPTIONS[key] || {};
    state.live = Object.assign({}, state.live || {});
    if (value === "auto") {
      delete state.valueDraft[key];
      delete state.setGuard[key];
      if (def.override) {
        state.live[def.override] = false;
      }
    } else {
      state.valueDraft[key] = value;
      state.live[key] = value;
      if (def.override) {
        state.live[def.override] = true;
      }
      guardSetKey(key);
    }
    net.set(key, value, endpoint || def.endpoint || "/api/set-ecu");
  }

  function ecuValueRow(key) {
    const def = ECU_VALUES[key];
    const menuKey = "val:" + key;
    return { label: def.label, detail: def.detail, control: porscheMenuValue(ecuText(key, def), true), menuKey: menuKey,
      active: state.styleTestPopup === menuKey, engineeringOnly: true };
  }

  function ecuOptionRow(key) {
    const def = ECU_OPTIONS[key];
    const menuKey = "opt:" + key;
    const live = state.live || {};
    let text = "";
    if (key === "reset_calibration") {
      text = "";
    } else if (def.override && live[def.override] !== true) {
      const now = live[key];
      text = "Auto" + (typeof now === "boolean" ? (now ? " (On)" : " (Off)") : "");
    } else {
      const value = live[key];
      const code = value === true ? "1" : value === false ? "0" : String(value);
      const match = def.options.filter(function (o) { return o[0] === code; })[0];
      text = match ? match[1] : (value === undefined ? "--" : String(value));
    }
    return { label: def.label, detail: def.detail, control: porscheMenuValue(text, true), menuKey: menuKey,
      active: state.styleTestPopup === menuKey, engineeringOnly: true };
  }

  function emulationManual() {
    if (state.emulationManual === null) {
      const live = state.live || {};
      state.emulationManual = ["rpm_override", "coolant_override", "coolant_warning_override", "fuel_override"]
        .some(function (key) { return live[key] === true; });
    }
    return state.emulationManual;
  }

  // Read-only row (Override off): the calculated / current value.
  function ecuReadRow(key, boolLabel) {
    const live = state.live || {};
    const def = ECU_VALUES[key] || ECU_OPTIONS[key] || { label: boolLabel || key, detail: key };
    let text = "--";
    const value = live[key];
    if (typeof value === "boolean") {
      text = value ? "On" : "Off";
    } else if (Number.isFinite(Number(value)) && value !== null && value !== "") {
      text = String(Math.round(Number(value))) + (def.unit ? " " + def.unit : "");
    }
    return { label: def.label, detail: OVERRIDE_FLAGS[key] ? "Auto" : def.detail, control: porscheStatusValue(text), engineeringOnly: true };
  }

  function ecuBoolRow(item) {
    const value = (state.live || {})[item[0]];
    const on = value === true || value === 1;
    return { label: item[1], detail: item[0], control: porscheCheckbox("ecu:" + item[0], on), engineeringOnly: true };
  }

  function readoutRow(label, detail, text, unit) {
    return { label: label, detail: detail, control: porscheValue(text, unit || ""), engineeringOnly: true };
  }

  // Remaining signals of a page (engineering mode), below the normal rows.
  function engineeringSignalRows(page, shownKeys) {
    if (!state.engineeringMode || !page) {
      return [];
    }
    if (!window.VcuSignals.loaded()) {
      loadSignalsCatalog();
      return [readoutRow("Loading signal list", "From the VCU", "--")];
    }
    const live = state.live || {};
    return window.VcuSignals.entriesFor(page, shownKeys).map(function (entry) {
      const stale = window.VcuSignals.isStale(entry, live);
      const formatted = stale ? { text: "--", unit: entry.unit } : window.VcuSignals.formatValue(entry, live);
      return {
        label: entry.label,
        detail: entry.label === entry.name ? "" : entry.name,
        control: porscheValue(formatted.text, formatted.unit,
          entry.type === "bool" || entry.type === "text" ? "" : entry.name),
        engineeringOnly: true
      };
    });
  }

  function engineeringSignalKeys(page, shownKeys) {
    if (!state.engineeringMode || !page || !window.VcuSignals.loaded()) {
      return [];
    }
    return window.VcuSignals.entriesFor(page, shownKeys).map(function (entry) { return entry.name; }).concat(["stale"]);
  }

  function withEngineeringSignals(page, rows) {
    return rows.concat(engineeringSignalRows(page, porscheStagePollKeys()));
  }

  // Keys shown by the hand-made rows of an ECU/Devices tab (not repeated below).
  function ecuShownKeys(tab) {
    if (tab === "Wi-Fi") {
      return WIFI_ROWS.map(function (r) { return r[0]; });
    }
    if (tab === "Emulation") {
      return EMULATION_VALUE_KEYS.concat(["motor2_coolant_temp_not_ok", "motor2_cruise_control_status"], CRITICAL_KEYS,
        ECU_BOOLS.map(function (b) { return b[0]; }), ["rpm_override", "coolant_override", "coolant_warning_override", "fuel_override"]);
    }
    if (tab === "Needle") {
      return NEEDLE_KEYS.concat(["cluster_needle_position", "cluster_power_percent_max", "cluster_sdu_data_ok", "sdu_seldir"]);
    }
    return [];
  }

  function ecuPage(tab) {
    return { "Wi-Fi": "wifi", Emulation: "emulation", Needle: "needle", "CAN bus": "can", "Zombie VCU": "zombie", "DC-DC": "dcdc" }[tab];
  }

  function ecuPollKeys() {
    const tab = currentTab().label;
    return ecuShownKeys(tab).concat(engineeringSignalKeys(ecuPage(tab), ecuShownKeys(tab)));
  }

  function ecuRows(tab) {
    const live = state.live || {};
    let rows = [];
    if (tab === "Wi-Fi") {
      rows = WIFI_ROWS.map(function (r) {
        const value = live[r[0]];
        let text = value === undefined || value === null || value === "" ? "--" : String(value);
        if (typeof value === "boolean") {
          text = value ? "Yes" : "No";
        } else if (r[0] === "uptime_ms" && Number.isFinite(Number(value))) {
          const minutes = Math.floor(Number(value) / 60000);
          text = Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
        }
        return readoutRow(r[1], r[2], text);
      });
    } else if (tab === "Emulation") {
      // "Override" off: every value is calculated (or the firmware default) and only shown;
      // on: each value opens its menu and is fixed until "Override" is switched off again.
      const manual = emulationManual();
      rows = [{ label: "Override", detail: manual ? "Values set by hand" : "Values calculated (auto)",
        control: porscheCheckbox("emu:override", manual), engineeringOnly: true }];
      if (manual) {
        rows = rows.concat(["engine_speed_rpm", "motor2_coolant_temperature"].map(ecuValueRow))
          .concat([ecuOptionRow("motor2_coolant_temp_not_ok")])
          .concat(EMULATION_VALUE_KEYS.slice(2).map(ecuValueRow))
          .concat([ecuOptionRow("motor2_cruise_control_status")])
          .concat(ECU_BOOLS.map(ecuBoolRow));
      } else {
        rows = rows.concat(["engine_speed_rpm", "motor2_coolant_temperature"].map(ecuReadRow))
          .concat([ecuReadRow("motor2_coolant_temp_not_ok")])
          .concat(EMULATION_VALUE_KEYS.slice(2).map(ecuReadRow))
          .concat([ecuReadRow("motor2_cruise_control_status")])
          .concat(ECU_BOOLS.map(function (b) { return ecuReadRow(b[0], b[1]); }));
      }
      rows = rows.concat(CRITICAL_KEYS.map(ecuValueRow), [ecuOptionRow("reset_calibration")]);
    } else if (tab === "Needle") {
      const dir = Number(live.sdu_seldir);
      const mode = live.cluster_sdu_data_ok !== true ? "No inverter data"
        : dir > 0 ? "Reverse" : dir === 0 ? "Neutral" : dir < 0 ? "Drive" : "--";
      const needle = ecuNumber("cluster_needle_position");
      const percent = function (key) {
        const value = Number(live[key]);
        return Number.isFinite(value) ? String(Math.round(value * 100)) : "--";
      };
      rows = [
        readoutRow("Needle now", mode, needle === null ? "--" : String(Math.round(needle))),
        readoutRow("Power share", "Of " + (348 * 300 / 1000).toFixed(1) + " kW drive / " + (348 * 100 / 1000).toFixed(1) + " kW regen", percent("cluster_power_percent_max"), "%")
      ].concat(NEEDLE_KEYS.map(ecuValueRow), [ecuOptionRow("reset_calibration")]);
    }
    return rows.concat(engineeringSignalRows(ecuPage(tab), ecuShownKeys(tab)));
  }

  function ecuValuePopupMarkup(key) {
    const def = ECU_VALUES[key];
    const current = ecuNumber(key);
    const value = clampNumber(current === null ? def.min : current, def.min, def.max, def.min);
    const vars = porscheVerticalSliderVars(value, def.min, def.max);
    return "<section class=\"pt-popup-layer\" aria-label=\"" + escapeHtml(def.label) + "\">" +
      "<div class=\"pt-popup-panel pt-popup-panel-vertical-slider\">" +
        "<div class=\"pt-popup-title\">" + escapeHtml(def.label) + "</div>" +
        "<div class=\"pt-vertical-slider-content\">" +
          "<div class=\"pt-vertical-slider-copy\">" +
            "<strong>" + escapeHtml(def.detail) + "</strong>" +
            "<p>" + escapeHtml(def.text) + "</p>" +
            "<p class=\"pt-vertical-slider-range\">" + def.min + " \u2013 " + def.max + (def.unit ? " " + escapeHtml(def.unit) : "") + "</p>" +
          "</div>" +
          "<div class=\"pt-vertical-slider-wrap\">" +
            "<div class=\"pt-vertical-slider\" role=\"slider\" tabindex=\"0\" aria-label=\"" + escapeHtml(def.label) +
              "\" aria-valuemin=\"" + def.min + "\" aria-valuemax=\"" + def.max + "\" aria-valuenow=\"" + escapeHtml(String(value)) +
              "\" data-pt-vertical-slider-key=\"val:" + key + "\" data-min=\"" + def.min + "\" data-max=\"" + def.max +
              "\" data-step=\"" + def.step + "\" style=\"--pt-vertical-slider-y: " + vars.y.toFixed(2) +
              "%; --pt-vertical-slider-fill: " + vars.fill.toFixed(2) + "%\">" +
                "<div class=\"pt-vertical-slider-track\"></div>" +
                "<div class=\"pt-vertical-slider-line\"></div>" +
                "<div class=\"pt-vertical-slider-badge\"><strong id=\"ptValueReadout\">" + escapeHtml(String(Math.round(value))) +
                  "</strong><span>" + escapeHtml(def.unit) + "</span></div>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
    "</section>";
  }

  function ecuOptionPopupMarkup(key) {
    const def = ECU_OPTIONS[key];
    const live = state.live || {};
    const current = def.override && live[def.override] !== true ? "auto"
      : live[key] === true ? "1" : live[key] === false ? "0" : String(live[key]);
    return "<section class=\"pt-popup-layer\" aria-label=\"" + escapeHtml(def.label) + "\">" +
      "<div class=\"pt-popup-panel\">" +
        "<div class=\"pt-popup-title\">" + escapeHtml(def.label) + "</div>" +
        def.options.map(function (option) {
          const selected = key !== "reset_calibration" && option[0] === current;
          return "<button class=\"pt-popup-option\" type=\"button\" data-pt-option-key=\"opt:" + key +
            "\" data-pt-option-value=\"" + escapeHtml(option[0]) + "\" aria-pressed=\"" + (selected ? "true" : "false") + "\">" +
              "<span>" + escapeHtml(option[1]) + "</span>" +
              porscheRadio(selected) +
            "</button>";
        }).join("") +
      "</div>" +
    "</section>";
  }

  function ecuSectionMarkup() {
    const tab = currentTab().label;
    const popup = state.styleTestPopup || "";
    const popupMarkup = popup.indexOf("val:") === 0 && ECU_VALUES[popup.slice(4)] ? ecuValuePopupMarkup(popup.slice(4))
      : popup.indexOf("opt:") === 0 && ECU_OPTIONS[popup.slice(4)] ? ecuOptionPopupMarkup(popup.slice(4)) : "";
    // same split as the vehicle pages: list left, black picture area right (picture to come)
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference pt-layout-engineering" + (popupMarkup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" + porscheRows(ecuRows(tab)) + "</section>" +
      "<section class=\"pt-front-stage pt-reference-stage\" aria-hidden=\"true\"></section>" +
      popupMarkup +
    "</div>";
  }

  function porscheVehicleSectionMarkup() {
    const tab = currentTab().label;
    if (tab === "Battery") {
      return porscheVehicleBatteryMarkup();
    }
    if (tab === "Charger") {
      return porscheVehicleChargerMarkup();
    }
    if (tab === "Vehicle") {
      return porscheVehicleVehicleMarkup();
    }
    return porscheVehicleEngineMarkup();
  }

  function porscheAssistanceMarkup() {
    return "<div class=\"pt-layout pt-layout-assistance\">" +
      "<section class=\"pt-cardless-panel\">" +
        "<div class=\"pt-back-title\"><span>&lt;</span><strong>Porsche Active Ride</strong></div>" +
        porscheRows([
          { label: "Entry height", control: porscheSwitch(true) },
          { label: "Cornering comfort", detail: "Only available in chassis Normal", control: porscheSwitch(true) },
          { label: "Pitch comfort", detail: "Only available in chassis Normal", control: porscheSwitch(true) }
        ]) +
      "</section>" +
      porscheVehicleGraphic("comfort") +
    "</div>";
  }

  function porscheTripMarkup() {
    return "<div class=\"pt-layout pt-layout-trip\">" +
      "<section class=\"pt-trip-list\">" +
        "<div class=\"pt-trip-head\">Trip since 13:20</div>" +
        porscheRows([
          { label: "5:03 h", detail: "Driving time", value: "" },
          { label: "459.9 km", detail: "Distance", value: "" },
          { label: "24.2 kWh/100 km", detail: "Average consumption", value: "" },
          { label: "92 km/h", detail: "Average speed", value: "" }
        ]) +
        "<div class=\"pt-trip-foot\">Trip since charging</div>" +
      "</section>" +
      porscheVehicleGraphic("trip") +
    "</div>";
  }

  function porscheComfortMarkup() {
    return "<div class=\"pt-layout pt-layout-comfort\">" +
      "<section class=\"pt-climate-menu\"><strong>Diffus</strong><strong>Fokuseret</strong><strong class=\"active\">Individual</strong></section>" +
      porscheVehicleGraphic("climate") +
      "<section class=\"pt-climate-controls\">" +
        "<div class=\"pt-temp\"><button>^</button><strong>16.5</strong><button>v</button></div>" +
        "<div class=\"pt-auto\"><button>^</button><strong>AUTO</strong><span>*</span><button>v</button></div>" +
        "<div class=\"pt-auto\"><button>^</button><strong>AUTO</strong><span>*</span><button>v</button></div>" +
        "<div class=\"pt-temp\"><button>^</button><strong>24.0</strong><button>v</button></div>" +
      "</section>" +
      "<div class=\"pt-seat-left\">" + porscheSeatIcon() + porscheSeatIcon() + "</div>" +
      "<div class=\"pt-seat-right\">" + porscheSeatIcon() + porscheSeatIcon() + "</div>" +
    "</div>";
  }

  function porscheStopwatchValue(value, unit) {
    if (value === null || value === undefined || value === "--") {
      return porscheValue("--", unit || "");
    }
    return porscheValue(String(value), unit || "");
  }

  function porscheSeconds(value, digits) {
    const numeric = toNumber(value);
    if (numeric === null) {
      return "--";
    }
    return numeric.toFixed(digits);
  }

  function stopwatchUptimeSeconds() {
    const uptime = firstNumericField(state.live || {}, ["sdu_uptime"]);
    if (uptime === null) {
      return 303.2;
    }
    return uptime / 100;
  }

  function stopwatchTripDistanceKm() {
    const distance = firstNumericField(state.live || {}, ["trip_distance_km", "distance_km", "cluster_trip_distance_km"]);
    if (distance !== null) {
      return distance;
    }
    const speed = firstNumericField(state.live || {}, ["vehicle_speed_510", "vref_kmh"]);
    return ((speed === null ? 92 : speed) * stopwatchUptimeSeconds()) / 3600;
  }

  function stopwatchFormattedAccelerationTime(key, validKey, fallback) {
    const live = state.live || {};
    if (validKey && Object.prototype.hasOwnProperty.call(live, validKey) && !live[validKey]) {
      return "--";
    }
    const value = firstNumericField(live, [key]);
    return value === null ? fallback : value.toFixed(2);
  }

  function porscheStopwatchGraphic(mode) {
    const acceleration = mode === "acceleration";
    const lap = mode === "lap";
    const trip = mode === "trip";
    return "<section class=\"pt-stopwatch-visual\" aria-label=\"Stopwatch " + escapeHtml(mode) + " visual\">" +
      "<div class=\"pt-dot-grid\"></div>" +
      "<svg class=\"pt-stopwatch-svg\" viewBox=\"0 0 420 360\" role=\"img\" aria-label=\"Stopwatch illustration\">" +
        "<defs>" +
          "<linearGradient id=\"ptStopBlue\" x1=\"0\" x2=\"1\"><stop offset=\"0\" stop-color=\"#0b95c9\"/><stop offset=\"1\" stop-color=\"#21d3ff\"/></linearGradient>" +
          "<linearGradient id=\"ptStopWhite\" x1=\"0\" x2=\"1\"><stop offset=\"0\" stop-color=\"#22282d\"/><stop offset=\"0.55\" stop-color=\"#f1f4f4\"/><stop offset=\"1\" stop-color=\"#798086\"/></linearGradient>" +
        "</defs>" +
        "<ellipse class=\"pt-stopwatch-shadow\" cx=\"210\" cy=\"303\" rx=\"154\" ry=\"18\"/>" +
        (lap
          ? "<path class=\"pt-stopwatch-track\" d=\"M88 267 C28 218 34 119 113 83 C186 50 318 55 361 129 C401 198 333 279 217 286 C166 289 122 282 88 267 Z\"/>" +
            "<path class=\"pt-stopwatch-track is-inner\" d=\"M129 237 C89 205 93 143 141 119 C195 91 289 95 319 139 C349 183 304 239 220 246 C181 249 151 244 129 237 Z\"/>" +
            "<circle class=\"pt-stopwatch-marker\" cx=\"301\" cy=\"122\" r=\"11\"/>"
          : "<path class=\"pt-stopwatch-car\" d=\"M70 226 C92 174 145 151 221 153 C295 154 348 179 376 212 C387 225 377 240 350 242 L105 242 C76 242 61 237 70 226 Z\"/>" +
            "<path class=\"pt-stopwatch-cabin\" d=\"M180 160 C216 144 273 151 308 189 L214 190 C193 189 178 178 180 160 Z\"/>" +
            "<circle class=\"pt-stopwatch-wheel\" cx=\"137\" cy=\"242\" r=\"28\"/><circle class=\"pt-stopwatch-wheel\" cx=\"323\" cy=\"242\" r=\"28\"/>") +
        "<circle class=\"pt-stopwatch-dial\" cx=\"210\" cy=\"126\" r=\"69\"/>" +
        "<path class=\"pt-stopwatch-ticks\" d=\"M210 68 V86 M210 166 V184 M152 126 H170 M250 126 H268 M169 85 L181 97 M239 155 L251 167 M169 167 L181 155 M239 97 L251 85\"/>" +
        "<path class=\"pt-stopwatch-hand\" d=\"" + (acceleration ? "M210 126 L254 88" : trip ? "M210 126 L210 78" : "M210 126 L174 96") + "\"/>" +
        "<circle class=\"pt-stopwatch-center\" cx=\"210\" cy=\"126\" r=\"7\"/>" +
        (acceleration ? "<path class=\"pt-stopwatch-pulse\" d=\"M70 292 H127 L143 262 L164 318 L184 278 L200 292 H351\"/>" : "") +
        (trip ? "<path class=\"pt-stopwatch-route\" d=\"M70 292 C139 264 202 330 269 294 C302 276 330 275 361 286\"/>" : "") +
      "</svg>" +
    "</section>";
  }

  // Trip computer rows (user 2026-12-12). The fields do not exist yet (backlog: distance and
  // energy since ignition in the VCU, discharged/recuperated energy from the BMS shunt), so the
  // rows show "--" until the firmware sends them under these names.
  const TRIP_FIELDS = ["trip_distance_km", "trip_duration_s", "trip_energy_net_kwh", "trip_energy_out_kwh",
    "trip_energy_regen_kwh", "trip_consumption_kwh_100km"];

  function porscheStopwatchTripMarkup() {
    const live = state.live || {};
    const seconds = firstNumericField(live, ["trip_duration_s"]);
    const duration = seconds === null ? "--" :
      Math.floor(seconds / 3600) + ":" + String(Math.floor(seconds / 60) % 60).padStart(2, "0");
    return "<div class=\"pt-layout pt-layout-drive pt-layout-stopwatch\">" +
      "<section class=\"pt-list\">" +
        porscheRows([
          { label: "Distance", detail: "Since ignition on", control: porscheLiveNumber(["trip_distance_km"], 1, "km") },
          { label: "Driving time", detail: "Since ignition on", control: porscheValue(duration, "h", "trip_duration_s") },
          { label: "Average consumption", detail: "Net energy per distance", control: porscheLiveNumber(["trip_consumption_kwh_100km"], 1, "kWh/100km") },
          { label: "Net energy", detail: "Out minus recuperated", control: porscheLiveNumber(["trip_energy_net_kwh"], 2, "kWh") },
          { label: "Energy out", detail: "Left the battery", control: porscheLiveNumber(["trip_energy_out_kwh"], 2, "kWh") },
          { label: "Energy recuperated", detail: "Back into the battery", control: porscheLiveNumber(["trip_energy_regen_kwh"], 2, "kWh") }
        ]) +
      "</section>" +
      porscheTrackPhoto("trip") +
    "</div>";
  }

  function porscheStopwatchAccelerationMarkup() {
    const live = state.live || {};
    const currentRun = firstNumericField(live, ["cluster_acceleration_run_time_s"]);
    return "<div class=\"pt-layout pt-layout-drive pt-layout-stopwatch\">" +
      "<section class=\"pt-list\">" +
        porscheRows([
          { label: "Current run", detail: "Live timer", control: porscheStopwatchValue(currentRun === null ? "--" : currentRun.toFixed(2), "s") },
          { label: "Last 0-50", detail: "Previous run", control: porscheStopwatchValue(stopwatchFormattedAccelerationTime("cluster_acceleration_0_50_last_s", "cluster_acceleration_0_50_valid", "--"), "s") },
          { label: "Best 0-50", detail: "Fastest run", control: porscheStopwatchValue(stopwatchFormattedAccelerationTime("cluster_acceleration_0_50_best_s", "cluster_acceleration_0_50_valid", "--"), "s") },
          { label: "Last 0-100", detail: "Previous run", control: porscheStopwatchValue(stopwatchFormattedAccelerationTime("cluster_acceleration_0_100_last_s", "cluster_acceleration_0_100_valid", "--"), "s") },
          { label: "Best 0-100", detail: "Fastest run", control: porscheStopwatchValue(stopwatchFormattedAccelerationTime("cluster_acceleration_0_100_best_s", "cluster_acceleration_0_100_valid", "--"), "s") }
        ]) +
      "</section>" +
      porscheTrackPhoto() +
    "</div>";
  }

  function porscheStopwatchLapMarkup() {
    // No lap detection yet: rows without values (2026-11-16).
    return "<div class=\"pt-layout pt-layout-drive pt-layout-stopwatch\">" +
      "<section class=\"pt-list\">" +
        porscheRows([
          { label: "Current lap", detail: "Live timer", control: porscheStopwatchValue("--", "s") },
          { label: "Last lap", detail: "Previous lap", control: porscheStopwatchValue("--", "s") },
          { label: "Best lap", detail: "Fastest lap", control: porscheStopwatchValue("--", "s") },
          { label: "Lap count", detail: "Session laps", control: porscheStopwatchValue("--", "") },
          { label: "Delta", detail: "Lap delta", control: porscheStopwatchValue("--", "s") }
        ]) +
      "</section>" +
      porscheTrackPhoto("lap") +
    "</div>";
  }

  // Photo beside the stopwatch lists, zoomed on the car (focus = car centre in the image, %).
  const STOPWATCH_PHOTOS = {
    track: { src: "i/track.webp", alt: "Boxster on the race track", focus: "59% 66%", zoom: 1.5 },
    trip: { src: "i/mountain_front.webp", alt: "Boxster on a mountain pass", focus: "53% 68%", zoom: 1 },
    lap: { src: "i/city_night.webp", alt: "Boxster in the city at night", focus: "64% 56%", zoom: 1 }
  };

  function porscheTrackPhoto(which) {
    const photo = STOPWATCH_PHOTOS[which] || STOPWATCH_PHOTOS.track;
    return "<section class=\"pt-stopwatch-visual pt-stopwatch-photo\" aria-label=\"" + escapeHtml(photo.alt) + "\">" +
      "<img src=\"" + photo.src + "\" alt=\"" + escapeHtml(photo.alt) + "\" style=\"object-position: " + photo.focus +
        "; transform-origin: " + photo.focus + "; transform: scale(" + photo.zoom + ")\">" +
    "</section>";
  }

  function porscheStopwatchMarkup() {
    const tab = currentTab().label;
    if (tab === "Acceleration") {
      return porscheStopwatchAccelerationMarkup();
    }
    if (tab === "Lap") {
      return porscheStopwatchLapMarkup();
    }
    return porscheStopwatchTripMarkup();
  }

  function energyFlowState() {
    const live = state.live || {};
    const charging = resolveChargeActive(live) || resolveChargeCableConnected(live);
    const idc = firstNumericField(live, ["sdu_idc"]);
    if (charging) {
      return "charge";
    }
    if (idc !== null && idc < -1) {
      return "regen";
    }
    return "drive";
  }

  // "dimWhen": {field, values} dims an image while the field has one of the values
  // (battery: contactors open, init or fault).
  function energyFlowImageDimmed(image) {
    if (!image.dimWhen || !Array.isArray(image.dimWhen.values)) {
      return false;
    }
    const value = energyFlowValue(image.dimWhen);
    return value !== null && image.dimWhen.values.indexOf(Math.round(value)) !== -1;
  }

  function energyFlowImageMarkup(layout, image) {
    const basePath = layout.assetsBasePath || "e/";
    if (image.type === "coolantPipePath") {
      return energyFlowPipePathMarkup(layout, image);
    }
    const style = [
      "left:" + Number(image.x || 0) + "px",
      "top:" + Number(image.y || 0) + "px",
      "width:" + Number(image.width || 0) + "px",
      "height:" + Number(image.height || 0) + "px",
      "opacity:" + (image.opacity == null ? 1 : Number(image.opacity)),
      "z-index:" + Number(image.zIndex || 1),
      "transform:rotate(" + Number(image.rotation || 0) + "deg)"
    ].join(";");
    if (image.type === "coolantPipe") {
      const pipeTag = "<div class=\"coolant-pipe " +
        escapeHtml(image.color || "blue") +
        " energy-flow-connector-pipe\" style=\"--speed:" +
        escapeHtml(String(image.speed || "3.8s")) +
        "\">" +
          "<div class=\"flow a\"></div>" +
          "<div class=\"flow b\"></div>" +
          "<div class=\"shine\"></div>" +
        "</div>";
      if (!energyFlowEditorEnabled) {
        return "<div class=\"energy-flow-item\" style=\"" +
          escapeHtml(style) +
          "\" data-energy-image=\"" +
          escapeHtml(image.id || "") +
          "\">" +
            pipeTag +
          "</div>";
      }
      return "<div class=\"energy-flow-item energy-flow-editor-item" +
        (state.energyFlowEditorActiveId === image.id ? " is-selected" : "") +
        "\" style=\"" +
        escapeHtml(style) +
        "\" data-energy-image=\"" +
        escapeHtml(image.id || "") +
        "\" data-energy-file=\"html:coolant-pipe\"" +
        "\" title=\"" +
        escapeHtml((image.id || "") + " | R rotate") +
        "\">" +
          pipeTag +
          "<span class=\"energy-flow-editor-handle is-nw\" data-handle=\"nw\"></span>" +
          "<span class=\"energy-flow-editor-handle is-ne\" data-handle=\"ne\"></span>" +
          "<span class=\"energy-flow-editor-handle is-sw\" data-handle=\"sw\"></span>" +
          "<span class=\"energy-flow-editor-handle is-se\" data-handle=\"se\"></span>" +
        "</div>";
    }
    const imageTag = "<img class=\"energy-flow-image\" src=\"" +
      escapeHtml(basePath + image.file) +
      "\" alt=\"" +
      escapeHtml(image.label || image.id || "") +
      "\" onerror=\"this.hidden=true" +
      "\" data-energy-image=\"" +
      escapeHtml(image.id || "") +
      "\">";
    if (!energyFlowEditorEnabled) {
      return "<div class=\"energy-flow-item" + (energyFlowImageDimmed(image) ? " is-dimmed" : "") + "\" style=\"" +
        escapeHtml(style) +
        "\" data-energy-image=\"" +
        escapeHtml(image.id || "") +
        "\">" +
          imageTag +
        "</div>";
    }
    return "<div class=\"energy-flow-item energy-flow-editor-item" +
      (state.energyFlowEditorActiveId === image.id ? " is-selected" : "") +
      "\" style=\"" +
      escapeHtml(style) +
      "\" data-energy-image=\"" +
      escapeHtml(image.id || "") +
      "\" data-energy-file=\"" +
      escapeHtml(image.file || "") +
      "\" title=\"" +
      escapeHtml((image.id || "") + " | R rotate") +
      "\">" +
        imageTag +
        "<span class=\"energy-flow-editor-handle is-nw\" data-handle=\"nw\"></span>" +
        "<span class=\"energy-flow-editor-handle is-ne\" data-handle=\"ne\"></span>" +
        "<span class=\"energy-flow-editor-handle is-sw\" data-handle=\"sw\"></span>" +
        "<span class=\"energy-flow-editor-handle is-se\" data-handle=\"se\"></span>" +
      "</div>";
  }

  function energyFlowPipeSegmentStyle(pointA, pointB, thickness) {
    const x1 = Number(pointA.x || 0);
    const y1 = Number(pointA.y || 0);
    const x2 = Number(pointB.x || 0);
    const y2 = Number(pointB.y || 0);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.max(1, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return [
      "left:" + x1 + "px",
      "top:" + (y1 - thickness / 2) + "px",
      "width:" + length + "px",
      "height:" + thickness + "px",
      "transform:rotate(" + angle + "deg)",
      "transform-origin:0 50%"
    ].join(";");
  }

  function energyFlowPipeSegmentLength(pointA, pointB) {
    const x1 = Number(pointA.x || 0);
    const y1 = Number(pointA.y || 0);
    const x2 = Number(pointB.x || 0);
    const y2 = Number(pointB.y || 0);
    return Math.max(1, Math.hypot(x2 - x1, y2 - y1));
  }

  function energyFlowPipeSpeedSeconds(value, fallback) {
    if (typeof value === "number") {
      return Number.isFinite(value) && value > 0 ? value : fallback;
    }
    const parsed = Number(String(value || "").replace("s", ""));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  // Live value behind a line or label: {field, scale} or {terms: [{field, scale}, ...]} (sum, null
  // as soon as one term is missing: a power balance with a gap would be wrong). Optional
  // "clampMin" limits the result (balance noise). Booleans count as 1/0; null when missing or stale.
  function energyFlowValue(spec) {
    if (spec && Array.isArray(spec.terms)) {
      let sum = 0;
      for (let index = 0; index < spec.terms.length; index += 1) {
        const value = energyFlowValue(spec.terms[index]);
        if (value === null) {
          return null;
        }
        sum += value;
      }
      return spec.clampMin == null ? sum : Math.max(Number(spec.clampMin), sum);
    }
    if (!spec || !spec.field) {
      return null;
    }
    const live = state.live || {};
    if (!Object.prototype.hasOwnProperty.call(live, spec.field) || isStaleField(live, spec.field)) {
      return null;
    }
    const raw = live[spec.field];
    if (raw === null || raw === undefined || raw === "") {
      return null;
    }
    const numeric = typeof raw === "boolean" ? (raw ? 1 : 0) : toNumber(raw);
    return numeric === null ? null : numeric * Number(spec.scale == null ? 1 : spec.scale);
  }

  // Energy flows from the first to the last point of a line. A line with "flow" runs only while
  // |value| >= min (else gray) and reverses on negative values when "reversible" (recuperation,
  // charging). The pipe animation moves from the last towards the first point, so the points
  // are handed over in reverse. The editor keeps the stored order (point handles).
  function energyFlowPipeLive(image) {
    const points = Array.isArray(image.points) ? image.points : [];
    if (energyFlowEditorEnabled) {
      return { points: points, color: image.color || "blue" };
    }
    if (!image.flow) {
      return { points: points.slice().reverse(), color: image.color || "blue" };
    }
    const value = energyFlowValue(image.flow);
    const min = Number(image.flow.min == null ? 0.1 : image.flow.min);
    if (value === null || Math.abs(value) < min) {
      return { points: points, color: "gray" };
    }
    const reversed = value < 0 && image.flow.reversible;
    return {
      points: reversed ? points : points.slice().reverse(),
      color: value < 0 && image.flow.colorNegative ? image.flow.colorNegative : (image.color || "blue")
    };
  }

  function energyFlowFormat(value, spec) {
    if (value === null) {
      return "--";
    }
    const shown = spec.abs ? Math.abs(value) : value;
    const decimals = Number(spec.decimals == null ? 1 : spec.decimals);
    return shown.toFixed(decimals);
  }

  // Line label (user 2026-12-16: variant B, Porsche Design System): value with unit, caption,
  // optional "sub" row (always) and "details" row (engineering mode only).
  function energyFlowLabelMarkup(label) {
    if (!label || !label.value) {
      return "";
    }
    const value = energyFlowValue(label.value);
    let caption = label.caption || "";
    if (value !== null && value < 0 && label.captionNegative) {
      caption = label.captionNegative;
    }
    // "captionMap": {field, map} takes the caption from a status field (battery: contactor state).
    if (label.captionMap && label.captionMap.map) {
      const status = energyFlowValue(label.captionMap);
      caption = (status === null ? "" : label.captionMap.map[String(Math.round(status))]) || caption;
    }
    let valueText;
    let unit = label.value.unit || "";
    if (label.value.states) {
      valueText = value === null ? "--" : (value ? label.value.states[1] : label.value.states[0]);
    } else {
      valueText = energyFlowFormat(value, label.value);
    }
    // "gate": {field, text} shows the text instead of the value while the field is 0/false
    // (heater off: no computed power).
    if (label.gate && energyFlowValue(label.gate) === 0) {
      valueText = label.gate.text || "Off";
      unit = "";
    }
    const detailText = function (detail) {
      return escapeHtml((detail.prefix || "") + energyFlowFormat(energyFlowValue(detail), detail) + " " + (detail.unit || ""));
    };
    // "sub": always visible small row (e.g. "of 11.0 kW"); "details": engineering mode only.
    const sub = (Array.isArray(label.sub) ? label.sub : []).map(detailText).join(" · ");
    const details = (state.engineeringMode && Array.isArray(label.details) ? label.details : []).map(detailText).join(" · ");
    return "<div class=\"energy-flow-label is-" + escapeHtml(label.align || "left") +
      (label.accent ? " is-" + escapeHtml(label.accent) : "") +
      (value === null ? " is-empty" : "") +
      "\" style=\"left:" + Number(label.x || 0) + "px;top:" + Number(label.y || 0) + "px\"" +
      " data-energy-label=\"" + escapeHtml(label.id || "") + "\">" +
        "<span class=\"energy-flow-label-caption\">" + escapeHtml(caption) + "</span>" +
        "<span class=\"energy-flow-label-value\">" + escapeHtml(valueText) +
          (unit ? "<small>" + escapeHtml(unit) + "</small>" : "") +
        "</span>" +
        (sub ? "<span class=\"energy-flow-label-sub\">" + sub + "</span>" : "") +
        (details ? "<span class=\"energy-flow-label-detail\">" + details + "</span>" : "") +
      "</div>";
  }

  function energyFlowLiveKeys(layout) {
    const keys = [];
    const add = function (spec) {
      if (spec && spec.field) {
        keys.push(spec.field);
      }
      if (spec && Array.isArray(spec.terms)) {
        spec.terms.forEach(add);
      }
    };
    (layout && Array.isArray(layout.images) ? layout.images : []).forEach(function (image) {
      add(image.flow);
      add(image.dimWhen);
    });
    (layout && Array.isArray(layout.labels) ? layout.labels : []).forEach(function (label) {
      add(label.value);
      add(label.gate);
      add(label.captionMap);
      (Array.isArray(label.sub) ? label.sub : []).forEach(add);
      (Array.isArray(label.details) ? label.details : []).forEach(add);
    });
    return keys;
  }

  function energyFlowPipePathMarkup(layout, image) {
    const pipe = energyFlowPipeLive(image);
    const points = pipe.points;
    if (points.length < 2) {
      return "";
    }
    const width = Number((layout.coordinateSystem && layout.coordinateSystem.width) || 1024);
    const height = Number((layout.coordinateSystem && layout.coordinateSystem.height) || 600);
    const thickness = Number(image.thickness || image.height || 8);
    const itemStyle = [
      "left:0px",
      "top:0px",
      "width:" + width + "px",
      "height:" + height + "px",
      "opacity:" + (image.opacity == null ? 1 : Number(image.opacity)),
      "z-index:" + Number(image.zIndex || 1),
      "transform:rotate(0deg)"
    ].join(";");
    const segmentLengths = points.slice(0, -1).map(function (point, index) {
      return energyFlowPipeSegmentLength(point, points[index + 1]);
    });
    const totalLength = segmentLengths.reduce(function (sum, length) {
      return sum + length;
    }, 0);
    const baseSpeedSeconds = energyFlowPipeSpeedSeconds(image.speed, 3.8);
    const pixelsPerSecond = totalLength > 0 ? totalLength / baseSpeedSeconds : 70;
    const flowSpanPx = Math.max(216, Number(image.flowSpan || 1512));
    const flowDurationSeconds = Math.max(0.35, flowSpanPx / Math.max(1, pixelsPerSecond));
    let cumulativeLength = 0;
    // Every live update re-renders the page; a phase from the clock keeps the animation running
    // where it was instead of jumping back to the start.
    const phaseSeconds = (Date.now() / 1000) % flowDurationSeconds;
    const segments = points.slice(0, -1).map(function (point, index) {
      const segmentDelay = -(cumulativeLength / Math.max(1, pixelsPerSecond)) - phaseSeconds;
      cumulativeLength += segmentLengths[index] || 1;
      return "<div class=\"coolant-pipe " +
        escapeHtml(pipe.color) +
        "\" data-pipe-segment=\"" +
        index +
        "\" style=\"" +
        escapeHtml(
          energyFlowPipeSegmentStyle(point, points[index + 1], thickness) +
          ";--speed:" +
          flowDurationSeconds.toFixed(3) +
          "s;--delay:" +
          segmentDelay.toFixed(3) +
          "s;--flow-span:" +
          flowSpanPx.toFixed(0) +
          "px"
        ) +
        "\">" +
          "<div class=\"flow a\"></div>" +
          "<div class=\"flow b\"></div>" +
          "<div class=\"shine\"></div>" +
        "</div>";
    }).join("");
    const pointHandles = points.map(function (point, index) {
      return "<span class=\"energy-flow-editor-line-point\" data-pipe-point=\"" +
        index +
        "\" style=\"left:" +
        Number(point.x || 0) +
        "px;top:" +
        Number(point.y || 0) +
        "px\"></span>";
    }).join("");
    return "<div class=\"energy-flow-item energy-flow-pipe-path" +
      (energyFlowEditorEnabled ? " energy-flow-editor-item" : "") +
      (state.energyFlowEditorActiveId === image.id ? " is-selected" : "") +
      "\" style=\"" +
      escapeHtml(itemStyle) +
      "\" data-energy-image=\"" +
      escapeHtml(image.id || "") +
      "\" data-energy-file=\"html:coolant-pipe-path\"" +
      "\" title=\"" +
      escapeHtml((image.id || "") + " | drag points") +
      "\">" +
        segments +
        (energyFlowEditorEnabled ? pointHandles : "") +
      "</div>";
  }

  function energyFlowVectorMarkup(vector, active) {
    if (!vector || !Array.isArray(vector.points) || vector.points.length < 2) {
      return "";
    }
    const d = vector.points.map(function (point, index) {
      return (index === 0 ? "M" : "L") + Number(point.x || 0) + " " + Number(point.y || 0);
    }).join(" ");
    return "<path class=\"energy-flow-vector" + (active ? " is-active" : "") + (vector.static ? " is-static" : "") + "\" d=\"" +
      escapeHtml(d) +
      "\" stroke=\"" +
      escapeHtml(vector.stroke || "#19c7ff") +
      "\" stroke-width=\"" +
      escapeHtml(String(vector.strokeWidth || 4)) +
      "\" opacity=\"" +
      escapeHtml(String(vector.opacity == null ? 1 : vector.opacity)) +
      "\" marker-end=\"" +
      (vector.arrow === "end" ? "url(#energyFlowArrow)" : "") +
      "\" data-energy-vector=\"" +
      escapeHtml(vector.id || "") +
      "\"></path>";
  }

  function energyFlowMarkup() {
    const layout = state.energyFlowLayout;
    if (!layout) {
      return "<div class=\"energy-flow-shell\"><div class=\"energy-flow-loading\">Energy flow</div></div>";
    }
    const mode = energyFlowState();
    const modeConfig = layout.states && layout.states[mode] ? layout.states[mode] : {};
    const visibleVectors = new Set(modeConfig.visibleVectors || []);
    const width = Number((layout.coordinateSystem && layout.coordinateSystem.width) || 1024);
    const height = Number((layout.coordinateSystem && layout.coordinateSystem.height) || 600);
    const images = Array.isArray(layout.images) ? layout.images.slice().sort(function (a, b) {
      return Number(a.zIndex || 0) - Number(b.zIndex || 0);
    }) : [];
    const vectors = Array.isArray(layout.vectors) ? layout.vectors.slice().sort(function (a, b) {
      return Number(a.zIndex || 0) - Number(b.zIndex || 0);
    }) : [];
    return "<div class=\"energy-flow-shell" + (energyFlowEditorEnabled ? " is-editor" : "") + "\" style=\"--energy-flow-accent:" +
      escapeHtml(modeConfig.accentColor || "#19c7ff") +
      "\">" +
        (energyFlowEditorEnabled ? energyFlowEditorToolbarMarkup() : "") +
        "<div class=\"energy-flow-canvas\" style=\"width:" + width + "px;height:" + height + "px\">" +
          images.map(function (image) {
            return energyFlowImageMarkup(layout, image);
          }).join("") +
          "<svg class=\"energy-flow-svg\" viewBox=\"0 0 " + width + " " + height + "\" aria-hidden=\"true\">" +
            "<defs><marker id=\"energyFlowArrow\" markerWidth=\"10\" markerHeight=\"10\" refX=\"8\" refY=\"3\" orient=\"auto\" markerUnits=\"strokeWidth\"><path d=\"M0,0 L0,6 L9,3 z\" fill=\"var(--energy-flow-accent)\"></path></marker></defs>" +
            vectors.map(function (vector) {
              return energyFlowVectorMarkup(vector, visibleVectors.has(vector.id));
            }).join("") +
          "</svg>" +
          (Array.isArray(layout.labels) ? layout.labels.map(energyFlowLabelMarkup).join("") : "") +
        "</div>" +
      "</div>";
  }

  function energyFlowEditorToolbarMarkup() {
    return "<div class=\"energy-flow-editor-toolbar\">" +
      "<span>Energy Flow Editor</span>" +
      "<span class=\"energy-flow-editor-hint\">Drag item to move · drag corners to resize · hover/select + R to rotate</span>" +
      "<button type=\"button\" class=\"energy-flow-editor-save\" data-energy-editor-save=\"1\"" +
      (state.energyFlowEditorSaving ? " disabled" : "") +
      ">" +
      (state.energyFlowEditorSaving ? "Saving" : state.energyFlowEditorDirty ? "Save JSON" : "Saved") +
      "</button>" +
      (state.energyFlowEditorMessage ? "<small>" + escapeHtml(state.energyFlowEditorMessage) + "</small>" : "") +
    "</div>";
  }

  function styleTestScrollKey() {
    const tab = currentTab();
    return state.section + ":" + (tab && tab.label ? tab.label : String(state.tabIndex));
  }

  function findStyleTestScroller() {
    if (!styleTestStage) {
      return null;
    }
    return styleTestStage.querySelector(".pt-list, .pt-option-panel, .pt-cardless-panel, .pt-trip-list");
  }

  function rememberStyleTestScroll() {
    const scroller = findStyleTestScroller();
    if (!scroller) {
      return;
    }
    state.styleTestScroll[styleTestScrollKey()] = scroller.scrollTop;
  }

  function restoreStyleTestScroll(key) {
    const scroller = findStyleTestScroller();
    if (!scroller) {
      return;
    }
    const top = state.styleTestScroll[key] || 0;
    scroller.scrollTop = top;
    window.requestAnimationFrame(function () {
      scroller.scrollTop = top;
    });
  }

  function findEnergyFlowImage(imageId) {
    const layout = state.energyFlowLayout;
    const images = layout && Array.isArray(layout.images) ? layout.images : [];
    return images.find(function (image) {
      return image.id === imageId;
    }) || null;
  }

  function energyFlowPointerCoords(event) {
    const layout = state.energyFlowLayout;
    const canvas = styleTestStage ? styleTestStage.querySelector(".energy-flow-canvas") : null;
    if (!layout || !canvas) {
      return null;
    }
    const width = Number((layout.coordinateSystem && layout.coordinateSystem.width) || 1024);
    const height = Number((layout.coordinateSystem && layout.coordinateSystem.height) || 600);
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (width / rect.width),
      y: (event.clientY - rect.top) * (height / rect.height)
    };
  }

  function updateEnergyFlowItemElement(imageId) {
    const image = findEnergyFlowImage(imageId);
    const element = styleTestStage ? styleTestStage.querySelector(".energy-flow-item[data-energy-image=\"" + CSS.escape(imageId) + "\"]") : null;
    if (!image || !element) {
      return;
    }
    if (image.type === "coolantPipePath") {
      updateEnergyFlowPipePathElement(image, element);
      return;
    }
    element.style.left = Number(image.x || 0) + "px";
    element.style.top = Number(image.y || 0) + "px";
    element.style.width = Number(image.width || 0) + "px";
    element.style.height = Number(image.height || 0) + "px";
    element.style.opacity = image.opacity == null ? "1" : String(Number(image.opacity));
    element.style.zIndex = String(Number(image.zIndex || 1));
    element.style.transform = "rotate(" + Number(image.rotation || 0) + "deg)";
  }

  function updateEnergyFlowPipePathElement(image, element) {
    const points = Array.isArray(image.points) ? image.points : [];
    const thickness = Number(image.thickness || image.height || 8);
    element.querySelectorAll("[data-pipe-segment]").forEach(function (segment) {
      const index = Number(segment.getAttribute("data-pipe-segment") || "0");
      if (!points[index] || !points[index + 1]) {
        return;
      }
      energyFlowPipeSegmentStyle(points[index], points[index + 1], thickness).split(";").forEach(function (declaration) {
        const parts = declaration.split(":");
        if (parts.length !== 2) {
          return;
        }
        segment.style.setProperty(parts[0], parts[1]);
      });
    });
    element.querySelectorAll("[data-pipe-point]").forEach(function (handle) {
      const index = Number(handle.getAttribute("data-pipe-point") || "0");
      const point = points[index];
      if (!point) {
        return;
      }
      handle.style.left = Number(point.x || 0) + "px";
      handle.style.top = Number(point.y || 0) + "px";
    });
  }

  function setEnergyFlowEditorDirty(message) {
    state.energyFlowEditorDirty = true;
    state.energyFlowEditorMessage = message || "Unsaved";
    const save = styleTestStage ? styleTestStage.querySelector(".energy-flow-editor-save") : null;
    const status = styleTestStage ? styleTestStage.querySelector(".energy-flow-editor-toolbar small") : null;
    if (save) {
      save.textContent = "Save JSON";
      save.disabled = false;
    }
    if (status) {
      status.textContent = state.energyFlowEditorMessage;
    }
  }

  function selectEnergyFlowEditorItem(imageId) {
    state.energyFlowEditorActiveId = imageId || "";
    if (!styleTestStage) {
      return;
    }
    styleTestStage.querySelectorAll(".energy-flow-editor-item").forEach(function (element) {
      element.classList.toggle("is-selected", element.getAttribute("data-energy-image") === state.energyFlowEditorActiveId);
    });
  }

  function rotateEnergyFlowEditorItem(imageId, deltaDeg) {
    const image = findEnergyFlowImage(imageId);
    if (!image) {
      return;
    }
    const current = Number(image.rotation || 0);
    image.rotation = Math.round((current + deltaDeg) * 10) / 10;
    updateEnergyFlowItemElement(imageId);
    setEnergyFlowEditorDirty("Rotation " + image.rotation + " deg");
  }

  async function saveEnergyFlowEditorLayout() {
    if (!energyFlowEditorEnabled || !state.energyFlowLayout || state.energyFlowEditorSaving) {
      return;
    }
    state.energyFlowEditorSaving = true;
    state.energyFlowEditorMessage = "Saving...";
    renderStyleTestStage();
    try {
      const response = await fetch("/api/energy-flow-layout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(state.energyFlowLayout, null, 2)
      });
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      state.energyFlowEditorDirty = false;
      state.energyFlowEditorMessage = "Saved to JSON";
    } catch (error) {
      state.energyFlowEditorMessage = error && error.message ? error.message : "Save failed";
    }
    state.energyFlowEditorSaving = false;
    renderStyleTestStage();
  }

  function bindEnergyFlowEditor() {
    if (!energyFlowEditorEnabled || !styleTestStage) {
      return;
    }
    styleTestStage.addEventListener("pointerover", function (event) {
      const item = event.target.closest(".energy-flow-editor-item[data-energy-image]");
      if (!item) {
        return;
      }
      selectEnergyFlowEditorItem(item.getAttribute("data-energy-image") || "");
    });

    styleTestStage.addEventListener("pointerdown", function (event) {
      const save = event.target.closest("[data-energy-editor-save]");
      if (save) {
        event.preventDefault();
        saveEnergyFlowEditorLayout();
        return;
      }
      const item = event.target.closest(".energy-flow-editor-item[data-energy-image]");
      if (!item) {
        return;
      }
      const coords = energyFlowPointerCoords(event);
      const imageId = item.getAttribute("data-energy-image") || "";
      const image = findEnergyFlowImage(imageId);
      if (!coords || !image) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      selectEnergyFlowEditorItem(imageId);
      item.setPointerCapture(event.pointerId);
      const pipePointHandle = event.target.closest("[data-pipe-point]");
      state.energyFlowEditorDrag = {
        pointerId: event.pointerId,
        imageId: imageId,
        handle: (event.target.closest(".energy-flow-editor-handle") || {}).dataset ? event.target.closest(".energy-flow-editor-handle").dataset.handle : "",
        pipePoint: pipePointHandle ? pipePointHandle.getAttribute("data-pipe-point") : "",
        startX: coords.x,
        startY: coords.y,
        imageX: Number(image.x || 0),
        imageY: Number(image.y || 0),
        imageWidth: Number(image.width || 0),
        imageHeight: Number(image.height || 0),
        points: Array.isArray(image.points) ? image.points.map(function (point) {
          return { x: Number(point.x || 0), y: Number(point.y || 0) };
        }) : []
      };
    });

    styleTestStage.addEventListener("pointermove", function (event) {
      const drag = state.energyFlowEditorDrag;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      const coords = energyFlowPointerCoords(event);
      const image = findEnergyFlowImage(drag.imageId);
      if (!coords || !image) {
        return;
      }
      event.preventDefault();
      const dx = coords.x - drag.startX;
      const dy = coords.y - drag.startY;
      const minSize = 20;
      if (drag.pipePoint !== "" && Array.isArray(image.points) && image.points.length >= 2) {
        const pointIndex = Number(drag.pipePoint);
        if (!Number.isInteger(pointIndex) || !drag.points[pointIndex] || !image.points[pointIndex]) {
          return;
        }
        image.points[pointIndex].x = Math.round(drag.points[pointIndex].x + dx);
        image.points[pointIndex].y = Math.round(drag.points[pointIndex].y + dy);
      } else if (image.type === "coolantPipePath") {
        return;
      } else if (!drag.handle) {
        image.x = Math.round(drag.imageX + dx);
        image.y = Math.round(drag.imageY + dy);
      } else {
        let nextX = drag.imageX;
        let nextY = drag.imageY;
        let nextWidth = drag.imageWidth;
        let nextHeight = drag.imageHeight;
        if (drag.handle.indexOf("w") !== -1) {
          nextX = drag.imageX + dx;
          nextWidth = drag.imageWidth - dx;
        }
        if (drag.handle.indexOf("e") !== -1) {
          nextWidth = drag.imageWidth + dx;
        }
        if (drag.handle.indexOf("n") !== -1) {
          nextY = drag.imageY + dy;
          nextHeight = drag.imageHeight - dy;
        }
        if (drag.handle.indexOf("s") !== -1) {
          nextHeight = drag.imageHeight + dy;
        }
        if (nextWidth < minSize) {
          nextWidth = minSize;
          nextX = drag.handle.indexOf("w") !== -1 ? drag.imageX + drag.imageWidth - minSize : nextX;
        }
        if (nextHeight < minSize) {
          nextHeight = minSize;
          nextY = drag.handle.indexOf("n") !== -1 ? drag.imageY + drag.imageHeight - minSize : nextY;
        }
        image.x = Math.round(nextX);
        image.y = Math.round(nextY);
        image.width = Math.round(nextWidth);
        image.height = Math.round(nextHeight);
      }
      updateEnergyFlowItemElement(drag.imageId);
      setEnergyFlowEditorDirty("Unsaved");
    });

    styleTestStage.addEventListener("pointerup", function (event) {
      const drag = state.energyFlowEditorDrag;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      state.energyFlowEditorDrag = null;
      renderStyleTestStage();
    });

    styleTestStage.addEventListener("pointercancel", function () {
      state.energyFlowEditorDrag = null;
      renderStyleTestStage();
    });

    window.addEventListener("keydown", function (event) {
      if (state.section !== "ventilation" || !state.energyFlowEditorActiveId) {
        return;
      }
      if (event.key !== "r" && event.key !== "R") {
        return;
      }
      event.preventDefault();
      rotateEnergyFlowEditorItem(state.energyFlowEditorActiveId, event.shiftKey ? -5 : 5);
    });
  }

  function renderStyleTestStage() {
    if (!styleTestStage) {
      return;
    }
    if (valueDragging()) {
      return;  // a re-render would drop the slider under the finger
    }
    const tab = currentTab().label;
    const scrollKey = styleTestScrollKey();
    rememberStyleTestScroll();
    const content = state.section === "flow"
      ? window.VcuFlow.markup(tab, state.live || {})
      : state.section === "ecu" || state.section === "devices"
      ? ecuSectionMarkup()
      : state.section === "ventilation"
      ? energyFlowMarkup()
      : state.section === "vehicle"
      ? porscheVehicleSectionMarkup()
      : state.section === "stopwatch"
      ? porscheStopwatchMarkup()
      : tab === "Assistance"
        ? porscheAssistanceMarkup()
        : tab === "Trip"
          ? porscheTripMarkup()
          : tab === "Comfort"
            ? porscheComfortMarkup()
            : porscheDriveMarkup();
    const genericChart = state.chart.tile && state.chart.tile.generic ? porscheStyleChartMarkup(state.chart.tile, "is-full") : "";
    styleTestStage.innerHTML =
      "<div class=\"pt-shell\">" +
        content +
        genericChart +
      "</div>";
    const chartCanvas = document.getElementById("metricChartCanvas");
    if (chartCanvas && state.chart.tile && state.chart.tile.source === "styleTest") {
      bindMetricChartPointer(chartCanvas);
      window.requestAnimationFrame(drawMetricChart);
    }
    restoreStyleTestScroll(scrollKey);
  }

  function bindStyleTestDragScroll() {
    if (!styleTestStage) {
      return;
    }
    let dragState = null;
    let kineticFrame = null;
    let snapFrame = null;
    let wheelSnapTimer = null;
    let verticalSliderState = null;

    function cancelStyleTestScrollAnimation() {
      if (kineticFrame !== null) {
        window.cancelAnimationFrame(kineticFrame);
        kineticFrame = null;
      }
      if (snapFrame !== null) {
        window.cancelAnimationFrame(snapFrame);
        snapFrame = null;
      }
      if (wheelSnapTimer !== null) {
        window.clearTimeout(wheelSnapTimer);
        wheelSnapTimer = null;
      }
    }

    function markStyleScrollActive(active) {
      state.scrollActiveSince = active ? Date.now() : 0;
      screenRoot.classList.toggle("is-js-scrolling", active);
      if (!active && state.renderPending) {
        state.renderPending = false;
        renderStyleTestStage();
      }
    }

    function maxScrollTop(scroller) {
      return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    }

    function rowSnapStep(scroller) {
      const row = scroller.querySelector(".pt-row");
      if (!row) {
        return 0;
      }
      return row.getBoundingClientRect().height || 0;
    }

    function setStyleTestScroll(scroller, top) {
      const boundedTop = Math.max(0, Math.min(maxScrollTop(scroller), top));
      scroller.scrollTop = boundedTop;
      state.styleTestScroll[styleTestScrollKey()] = boundedTop;
      return boundedTop;
    }

    function snapStyleTestScroll(scroller) {
      let targetScroller = scroller && scroller.isConnected ? scroller : findStyleTestScroller();
      if (!targetScroller) {
        return;
      }
      const step = rowSnapStep(targetScroller);
      if (step <= 0) {
        return;
      }
      const maxTop = maxScrollTop(targetScroller);
      const target = Math.max(0, Math.min(maxTop, Math.round(targetScroller.scrollTop / step) * step));
      const start = targetScroller.scrollTop;
      const distance = target - start;
      if (Math.abs(distance) < 0.5) {
        setStyleTestScroll(targetScroller, target);
        markStyleScrollActive(false);
        return;
      }
      const startedAt = performance.now();
      const duration = 260;

      function frame(now) {
        targetScroller = targetScroller && targetScroller.isConnected ? targetScroller : findStyleTestScroller();
        if (!targetScroller) {
          snapFrame = null;
          return;
        }
        const t = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        setStyleTestScroll(targetScroller, start + distance * eased);
        if (t < 1) {
          snapFrame = window.requestAnimationFrame(frame);
        } else {
          snapFrame = null;
          setStyleTestScroll(targetScroller, target);
          markStyleScrollActive(false);
        }
      }

      snapFrame = window.requestAnimationFrame(frame);
    }

    function coastStyleTestScroll(scroller, velocity) {
      let targetScroller = scroller && scroller.isConnected ? scroller : findStyleTestScroller();
      if (!targetScroller) {
        return;
      }
      if (Math.abs(velocity) < 0.08) {
        snapStyleTestScroll(targetScroller);
        return;
      }
      let lastTime = performance.now();
      let currentVelocity = Math.max(-2.3, Math.min(2.3, velocity));

      function frame(now) {
        targetScroller = targetScroller && targetScroller.isConnected ? targetScroller : findStyleTestScroller();
        if (!targetScroller) {
          kineticFrame = null;
          return;
        }
        const dt = Math.min(32, now - lastTime);
        lastTime = now;
        const previousTop = targetScroller.scrollTop;
        const nextTop = setStyleTestScroll(targetScroller, previousTop + currentVelocity * dt);
        const hitEdge = nextTop <= 0 || nextTop >= maxScrollTop(targetScroller);
        currentVelocity *= Math.pow(0.94, dt / 16.67);
        if (hitEdge || Math.abs(currentVelocity) < 0.045) {
          kineticFrame = null;
          snapStyleTestScroll(targetScroller);
          return;
        }
        kineticFrame = window.requestAnimationFrame(frame);
      }

      kineticFrame = window.requestAnimationFrame(frame);
    }

    function setVerticalSliderValue(slider, clientY) {
      const key = slider.getAttribute("data-pt-vertical-slider-key");
      if (key && key.indexOf("val:") === 0) {
        const ecuKey = key.slice(4);
        const def = ECU_VALUES[ecuKey];
        const rect = slider.getBoundingClientRect();
        const ratio = clampNumber((clientY - rect.top) / Math.max(1, rect.height), 0, 1, 0);
        const raw = def.max - ratio * (def.max - def.min);
        const value = clampNumber(Math.round(raw / def.step) * def.step, def.min, def.max, def.min);
        const vars = porscheVerticalSliderVars(value, def.min, def.max);
        state.valueDragUntil = Date.now() + 1500;
        sendEcu(ecuKey, value);
        slider.style.setProperty("--pt-vertical-slider-y", vars.y.toFixed(2) + "%");
        slider.style.setProperty("--pt-vertical-slider-fill", vars.fill.toFixed(2) + "%");
        slider.setAttribute("aria-valuenow", String(value));
        const valueReadout = document.getElementById("ptValueReadout");
        if (valueReadout) {
          valueReadout.textContent = String(value);
        }
        return;
      }
      if (key !== "targetChargePct") {
        return;
      }
      const min = Number(slider.getAttribute("data-min")) || 0;
      const max = Number(slider.getAttribute("data-max")) || 100;
      const rect = slider.getBoundingClientRect();
      const ratio = clampNumber((clientY - rect.top) / Math.max(1, rect.height), 0, 1, 0);
      const value = Math.round(max - ratio * (max - min));
      const boundedValue = clampNumber(value, min, max, state.styleTestControls.targetChargePct);
      const vars = porscheVerticalSliderVars(boundedValue, min, max);
      state.styleTestControls.targetChargePct = boundedValue;
      slider.style.setProperty("--pt-vertical-slider-y", vars.y.toFixed(2) + "%");
      slider.style.setProperty("--pt-vertical-slider-fill", vars.fill.toFixed(2) + "%");
      slider.setAttribute("aria-valuenow", String(Math.round(boundedValue)));
      const readout = document.getElementById("ptTargetChargeValue");
      if (readout) {
        readout.textContent = String(Math.round(boundedValue));
      }
    }

    styleTestStage.addEventListener("pointerdown", function (event) {
      if (event.pointerType !== "mouse" || event.target.closest("input, .pt-vertical-slider, .pt-slider")) {
        return;  // touch and pen scroll natively (CSS scroll snap)
      }
      if (state.styleTestPopup) {
        return;
      }
      const scrollTarget = event.target.closest(".pt-list, .pt-option-panel, .pt-cardless-panel, .pt-trip-list");
      if (!scrollTarget || scrollTarget.scrollHeight <= scrollTarget.clientHeight) {
        return;
      }
      cancelStyleTestScrollAnimation();
      const now = performance.now();
      dragState = {
        target: scrollTarget,
        pointerId: event.pointerId,
        startY: event.clientY,
        startScrollTop: scrollTarget.scrollTop,
        lastTime: now,
        lastScrollTop: scrollTarget.scrollTop,
        velocity: 0,
        moved: false
      };
    });

    styleTestStage.addEventListener("pointermove", function (event) {
      if (!dragState || event.pointerId !== dragState.pointerId) {
        return;
      }
      const deltaY = event.clientY - dragState.startY;
      if (!dragState.moved) {
        if (Math.abs(deltaY) < 8) {
          return;  // still a tap
        }
        dragState.moved = true;
        dragState.startY = event.clientY;
        markStyleScrollActive(true);
        dragState.target.classList.add("is-drag-scrolling");
        dragState.target.setPointerCapture(event.pointerId);
        return;
      }
      const now = performance.now();
      const previousTop = dragState.target.scrollTop;
      const currentTop = setStyleTestScroll(dragState.target, dragState.startScrollTop - deltaY);
      const dt = Math.max(1, now - dragState.lastTime);
      dragState.velocity = (currentTop - previousTop) / dt;
      dragState.lastTime = now;
      dragState.lastScrollTop = currentTop;
      event.preventDefault();
    });

    function finishDragScroll(event) {
      if (!dragState || event.pointerId !== dragState.pointerId) {
        return;
      }
      const target = dragState.target;
      const velocity = dragState.velocity;
      const moved = dragState.moved;
      target.classList.remove("is-drag-scrolling");
      if (target.hasPointerCapture(event.pointerId)) {
        target.releasePointerCapture(event.pointerId);
      }
      dragState = null;
      if (moved) {
        coastStyleTestScroll(target, velocity);
      } else {
        snapStyleTestScroll(target);
      }
    }

    styleTestStage.addEventListener("pointerup", finishDragScroll);
    styleTestStage.addEventListener("pointercancel", finishDragScroll);
    styleTestStage.addEventListener("lostpointercapture", finishDragScroll);
    styleTestStage.addEventListener("pointerdown", function (event) {
      const slider = event.target.closest(".pt-vertical-slider[data-pt-vertical-slider-key]");
      if (!slider) {
        return;
      }
      verticalSliderState = {
        pointerId: event.pointerId,
        slider: slider
      };
      slider.setPointerCapture(event.pointerId);
      setVerticalSliderValue(slider, event.clientY);
      event.preventDefault();
    });
    styleTestStage.addEventListener("pointermove", function (event) {
      if (!verticalSliderState || event.pointerId !== verticalSliderState.pointerId) {
        return;
      }
      setVerticalSliderValue(verticalSliderState.slider, event.clientY);
      event.preventDefault();
    });
    function finishVerticalSlider(event) {
      if (!verticalSliderState || event.pointerId !== verticalSliderState.pointerId) {
        return;
      }
      const slider = verticalSliderState.slider;
      if (slider.hasPointerCapture(event.pointerId)) {
        slider.releasePointerCapture(event.pointerId);
      }
      verticalSliderState = null;
      state.valueDragUntil = 0;
      renderStyleTestStage();
    }
    styleTestStage.addEventListener("pointerup", finishVerticalSlider);
    styleTestStage.addEventListener("pointercancel", finishVerticalSlider);
    styleTestStage.addEventListener("lostpointercapture", finishVerticalSlider);
    styleTestStage.addEventListener("scroll", function (event) {
      const scrollTarget = event.target.closest(".pt-list, .pt-option-panel, .pt-cardless-panel, .pt-trip-list");
      if (!scrollTarget) {
        return;
      }
      if (state.styleTestPopup) {
        scrollTarget.scrollTop = state.styleTestScroll[styleTestScrollKey()] || 0;
        return;
      }
      state.styleTestScroll[styleTestScrollKey()] = scrollTarget.scrollTop;
      state.lastScrollAt = Date.now();
    }, true);
    // A finger on the screen or a list still rolling: the live poll does not redraw the list
    // (a new DOM under the finger ends the native scroll gesture).
    document.addEventListener("touchstart", function () { state.touching = true; }, { passive: true, capture: true });
    document.addEventListener("touchend", function (event) { state.touching = event.touches.length > 0; }, { passive: true, capture: true });
    document.addEventListener("touchcancel", function () { state.touching = false; }, { passive: true, capture: true });
    styleTestStage.addEventListener("click", function (event) {
      if (state.styleTestPopup && !event.target.closest(".pt-popup-panel")) {
        state.styleTestPopup = null;
        renderStyleTestStage();
        return;
      }
      const option = event.target.closest(".pt-popup-option[data-pt-option-key]");
      if (option) {
        const key = option.getAttribute("data-pt-option-key");
        const value = option.getAttribute("data-pt-option-value") || "";
        if (key === "chassisLevel") {
          state.styleTestControls.chassisLevel = value;
          state.styleTestPopup = null;
          renderStyleTestStage();
        }
        return;
      }
      if (
        state.styleTestPopup &&
        event.target.closest(".pt-popup-panel") &&
        !event.target.closest(".pt-slider, .pt-vertical-slider")
      ) {
        state.styleTestPopup = null;
        renderStyleTestStage();
        return;
      }
      const menuRow = event.target.closest(".pt-row[data-pt-menu-key]");
      if (menuRow) {
        if (state.styleTestPopup) {
          return;
        }
        state.styleTestPopup = menuRow.getAttribute("data-pt-menu-key") || null;
        closeMetricChart();
        renderStyleTestStage();
        return;
      }
      const chartRow = event.target.closest(".pt-row[data-pt-chart-key]");
      if (chartRow) {
        if (state.styleTestPopup) {
          return;
        }
        state.styleTestPopup = null;
        openMetricChart(chartRow.getAttribute("data-pt-chart-key") || "");
        return;
      }
      const checkboxRow = event.target.closest(".pt-row");
      const checkbox = event.target.closest(".pt-checkbox[data-pt-checkbox]") ||
        (checkboxRow ? checkboxRow.querySelector(".pt-checkbox[data-pt-checkbox]") : null);
      if (!checkbox) {
        return;
      }
      const key = checkbox.getAttribute("data-pt-checkbox");
      if (!Object.prototype.hasOwnProperty.call(state.styleTestControls, key)) {
        return;
      }
      state.styleTestControls[key] = !state.styleTestControls[key];
      renderStyleTestStage();
      updateTopbarTime();
    });
    // ECU pages: popup buttons, radio options and checkboxes (capture phase: before the
    // generic handlers that close the popup on any click inside it).
    styleTestStage.addEventListener("click", function (event) {
      const step = event.target.closest("[data-ecu-step]");
      const auto = event.target.closest("[data-ecu-auto]");
      const option = event.target.closest(".pt-popup-option[data-pt-option-key^='opt:']");
      // the whole row toggles its checkbox (Porsche style)
      const tappedRow = state.styleTestPopup ? null : event.target.closest(".pt-row");
      const checkbox = event.target.closest("[data-pt-checkbox^='ecu:']") ||
        (tappedRow ? tappedRow.querySelector("[data-pt-checkbox^='ecu:']") : null);
      const emuOverride = event.target.closest("[data-pt-checkbox='emu:override']") ||
        (tappedRow ? tappedRow.querySelector("[data-pt-checkbox='emu:override']") : null);
      const chartClose = event.target.closest("[data-chart-close]");
      if (chartClose || (state.chart.tile && state.chart.tile.generic)) {
        if (chartClose) {
          event.stopPropagation();
          closeMetricChart();
          renderStyleTestStage();
        }
        return;
      }
      if (emuOverride) {
        event.stopPropagation();
        state.emulationManual = !emulationManual();
        state.styleTestPopup = null;
        Object.keys(OVERRIDE_FLAGS).forEach(function (key) {
          if (!state.emulationManual) {
            sendEcu(key, "auto");
            return;
          }
          // on: the calculated values become the fixed start values, no row shows "Auto"
          const now = (state.live || {})[key];
          sendEcu(key, typeof now === "boolean" ? (now ? 1 : 0) : Number.isFinite(Number(now)) ? Math.round(Number(now)) : 0);
        });
        renderStyleTestStage();
        return;
      }
      if (!step && !auto && !option && !checkbox) {
        const row = event.target.closest(".pt-row");
        const chartValue = row && !state.styleTestPopup && !row.hasAttribute("data-pt-menu-key") &&
          !row.querySelector("[data-pt-checkbox]") ? row.querySelector("[data-chart-key]") : null;
        if (chartValue) {
          event.stopPropagation();
          const label = (row.querySelector(".pt-row-copy strong") || {}).textContent || chartValue.getAttribute("data-chart-key");
          openValueChart(chartValue.getAttribute("data-chart-key"), label, chartValue.getAttribute("data-chart-unit") || "");
        }
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      if (step) {
        const key = step.getAttribute("data-ecu-key");
        const def = ECU_VALUES[key];
        const current = ecuNumber(key);
        const base = current === null ? def.min : current;
        sendEcu(key, clampNumber(base + Number(step.getAttribute("data-ecu-step")) * def.step, def.min, def.max, base));
      } else if (auto) {
        sendEcu(auto.getAttribute("data-ecu-auto"), "auto");
      } else if (option) {
        const key = option.getAttribute("data-pt-option-key").slice(4);
        const value = option.getAttribute("data-pt-option-value");
        state.styleTestPopup = null;
        if (key === "reset_calibration") {
          if (value === "1") {
            NEEDLE_KEYS.forEach(function (k) {
              delete state.valueDraft[k];
              delete state.setGuard[k];
            });
            net.set("reset_calibration", 1, "/api/set");
          }
        } else {
          sendEcu(key, value === "auto" ? "auto" : Number(value));
        }
      } else {
        const key = checkbox.getAttribute("data-pt-checkbox").slice(4);
        const value = (state.live || {})[key];
        const on = value === true || value === 1;
        sendEcu(key, on ? 0 : 1);
      }
      renderStyleTestStage();
    }, true);
    styleTestStage.addEventListener("input", function (event) {
      const slider = event.target.closest(".pt-slider[data-pt-slider-key]");
      if (!slider) {
        return;
      }
      const key = slider.getAttribute("data-pt-slider-key");
      const value = clampNumber(Number(slider.value), 0, 100, state.styleTestControls.powerSteeringAssist);
      if (key === "powerSteeringAssist") {
        state.styleTestControls.powerSteeringAssist = value;
        slider.style.setProperty("--pt-slider-fill", String(Math.round(value)) + "%");
        const readout = document.getElementById("ptPowerSteeringValue");
        if (readout) {
          readout.textContent = String(Math.round(value));
        }
      }
    });
    styleTestStage.addEventListener("change", function (event) {
      const slider = event.target.closest(".pt-slider[data-pt-slider-key]");
      if (!slider) {
        return;
      }
      const key = slider.getAttribute("data-pt-slider-key");
      if (key === "powerSteeringAssist") {
        state.styleTestControls.powerSteeringAssist = clampNumber(Number(slider.value), 0, 100, state.styleTestControls.powerSteeringAssist);
        renderStyleTestStage();
      }
    });
    styleTestStage.addEventListener("keydown", function (event) {
      const verticalSlider = event.target.closest(".pt-vertical-slider[data-pt-vertical-slider-key]");
      if (verticalSlider) {
        const key = verticalSlider.getAttribute("data-pt-vertical-slider-key");
        if (key !== "targetChargePct") {
          return;
        }
        const min = Number(verticalSlider.getAttribute("data-min")) || 0;
        const max = Number(verticalSlider.getAttribute("data-max")) || 100;
        let delta = 0;
        if (event.key === "ArrowUp" || event.key === "ArrowRight") {
          delta = 1;
        } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
          delta = -1;
        } else if (event.key === "PageUp") {
          delta = 5;
        } else if (event.key === "PageDown") {
          delta = -5;
        } else {
          return;
        }
        event.preventDefault();
        state.styleTestControls.targetChargePct = clampNumber(state.styleTestControls.targetChargePct + delta, min, max, state.styleTestControls.targetChargePct);
        renderStyleTestStage();
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      const chartRow = event.target.closest(".pt-row[data-pt-chart-key]");
      if (!chartRow) {
        const menuRow = event.target.closest(".pt-row[data-pt-menu-key]");
        if (!menuRow) {
          return;
        }
        if (state.styleTestPopup) {
          return;
        }
        event.preventDefault();
        state.styleTestPopup = menuRow.getAttribute("data-pt-menu-key") || null;
        closeMetricChart();
        renderStyleTestStage();
        return;
      }
      event.preventDefault();
      if (state.styleTestPopup) {
        return;
      }
      state.styleTestPopup = null;
      openMetricChart(chartRow.getAttribute("data-pt-chart-key") || "");
    });
  }

  /* The radio reaches the VCU only over WLAN: either the VCU access point or the home network.
     The only status that matters here is whether the VCU answers. */
  function resolveNetworkStatus(live) {
    const data = live || {};
    const host = window.location.hostname || "";
    const viaAccessPoint = !!data.ap_ip && host === data.ap_ip;
    return {
      connected: !state.error,
      label: state.error ? "VCU nicht erreichbar" : "Mit VCU verbunden",
      address: window.location.host || "--",
      net: viaAccessPoint
        ? "Zugangspunkt " + (data.ap_ssid || "")
        : data.sta_ssid ? "Heimnetz " + data.sta_ssid : "--"
    };
  }

  /* Offline cache state for the network popover (service worker, see js/pwa.js). */
  function offlineCacheText() {
    const pwa = window.VcuPwa || {};
    if (pwa.reason === "insecure-context") {
      return "aus: http ohne Chrome-Flag";
    }
    if (pwa.reason === "unsupported") {
      return "aus: Browser ohne Service Worker";
    }
    if (pwa.reason === "register-failed") {
      return "aus: Registrierung fehlgeschlagen";
    }
    const cache = pwa.cache;
    if (!cache) {
      return pwa.registered ? "wird eingerichtet" : "--";
    }
    if (cache.cached === cache.total) {
      return "aktiv (" + cache.total + " Dateien)";
    }
    return "lädt " + cache.cached + "/" + cache.total;
  }

  window.addEventListener("vcu-pwa-status", function () {
    if (state.networkPopupOpen) {
      updateTopbarTime();
    }
  });

  function networkPopoverMarkup(network) {
    if (!state.networkPopupOpen || !network) {
      return "";
    }
    return "<div class=\"network-popover\" role=\"dialog\" aria-label=\"Verbindungsstatus\">" +
      "<div class=\"network-popover-title\">" +
        "<strong class=\"" + (network.connected ? "" : "is-offline") + "\">" + escapeHtml(network.label) + "</strong>" +
      "</div>" +
      "<dl>" +
        "<div><dt>Adresse</dt><dd>" + escapeHtml(network.address) + "</dd></div>" +
        "<div><dt>Netz</dt><dd>" + escapeHtml(network.net.trim() || "--") + "</dd></div>" +
        "<div><dt>Offline</dt><dd data-offline-cache>" + escapeHtml(offlineCacheText()) + "</dd></div>" +
      "</dl>" +
      "<small>Tippen schliesst. Langer Druck: Engineering.</small>" +
    "</div>";
  }

  /* Replaces the status popover inside the clock box without rebuilding the blinking icons. */
  function syncNetworkPopover() {
    const old = topbarTime.querySelector(".network-popover");
    if (old) {
      old.remove();
    }
    const markup = networkPopoverMarkup(resolveNetworkStatus(state.live || {}));
    if (markup) {
      topbarTime.insertAdjacentHTML("beforeend", markup);
    }
  }

  function updateTopbarTime() {
    if (!topbarTime) {
      return;
    }
    const timeText = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      hour12: false,
      minute: "2-digit"
    });
    const simulateHostLost = state.section === "styleTest" && state.styleTestControls.simulateHostLost;
    const simulatePlugConnected = state.section === "styleTest" && state.styleTestControls.simulatePlugConnected;
    if (state.error || simulateHostLost) {
      topbarTime.classList.add("is-api-offline");
      topbarTime.classList.remove("is-plugged");
      let timeValue = topbarTime.querySelector(".topbar-time-value");
      if (!timeValue || !topbarTime.querySelector(".topbar-warning")) {
        topbarTime.innerHTML =
          "<span class=\"topbar-time-value\"></span>" +
          "<span class=\"topbar-warning\" aria-label=\"Live API connection interrupted\">" +
            "<img class=\"topbar-warning-icon\" src=\"a/warning.svg\" alt=\"\">" +
          "</span>";
        timeValue = topbarTime.querySelector(".topbar-time-value");
      }
      if (timeValue) {
        timeValue.textContent = timeText;
      }
      syncNetworkPopover();
      return;
    }
    if (simulatePlugConnected || resolveChargeCableConnected(state.live || {})) {
      topbarTime.classList.remove("is-api-offline");
      topbarTime.classList.add("is-plugged");
      let timeValue = topbarTime.querySelector(".topbar-time-value");
      if (!timeValue || !topbarTime.querySelector(".topbar-plug")) {
        topbarTime.innerHTML =
          "<span class=\"topbar-time-value\"></span>" +
          "<span class=\"topbar-plug\" aria-label=\"Charge cable connected\">" +
            "<img class=\"topbar-plug-icon\" src=\"a/plug.svg\" alt=\"\">" +
          "</span>";
        timeValue = topbarTime.querySelector(".topbar-time-value");
      }
      if (timeValue) {
        timeValue.textContent = timeText;
      }
      syncNetworkPopover();
      return;
    }
    topbarTime.classList.remove("is-api-offline");
    topbarTime.classList.remove("is-plugged");
    topbarTime.innerHTML =
      "<span class=\"topbar-time-plain\">" +
      escapeHtml(timeText) +
      "</span>" +
      (overrideActive(state.live) ?
        "<span class=\"topbar-override\" title=\"Engine override active\">OVR</span>" : "");
    syncNetworkPopover();
  }

  function openBatteryControlModal(controlKey) {
    const definition = batteryControlDefs[controlKey];
    if (!definition || !window.TouchBatterySettingsModal) {
      return;
    }
    if (!batterySettingsModal) {
      batterySettingsModal = window.TouchBatterySettingsModal.mount();
    }
    if (!batterySettingsModal) {
      return;
    }
    batterySettingsModal.open({
      description: definition.description,
      formatValue: definition.formatValue,
      label: definition.label,
      max: definition.max,
      min: definition.min,
      onCommit: function (value) {
        updateBatteryControl(controlKey, value);
      },
      step: definition.step,
      title: definition.title,
      unit: definition.unit,
      value: currentBatteryControlValue(controlKey)
    });
  }

  function renderHomeStage(activeSection) {
    if (homeStage) {
      homeStage.hidden = false;
    }
    if (homeHeroImage) {
      homeHeroImage.src = activeSection.image;
      homeHeroImage.alt = "Home hero image";
    }
    if (!homeBattery && window.TouchHomeBattery && homeBatteryMount) {
      homeBattery = window.TouchHomeBattery.mount(homeBatteryMount);
      if (homeBattery && homeBattery.element) {
        homeBattery.element.addEventListener("click", function () {
          setSection("vehicle", 1);
        });
      }
    }
    if (homeBattery) {
      homeBattery.update(getHomeBatteryConfig());
    }
  }

  function renderCoolantStage() {
    if (coolantStage) {
      coolantStage.hidden = false;
    }
    if (!coolantStageView && window.TouchCoolantStage && coolantStageMount) {
      coolantStageView = window.TouchCoolantStage.mount(coolantStageMount, {
        onFanLevelChange: updateCoolantFanLevel
      });
    }
    if (coolantStageView && typeof coolantStageView.update === "function") {
      coolantStageView.update(state.live);
    }
  }

  function renderView() {
    const isHome = state.section === "home";
    const isCoolant = state.section === "coolant";
    const isStyleTest = state.section === "styleTest";
    const isPorscheStage = isStyleTest || state.section === "stopwatch" || state.section === "vehicle" || state.section === "ventilation" || state.section === "ecu" || state.section === "devices" || state.section === "flow";
    const activeSection = currentSection();
    const activeTab = currentTab();
    const isTileBoard = isCurrentTabTileBoard();
    updateTopbarTime();
    pageHeading.textContent = activeTab.title;
    heroTitle.textContent = activeTab.title;
    heroSubtitle.textContent = activeTab.subtitle;
    heroImage.src = activeSection.image;
    heroImage.alt = isHome ? "Home hero image" : activeTab.title;
    screenRoot.classList.toggle("is-home", isHome);
    screenRoot.classList.toggle("is-coolant", isCoolant);
    screenRoot.classList.toggle("is-style-test", isPorscheStage);
    screenRoot.classList.toggle("is-energy-flow", state.section === "ventilation");
    screenRoot.classList.toggle("is-tile-board", isTileBoard && !isHome && !isCoolant);
    screenRoot.classList.toggle("is-engineering-mode", state.engineeringMode);
    if (tableHead) {
      tableHead.hidden = isTileBoard;
    }
    if (homeStage) {
      homeStage.hidden = !isHome;
    }
    if (coolantStage) {
      coolantStage.hidden = !isCoolant;
    }
    if (styleTestStage) {
      styleTestStage.hidden = !isPorscheStage;
      if (!isPorscheStage) {
        styleTestStage.innerHTML = "";
      }
    }
    updateNav();
    updateTabs();
    renderRows();
    renderHeroMetrics();
    renderStatus();
    if (isHome) {
      renderHomeStage(activeSection);
    } else if (isCoolant) {
      renderCoolantStage();
    } else if (isPorscheStage) {
      renderStyleTestStage();
    }
  }

  function setSection(sectionName, preferredTabIndex) {
    if (!sections[sectionName]) {
      return;
    }
    if (isEngineeringSection(sectionName) && !state.engineeringMode) {
      return;
    }
    state.styleTestPopup = null;
    closeMetricChart();
    state.section = sectionName;
    if (
      Number.isInteger(preferredTabIndex) &&
      preferredTabIndex >= 0 &&
      preferredTabIndex < sections[sectionName].tabs.length
    ) {
      state.tabIndex = preferredTabIndex;
    } else {
      state.tabIndex = 0;
    }
    renderView();
  }

  function setTab(index) {
    if (index < 0 || index >= currentSection().tabs.length) {
      return;
    }
    const linked = currentSection().tabs[index];
    if (linked && linked.link) {
      setSection(linked.link, linked.linkTab);
      return;
    }
    if (currentSection().tabs[index] && currentSection().tabs[index].placeholder) {
      return;
    }
    if (state.styleTestPopup) {
      state.styleTestPopup = null;
      closeMetricChart();
      if (index !== state.tabIndex) {
        state.tabIndex = index;
      }
      renderView();
      return;
    }
    if (state.chart.tile && index === state.tabIndex && isCurrentTabChartable()) {
      closeMetricChart();
      renderView();
      return;
    }
    closeMetricChart();
    state.tabIndex = index;
    renderView();
  }

  function uniqueKeys(keys) {
    const seen = new Set();
    const result = [];
    keys.forEach(function (key) {
      if (!key || seen.has(key)) {
        return;
      }
      seen.add(key);
      result.push(key);
    });
    return result;
  }

  function addRenderLiveKeys(keys, render) {
    if (!render) {
      return;
    }
    if (render.chartKey) {
      keys.push(render.chartKey);
    }
    if (Array.isArray(render.liveKeys)) {
      render.liveKeys.forEach(function (key) {
        keys.push(key);
      });
    }
  }

  function addTabLiveKeys(keys, tab) {
    if (!tab) {
      return;
    }
    (tab.rows || []).forEach(function (row) {
      addRenderLiveKeys(keys, row.render);
      if (row.chartKey) {
        keys.push(row.chartKey);
      }
      if (row.controlKey) {
        keys.push(row.controlKey);
      }
    });
    (tab.hero || []).forEach(function (item) {
      addRenderLiveKeys(keys, item.render);
    });
    const tiles = tab.tileBoard && Array.isArray(tab.tileBoard.tiles) ? tab.tileBoard.tiles : [];
    tiles.forEach(function (tile) {
      addRenderLiveKeys(keys, tile.render || tile);
      if (tile.chartKey) {
        keys.push(tile.chartKey);
      }
    });
  }

  function porscheVehicleEnginePollKeys() {
    const keys = [
      "sdu_power_kw",
      "sdu_udc",
      "sdu_idc",
      "sdu_speed",
      "sdu_regenpreset",
      "sdu_potnom",
      "sdu_seldir",
      "sdu_tmphs",
      "sdu_tmpm",
      "sdu_uaux",
      "sdu_opmode"
    ];
    if (state.engineeringMode) {
      keys.push(
        "sdu_il1",
        "sdu_il2",
        "sdu_fstat",
        "sdu_uac",
        "sdu_ilmax",
        "sdu_il1rms",
        "sdu_il2rms",
        "sdu_boostcalc",
        "sdu_fweakcalc",
        "sdu_pot",
        "sdu_pot2",
        "sdu_amp",
        "sdu_angle",
        "sdu_rotordir",
        "sdu_lasterr",
        "sdu_pwmio",
        "sdu_canio",
        "sdu_status",
        "sdu_cpuload",
        "sdu_din_cruise",
        "sdu_din_start",
        "sdu_din_brake",
        "sdu_din_mprot",
        "sdu_din_forward",
        "sdu_din_reverse",
        "sdu_din_emcystop",
        "sdu_din_ocur",
        "sdu_din_desat",
        "sdu_din_bms",
        "sdu_cruisespeed",
        "sdu_turns",
        "sdu_uptime",
        "sdu_uptime_s"
      );
    }
    return keys;
  }

  function porscheStagePollKeys() {
    const tab = currentTab().label;
    if (state.section === "vehicle") {
      if (tab === "Engine") {
        return porscheVehicleEnginePollKeys();
      }
      if (tab === "Battery") {
        return [
          "battery_pack_voltage_v",
          "battery_pack_current_a",
          "battery_cell_v_min",
          "battery_cell_v_max",
          "battery_cell_t_min_c",
          "battery_cell_t_max_c",
          "battery_contactor_state",
          "charge_power_kw",
          "battery_power_kw",
          "battery_pack_power_kw",
          "hv_power_kw",
          "sdu_udc",
          "sdu_idc",
          "sdu_uaux",
          "battery_level",
          "battery_percent",
          "battery_soc",
          "battery_soc_pct",
          "battery_range_km"
        ];
      }
      if (tab === "Charger") {
        return ["target_charge_pct", "ac_current_limit_a", "digital_pot_pct"];
      }
      return [
        "vehicle_speed_510",
        "lenkwinkel_rb",
        "acceleration",
        "yaw_rate",
        "yaw_rate_sign",
        "brake_sw",
        "handbrake",
        "psm_button_lamp",
        "indicator_left",
        "indicator_right",
        "ambient_c",
        "light_dimmer",
        "prnd_pos"
      ];
    }
    if (state.section === "stopwatch") {
      return TRIP_FIELDS.concat([
        "sdu_uptime",
        "vehicle_speed_510",
        "vref_kmh",
        "battery_power_kw",
        "battery_pack_power_kw",
        "hv_power_kw",
        "sdu_udc",
        "sdu_idc",
        "cluster_acceleration_run_time_s",
        "cluster_acceleration_run_active",
        "cluster_acceleration_0_50_last_s",
        "cluster_acceleration_0_50_best_s",
        "cluster_acceleration_0_100_last_s",
        "cluster_acceleration_0_100_best_s",
        "cluster_acceleration_0_50_valid",
        "cluster_acceleration_0_100_valid"
      ]);
    }
    if (state.section === "styleTest") {
      return [
        "battery_power_kw",
        "battery_pack_power_kw",
        "hv_power_kw",
        "sdu_udc",
        "sdu_idc",
        "battery_level",
        "battery_percent",
        "battery_soc"
      ];
    }
    return [];
  }

  /* Active ECU overrides are shown in the top bar on every page (review U-05). */
  const OVERRIDE_KEYS = ["rpm_override", "coolant_override", "coolant_warning_override", "fuel_override"];

  function overrideActive(live) {
    return OVERRIDE_KEYS.some(function (key) { return live && live[key] === true; });
  }

  function visibleLiveFields() {
    const keys = [
      "stale",
      "sta_ssid",
      "ap_ssid",
      "ap_ip",
      "light_dimmer",            // night mode on every page
      "battery_charging_active", // plug icon in the top bar on every page
      "battery_charge_power_w",
      "battery_plug_connected"
    ].concat(OVERRIDE_KEYS);
    if (state.section === "home") {
      keys.push(
        "battery_level",
        "battery_percent",
        "battery_soc",
        "battery_soc_pct",
        "battery_range_km",
        "battery_range_mi",
        "charge_power_kw",
        "battery_power_kw",
        "battery_pack_power_kw",
        "hv_power_kw",
        "sdu_udc",
        "sdu_idc",
        "charging_active",
        "is_charging",
        "charger_power_kw",
        "target_charge_pct",
        "ac_current_limit_a",
        "digital_pot_pct"
      );
    } else if (state.section === "coolant") {
      keys.push("coolant_fan_level", "coolant_fan_low_output", "coolant_fan_high_output");
    } else if (state.section === "ventilation") {
      keys.push(
        "sdu_idc",
        "charging_active",
        "is_charging",
        "plug_connected",
        "charger_connected",
        "charge_port_connected"
      );
      energyFlowLiveKeys(state.energyFlowLayout).forEach(function (key) {
        keys.push(key);
      });
    } else if (state.section === "flow") {
      window.VcuFlow.keys(currentTab().label).forEach(function (key) {
        keys.push(key);
      });
    } else if (state.section === "ecu" || state.section === "devices") {
      ecuPollKeys().forEach(function (key) {
        keys.push(key);
      });
    } else if (state.section === "vehicle" || state.section === "stopwatch" || state.section === "styleTest") {
      porscheStagePollKeys().forEach(function (key) {
        keys.push(key);
      });
      if (state.section === "vehicle") {
        engineeringSignalKeys(VEHICLE_TAB_PAGES[currentTab().label], porscheStagePollKeys()).forEach(function (key) {
          keys.push(key);
        });
      }
    } else {
      addTabLiveKeys(keys, currentTab());
    }
    return uniqueKeys(keys);
  }

  async function loadEnergyFlowLayout() {
    try {
      const response = await fetch("e/layout.json", { cache: "no-store" });
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      state.energyFlowLayout = await response.json();
      if (state.section === "ventilation") {
        renderView();
      }
    } catch (_) {
      state.energyFlowLayout = null;
    }
  }

  // Night mode (user 2026-12-12): instrument light dimmer 0x520 (wheel on the cluster, 0..100)
  // above the threshold dims all text and accent colours. A missing value keeps the current mode.
  const NIGHT_DIMMER_THRESHOLD = 80;
  function applyNightMode(live) {
    if (!live || isStaleField(live, "light_dimmer")) {
      return;
    }
    const dimmer = Number(live.light_dimmer);
    if (Number.isFinite(dimmer)) {
      document.documentElement.classList.toggle("is-night", dimmer > NIGHT_DIMMER_THRESHOLD);
    }
  }

  async function fetchLiveData() {
    let ok = false;
    try {
      const fields = visibleLiveFields();
      const query = [];
      if (fields.length) {
        query.push("fields=" + encodeURIComponent(fields.join(",")));
      }
      const data = await net.getJson("/api/live" + (query.length ? "?" + query.join("&") : ""));
      mergeLive(data);
      applyNightMode(state.live);
      syncBatteryControlsFromLive(state.live);
      markLiveSuccess();
      appendChartSample();
      ok = true;
    } catch (error) {
      state.failures += 1;
      const message = error && error.message ? error.message : "request failed";
      if (state.failures >= ERROR_AFTER_FAILURES || !state.lastSuccessAt) {
        state.error = message;
      }
    }
    const scrolling = state.touching || Date.now() - state.lastScrollAt < 700 ||
      (state.scrollActiveSince > 0 && Date.now() - state.scrollActiveSince < 3000);
    if (scrolling) {
      state.renderPending = true;  // drawn when the list has settled
    } else if (!(energyFlowEditorEnabled && state.section === "ventilation") && !state.energyFlowEditorDrag) {
      try {
        renderView();
      } catch (error) {
        console.error("render failed", error);
      }
    }
    return ok;
  }

  const livePoller = net.createPoller(fetchLiveData, { intervalMs: 1000, maxIntervalMs: 5000 });

  function bindEngineeringModeGesture() {
    if (!topbarTime) {
      return;
    }
    let timer = null;
    let pointerId = null;
    let longPressFired = false;

    function clearGesture() {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      pointerId = null;
    }

    topbarTime.addEventListener("pointerdown", function (event) {
      clearGesture();
      longPressFired = false;
      pointerId = event.pointerId;
      timer = window.setTimeout(function () {
        timer = null;
        longPressFired = true;
        toggleEngineeringMode();
      }, 1800);
    });

    topbarTime.addEventListener("pointerup", function (event) {
      if (pointerId === event.pointerId) {
        clearGesture();
      }
    });
    topbarTime.addEventListener("click", function (event) {
      if (longPressFired) {
        longPressFired = false;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      state.networkPopupOpen = !state.networkPopupOpen;
      updateTopbarTime();
    });
  topbarTime.addEventListener("pointercancel", clearGesture);
  topbarTime.addEventListener("pointerleave", clearGesture);
    document.addEventListener("click", function (event) {
      if (!state.networkPopupOpen || event.target.closest("#topbarTime")) {
        return;
      }
      state.networkPopupOpen = false;
      updateTopbarTime();
    });
  }

  l1Icons.forEach(function (button) {
    button.addEventListener("click", function () {
      setSection(button.dataset.section || "vehicle");
    });
  });

  valueRows.addEventListener("click", function (event) {
    const chartRow = event.target.closest("tr[data-chart-key]");
    if (chartRow) {
      openMetricChart(chartRow.dataset.chartKey || "");
      return;
    }
    const row = event.target.closest("tr[data-control-key]");
    if (!row) {
      return;
    }
    openBatteryControlModal(row.dataset.controlKey || "");
  });

  valueRows.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    const chartRow = event.target.closest("tr[data-chart-key]");
    if (chartRow) {
      event.preventDefault();
      openMetricChart(chartRow.dataset.chartKey || "");
      return;
    }
    const row = event.target.closest("tr[data-control-key]");
    if (!row) {
      return;
    }
    event.preventDefault();
    openBatteryControlModal(row.dataset.controlKey || "");
  });

  if (metricBoard) {
    metricBoard.addEventListener("click", function (event) {
      const tile = event.target.closest(".metric-tile[data-chart-key]");
      if (!tile) {
        return;
      }
      openMetricChart(tile.dataset.chartKey || "");
    });

    metricBoard.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      const tile = event.target.closest(".metric-tile[data-chart-key]");
      if (!tile) {
        return;
      }
      event.preventDefault();
      openMetricChart(tile.dataset.chartKey || "");
    });
  }

  tabs.forEach(function (button) {
    button.addEventListener("click", function () {
      setTab(Number(button.dataset.tabIndex || "0"));
    });
  });

  bindStyleTestDragScroll();
  bindEnergyFlowEditor();
  bindEngineeringModeGesture();
  loadEnergyFlowLayout();
  renderView();
  window.setInterval(updateTopbarTime, 30000);
  window.setTimeout(hideIntroSplash, INTRO_MAX_MS);
  livePoller.start();
})();
