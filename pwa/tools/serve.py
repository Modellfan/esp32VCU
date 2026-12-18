#!/usr/bin/env python3
"""Serve the PWA like the VCU does, plus a mock /api with fault injection.

Static files behave like the ESP32 WebServer + SPIFFS:
  `x.js` missing but `x.js.gz` present -> serve the .gz with Content-Encoding gzip,
  directory requests -> index.html.

Mock API: /api/live, /api/signals, /api/set, /api/set-ecu, /api/set-cluster (dynamic values from
pwa/tools/mock_api.py). Test control endpoints (not on the VCU):
  GET /__test/fault?mode=<mode>&delay_ms=<n>   modes: ok, down, slow, http500, badjson,
        array, empty, garbage, stale_set, static_down, all_down
  GET /__test/ws?on=1  live push over WebSocket /ws on (issue #56); off by default, then /ws
        accepts and closes at once, so routed /api/live tests keep using the poll
  GET /__test/fault-event?code=101&severity=warning|fault&active=1   fault log entry like the
        firmware (issue #61): same code in the same boot raises the count; fault_seq + 1
  GET /__test/stats    request counters, max concurrent /api/live, recorded sets, ws frames
  GET /__test/reset    reset faults and counters

Usage: python pwa/tools/serve.py [--root pwa/dist] [--port 8090]
"""

from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import mimetypes
import socket
import struct
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

PWA_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

import mock_api as mock  # noqa: E402

MIME = {
    ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
    ".webp": "image/webp", ".jpg": "image/jpeg", ".ico": "image/x-icon",
}

LOCK = threading.Lock()
FAULT = {"mode": "ok", "delay_ms": 0, "ws": False}
STATS = {"live": 0, "set": 0, "static": 0, "concurrent_live": 0, "max_concurrent_live": 0,
         "sets": [], "live_times": [], "ws_connects": 0, "ws_frames": 0, "ws_subscription": ""}
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
STALE_VALUES: dict[str, object] = {}
FAULTS = {"boot": 1, "entries": [], "next_seq": 1}  # fault log (issue #61), newest first


def fault_fields() -> dict:
    entries = FAULTS["entries"]
    return {"fault_boot": FAULTS["boot"],
            "fault_active_faults": sum(1 for e in entries if e["active"] and e["severity"] == "fault"),
            "fault_active_warnings": sum(1 for e in entries if e["active"] and e["severity"] == "warning")}


def reset() -> None:
    with LOCK:
        FAULT.update(mode="ok", delay_ms=0, ws=False)
        STATS.update(live=0, set=0, static=0, concurrent_live=0, max_concurrent_live=0, sets=[], live_times=[],
                     ws_connects=0, ws_frames=0, ws_subscription="")
        STALE_VALUES.clear()
        FAULTS.update(boot=1, entries=[], next_seq=1)
    with mock.MOCK_LOCK:
        mock.MOCK_STATE.clear()
        mock.MOCK_STATE.update(mock.MOCK_LIVE)
        mock.MOCK_STATE.setdefault("coolant_fan_level", 0)
        mock.MOCK_STATE.setdefault("digital_pot_pct", 0)
        mock.MOCK_STATE.update(fault_seq=0, fault_clock_set=False, **fault_fields())
        mock.MOCK_START_MONOTONIC = time.monotonic()
        mock.update_dynamic_mock_state()


GARBAGE = ["", "abc", None, True, -1e308, 1e308, "NaN", "Infinity", -999999, [1, 2], {"x": 1}, "<b>x</b>"]


def garbage_payload(snapshot: dict) -> dict:
    out = {}
    for index, key in enumerate(snapshot):
        out[key] = GARBAGE[index % len(GARBAGE)]
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "VCU-mock/1.0"
    root: Path = PWA_ROOT / "dist"
    layout_source: Path | None = None

    def log_message(self, *args) -> None:  # quiet
        return

    def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        extra = dict(extra or {})
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", extra.pop("Cache-Control", "no-store"))
        for key, value in extra.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _drop(self) -> None:
        """Simulate an unreachable VCU: close the socket without a response."""
        self.close_connection = True
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def _json(self, payload: object, status: int = 200) -> None:
        self._send(status, json.dumps(payload).encode("utf-8"), "application/json")

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_POST(self) -> None:
        # Like the firmware: writes only per POST with the header X-VCU: 1 (review B-08).
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path == "/api/energy-flow-layout":
            return self._save_layout()
        if path not in ("/api/set", "/api/set-ecu", "/api/set-cluster", "/api/faults-clear"):
            return self._send(404, b"Not found", "text/plain")
        if self.headers.get("X-VCU") != "1":
            return self._json({"error": "POST with header X-VCU: 1 required"}, 403)
        if path == "/api/faults-clear":
            with LOCK:
                FAULTS["entries"] = []
            with mock.MOCK_LOCK:
                mock.MOCK_STATE.update(fault_fields())
            return self._json({"ok": True})
        return self._api(path, parse_qs(url.query))

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        path = unquote(url.path)
        query = parse_qs(url.query)
        if path.startswith("/__test/"):
            return self._test_control(path, query)
        if path == "/ws":
            return self._websocket()
        if path.startswith("/api/"):
            return self._api(path, query)
        with LOCK:
            STATS["static"] += 1
            mode = FAULT["mode"]
        if mode in ("static_down", "all_down"):
            return self._drop()
        return self._static(path, versioned="v" in query)

    def _test_control(self, path: str, query: dict) -> None:
        if path == "/__test/fault":
            with LOCK:
                FAULT["mode"] = query.get("mode", ["ok"])[0]
                FAULT["delay_ms"] = int(query.get("delay_ms", ["0"])[0])
            return self._json({"ok": True, "fault": FAULT})
        if path == "/__test/ws":
            with LOCK:
                FAULT["ws"] = query.get("on", ["1"])[0] == "1"
            return self._json({"ok": True, "ws": FAULT["ws"]})
        if path == "/__test/fault-event":
            code = int(query.get("code", ["101"])[0])
            severity = query.get("severity", ["warning"])[0]
            active = query.get("active", ["1"])[0] == "1"
            with LOCK:
                same = [e for e in FAULTS["entries"] if e["code"] == code and e["boot"] == FAULTS["boot"]]
                if same:
                    same[0]["count"] += 1
                    same[0]["active"] = active
                else:
                    FAULTS["entries"].insert(0, {
                        "seq": FAULTS["next_seq"], "code": code, "severity": severity, "active": active, "count": 1,
                        "boot": FAULTS["boot"], "first_s": 75, "last_s": 75, "epoch": 0, "detail": 0,
                        "ff": {"vehicle_state": 6, "speed_kmh": 42.0, "soc_pct": 61.5, "pack_v": 352.1, "pack_a": 48.0,
                               "cell_v_min": 3.651, "cell_v_max": 3.702, "cell_t_min_c": 21, "cell_t_max_c": 27,
                               "tmphs_c": 41, "tmpm_c": 55, "udc_v": 351.0, "total_km": 1234.5}})
                    FAULTS["next_seq"] += 1
            with mock.MOCK_LOCK:
                mock.MOCK_STATE["fault_seq"] = mock.MOCK_STATE.get("fault_seq", 0) + 1
                mock.MOCK_STATE.update(fault_fields())
            return self._json({"ok": True})
        if path == "/__test/stats":
            with LOCK:
                return self._json(dict(STATS))
        if path == "/__test/reset":
            reset()
            return self._json({"ok": True})
        return self._json({"error": "unknown"}, 404)

    def _api(self, path: str, query: dict) -> None:
        with LOCK:
            mode = FAULT["mode"]
            delay = FAULT["delay_ms"]
        if mode in ("down", "all_down"):
            return self._drop()
        if mode == "slow":
            time.sleep((delay or 5000) / 1000)
        elif delay:
            time.sleep(delay / 1000)
        if mode == "http500":
            return self._send(500, b"internal error", "text/plain")
        if mode == "badjson":
            return self._send(200, b'{"rpm": 12,,', "application/json")
        if mode == "array":
            return self._send(200, b"[1,2,3]", "application/json")

        if path == "/api/live":
            return self._live(query, mode)
        if path == "/api/faults":
            with LOCK:
                body = {"boot": FAULTS["boot"], "uptime_s": 100, "clock_set": False, "entries": list(FAULTS["entries"])}
            return self._json(body)
        if path == "/api/signals":
            return self._json({"timeout_ms": 500, "signals": mock.SIGNAL_CATALOG})
        if path in ("/api/set", "/api/set-ecu", "/api/set-cluster"):
            if self.command != "POST":
                return self._send(404, b"Not found", "text/plain")
            return self._set(path, query)
        return self._send(404, b"Not found", "text/plain")

    def _live(self, query: dict, mode: str) -> None:
        with LOCK:
            STATS["live"] += 1
            STATS["concurrent_live"] += 1
            STATS["max_concurrent_live"] = max(STATS["max_concurrent_live"], STATS["concurrent_live"])
            STATS["live_times"].append(round(time.monotonic(), 3))
            STATS["live_times"] = STATS["live_times"][-200:]
        try:
            self._json(self._live_snapshot(query, mode))
        finally:
            with LOCK:
                STATS["concurrent_live"] -= 1

    @staticmethod
    def _live_snapshot(query: dict, mode: str) -> dict:
        with mock.MOCK_LOCK:
            mock.update_dynamic_mock_state()
            snapshot = {**mock.signal_defaults(), **mock.MOCK_STATE}
        if mode == "stale_set":
            with LOCK:
                snapshot.update(STALE_VALUES)
        if "fields" in query and query["fields"][0]:
            wanted = [f for f in query["fields"][0].split(",") if f]
            snapshot = {f: snapshot[f] for f in wanted if f in snapshot}
        if mode == "empty":
            snapshot = {}
        elif mode == "garbage":
            snapshot = garbage_payload(snapshot)
        return snapshot

    def _websocket(self) -> None:
        """Live push like the firmware (issue #56): the client sends "fields=..&period=250" as a
        text frame, the server answers with the /api/live object every period. Closes when push is
        off (/__test/ws) or the API is down (fault modes down, all_down)."""
        key = self.headers.get("Sec-WebSocket-Key")
        if not key or self.headers.get("Upgrade", "").lower() != "websocket":
            return self._send(400, b"websocket only", "text/plain")
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.send_response(101)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True
        sock = self.connection
        with LOCK:
            STATS["ws_connects"] += 1

        def send(opcode: int, payload: bytes) -> None:
            n = len(payload)
            head = bytes([0x80 | opcode]) + (bytes([n]) if n < 126 else
                                             bytes([126]) + struct.pack(">H", n) if n < 65536 else
                                             bytes([127]) + struct.pack(">Q", n))
            sock.sendall(head + payload)

        def close() -> None:
            try:
                send(8, struct.pack(">H", 1000))
            except OSError:
                pass

        query = None
        period = 0.25
        last = 0.0
        buf = b""
        sock.settimeout(0.02)
        while True:
            with LOCK:
                enabled = FAULT["ws"]
                mode = FAULT["mode"]
            if not enabled or mode in ("down", "all_down"):
                return close()
            try:
                data = sock.recv(65536)
                if not data:
                    return
                buf += data
            except socket.timeout:
                pass
            except OSError:
                return
            while len(buf) >= 2:  # client frames are masked
                opcode, length, index = buf[0] & 0x0F, buf[1] & 0x7F, 2
                if length == 126:
                    if len(buf) < 4:
                        break
                    length, index = struct.unpack(">H", buf[2:4])[0], 4
                elif length == 127:
                    if len(buf) < 10:
                        break
                    length, index = struct.unpack(">Q", buf[2:10])[0], 10
                if len(buf) < index + 4 + length:
                    break
                mask = buf[index:index + 4]
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(buf[index + 4:index + 4 + length]))
                buf = buf[index + 4 + length:]
                if opcode == 8:
                    return close()
                if opcode == 1:
                    text = payload.decode("utf-8", "replace")
                    query = parse_qs(text)
                    period = max(0.1, int(query.get("period", ["250"])[0]) / 1000)
                    last = 0.0
                    with LOCK:
                        STATS["ws_subscription"] = text
            now = time.monotonic()
            if query is not None and now - last >= period:
                last = now
                try:
                    send(1, json.dumps(self._live_snapshot(query, mode)).encode("utf-8"))
                except OSError:
                    return
                with LOCK:
                    STATS["ws_frames"] += 1

    def _set(self, path: str, query: dict) -> None:
        limits = {"target_charge_pct": (50, 100), "ac_current_limit_a": (6, 32),
                  "digital_pot_pct": (0, 100), "coolant_fan_level": (0, 2)}
        fields = query.pop("fields", [""])[0]
        with mock.MOCK_LOCK:
            for key, values in query.items():
                raw = values[0]
                with LOCK:
                    STATS["set"] += 1
                    STATS["sets"].append({"path": path, "key": key, "value": raw, "t": round(time.monotonic(), 3)})
                    if key not in STALE_VALUES:
                        STALE_VALUES[key] = mock.MOCK_STATE.get(key)
                try:
                    number = float(raw)
                except ValueError:
                    continue
                if key == "clock_epoch":
                    mock.MOCK_STATE["fault_clock_set"] = True  # like the firmware (issue #61)
                    continue
                if key in limits:
                    low, high = limits[key]
                    mock.MOCK_STATE[key] = int(max(low, min(high, round(number))))
                else:
                    mock.MOCK_STATE[key] = number
            mock.update_dynamic_mock_state()
            snapshot = dict(mock.MOCK_STATE)
        if fields:
            snapshot = {f: snapshot[f] for f in fields.split(",") if f in snapshot}
        self._json(snapshot)

    def _save_layout(self) -> None:
        """Energy flow editor (?energyEditor=1): takes only the geometry (position, size, rotation,
        line points) of known items from the posted layout and merges it into pwa/src/e/layout.json
        and the served copy, so an editor tab with an older layout cannot drop newer fields
        (signals, labels). Only when started via main()."""
        if self.layout_source is None:
            return self._send(404, b"Not found", "text/plain")
        try:
            posted = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
            if not isinstance(posted, dict) or not isinstance(posted.get("images"), list):
                raise ValueError("layout without images")
        except ValueError as exc:
            return self._json({"error": str(exc)}, 400)

        def merge(target: dict) -> int:
            changed = 0
            for group, keys in (("images", ("x", "y", "width", "height", "rotation", "points")),
                                ("labels", ("x", "y"))):
                items = {item.get("id"): item for item in posted.get(group) or [] if isinstance(item, dict)}
                for item in target.get(group) or []:
                    source = items.get(item.get("id"))
                    for key in keys:
                        if source is not None and key in source and item.get(key) != source[key]:
                            item[key] = source[key]
                            changed += 1
            return changed

        layout = json.loads(self.layout_source.read_text(encoding="utf-8"))
        changed = merge(layout)
        self.layout_source.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + "\n",
                                      encoding="utf-8", newline="\n")
        served_path = self.root / "e" / "layout.json.gz"
        served = json.loads(gzip.decompress(served_path.read_bytes()))
        merge(served)
        served_path.write_bytes(gzip.compress((json.dumps(served, indent=2, ensure_ascii=False) + "\n").encode("utf-8")))
        self._json({"ok": True, "changed": changed, "file": str(self.layout_source)})

    def _static(self, path: str, versioned: bool = False) -> None:
        rel = path.lstrip("/")
        if rel == "" or rel.endswith("/"):
            rel += "index.html"
        target = (self.root / rel).resolve()
        if self.root.resolve() not in target.parents and target != self.root.resolve():
            return self._send(403, b"forbidden", "text/plain")
        ctype = MIME.get(Path(rel).suffix, mimetypes.guess_type(rel)[0] or "application/octet-stream")
        shell = rel.endswith(".html") or rel.endswith("sw.js") or rel.endswith("manifest.json")
        # Same cache policy as the firmware (webinterface.cpp serveStaticFile).
        extra = {"Cache-Control": "no-cache" if shell else
                 "public, max-age=31536000, immutable" if versioned else "max-age=300"}
        if not target.is_file():
            gz = target.with_name(target.name + ".gz")
            if gz.is_file():
                target = gz
                extra["Content-Encoding"] = "gzip"
            else:
                return self._send(404, b"Not found", "text/plain")
        self._send(200, target.read_bytes(), ctype, extra)


def start(root: Path, host: str = "127.0.0.1", port: int = 0) -> tuple[ThreadingHTTPServer, str]:
    reset()
    Handler.root = root
    Handler.layout_source = None
    # listen backlog: the default of 5 overflows on Windows with the 250 ms poll plus images and
    # routed requests in the tests (ECONNREFUSED, issue #52)
    ThreadingHTTPServer.request_queue_size = 64
    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://{host}:{server.server_address[1]}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=str(PWA_ROOT / "dist"))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8090)
    args = parser.parse_args()
    server, base = start(Path(args.root), args.host, args.port)
    Handler.layout_source = PWA_ROOT / "src" / "e" / "layout.json"
    print(f"serving {args.root} at {base}/")
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
