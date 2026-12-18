/*
 * Stopwatch page (tabs Since start, Total and Acceleration), split out of app.js (issue #52, review A-08).
 * app.js calls window.VcuPages.stopwatch(ui) once and passes the shared helpers; the page uses
 * only what it receives, so its dependencies are visible here.
 */
(function () {
  "use strict";
  window.VcuPages = window.VcuPages || {};
  window.VcuPages.stopwatch = function (ui) {
  const state = ui.state;
  const escapeHtml = ui.escapeHtml;
  const firstNumericField = ui.firstNumericField;
  const porscheValue = ui.porscheValue;
  const porscheLiveNumber = ui.porscheLiveNumber;
  const porscheRows = ui.porscheRows;
  const porscheMenuValue = ui.porscheMenuValue;
  const ecuOptionPopupMarkup = ui.ecuOptionPopupMarkup;
  const currentTab = ui.currentTab;
  const withEngineeringSignals = ui.withEngineeringSignals;

  function porscheStopwatchValue(value, unit) {
    if (value === null || value === undefined || value === "--") {
      return porscheValue("--", unit || "");
    }
    return porscheValue(String(value), unit || "");
  }

  function stopwatchFormattedAccelerationTime(key, validKey, fallback) {
    const live = state.live || {};
    if (validKey && Object.prototype.hasOwnProperty.call(live, validKey) && !live[validKey]) {
      return "--";
    }
    const value = firstNumericField(live, [key]);
    return value === null ? fallback : value.toFixed(2);
  }

  // Trip computer (VCU-REQ-025/-026): "since start" (trip_*) and "total" (trip_total_*, kept in
  // the EEPROM, reset with trip_reset=1). Energy comes from the BMS energy counters (eBoxster#58)
  // and shows "--" until they are on CAN.
  const TRIP_KEYS = ["distance_km", "duration_s", "avg_speed_kmh", "consumption_kwh_100km", "energy_net_kwh", "energy_regen_kwh"];
  const TRIP_FIELDS = TRIP_KEYS.map(function (k) { return "trip_" + k; })
    .concat(TRIP_KEYS.map(function (k) { return "trip_total_" + k; }));

  function tripDuration(field) {
    const seconds = firstNumericField(state.live || {}, [field]);
    return seconds === null ? "--" : Math.floor(seconds / 3600) + ":" + String(Math.floor(seconds / 60) % 60).padStart(2, "0");
  }

  function tripRows(prefix, detail) {
    return [
      { label: "Distance", detail: detail, control: porscheLiveNumber([prefix + "distance_km"], 0, "km") },
      { label: "Driving time", detail: detail, control: porscheValue(tripDuration(prefix + "duration_s"), "h", prefix + "duration_s") },
      { label: "Average speed", detail: detail, control: porscheLiveNumber([prefix + "avg_speed_kmh"], 0, "km/h") },
      { label: "Average consumption", detail: detail, control: porscheLiveNumber([prefix + "consumption_kwh_100km"], 1, "kWh/100km") },
      { label: "Net energy", detail: detail, control: porscheLiveNumber([prefix + "energy_net_kwh"], 2, "kWh") },
      { label: "Energy recuperated", detail: detail, control: porscheLiveNumber([prefix + "energy_regen_kwh"], 2, "kWh") }
    ];
  }

  // Tabs "Since start" and "Total" (user 2026-12-18); reset only on the total tab.
  function porscheStopwatchTripMarkup(total) {
    const popup = state.styleTestPopup || "";
    const resetRow = { label: "Reset total", detail: "Total trip to zero", control: porscheMenuValue("", true),
      menuKey: "opt:trip_reset", active: popup === "opt:trip_reset" };
    const rows = total ? tripRows("trip_total_", "Since reset").concat([resetRow]) : tripRows("trip_", "Since VCU start");
    return "<div class=\"pt-layout pt-layout-drive pt-layout-stopwatch\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("trip", rows)) +
      "</section>" +
      porscheTrackPhoto("trip") +
      (popup === "opt:trip_reset" ? ecuOptionPopupMarkup("trip_reset") : "") +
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

  // Photo beside the stopwatch lists, zoomed on the car (focus = car centre in the image, %).
  const STOPWATCH_PHOTOS = {
    track: { src: "i/track.webp", alt: "Boxster on the race track", focus: "59% 66%", zoom: 1.5 },
    trip: { src: "i/mountain_front.webp", alt: "Boxster on a mountain pass", focus: "53% 68%", zoom: 1 }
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
    return porscheStopwatchTripMarkup(tab === "Total");
  }

  return { TRIP_FIELDS: TRIP_FIELDS, markup: porscheStopwatchMarkup };
  };
})();
