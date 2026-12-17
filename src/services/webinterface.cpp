// Service layer: WiFi (access point + home network) and HTTP server.
// Runs in its own task on core 0; reads params only through snapshots and writes
// them only under the params lock, so it never delays the CAN task noticeably.
#include "webinterface.h"

#include <FS.h>
#include <SPIFFS.h>
#include <WebServer.h>
#include <WiFi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <math.h>
#include <vector>

#include "board.h"
#include "can_page.h"
#include "io_page.h"
#include "canmanager.h"
#include "gvret_bridge.h"
#include "signal_table.h"
#include "status_led.h"
#include "params_lock.h"
#include "persistence.h"
#include "serial_console.h"  // APP_VERSION
#include "trip_computer.h"
#include "cluster_calc.h"
#include "coolant_fan_control.h"
#include <esp_system.h>

#if __has_include("secrets.h")
#include "secrets.h"
#else
#warning "src/secrets.h missing: using secrets.example.h (placeholder credentials)"
#include "secrets.example.h"
#endif

namespace {

constexpr size_t MAX_FIELDS = 256;
// /api/live contract version (issue #51): raise when a field is renamed or removed; the PWA
// checks it against VCU_API_VERSION in pwa/src/js/app.js.
constexpr uint32_t VCU_API_VERSION = 1;
constexpr uint16_t HTTP_PORT = 80;

WebServer server(HTTP_PORT);
bool gFsOk = false;
ParamsSnapshot gSnap;  // only used by the web task

String ipToString(const IPAddress &ip) {
    return String(ip[0]) + "." + String(ip[1]) + "." + String(ip[2]) + "." + String(ip[3]);
}

// ---------------------------------------------------------------- JSON helpers

void appendJsonString(String &out, const char *text) {
    out += '"';
    for (const char *p = text; *p; p++) {
        const char c = *p;
        if (c == '"' || c == '\\') {
            out += '\\';
            out += c;
        } else if ((uint8_t)c < 0x20) {
            char buf[8];
            snprintf(buf, sizeof buf, "\\u%04x", (unsigned)(uint8_t)c);
            out += buf;
        } else {
            out += c;
        }
    }
    out += '"';
}

void appendKey(String &out, const char *key) {
    if (out.length() > 1) {
        out += ',';
    }
    appendJsonString(out, key);
    out += ':';
}

void appendNumber(String &out, double value, uint8_t decimals) {
    if (!isfinite(value)) {
        out += "null";  // never emit nan/inf: they are not valid JSON
        return;
    }
    // Review P-02 (#54): formatted on the stack, no temporary String per number.
    char buf[32];
    snprintf(buf, sizeof buf, "%.*f", (int)decimals, value);
    out += buf;
}

void appendUnsigned(String &out, unsigned long value) {
    char buf[12];
    snprintf(buf, sizeof buf, "%lu", value);
    out += buf;
}

void appendSigned(String &out, long value) {
    char buf[12];
    snprintf(buf, sizeof buf, "%ld", value);
    out += buf;
}

// fields= of /api/live: comma separated names; a name ending in '*' is a prefix ("can*").
// Resolved once per request into a bit mask over kSignals (review P-03): before, every signal
// searched the whole string. The few fields outside the signal table use wants().
struct FieldFilter {
    String raw;
    bool active = false;
    std::vector<uint8_t> signalMask;  // one bit per kSignals entry

    static bool tokenMatches(const char *token, size_t len, const char *key) {
        if (len > 0 && token[len - 1] == '*') {
            return strncmp(key, token, len - 1) == 0;
        }
        return strlen(key) == len && strncmp(key, token, len) == 0;
    }

    bool wants(const char *key) const {
        if (!active) {
            return true;
        }
        const char *p = raw.c_str();
        while (*p) {
            const char *end = strchr(p, ',');
            const size_t len = end ? (size_t)(end - p) : strlen(p);
            if (tokenMatches(p, len, key)) {
                return true;
            }
            p += len + (end ? 1 : 0);
        }
        return false;
    }

    void resolve() {
        signalMask.assign((kSignalCount + 7U) / 8U, 0U);
        for (size_t i = 0; i < kSignalCount; i++) {
            if (wants(kSignals[i].name)) {
                signalMask[i / 8U] |= (uint8_t)(1U << (i % 8U));
            }
        }
    }

    bool wantsSignal(size_t i) const {
        return !active || (signalMask[i / 8U] & (1U << (i % 8U))) != 0;
    }
};

void appendSignalValue(String &out, const SignalDef &def, const uint8_t *base) {
    const double value = readSignal(def, base);
    switch (def.format) {
        case F_BOOL: out += value != 0.0 ? "true" : "false"; break;
        case F_INT: appendSigned(out, (long)lround(value)); break;
        case F_UINT: appendUnsigned(out, (unsigned long)(value < 0 ? 0 : lround(value))); break;
        case F_NUM:
        default: appendNumber(out, value, def.decimals); break;
    }
}

// Review P-02 (#54): one buffer for the whole answer, reserved once and reused (web task only),
// so the heap is not split into 11 KB pieces at 4 requests per second.
String gJson;
String gStale;

const String &buildLiveJson(const FieldFilter &filter, const String &extra) {
    takeSnapshot(gSnap);
    const uint32_t now = millis();
    String &payload = gJson;
    payload.remove(0);
    payload.reserve(12288);
    payload += '{';

    String &stale = gStale;
    stale.remove(0);
    stale.reserve(4096);
    for (size_t i = 0; i < kSignalCount; i++) {
        const SignalDef &def = kSignals[i];
        if (!filter.wantsSignal(i)) {
            continue;
        }
        appendKey(payload, def.name);
        appendSignalValue(payload, def, snapshotGroupBase(gSnap, def.group));
        if (def.rx != RX_NONE) {
            const uint32_t last = gSnap.last_rx_ms[def.rx];
            if (last == 0 || (uint32_t)(now - last) > rxTimeoutMs(def.rx)) {
                if (stale.length()) {
                    stale += ',';
                }
                appendJsonString(stale, def.name);
            }
        }
    }

    const bool staConnected = WiFi.status() == WL_CONNECTED;
    auto addStr = [&](const char *key, const String &value) {
        if (filter.wants(key)) {
            appendKey(payload, key);
            appendJsonString(payload, value.c_str());
        }
    };
    auto addBool = [&](const char *key, bool value) {
        if (filter.wants(key)) {
            appendKey(payload, key);
            payload += value ? "true" : "false";
        }
    };
    auto addUInt = [&](const char *key, uint32_t value) {
        if (filter.wants(key)) {
            appendKey(payload, key);
            appendUnsigned(payload, value);
        }
    };

    addBool("rpm_override", gSnap.ecu_override.engine_speed_active);
    addBool("coolant_override", gSnap.ecu_override.coolant_temp_active);
    addBool("coolant_warning_override", gSnap.ecu_override.coolant_warning_active);
    addBool("fuel_override", gSnap.ecu_override.fuel_active);

    // Network status
    addStr("ap_ssid", VCU_WIFI_AP_SSID);
    addStr("ap_ip", ipToString(WiFi.softAPIP()));
    addUInt("ap_clients", WiFi.softAPgetStationNum());
    addStr("sta_ssid", VCU_WIFI_HOME_SSID);
    addBool("sta_connected", staConnected);
    addStr("sta_ip", staConnected ? ipToString(WiFi.localIP()) : String(""));

    // Version (issue #51): an offline cached PWA compares api_version with its own.
    addStr("fw_version", String(APP_VERSION) + " " + __DATE__);
    addUInt("api_version", VCU_API_VERSION);

    // Diagnostics (CAN manager settings and status: params::can in the signal table)
    addUInt("uptime_ms", now);
    addUInt("reset_reason", (uint32_t)esp_reset_reason());  // esp_reset_reason_t, review B-05
    addUInt("gvret_dropped", gvretBridgeDropped());
    addUInt("free_heap", ESP.getFreeHeap());

    if (filter.wants("stale")) {
        appendKey(payload, "stale");
        payload += '[';
        payload += stale;
        payload += ']';
    }
    payload += extra;
    payload += '}';
    return payload;
}

FieldFilter filterFromRequest() {
    FieldFilter filter;
    if (server.hasArg("fields")) {
        filter.raw = server.arg("fields");
        filter.active = filter.raw.length() > 0;
        if (filter.raw.length() > MAX_FIELDS * 48) {
            filter.raw = "";
            filter.active = false;
        }
    }
    if (filter.active) {
        filter.resolve();
    }
    return filter;
}

void sendJson(int status, const String &body) {
    server.sendHeader("Cache-Control", "no-store");
    server.send(status, "application/json", body);
}

void sendLive(const String &extra = String()) {
    sendJson(200, buildLiveJson(filterFromRequest(), extra));
}

String rejectedJson(const String &rejected) {
    if (rejected.length() == 0) {
        return String();
    }
    return String(",\"rejected\":[") + rejected + "]";
}

void addRejected(String &rejected, const String &key) {
    if (rejected.length()) {
        rejected += ',';
    }
    appendJsonString(rejected, key.c_str());
}

bool parseLevel(const String &text, long lo, long hi, long &out) {
    double v;
    if (!parseSignalNumber(text, v)) {
        return false;
    }
    out = lround(v);
    if (out < lo) {
        out = lo;
    }
    if (out > hi) {
        out = hi;
    }
    return true;
}

// Override fields: "auto" (or empty) releases the override.
bool setOverride(uint8_t flag, const String &text) {
    params::EcuOverrides &o = params::ecu_override;
    const bool release = text.length() == 0 || text.equalsIgnoreCase("auto");
    double number = 0;
    bool flagValue = false;
    if (!release) {
        if (flag == OVR_COOLANT_WARNING) {
            if (!parseSignalBool(text, flagValue)) {
                return false;
            }
        } else if (!parseSignalNumber(text, number) || fabs(number) > 1.0e7) {
            return false;
        }
    }
    switch (flag) {
        case OVR_ENGINE_SPEED:
            o.engine_speed_active = !release;
            o.engine_speed_rpm = (float)number;
            return true;
        case OVR_COOLANT_TEMP:
            o.coolant_temp_active = !release;
            o.coolant_temp_c = (float)number;
            return true;
        case OVR_COOLANT_WARNING:
            o.coolant_warning_active = !release;
            o.coolant_warning = flagValue;
            return true;
        case OVR_FUEL:
            if (number < 0) {
                return false;
            }
            o.fuel_active = !release;
            o.fuel_ul = (uint32_t)lround(number);
            return true;
        default:
            return false;
    }
}

// ---------------------------------------------------------------- API handlers

void handleLive() {
    sendLive();
}

void handleSignals() {
    String body;
    body.reserve(kSignalCount * 80);
    body += "{\"timeout_ms\":";
    body += String((unsigned long)RX_TIMEOUT_MS);
    body += ",\"signals\":[";
    for (size_t i = 0; i < kSignalCount; i++) {
        const SignalDef &def = kSignals[i];
        if (i) {
            body += ',';
        }
        body += "{\"name\":";
        appendJsonString(body, def.name);
        body += ",\"type\":\"";
        body += sigStorageName(def.storage);
        body += "\",\"group\":\"";
        body += sigGroupName(def.group);
        body += "\",\"source\":";
        body += def.rx == RX_NONE ? "\"vcu\"" : "\"can\"";
        body += ",\"writable\":";
        body += (def.flags & (W_ECU | OVR_ANY)) ? "\"set-ecu\"" : "false";
        body += '}';
    }
    body += "]}";
    sendJson(200, body);
}

// Write requests need POST plus this header: a foreign web page opened on a device in the
// WLAN cannot set values with a plain link or image (review B-08).
bool writeAllowed() {
    if (server.header("X-VCU") == "1") {
        return true;
    }
    sendJson(403, "{\"error\":\"POST with header X-VCU: 1 required\"}");
    return false;
}

// Caller holds the params lock: compute the effective fan level now, so the response already
// reports it; the relays follow within 100 ms (updateOutputs in main.cpp, review B-10).
void refreshOutputState() {
    coolantFanAutoUpdate(millis());
}

// /api/set: charging parameters, actuators and legacy ECU shortcuts.
void handleSet() {
    if (!writeAllowed()) {
        return;
    }
    String rejected;
    bool outputs = false;
    {
        ParamsGuard guard;
        for (int i = 0; i < server.args(); i++) {
            const String key = server.argName(i);
            const String value = server.arg(i);
            long level = 0;
            if (key == "fields") {
                continue;
            } else if (key == "target_charge_pct" && parseLevel(value, 50, 100, level)) {
                params::charging.target_charge_pct = (uint8_t)level;
            } else if (key == "ac_current_limit_a" && parseLevel(value, 6, 32, level)) {
                params::charging.ac_current_limit_a = (uint8_t)level;
            } else if (key == "heater_request" && parseLevel(value, 0, 1, level)) {
                params::heater.heater_request = level != 0;  // sent in 0x43A every 100 ms
            } else if (key == "trip_reset" && value == "1") {
                tripRequestReset();  // total trip to 0, saved at once (VCU-REQ-025)
            } else if (key == "charge_plug_override" && parseLevel(value, 0, 1, level)) {
                params::panel.charge_plug_override = level != 0;  // 0x43A bit 1 (VCU-REQ-024)
            } else if (key == "digital_pot_pct" && parseLevel(value, 0, 100, level)) {
                params::digipot.digipot_pct = (uint8_t)level;
                outputs = true;
            } else if (key == "coolant_fan_level" && parseLevel(value, 0, 2, level)) {
                // A manual level switches the fan to manual mode.
                params::fan.fan_level_manual = (uint8_t)level;
                params::fan.fan_mode = params::FAN_MODE_MANUAL;
                outputs = true;
            } else if (key == "coolant_fan_mode" && (value == "auto" || value == "1")) {
                params::fan.fan_mode = params::FAN_MODE_AUTO;
                outputs = true;
            } else if (key == "coolant_fan_mode" && (value == "manual" || value == "0")) {
                params::fan.fan_mode = params::FAN_MODE_MANUAL;
                outputs = true;
            } else if (key == "reset_best_times" && value == "1") {
                clusterResetBestTimes();  // review B-04
            } else if (key == "reset_calibration" && value == "1") {
                clusterResetCalibration();  // needle and critical temperatures to the defaults
            } else {
                addRejected(rejected, key);
            }
        }
        if (outputs) {
            refreshOutputState();
        }
    }
    sendLive(rejectedJson(rejected));
}

// /api/set-ecu: every signal of the table marked writable.
void handleSetEcu() {
    if (!writeAllowed()) {
        return;
    }
    String rejected;
    bool outputs = false;
    {
        ParamsGuard guard;
        for (int i = 0; i < server.args(); i++) {
            const String key = server.argName(i);
            if (key == "fields") {
                continue;
            }
            const String value = server.arg(i);
            const SignalDef *def = findSignal(key.c_str());
            bool ok = false;
            if (def != nullptr && (def->flags & OVR_ANY)) {
                ok = setOverride(def->flags & OVR_ANY, value);
            } else if (def != nullptr && (def->flags & W_ECU)) {
                ok = writeSignal(*def, value);
            } else if (key == "digital_pot_pct" || key == "coolant_fan_level") {
                long level = 0;
                const bool pot = key == "digital_pot_pct";
                ok = parseLevel(value, 0, pot ? 100 : 2, level);
                if (ok && pot) {
                    params::digipot.digipot_pct = (uint8_t)level;
                } else if (ok) {
                    params::fan.fan_level_manual = (uint8_t)level;
                    params::fan.fan_mode = params::FAN_MODE_MANUAL;
                }
                outputs = outputs || ok;
            }
            if (!ok) {
                addRejected(rejected, key);
            }
        }
        if (outputs) {
            refreshOutputState();
        }
    }
    sendLive(rejectedJson(rejected));
}

// ---------------------------------------------------------------- static files (PWA)

const char *contentTypeFor(const String &path) {
    if (path.endsWith(".html")) return "text/html; charset=utf-8";
    if (path.endsWith(".css")) return "text/css";
    if (path.endsWith(".js")) return "application/javascript";
    if (path.endsWith(".json")) return "application/json";
    if (path.endsWith(".svg")) return "image/svg+xml";
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".webp")) return "image/webp";
    if (path.endsWith(".jpg")) return "image/jpeg";
    if (path.endsWith(".ico")) return "image/x-icon";
    return "application/octet-stream";
}

// Serves pwa/dist from SPIFFS: x.js -> x.js.gz with Content-Encoding gzip.
bool serveStaticFile(String path) {
    if (!gFsOk || path.indexOf("..") >= 0 || path.length() > 40) {
        return false;
    }
    if (path.endsWith("/")) {
        path += "index.html";
    }
    String stored = path;
    if (!SPIFFS.exists(stored)) {
        stored = path + ".gz";
        if (!SPIFFS.exists(stored)) {
            return false;
        }
    }
    File file = SPIFFS.open(stored, FILE_READ);
    if (!file) {
        return false;
    }
    // Assets are referenced with a content hash (?v=...) by pwa/tools/build.py: cache them
    // for a year. index.html, sw.js and manifest.json must revalidate after an update.
    const bool shell = path.endsWith(".html") || path.endsWith("sw.js") || path.endsWith("manifest.json");
    const char *cache = shell ? "no-cache" : server.hasArg("v") ? "public, max-age=31536000, immutable" : "max-age=300";
    server.sendHeader("Cache-Control", cache);
    server.streamFile(file, contentTypeFor(path));
    file.close();
    return true;
}

void handleNotFound() {
    if (server.method() == HTTP_GET && serveStaticFile(server.uri())) {
        return;
    }
    server.send(404, "text/plain", "Not found");
}

// ---------------------------------------------------------------- task

void startWifi();
void startServer();

// LED colour (review U-06): red = CAN1 down or ECU frames not sent, yellow = CAN0/CAN2 down or
// bus-off or no data from vehicle, inverter or BMS, green = all fine.
LedColor ledStatus(uint32_t now) {
    static uint32_t lastTxFailed = 0;
    ParamsGuard guard;
    const params::CanManagerSignals &c = params::can;
    const bool txFailed = c.ecu_tx_failed != lastTxFailed;
    lastTxFailed = c.ecu_tx_failed;
    if (!c.can1.up || c.can1.bus_off || txFailed) {
        return LED_RED;
    }
    if (!c.can0.up || !c.can2.up || c.can0.bus_off || c.can2.bus_off || !rxFresh(RX_VEH_1A0, now) ||
        !rxFresh(RX_SDU_500, now) || !rxFresh(RX_BMS_41A, now)) {
        return LED_YELLOW;
    }
    return LED_GREEN;
}

// Home network (review B-09): the ESP32 shares one radio between access point and station; a
// permanent search disturbs the access point in the car. After 3 failed tries search only every
// 5 min and never while a client uses the access point.
void serviceHomeNetwork(uint32_t now, bool connected) {
    static uint32_t lastTry = 0;
    static uint8_t fails = 0;
    if (strlen(VCU_WIFI_HOME_SSID) == 0) {
        return;
    }
    if (connected) {
        fails = 0;
        lastTry = now;
        return;
    }
    const uint32_t interval = fails < 3 ? 20000U : 300000U;
    if (now - lastTry < interval || (fails >= 3 && WiFi.softAPgetStationNum() > 0)) {
        return;
    }
    lastTry = now;
    if (fails < 255) {
        fails++;
    }
    WiFi.disconnect(false);
    WiFi.begin(VCU_WIFI_HOME_SSID, VCU_WIFI_HOME_PASSWORD);  // non-blocking, one attempt
}

void webTask(void *) {
    // WiFi, file system and server start here, not in setup(): CAN reception and the ECU
    // emulation run while WiFi is still coming up.
    startWifi();
    startServer();
    uint32_t lastLed = 0;
    uint32_t lastDiag = 0;
    bool ledOn = false;
    bool staWasConnected = false;
    for (;;) {
        server.handleClient();
        gvretBridgeService();
        const uint32_t now = millis();
        persistenceService(now);
        tripService(now);  // total trip to the EEPROM (VCU-REQ-025)
        const bool staConnected = WiFi.status() == WL_CONNECTED;
        if (staConnected != staWasConnected) {  // log home network connect / loss once
            staWasConnected = staConnected;
            webinterfaceLogWifiStatus();
        }
        serviceHomeNetwork(now, staConnected);
        if (now - lastDiag >= 1000U) {  // one diagnostic line per second on COM10
            lastDiag = now;
            canManagerLogStatus();
        }
        if (now - lastLed >= 500U) {  // VCU-REQ-019: 1 Hz blink at 10 %, colour = state (U-06)
            lastLed = now;
            ledOn = !ledOn;
            FastLED.setBrightness((uint8_t)((255U * 10U) / 100U));
            if (ledOn) {
                fastled(ledStatus(now));
            } else {
                fastledOff();
            }
        }
        vTaskDelay(pdMS_TO_TICKS(2));
    }
}

// Last home network disconnect reason (wifi_err_reason_t, e.g. 201 no AP found,
// 15 handshake timeout / wrong password); set by the WiFi event task.
volatile uint8_t gStaReason = 0;

void startWifi() {
    WiFi.persistent(false);
    WiFi.onEvent(
        [](WiFiEvent_t, WiFiEventInfo_t info) {
            const uint8_t reason = info.wifi_sta_disconnected.reason;
            if (reason != gStaReason) {  // log changes only, retries repeat the same reason
                gStaReason = reason;
                VCU_LOG("[WIFI] home disconnected, reason %u (%s)\n", reason,
                        WiFi.disconnectReasonName((wifi_err_reason_t)reason));
            }
        },
        ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
    WiFi.mode(WIFI_AP_STA);
    WiFi.setHostname("eboxster-vcu");
    // 8.5 dBm instead of full power (19.5 dBm): at full power the home network failed with handshake
    // timeouts (reasons 15/4/2) at -56 dBm; with 8.5 dBm it connects at once (bench 2026-11-10).
    WiFi.setTxPower(WIFI_POWER_8_5dBm);
    const bool apOk = WiFi.softAP(VCU_WIFI_AP_SSID, VCU_WIFI_AP_PASSWORD);
    VCU_LOG("[WEB] AP %s %s ip=%s\n", VCU_WIFI_AP_SSID, apOk ? "up" : "FAILED", ipToString(WiFi.softAPIP()).c_str());
    if (strlen(VCU_WIFI_HOME_SSID) > 0) {
        WiFi.setAutoReconnect(false);  // retries: serviceHomeNetwork() (review B-09)
        WiFi.begin(VCU_WIFI_HOME_SSID, VCU_WIFI_HOME_PASSWORD);  // non-blocking
    }
}

void startServer() {
    gFsOk = SPIFFS.begin(false);
    VCU_LOG("[WEB] SPIFFS %s\n", gFsOk ? "ok" : "FAILED (run uploadfs)");

    server.on("/api/live", HTTP_GET, handleLive);
    server.on("/api/signals", HTTP_GET, handleSignals);
    server.on("/api/set", HTTP_POST, handleSet);  // POST + X-VCU header (review B-08)
    server.on("/api/set-ecu", HTTP_POST, handleSetEcu);
    const char *headers[] = {"X-VCU"};
    server.collectHeaders(headers, 1);
    server.on("/can", HTTP_GET, [] {  // CAN test page (can_page.h), independent of SPIFFS
        server.sendHeader("Cache-Control", "no-cache");
        server.send_P(200, "text/html", kCanPageHtml);
    });
    server.on("/io", HTTP_GET, [] {  // output test page (io_page.h)
        server.sendHeader("Cache-Control", "no-cache");
        server.send_P(200, "text/html", kIoPageHtml);
    });
    server.onNotFound(handleNotFound);
    server.begin();
}

}  // namespace

void webinterfaceLogWifiStatus() {
    const bool staConnected = WiFi.status() == WL_CONNECTED;
    VCU_LOG("[WIFI] ap=%s ip=%s clients=%u | home=%s %s ip=%s rssi=%d last_reason=%u host=eboxster-vcu\n",
            VCU_WIFI_AP_SSID, ipToString(WiFi.softAPIP()).c_str(), (unsigned)WiFi.softAPgetStationNum(),
            VCU_WIFI_HOME_SSID, staConnected ? "connected" : "not connected",
            staConnected ? ipToString(WiFi.localIP()).c_str() : "-", staConnected ? (int)WiFi.RSSI() : 0,
            (unsigned)gStaReason);
}

void webinterfaceLogWifiScan() {
    int n = WiFi.scanNetworks(false, true);
    for (int retry = 0; n < 0 && retry < 10; retry++) {  // busy while the home network connects
        delay(300);
        n = WiFi.scanNetworks(false, true);
    }
    VCU_LOG("[WIFI] scan: %d networks, AP channel %d\n", n, (int)WiFi.channel());
    for (int i = 0; i < n; i++) {
        const bool home = WiFi.SSID(i) == VCU_WIFI_HOME_SSID;
        VCU_LOG("[WIFI]  %s%-32s rssi %4d ch %2d auth %d bssid %s\n", home ? "* " : "  ", WiFi.SSID(i).c_str(),
                (int)WiFi.RSSI(i), (int)WiFi.channel(i), (int)WiFi.encryptionType(i), WiFi.BSSIDstr(i).c_str());
    }
    WiFi.scanDelete();
}

void webinterfaceBegin(uint8_t priority) {
    xTaskCreatePinnedToCore(webTask, "vcu_web", 12288, nullptr, priority, nullptr, 0);
}
