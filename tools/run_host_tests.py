r"""Build and run the PC tests of the firmware codecs (tests/host, review A-06, issue #58).

    python tools/run_host_tests.py

Needs g++ on the PATH (WinLibs/MinGW on Windows). Tests:
  test_vehicle_logs  986 vehicle codecs (0x510, 0x4A1, 0x1A0, 0x0C0, 0x520) against the CAN1
                     frames of documentation/can_logs (round trip and value ranges)
  test_energy        0x420 decoding and trip energy counters incl. BMS restart (issue #46)
  test_fan           fan over-temperature protection in manual mode (review B-03)
  test_ecu_frames    0x280/0x289/0x298 bytes with default values unchanged (issue #53)
  test_rx_timeouts   stale timeout per message: 5 x cycle time, at least 500 ms (issue #32)
  test_fault_log     fault log: debounce, count, lost message, EEPROM ring, clock, clear (issue #61)
Exit code: number of failed tests.

Windows: MinGW's linker cannot handle a space in its own install path (default-manifest.o),
so the compiler is called by its 8.3 short path with -B pointing at its lib folder.
"""
from __future__ import annotations

import csv
import gzip
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOST = ROOT / "tests" / "host"
SRC = ROOT / "src"
LOGS = ["20261119_986start", "20261119_stand", "20261119_fahrt1", "20261119_fahrt2"]
VEHICLE_IDS = ("0C0", "1A0", "4A1", "510", "520")

TESTS = {
    "test_vehicle_logs": ["comms/986_vehicle_messages.cpp"],
    "test_energy": ["comms/battery_messages.cpp"],
    "test_fan": ["drivers/coolant_fan_control.cpp"],
    "test_ecu_frames": ["comms/986_ecu_messages.cpp"],
    "test_rx_timeouts": ["drivers/canmanager_api.cpp"],
    "test_fault_log": ["app/fault_log.cpp", "drivers/canmanager_api.cpp"],
}


def short(path: Path) -> str:
    """8.3 short path on Windows (no spaces), the path itself elsewhere."""
    if os.name != "nt":
        return str(path)
    import ctypes
    buf = ctypes.create_unicode_buffer(1024)
    ctypes.windll.kernel32.GetShortPathNameW(str(path), buf, 1024)
    return buf.value or str(path)


def compiler() -> tuple[str, list[str]]:
    gpp = shutil.which("g++")
    if not gpp:
        sys.exit("g++ not found on the PATH")
    gpp_path = Path(gpp).resolve()
    extra = []
    lib = gpp_path.parent.parent / "x86_64-w64-mingw32" / "lib"
    if os.name == "nt" and lib.is_dir():
        extra = ["-B" + short(lib) + "\\"]
    return short(gpp_path), extra


def log_frames() -> str:
    lines = []
    for name in LOGS:
        path = ROOT / "documentation" / "can_logs" / f"{name}.csv.gz"
        if not path.exists():
            continue
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for r in csv.reader(f):
                if len(r) > 13 and r[4] == "1" and r[3] == "Rx" and r[1].upper()[-3:] in VEHICLE_IDS:
                    lines.append(r[1][-3:] + " " + " ".join(x or "00" for x in r[6:14]))
    return "\n".join(lines) + "\n"


def main() -> int:
    gpp, extra = compiler()
    includes = ["-I" + short(p) for p in (HOST / "stub", SRC, SRC / "comms", SRC / "drivers", SRC / "app", SRC / "services")]
    failed = 0
    with tempfile.TemporaryDirectory() as tmp:
        for test, sources in TESTS.items():
            exe = Path(tmp) / f"{test}.exe"
            cmd = [gpp, "-std=c++17", "-O1", "-DVCU_LOG_ENABLED=0", *extra, *includes,
                   short(HOST / f"{test}.cpp"), *[short(SRC / s) for s in sources], "-o", str(exe)]
            build = subprocess.run(cmd, capture_output=True, text=True)
            if build.returncode != 0:
                print(f"== {test}: BUILD FAILED\n{build.stderr[-3000:]}")
                failed += 1
                continue
            stdin = log_frames() if test == "test_vehicle_logs" else ""
            run = subprocess.run([str(exe)], input=stdin, capture_output=True, text=True)
            print(f"== {test}: {'ok' if run.returncode == 0 else 'FAILED'}")
            print(run.stdout.rstrip())
            failed += run.returncode != 0
    print(f"\n{len(TESTS) - failed}/{len(TESTS)} host tests passed")
    return failed


if __name__ == "__main__":
    sys.exit(main())
