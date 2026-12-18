// Service layer: WiFi (access point + home network) and HTTP server.
// The service task (core 0) runs WiFi, GVRET, persistence, trip and LED; the HTTP server is
// ESP-IDF esp_http_server with its own task on core 0 (issue #48, VCU-DEC-023): several
// connections at once, a silent or slow client no longer blocks the others. Both read params
// only through snapshots and write them only under the params lock.
#include "webinterface.h"

#include <FS.h>
#include <SPIFFS.h>
#include <esp_http_server.h>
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
constexpr uint32_t VCU_API_VERSION = 2;  // 2: wheel speeds renamed (2026-12-18)
constexpr uint16_t HTTP_PORT = 80;
constexpr uint16_t HTTP_MAX_SOCKETS = 7;      // of CONFIG_LWIP_MAX_SOCKETS 16; oldest is purged
constexpr uint16_t HTTP_RECV_TIMEOUT_S = 2;   // a started request that stalls is dropped after 2 s
constexpr uint16_t HTTP_SEND_TIMEOUT_S = 3;

httpd_handle_t gServer = nullptr;
uint8_t gWebPriority = 1;
bool gFsOk = false;
// Used only inside the server task (handlers run one after the other there).
ParamsSnapshot gSnap;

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
    addStr("fw_version", firmwareVersion());  // version, git commit, build date (issue #16)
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
    // extra starts with ',' ("rejected"): drop it when fields= matched nothing ("{," is not JSON)
    payload += payload.length() == 1 && extra.startsWith(",") ? extra.substring(1) : extra;
    payload += '}';
    return payload;
}

// ---------------------------------------------------------------- request helpers

// Decoded query arguments of a request, in order (application/x-www-form-urlencoded).
struct Query {
    std::vector<std::pair<String, String>> items;

    const String *get(const char *key) const {
        for (const auto &item : items) {
            if (item.first == key) {
                return &item.second;
            }
        }
        return nullptr;
    }
};

int hexValue(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

String urlDecode(const char *p, size_t len) {
    String out;
    out.reserve(len);
    for (size_t i = 0; i < len; i++) {
        const char c = p[i];
        if (c == '+') {
            out += ' ';
        } else if (c == '%' && i + 2 < len && hexValue(p[i + 1]) >= 0 && hexValue(p[i + 2]) >= 0) {
            out += (char)(hexValue(p[i + 1]) * 16 + hexValue(p[i + 2]));
            i += 2;
        } else {
            out += c;
        }
    }
    return out;
}

// "a=1&b=2" (no leading '?').
Query parseQueryString(const char *p) {
    Query q;
    while (*p) {
        const char *end = strchr(p, '&');
        const size_t len = end ? (size_t)(end - p) : strlen(p);
        const char *eq = (const char *)memchr(p, '=', len);
        if (len > 0) {
            const size_t keyLen = eq ? (size_t)(eq - p) : len;
            q.items.emplace_back(urlDecode(p, keyLen), eq ? urlDecode(eq + 1, len - keyLen - 1) : String());
        }
        p += len + (end ? 1 : 0);
    }
    return q;
}

Query parseQuery(httpd_req_t *req) {
    const char *p = strchr(req->uri, '?');
    return p ? parseQueryString(p + 1) : Query();
}

// Path of the request without the query.
String requestPath(httpd_req_t *req) {
    const char *q = strchr(req->uri, '?');
    return q ? String(req->uri).substring(0, q - req->uri) : String(req->uri);
}

FieldFilter filterFromQuery(const Query &query) {
    FieldFilter filter;
    if (const String *fields = query.get("fields")) {
        filter.raw = *fields;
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

esp_err_t sendJson(httpd_req_t *req, const char *status, const String &body) {
    httpd_resp_set_status(req, status);
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Cache-Control", "no-store");
    return httpd_resp_send(req, body.c_str(), body.length());
}

esp_err_t sendLive(httpd_req_t *req, const Query &query, const String &extra = String()) {
    return sendJson(req, HTTPD_200, buildLiveJson(filterFromQuery(query), extra));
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

esp_err_t handleLive(httpd_req_t *req) {
    return sendLive(req, parseQuery(req));
}

esp_err_t handleSignals(httpd_req_t *req) {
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
    return sendJson(req, HTTPD_200, body);
}

// Write requests need POST plus this header: a foreign web page opened on a device in the
// WLAN cannot set values with a plain link or image (review B-08).
bool writeAllowed(httpd_req_t *req) {
    char value[4] = {0};
    if (httpd_req_get_hdr_value_str(req, "X-VCU", value, sizeof value) == ESP_OK && strcmp(value, "1") == 0) {
        return true;
    }
    sendJson(req, "403 Forbidden", "{\"error\":\"POST with header X-VCU: 1 required\"}");
    return false;
}

// Caller holds the params lock: compute the effective fan level now, so the response already
// reports it; the relays follow within 100 ms (updateOutputs in main.cpp, review B-10).
void refreshOutputState() {
    coolantFanAutoUpdate(millis());
}

// /api/set: charging parameters, actuators and legacy ECU shortcuts.
esp_err_t handleSet(httpd_req_t *req) {
    if (!writeAllowed(req)) {
        return ESP_OK;
    }
    const Query query = parseQuery(req);
    String rejected;
    bool outputs = false;
    {
        ParamsGuard guard;
        for (const auto &item : query.items) {
            const String &key = item.first;
            const String &value = item.second;
            long level = 0;
            if (key == "fields") {
                continue;
            } else if (key == "target_charge_pct" && parseLevel(value, 50, 100, level)) {
                params::charging.target_charge_pct = (uint8_t)level;
            } else if (key == "ac_current_limit_a" && parseLevel(value, 6, 32, level)) {
                params::charging.ac_current_limit_a = (uint8_t)level;
            } else if (key == "heater_request" && parseLevel(value, 0, 1, level)) {
                params::heater.heater_request = level != 0;  // sent in 0x43A every 100 ms
            } else if (key == "clock_epoch" && parseLevel(value, 1600000000L, 2147483647L, level)) {
                faultSetClock((uint32_t)level, millis());  // wall clock of the radio (issue #61)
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
    return sendLive(req, query, rejectedJson(rejected));
}

// /api/set-ecu: every signal of the table marked writable.
esp_err_t handleSetEcu(httpd_req_t *req) {
    if (!writeAllowed(req)) {
        return ESP_OK;
    }
    const Query query = parseQuery(req);
    String rejected;
    bool outputs = false;
    {
        ParamsGuard guard;
        for (const auto &item : query.items) {
            const String &key = item.first;
            if (key == "fields") {
                continue;
            }
            const String &value = item.second;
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
    return sendLive(req, query, rejectedJson(rejected));
}

// ---------------------------------------------------------------- fault log (issue #61)

// GET /api/faults: {"boot":N,"uptime_s":..,"clock_set":bool,"entries":[...]}, newest first.
esp_err_t handleFaults(httpd_req_t *req) {
    static FaultRecord records[kFaultSlots];  // server task only
    static bool active[kFaultSlots];
    const size_t n = faultLogCopy(records, active, kFaultSlots);
    uint16_t boot;
    bool clockSet;
    {
        ParamsGuard guard;
        boot = params::faults.fault_boot;
        clockSet = params::faults.fault_clock_set;
    }
    String body;
    body.reserve(256 + n * 360);
    body += "{\"boot\":";
    appendUnsigned(body, boot);
    body += ",\"uptime_s\":";
    appendUnsigned(body, millis() / 1000U);
    body += ",\"clock_set\":";
    body += clockSet ? "true" : "false";
    body += ",\"entries\":[";
    for (size_t i = 0; i < n; ++i) {
        const FaultRecord &r = records[i];
        if (i) {
            body += ',';
        }
        body += "{\"seq\":";
        appendUnsigned(body, r.seq);
        body += ",\"code\":";
        appendUnsigned(body, r.code);
        body += ",\"severity\":";
        body += r.severity == FAULT_SEVERITY_FAULT ? "\"fault\"" : "\"warning\"";
        body += ",\"active\":";
        body += active[i] ? "true" : "false";
        body += ",\"count\":";
        appendUnsigned(body, r.count);
        body += ",\"boot\":";
        appendUnsigned(body, r.boot);
        body += ",\"first_s\":";
        appendUnsigned(body, r.first_s);
        body += ",\"last_s\":";
        appendUnsigned(body, r.last_s);
        body += ",\"epoch\":";
        appendUnsigned(body, r.epoch);
        body += ",\"detail\":";
        appendUnsigned(body, r.detail);
        body += ",\"ff\":{\"vehicle_state\":";
        appendUnsigned(body, r.vehicle_state);
        body += ",\"speed_kmh\":";
        appendNumber(body, r.speed_x10 / 10.0, 1);
        body += ",\"soc_pct\":";
        appendNumber(body, r.soc_x10 / 10.0, 1);
        body += ",\"pack_v\":";
        appendNumber(body, r.pack_v_x10 / 10.0, 1);
        body += ",\"pack_a\":";
        appendNumber(body, r.pack_a_x10 / 10.0, 1);
        body += ",\"cell_v_min\":";
        appendNumber(body, r.cell_v_min_mv / 1000.0, 3);
        body += ",\"cell_v_max\":";
        appendNumber(body, r.cell_v_max_mv / 1000.0, 3);
        body += ",\"cell_t_min_c\":";
        appendSigned(body, r.cell_t_min_c);
        body += ",\"cell_t_max_c\":";
        appendSigned(body, r.cell_t_max_c);
        body += ",\"tmphs_c\":";
        appendSigned(body, r.tmphs_c);
        body += ",\"tmpm_c\":";
        appendSigned(body, r.tmpm_c);
        body += ",\"udc_v\":";
        appendNumber(body, r.udc_x10 / 10.0, 1);
        body += ",\"total_km\":";
        appendNumber(body, r.total_km, 1);
        body += "}}";
    }
    body += "]}";
    return sendJson(req, HTTPD_200, body);
}

// POST /api/faults-clear with X-VCU: 1 (cleared by the service task within 100 ms).
esp_err_t handleFaultsClear(httpd_req_t *req) {
    if (!writeAllowed(req)) {
        return ESP_OK;
    }
    {
        ParamsGuard guard;
        faultRequestClear();
    }
    return sendJson(req, HTTPD_200, "{\"ok\":true}");
}

// ---------------------------------------------------------------- live push (WebSocket /ws)
// Issue #56 (VCU-DEC-023): the client sends "fields=a,b&period=250" as a text frame; the VCU
// then sends the same JSON as /api/live?fields=... every period until the socket closes or a
// new subscription arrives. Handlers and pushes run in the server task (httpd_queue_work), so
// gSnap and gJson stay single-task.

struct WsClient {
    int fd = -1;
    FieldFilter filter;
    uint16_t periodMs = 250;
    uint32_t lastSentMs = 0;
};

WsClient gWs[HTTP_MAX_SOCKETS];          // server task only
volatile bool gWsActive = false;         // any subscriber (read by the service task)
volatile bool gWsPushQueued = false;     // one push job in the server queue at most
constexpr size_t WS_MAX_MESSAGE = 8192;

void wsUpdateActive() {
    bool any = false;
    for (const WsClient &c : gWs) {
        any = any || c.fd >= 0;
    }
    gWsActive = any;
}

esp_err_t handleWs(httpd_req_t *req) {
    if (req->method == HTTP_GET) {
        return ESP_OK;  // handshake done; the subscription follows as the first text frame
    }
    httpd_ws_frame_t frame = {};
    if (httpd_ws_recv_frame(req, &frame, 0) != ESP_OK) {
        return ESP_FAIL;
    }
    if (frame.len > WS_MAX_MESSAGE) {
        return ESP_FAIL;  // closes the socket
    }
    std::vector<uint8_t> buf(frame.len + 1, 0);
    frame.payload = buf.data();
    if (frame.len > 0 && httpd_ws_recv_frame(req, &frame, frame.len) != ESP_OK) {
        return ESP_FAIL;
    }
    if (frame.type != HTTPD_WS_TYPE_TEXT) {
        return ESP_OK;
    }
    const int fd = httpd_req_to_sockfd(req);
    WsClient *slot = nullptr;
    for (WsClient &c : gWs) {
        if (c.fd == fd) {
            slot = &c;
            break;
        }
    }
    for (WsClient &c : gWs) {
        if (slot == nullptr && (c.fd < 0 || httpd_ws_get_fd_info(req->handle, c.fd) != HTTPD_WS_CLIENT_WEBSOCKET)) {
            slot = &c;
        }
    }
    if (slot == nullptr) {
        return ESP_FAIL;
    }
    const Query query = parseQueryString((const char *)buf.data());
    long period = 250;
    if (const String *text = query.get("period")) {
        period = text->toInt();
    }
    slot->fd = fd;
    slot->filter = filterFromQuery(query);
    slot->periodMs = (uint16_t)constrain(period, 100L, 5000L);
    slot->lastSentMs = millis() - slot->periodMs;  // first frame with the next push
    wsUpdateActive();
    return ESP_OK;
}

void wsPushWork(void *) {
    gWsPushQueued = false;
    const uint32_t now = millis();
    for (WsClient &c : gWs) {
        if (c.fd < 0) {
            continue;
        }
        if (httpd_ws_get_fd_info(gServer, c.fd) != HTTPD_WS_CLIENT_WEBSOCKET) {
            c.fd = -1;  // closed (the fd may already belong to a new HTTP connection)
            continue;
        }
        if (now - c.lastSentMs < c.periodMs) {
            continue;
        }
        c.lastSentMs = now;
        const String &json = buildLiveJson(c.filter, String());
        httpd_ws_frame_t frame = {};
        frame.type = HTTPD_WS_TYPE_TEXT;
        frame.final = true;
        frame.payload = (uint8_t *)json.c_str();
        frame.len = json.length();
        if (httpd_ws_send_frame_async(gServer, c.fd, &frame) != ESP_OK) {
            httpd_sess_trigger_close(gServer, c.fd);
            c.fd = -1;
        }
    }
    wsUpdateActive();
}

// Service task, every pass: queue one push job while someone is subscribed.
void wsService() {
    if (gServer != nullptr && gWsActive && !gWsPushQueued) {
        gWsPushQueued = true;
        if (httpd_queue_work(gServer, wsPushWork, nullptr) != ESP_OK) {
            gWsPushQueued = false;
        }
    }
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

// Serves pwa/dist from SPIFFS: x.js -> x.js.gz with Content-Encoding gzip, in chunks.
bool serveStaticFile(httpd_req_t *req, String path) {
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
    const char *cache = shell ? "no-cache" : parseQuery(req).get("v") ? "public, max-age=31536000, immutable" : "max-age=300";
    httpd_resp_set_type(req, contentTypeFor(path));
    httpd_resp_set_hdr(req, "Cache-Control", cache);
    if (stored.endsWith(".gz")) {
        httpd_resp_set_hdr(req, "Content-Encoding", "gzip");
    }
    static char chunk[4096];  // server task only
    bool ok = true;
    for (;;) {
        const size_t n = file.read((uint8_t *)chunk, sizeof chunk);
        if (n == 0) {
            break;
        }
        if (httpd_resp_send_chunk(req, chunk, n) != ESP_OK) {
            ok = false;  // client gone: abort, the server closes the socket
            break;
        }
    }
    file.close();
    if (ok) {
        httpd_resp_send_chunk(req, nullptr, 0);
    }
    return true;
}

// GET for every other path: PWA files from SPIFFS, else 404.
esp_err_t handleStatic(httpd_req_t *req) {
    if (serveStaticFile(req, requestPath(req))) {
        return ESP_OK;
    }
    httpd_resp_set_status(req, HTTPD_404);
    httpd_resp_set_type(req, "text/plain");
    return httpd_resp_send(req, "Not found", HTTPD_RESP_USE_STRLEN);
}

esp_err_t sendPage(httpd_req_t *req, const char *html) {
    httpd_resp_set_type(req, "text/html");
    httpd_resp_set_hdr(req, "Cache-Control", "no-cache");
    return httpd_resp_send(req, html, HTTPD_RESP_USE_STRLEN);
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
        wsService();  // live push (issue #56)
        gvretBridgeService();
        const uint32_t now = millis();
        persistenceService(now);
        tripService(now);  // total trip to the EEPROM (VCU-REQ-025)
        faultService(now);  // fault log (issue #61, VCU-REQ-027)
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

    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.server_port = HTTP_PORT;
    config.core_id = 0;
    config.task_priority = gWebPriority;
    config.stack_size = 10240;
    config.max_open_sockets = HTTP_MAX_SOCKETS;
    config.lru_purge_enable = true;  // a new client closes the longest unused connection
    config.recv_wait_timeout = HTTP_RECV_TIMEOUT_S;
    config.send_wait_timeout = HTTP_SEND_TIMEOUT_S;
    config.max_uri_handlers = 10;
    config.uri_match_fn = httpd_uri_match_wildcard;
    if (httpd_start(&gServer, &config) != ESP_OK) {
        VCU_LOG("[WEB] HTTP server FAILED\n");
        return;
    }
    // First match wins: the specific paths before the wildcard for the PWA files.
    const httpd_uri_t handlers[] = {
        {"/api/live", HTTP_GET, handleLive, nullptr},
        {"/api/signals", HTTP_GET, handleSignals, nullptr},
        {"/api/set", HTTP_POST, handleSet, nullptr},  // POST + X-VCU header (review B-08)
        {"/api/set-ecu", HTTP_POST, handleSetEcu, nullptr},
        {"/api/faults", HTTP_GET, handleFaults, nullptr},             // fault log (issue #61)
        {"/api/faults-clear", HTTP_POST, handleFaultsClear, nullptr},
        {"/can", HTTP_GET, [](httpd_req_t *req) { return sendPage(req, kCanPageHtml); }, nullptr},  // can_page.h
        {"/io", HTTP_GET, [](httpd_req_t *req) { return sendPage(req, kIoPageHtml); }, nullptr},    // io_page.h
        {"/*", HTTP_GET, handleStatic, nullptr},
    };
    httpd_uri_t ws = {"/ws", HTTP_GET, handleWs, nullptr};
    ws.is_websocket = true;
    httpd_register_uri_handler(gServer, &ws);  // live push (issue #56), before the wildcard
    for (const httpd_uri_t &h : handlers) {
        httpd_register_uri_handler(gServer, &h);
    }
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
    gWebPriority = priority;
    xTaskCreatePinnedToCore(webTask, "vcu_web", 12288, nullptr, priority, nullptr, 0);
}
