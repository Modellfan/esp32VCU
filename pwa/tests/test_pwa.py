"""Hardening tests for the VCU touch PWA (pwa/dist served like the VCU).

Run: python -m pytest pwa/tests -q
"""

from __future__ import annotations

import gzip
import json
import re
import time
import urllib.request

import pytest
from PIL import Image

from conftest import PWA, VIEWPORT, enable_engineering, open_app, screenshot

import build
from urllib.parse import parse_qs, urlsplit

SECTIONS = ["home", "vehicle", "coolant", "ventilation", "stopwatch", "ecu", "devices", "flow"]

VIEW_CHECK_JS = """
() => {
  const root = document.getElementById('screenRoot');
  const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
      && getComputedStyle(el).visibility !== 'hidden';
  const text = root.innerText || '';
  const bad = (text.match(/undefined|\\bNaN\\b|\\[object Object\\]|Infinity/g) || []);
  const brokenImages = Array.from(root.querySelectorAll('img'))
      .filter(img => visible(img) && !img.hidden && img.complete && img.naturalWidth === 0)
      .map(img => img.getAttribute('src'));
  const se = document.scrollingElement;
  return {
    bad: bad,
    brokenImages: brokenImages,
    scrollW: se.scrollWidth, scrollH: se.scrollHeight,
    section: (document.querySelector('.l1-icon.active') || {}).dataset?.section || ''
  };
}
"""


def visible_tabs(page):
    return page.evaluate(
        "() => Array.from(document.querySelectorAll('.tab')).map((t, i) => "
        "({i: Number(t.dataset.tabIndex), shown: !!(t.offsetWidth || t.offsetHeight) && !t.hidden && !t.disabled}))"
        ".filter(t => t.shown).map(t => t.i)"
    )


def goto_section(page, section):
    if section in ("coolant", "faults"):  # tabs "Coolant" and "Faults" of the Energy Flow page
        page.click(".l1-icon[data-section='ventilation']")
        page.wait_for_timeout(250)
        page.click(".tab[data-tab-index='%d']" % (1 if section == "coolant" else 3))
    else:
        page.click(f".l1-icon[data-section='{section}']")
    page.wait_for_timeout(250)


def wait_until(predicate, timeout_s=10.0, step_s=0.2):
    end = time.time() + timeout_s
    while time.time() < end:
        value = predicate()
        if value:
            return value
        time.sleep(step_s)
    return predicate()


def is_offline_marked(page):
    return page.evaluate("() => document.getElementById('topbarTime').classList.contains('is-api-offline')")


# --------------------------------------------------------------------------- build


def test_build_within_spiffs_budget(build_report):
    assert build_report["total_bytes"] <= build.BUDGET_BYTES
    assert build_report["total_bytes"] < build_report["partition_bytes"] * 0.75


def test_spiffs_names_valid(build_report):
    for item in build_report["files"]:
        assert len(item["path"]) <= build.SPIFFS_MAX_NAME, item
        assert re.match(r"^/[a-z0-9._/-]+$", item["path"]), item


def test_sw_precache_matches_dist(build_report):
    sw = gzip.decompress((build.DIST / "sw.js.gz").read_bytes()).decode("utf-8")
    assert build_report["version"] in sw
    precache = json.loads(re.search(r"const PRECACHE = (\[.*?\]);", sw).group(1))
    for url in precache:
        if url == "./":
            continue
        rel = url.split("?", 1)[0]
        assert (build.DIST / rel).exists() or (build.DIST / (rel + ".gz")).exists(), url


def test_manifest_and_icons():
    manifest = json.loads((PWA / "src" / "manifest.json").read_text(encoding="utf-8"))
    for key in ("name", "short_name", "start_url", "scope", "display", "icons", "background_color", "theme_color"):
        assert manifest.get(key), key
    assert manifest["display"] in ("fullscreen", "standalone")
    purposes = set()
    for icon in manifest["icons"]:
        with Image.open(PWA / "src" / icon["src"]) as im:
            assert f"{im.width}x{im.height}" == icon["sizes"], icon
        purposes.add(icon.get("purpose", "any"))
    assert {"any", "maskable"} <= purposes
    sizes = {icon["sizes"] for icon in manifest["icons"]}
    assert {"192x192", "512x512"} <= sizes



# --------------------------------------------------------------------------- serving


def test_static_served_gzip_like_vcu(server, build_report):
    for item in build_report["files"]:
        path = item["path"][:-3] if item["path"].endswith(".gz") else item["path"]
        request = urllib.request.Request(server + path, headers={"Accept-Encoding": "gzip"})
        with urllib.request.urlopen(request, timeout=5) as response:
            assert response.status == 200, path
            if item["path"].endswith(".gz"):
                assert response.headers.get("Content-Encoding") == "gzip", path


# --------------------------------------------------------------------------- UI


def test_boot_without_errors(page, server):
    start = time.time()
    open_app(page, server)
    assert time.time() - start < 4.0, "splash/boot too slow"
    page.wait_for_timeout(1500)
    assert not page.probe.errors
    assert not page.probe.console_errors
    assert page.evaluate("() => document.title") == "eBoxster VCU"
    assert page.evaluate("() => !!document.querySelector('link[rel=manifest]')")


def test_every_section_and_tab_renders(page, server):
    open_app(page, server)
    enable_engineering(page)
    page.wait_for_timeout(1200)
    for section in SECTIONS:
        goto_section(page, section)
        tabs = visible_tabs(page) or [None]
        for tab in tabs:
            if tab is not None:
                page.click(f".tab[data-tab-index='{tab}']")
                page.wait_for_timeout(1300)  # at least one poll with this view's fields
            result = page.evaluate(VIEW_CHECK_JS)
            label = f"{section}-{tab}"
            screenshot(page, f"view-{label}")
            # tabs that switch the page (Energy Flow area: Coolant, Faults)
            linked = {"ventilation": ("coolant", "faults"), "coolant": ("ventilation", "faults"), "faults": ("ventilation", "coolant")}
            assert result["section"] in (section,) + linked.get(section, ()), label
            assert not result["bad"], (label, result["bad"])
            assert not result["brokenImages"], (label, result["brokenImages"])
            assert result["scrollW"] <= VIEWPORT["width"], (label, result)
            assert result["scrollH"] <= VIEWPORT["height"], (label, result)
    assert not page.probe.errors, page.probe.errors
    assert not page.probe.console_errors, page.probe.console_errors


def test_every_field_on_one_engineering_page(page, server, api):
    """Every /api/signals name and /api/live field belongs to exactly one page; in engineering
    mode the vehicle pages list their remaining signals below the normal rows (2026-11-16)."""
    open_app(page, server)
    hidden = page.evaluate("() => document.querySelector(\".l1-icon[data-section='ecu']\").hidden")
    assert hidden, "ECU icon must be hidden without engineering mode"
    signals = api._get("/api/signals")["signals"]
    live = api._get("/api/live")
    expected = set(s["name"] for s in signals) | (set(live) - {"stale"})
    catalog = page.evaluate("([s, l]) => window.VcuSignals._buildCatalog(s, l)", [signals, live])
    names = [e["name"] for e in catalog]
    assert len(names) == len(set(names))
    assert set(names) == expected, (expected - set(names), set(names) - expected)
    pages = {"engine", "battery", "charger", "vehicle", "zombie", "dcdc", "emulation", "needle", "can", "wifi", "trip", "faults"}
    # trip values on the stopwatch tabs, fault log values on the Faults tab, never on Wi-Fi (2026-12-18)
    assert all(e["page"] == "trip" for e in catalog if e["name"].startswith("trip_"))
    assert all(e["page"] == "faults" for e in catalog if e["name"].startswith("fault_"))
    # readable label when there is no own one, the API name stays visible below it
    assert next(e for e in catalog if e["name"] == "battery_cell_delta_mv")["label"] == "Cell delta"
    assert {e["page"] for e in catalog} <= pages
    assert all(e["page"] == "dcdc" for e in catalog if e["name"].startswith("dcdc_"))
    assert next(e for e in catalog if e["name"] == "can1_tec")["label"] == "CAN1 transmit error counter"

    enable_engineering(page)
    goto_section(page, "vehicle")
    page.click(".tab[data-tab-index='1']")  # Battery
    page.wait_for_function("() => document.body.innerText.includes('battery_soh_pct')", timeout=8000)

    # A value listed in "stale" is marked.
    def add_stale(route):
        response = route.fetch()
        body = response.json()
        body["stale"] = ["battery_soh_pct"]
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live\?"), add_stale)
    page.wait_for_timeout(1500)
    value = page.evaluate("() => document.querySelector(\"[data-chart-key='battery_soh_pct']\").textContent")
    assert value == "--%", value  # missing value: dash with unit, no strike-through
    for section, count in (("ecu", 4), ("devices", 2)):
        goto_section(page, section)
        assert len(visible_tabs(page)) == count
        # always four tab slots, the clock stays right
        assert page.evaluate("() => Array.from(document.querySelectorAll('.tab')).filter(t => !t.hidden).length") == 4
    assert not page.probe.errors, page.probe.errors


def test_polling_rate_about_one_per_second(page, server, api):
    """Driving pages poll every 250 ms since issue #39 (name kept)."""
    open_app(page, server)
    before = api.stats()["live"]
    page.wait_for_timeout(5000)
    count = api.stats()["live"] - before
    assert 12 <= count <= 22, count
    assert api.stats()["max_concurrent_live"] <= 1


@pytest.mark.parametrize("mode", ["down", "http500", "badjson", "array"])
def test_connection_faults_show_warning_and_recover(page, server, api, mode):
    open_app(page, server)
    page.wait_for_timeout(1500)
    assert not is_offline_marked(page)
    api.fault(mode)
    assert wait_until(lambda: is_offline_marked(page), 12), f"no offline warning for {mode}"
    status_ok = page.evaluate("() => document.getElementById('screenRoot').hidden === false")
    assert status_ok
    api.fault("ok")
    assert wait_until(lambda: not is_offline_marked(page), 12), f"no recovery after {mode}"
    assert not page.probe.errors, page.probe.errors


def test_single_failure_does_not_flicker(page, server, api):
    open_app(page, server)
    page.wait_for_timeout(1500)
    api.fault("http500")
    page.wait_for_timeout(700)  # roughly one failed poll
    api.fault("ok")
    flagged = False
    for _ in range(15):
        flagged = flagged or is_offline_marked(page)
        page.wait_for_timeout(100)
    assert not flagged


def test_vcu_down_at_startup(page, server, api):
    api.fault("down")
    open_app(page, server)
    assert wait_until(lambda: is_offline_marked(page), 8)
    api.fault("ok")
    assert wait_until(lambda: not is_offline_marked(page), 12)
    assert not page.probe.errors


def test_live_push_replaces_polling(page, server, api):
    """Issue #56 (VCU-DEC-023): with WebSocket /ws the VCU pushes the fields of the open page in
    its period; the PWA then stops polling /api/live and still shows current values."""
    api.push(True)
    open_app(page, server)
    goto_section(page, "vehicle")
    page.wait_for_timeout(2500)
    stats = api.stats()
    live, frames = stats["live"], stats["ws_frames"]
    assert "fields=" in stats["ws_subscription"] and "period=250" in stats["ws_subscription"], stats["ws_subscription"]
    page.wait_for_timeout(3000)
    stats = api.stats()
    assert stats["live"] - live <= 1, stats["live"] - live
    assert 9 <= stats["ws_frames"] - frames <= 15, stats["ws_frames"] - frames
    assert not is_offline_marked(page)
    assert not page.probe.errors and not page.probe.console_errors, (page.probe.errors, page.probe.console_errors)


def test_live_push_falls_back_to_polling(page, server, api):
    """Issue #56: when the push stops (socket closed), the PWA polls /api/live again without
    showing the VCU as lost."""
    api.push(True)
    open_app(page, server)
    page.wait_for_timeout(2500)
    assert api.stats()["ws_frames"] > 0
    api.push(False)
    page.wait_for_timeout(1500)
    live = api.stats()["live"]
    page.wait_for_timeout(2000)
    assert api.stats()["live"] - live >= 5, api.stats()["live"] - live
    assert not is_offline_marked(page)
    assert not page.probe.errors and not page.probe.console_errors, (page.probe.errors, page.probe.console_errors)


def test_slow_vcu_times_out_without_pileup(page, server, api):
    open_app(page, server)
    page.wait_for_timeout(1200)
    api.fault("slow", 6000)
    assert wait_until(lambda: is_offline_marked(page), 15)
    page.wait_for_timeout(4000)
    assert api.stats()["max_concurrent_live"] <= 2  # one hung + at most one new after timeout
    api.fault("ok")
    assert wait_until(lambda: not is_offline_marked(page), 20)
    assert not page.probe.errors


def test_backoff_while_unreachable(page, server, api):
    open_app(page, server)
    page.wait_for_timeout(1200)
    api.fault("down")
    page.wait_for_timeout(2000)
    start = api.stats()["live"]
    page.wait_for_timeout(10000)
    attempts = api.stats()["live"] - start
    assert attempts <= 5, attempts  # 1 s, 2 s, 4 s, 5 s ... instead of 10


@pytest.mark.parametrize("mode", ["garbage", "empty"])
def test_bad_values_never_break_rendering(page, server, api, mode):
    open_app(page, server)
    enable_engineering(page)
    api.fault(mode)
    for section in SECTIONS:
        goto_section(page, section)
        for tab in visible_tabs(page) or [None]:
            if tab is not None:
                page.click(f".tab[data-tab-index='{tab}']")
            page.wait_for_timeout(1100)
            result = page.evaluate(VIEW_CHECK_JS)
            assert result["scrollW"] <= VIEWPORT["width"], (section, tab, result)
    assert not page.probe.errors, page.probe.errors


def test_markup_in_values_is_escaped(page, server, api):
    open_app(page, server)
    api.fault("garbage")
    page.wait_for_timeout(2500)
    injected = page.evaluate("() => document.querySelectorAll('#screenRoot b').length")
    assert injected == 0


def find_control_row(page, key):
    for section in SECTIONS:
        goto_section(page, section)
        for tab in visible_tabs(page) or [None]:
            if tab is not None:
                page.click(f".tab[data-tab-index='{tab}']")
                page.wait_for_timeout(150)
            row = page.query_selector(f"tr[data-control-key='{key}']")
            if row and row.is_visible():
                return row
    return None


def set_slider(page, value):
    page.evaluate(
        "v => { const s = document.getElementById('touchBatterySettingSlider');"
        " s.value = String(v); s.dispatchEvent(new Event('input', {bubbles: true})); }",
        value,
    )


def stable_box(locator, timeout_s=3.0):
    """bounding_box() of an element the live poll re-renders: Playwright resolves the element and
    then measures it; a re-render in between detaches it and returns None (issue #28, more often
    since the 250 ms poll of #39). Retry until a box is measured."""
    box = None
    end = time.time() + timeout_s
    while box is None and time.time() < end:
        box = locator.bounding_box()
    assert box is not None, "element not measurable"
    return box


def open_charge_popup(page, key):
    enable_engineering(page)
    goto_section(page, "vehicle")
    page.click(".tab[data-tab-index='2']")  # Charger
    page.click(f".pt-row[data-pt-menu-key='val:{key}']")
    selector = f".pt-vertical-slider[data-pt-vertical-slider-key='val:{key}']"
    page.wait_for_selector(selector)
    return page.locator(selector)  # re-queried: the live poll re-renders the popup


def test_set_command_reaches_vcu(page, server, api):
    open_app(page, server)
    slider = open_charge_popup(page, "target_charge_pct")
    box = stable_box(slider)
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.3)  # 85 % (50..100)
    assert wait_until(lambda: any(s["key"] == "target_charge_pct" for s in api.stats()["sets"]), 5)
    sets = [s for s in api.stats()["sets"] if s["key"] == "target_charge_pct"]
    assert sets[-1]["path"] == "/api/set"
    assert sets[-1]["value"] == "85", sets[-1]
    assert not page.probe.errors


def test_rapid_slider_changes_coalesce(page, server, api):
    open_app(page, server)
    slider = open_charge_popup(page, "digital_pot_pct")
    box = stable_box(slider)
    x = box["x"] + box["width"] / 2
    api.fault("ok", 300)  # slow VCU makes queued values pile up
    page.mouse.move(x, box["y"] + box["height"] * 0.9)
    page.mouse.down()
    for step in range(30):
        page.mouse.move(x, box["y"] + box["height"] * (0.9 - step * 0.02))
        page.wait_for_timeout(30)
    page.mouse.move(x, box["y"] + box["height"] * 0.3)
    page.mouse.up()
    assert wait_until(lambda: any(s["key"] == "digital_pot_pct" and s["value"] == "70"
                                  for s in api.stats()["sets"]), 8)
    sets = [s for s in api.stats()["sets"] if s["key"] == "digital_pot_pct"]
    assert len(sets) <= 10, sets  # 31 slider moves, slow VCU
    assert sets[-1]["value"] == "70"


def test_set_value_does_not_jump_back(page, server, api):
    open_app(page, server)
    page.wait_for_timeout(1200)
    goto_section(page, "coolant")
    page.wait_for_timeout(800)
    api.fault("stale_set")  # /api/live keeps reporting the old value
    page.click(".coolant-fan-button[data-fan-level='2']")
    clicked = time.time()
    samples = []
    # only inside the 1.5 s set guard (SET_GUARD_MS): afterwards the stale VCU value returns by
    # design; under parallel test load ten samples could take longer than the guard (#52)
    while time.time() - clicked < 1.2:
        samples.append(page.evaluate(
            "() => (document.querySelector('.coolant-fan-button.is-active, .coolant-fan-button[aria-pressed=true]')"
            " || {}).dataset?.fanLevel || ''"))
        page.wait_for_timeout(100)
    assert any(s["key"] == "coolant_fan_level" and s["value"] == "2" for s in api.stats()["sets"])
    assert all(s in ("2", "") for s in samples), samples


def test_set_failure_is_reported(page, server, api):
    warnings = []
    page.on("console", lambda msg: warnings.append(msg.text) if msg.type == "warning" else None)
    open_app(page, server)
    page.wait_for_timeout(1200)
    goto_section(page, "coolant")
    page.wait_for_timeout(500)
    api.fault("http500")
    page.click(".coolant-fan-button[data-fan-level='1']")
    for _ in range(30):
        if any("set failed" in w for w in warnings):
            break
        page.wait_for_timeout(200)
    assert any("set failed" in w for w in warnings), warnings
    assert not page.probe.errors


def test_polling_pauses_when_hidden(page, server, api):
    open_app(page, server)
    page.wait_for_timeout(1500)
    page.evaluate(
        "() => { Object.defineProperty(document, 'hidden', {configurable: true, get: () => true});"
        " document.dispatchEvent(new Event('visibilitychange')); }"
    )
    page.wait_for_timeout(1500)
    start = api.stats()["live"]
    page.wait_for_timeout(4000)
    assert api.stats()["live"] - start == 0
    page.evaluate(
        "() => { Object.defineProperty(document, 'hidden', {configurable: true, get: () => false});"
        " document.dispatchEvent(new Event('visibilitychange')); }"
    )
    assert wait_until(lambda: api.stats()["live"] > start, 4)


def test_long_run_is_stable(page, server, api):
    """60 s of polling: no errors, bounded DOM and heap growth, steady request rate."""
    open_app(page, server)
    goto_section(page, "vehicle")
    page.wait_for_timeout(3000)
    probe = "() => ({nodes: document.getElementsByTagName('*').length," \
            " heap: performance.memory ? performance.memory.usedJSHeapSize : 0})"
    first = page.evaluate(probe)
    start = api.stats()["live"]
    for index in range(6):
        page.wait_for_timeout(10000)
        if index == 2:
            goto_section(page, "ventilation")
        if index == 4:
            goto_section(page, "vehicle")
    last = page.evaluate(probe)
    requests = api.stats()["live"] - start
    assert 160 <= requests <= 250, requests  # 250 ms period (issue #39)
    assert last["nodes"] <= first["nodes"] * 1.3 + 50, (first, last)
    if first["heap"]:
        assert last["heap"] <= first["heap"] * 3 + 5_000_000, (first, last)
    assert not page.probe.errors


# --------------------------------------------------------------------------- service worker


def test_service_worker_offline_reload(browser, server, api):
    context = browser.new_context(viewport=VIEWPORT)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    open_app(page, server)
    assert wait_until(lambda: page.evaluate("() => window.VcuPwa && window.VcuPwa.registered"), 8)
    if not page.evaluate("() => !!navigator.serviceWorker.controller"):
        page.reload()
        page.wait_for_selector("#screenRoot:not([hidden])", timeout=8000)
    page.wait_for_function("() => navigator.serviceWorker.controller !== null", timeout=10000)
    # wait until the worker reports a complete cache (issue #28: a fixed 1.5 s was too short
    # under load, the offline reload then missed files)
    assert wait_until(lambda: page.evaluate(
        "() => { window.VcuPwa.refreshCache(); const c = window.VcuPwa.cache; return !!c && c.cached === c.total; }"), 15)
    page.wait_for_timeout(500)  # runtime caching of the first poll responses
    api.fault("all_down")  # VCU completely gone (static files and API)
    context.set_offline(True)
    page.reload()
    page.wait_for_selector("#screenRoot:not([hidden])", timeout=10000)
    assert wait_until(lambda: is_offline_marked(page), 10)
    broken = page.evaluate(
        "() => Array.from(document.querySelectorAll('#screenRoot img'))"
        ".filter(i => i.offsetWidth && i.complete && i.naturalWidth === 0).map(i => i.src)")
    assert not broken, broken
    context.set_offline(False)
    api.fault("ok")
    assert wait_until(lambda: not is_offline_marked(page), 15)
    assert not errors, errors
    context.close()


def test_insecure_origin_skips_service_worker(browser, server, api):
    """On plain HTTP from a non-local address (like the VCU AP) the app must still run."""
    import socket
    host_ip = socket.gethostbyname(socket.gethostname())
    if host_ip.startswith("127."):
        pytest.skip("no LAN address to emulate an insecure origin")
    import serve
    srv, base = serve.start(build.DIST, host="0.0.0.0")
    port = srv.server_address[1]
    context = browser.new_context(viewport=VIEWPORT)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    try:
        page.goto(f"http://{host_ip}:{port}/")
        page.wait_for_selector("#screenRoot:not([hidden])", timeout=8000)
        page.wait_for_timeout(1500)
        assert page.evaluate("() => window.VcuPwa.reason") == "insecure-context"
        assert not is_offline_marked(page)
        assert not errors
    finally:
        context.close()
        srv.shutdown()


# --------------------------------------------------------------------------- offline cache (Android radio)

ASSET_REF = re.compile(r"""["'(]((?:a|i|e|css|js)/[A-Za-z0-9._/-]+\.(?:svg|png|webp|css|js|json))(\?v=[0-9a-f]+)?["')]""")


def test_all_asset_references_are_versioned(build_report):
    """Every asset URL carries its content hash, so the browser may cache it forever."""
    versions = build_report["asset_versions"]
    for path in build.DIST.rglob("*.gz"):
        if path.name == "sw.js.gz":
            continue
        text = gzip.decompress(path.read_bytes()).decode("utf-8", "replace")
        for ref, version in ASSET_REF.findall(text):
            assert version == "?v=" + versions[ref], (path.name, ref, version)
    layout = json.loads(gzip.decompress((build.DIST / "e" / "layout.json.gz").read_bytes()))
    for image in layout["images"]:
        if image.get("file"):
            assert "?v=" in image["file"], image


def test_versioned_assets_cached_for_a_year(server, build_report):
    ref, version = next(iter(build_report["asset_versions"].items()))
    with urllib.request.urlopen(f"{server}/{ref}?v={version}", timeout=5) as response:
        assert "immutable" in response.headers.get("Cache-Control", "")
    with urllib.request.urlopen(server + "/", timeout=5) as response:
        assert response.headers.get("Cache-Control") == "no-cache"


def lan_ip():
    import socket
    ip = socket.gethostbyname(socket.gethostname())
    return None if ip.startswith("127.") else ip


def wait_cache_complete(page, timeout_s=30):
    end = time.time() + timeout_s
    status = None
    while time.time() < end:
        status = page.evaluate(
            "() => { window.VcuPwa && window.VcuPwa.refreshCache(); return window.VcuPwa && window.VcuPwa.cache; }")
        if status and status.get("total") and status["cached"] == status["total"]:
            return status
        page.wait_for_timeout(500)
    return status


def test_cache_status_shown_in_network_popover(browser, server, api):
    context = browser.new_context(viewport=VIEWPORT)
    page = context.new_page()
    open_app(page, server)
    status = wait_cache_complete(page)
    assert status and status["cached"] == status["total"] > 30, status
    goto_section(page, "vehicle")
    page.click("#topbarTime")
    page.wait_for_selector("[data-offline-cache]")
    text = page.inner_text("[data-offline-cache]")
    assert text.startswith("aktiv"), text
    context.close()


def test_android_radio_chrome_flag_offline(browser, tmp_path, api):
    """Radio scenario: Chrome with 'Insecure origins treated as secure' for the VCU address.

    Plain http on a LAN address, cache filled once, then the VCU disappears completely:
    the app must start from the cache with every image present.
    """
    ip = lan_ip()
    if not ip:
        pytest.skip("no LAN address to emulate the VCU access point")
    import serve
    srv, _ = serve.start(build.DIST, host="0.0.0.0")
    origin = f"http://{ip}:{srv.server_address[1]}"
    try:
        if True:
            context = browser.browser_type.launch_persistent_context(
                str(tmp_path / "profile"), viewport=VIEWPORT, channel="chromium",
                args=[f"--unsafely-treat-insecure-origin-as-secure={origin}"])
            page = context.pages[0] if context.pages else context.new_page()
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(origin + "/")
            page.wait_for_selector("#screenRoot:not([hidden])", timeout=10000)
            assert page.evaluate("() => window.isSecureContext")
            status = wait_cache_complete(page, 40)
            assert status and status["cached"] == status["total"], status

            serve.FAULT["mode"] = "all_down"  # VCU switched off: no files, no API
            page.reload()
            page.wait_for_selector("#screenRoot:not([hidden])", timeout=15000)
            page.evaluate("localStorage.setItem('touchEngineeringMode','1')")
            page.reload()
            page.wait_for_selector("#screenRoot:not([hidden])", timeout=15000)
            assert wait_until(lambda: is_offline_marked(page), 10)

            broken = {}
            for section in SECTIONS:
                goto_section(page, section)
                for tab in visible_tabs(page) or [None]:
                    if tab is not None:
                        page.click(f".tab[data-tab-index='{tab}']")
                    page.wait_for_timeout(600)
                    missing = page.evaluate(
                        "() => Array.from(document.querySelectorAll('#screenRoot img'))"
                        ".filter(i => i.getAttribute('src') && i.complete && i.naturalWidth === 0)"
                        ".map(i => i.getAttribute('src'))")
                    if missing:
                        broken[f"{section}-{tab}"] = missing
            screenshot(page, "offline-radio-last-view")
            assert not broken, broken
            assert not errors, errors
            context.close()
    finally:
        serve.FAULT["mode"] = "ok"
        srv.shutdown()

def test_needle_calibration_popup(page, server, api):
    """ECU > Needle: row opens the Target-charge style popup; slider and reset reach the VCU.
    ECU > Emulation: "Override" switches between calculated values and manual menus."""
    open_app(page, server)
    enable_engineering(page)
    goto_section(page, "ecu")
    page.click(".tab[data-tab-index='2']")  # Needle
    page.click(".pt-row[data-pt-menu-key='val:cluster_needle_neutral']")
    page.wait_for_selector(".pt-vertical-slider[data-pt-vertical-slider-key='val:cluster_needle_neutral']")
    box = stable_box(page.locator(".pt-vertical-slider[data-pt-vertical-slider-key='val:cluster_needle_neutral']"))
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.5)
    assert wait_until(lambda: any(s["path"] == "/api/set-ecu" and s["key"] == "cluster_needle_neutral"
                                  for s in api.stats()["sets"]), 5)
    sent = [s for s in api.stats()["sets"] if s["key"] == "cluster_needle_neutral"][-1]["value"]
    assert 4400 <= float(sent) <= 4600, sent
    screenshot(page, "ecu-needle-popup")
    page.mouse.click(160, 300)  # outside the panel: close
    assert page.query_selector(".pt-row[data-pt-menu-key='val:cluster_needle_drive_offset']")
    page.click(".pt-row[data-pt-menu-key='opt:reset_calibration']")
    page.click(".pt-popup-option[data-pt-option-value='1']")
    assert wait_until(lambda: any(s["path"] == "/api/set" and s["key"] == "reset_calibration" for s in api.stats()["sets"]), 5)

    page.click(".tab[data-tab-index='1']")  # Emulation
    assert not page.query_selector(".pt-row[data-pt-menu-key='val:engine_speed_rpm']"), "override off: no menus"
    page.click(".pt-row:has([data-pt-checkbox='emu:override'])")
    page.click("[data-pt-checkbox='ecu:check_engine_light']")
    assert wait_until(lambda: any(s["key"] == "check_engine_light" and s["value"] == "1" for s in api.stats()["sets"]), 5)
    assert page.query_selector(".pt-row[data-pt-menu-key='val:engine_speed_rpm']")
    screenshot(page, "ecu-emulation")
    page.click(".pt-row:has([data-pt-checkbox='emu:override'])")  # off: every override back to auto
    assert wait_until(lambda: any(s["key"] == "engine_speed_rpm" and s["value"] == "auto" for s in api.stats()["sets"]), 5)
    assert not page.probe.errors


def test_value_tap_opens_graph(page, server, api):
    """VCU-REQ-023: tapping a value row opens its live graph, the close button closes it."""
    open_app(page, server)
    goto_section(page, "vehicle")
    page.click(".pt-row:has([data-chart-key='sdu_udc'])")
    page.wait_for_selector(".pt-style-chart #metricChartCanvas")
    page.wait_for_timeout(2500)
    assert page.evaluate("() => document.querySelector('.metric-chart-label').textContent") == "DC voltage"
    page.click("[data-chart-close]")
    assert not page.query_selector(".pt-style-chart")
    assert not page.probe.errors


def test_selected_direction_in_vehicle_view(page, server, api):
    """Issue #34: the inverter in this car reports seldir -1 when driving forward; the engine
    page shows that as Drive and +1 as Reverse (same rule as the needle calculation)."""
    seldir = {"value": -1}

    def set_seldir(route):
        response = route.fetch()
        body = response.json()
        body["sdu_seldir"] = seldir["value"]
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), set_seldir)
    open_app(page, server)
    goto_section(page, "vehicle")
    row = page.locator(".pt-row:has-text('Selected direction')")
    for raw, text in [(-1, "Drive"), (0, "Neutral"), (1, "Reverse")]:
        seldir["value"] = raw
        page.wait_for_timeout(1500)
        assert text in row.inner_text(), (raw, row.inner_text())


def test_porsche_stage_patches_instead_of_rebuilding(page, server, api):
    """Issue #55 (review P-05): the Porsche stage applies a poll by changing only what differs.
    A row stays the same DOM element while its value text follows the live data."""
    seldir = {"value": -1}

    def set_seldir(route):
        response = route.fetch()
        body = response.json()
        body["sdu_seldir"] = seldir["value"]
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), set_seldir)
    open_app(page, server)
    goto_section(page, "vehicle")
    row = page.locator(".pt-row:has-text('Selected direction')")
    row.wait_for()
    row.evaluate("el => { window.__keptRow = el; }")
    for raw, text in [(1, "Reverse"), (0, "Neutral")]:
        seldir["value"] = raw
        page.wait_for_timeout(1500)
        assert text in row.inner_text(), (raw, row.inner_text())
        assert page.evaluate("document.contains(window.__keptRow)")


def test_vehicle_tab_shows_driving_data_only(page, server, api):
    """Issue #35: the Vehicle tab shows outside temperature plus driving data; gear, indicators,
    PSM lamp, handbrake, brake light and light dimmer only in engineering mode."""
    hidden = ["Gear position", "Indicator left", "Indicator right", "PSM lamp", "Handbrake",
              "Brake light switch", "Light dimmer"]
    open_app(page, server)
    goto_section(page, "vehicle")
    page.click(".tab:has-text('Vehicle')")
    page.wait_for_timeout(800)
    text = page.locator(".pt-list").inner_text()
    for label in ["Vehicle speed", "Steering angle", "Lateral acceleration", "Outside temperature"]:
        assert label in text, label
    for label in hidden:
        assert label not in text, label
    enable_engineering(page)
    goto_section(page, "vehicle")
    page.click(".tab:has-text('Vehicle')")
    page.wait_for_timeout(800)
    text = page.locator(".pt-list").inner_text()
    for label in hidden:
        assert label in text, label


def test_lateral_acceleration_dash_while_abs_initialises(page, server, api):
    """Issue #12: lat_g from 0x1A0 byte 7 in g; the firmware sends null while the ABS
    initialises (raw 0), the row then shows "--"."""
    lat = {"value": 0.25}

    def set_lat(route):
        response = route.fetch()
        body = response.json()
        body["lat_g"] = lat["value"]
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), set_lat)
    open_app(page, server)
    goto_section(page, "vehicle")
    page.click(".tab:has-text('Vehicle')")
    cell = "() => document.querySelector(\"[data-chart-key='lat_g']\").textContent"
    assert wait_until(lambda: page.evaluate(cell) == "0.25g", 5), page.evaluate(cell)
    lat["value"] = None
    assert wait_until(lambda: page.evaluate(cell) == "--g", 5), page.evaluate(cell)


def test_live_poll_period_per_page(page, server, api):
    """Issue #39: driving pages poll /api/live about every 250 ms, engineering pages every 1 s."""
    open_app(page, server)
    goto_section(page, "vehicle")
    page.wait_for_timeout(500)
    start = api.stats()["live"]
    page.wait_for_timeout(4000)
    fast = api.stats()["live"] - start
    enable_engineering(page)
    goto_section(page, "ecu")
    page.wait_for_timeout(1500)
    start = api.stats()["live"]
    page.wait_for_timeout(4000)
    slow = api.stats()["live"] - start
    # 4 s: 250 ms gives about 13-16 requests, 1 s about 4; margins for a loaded test machine
    assert fast >= 8, fast
    assert slow <= 6, slow


def test_contactor_detail_row(page, server, api):
    """Issue #2: Battery shows the 0x41F contactor detail; "--" while 0x41F is stale."""
    values = {"battery_positive_state": 3, "battery_precharge_state": 1, "battery_negative_closed": True,
              "battery_cm_dtc": 0, "battery_positive_dtc": 7, "battery_precharge_dtc": 0}
    stale = {"on": False}

    def patch(route):
        response = route.fetch()
        body = response.json()
        body.update(values)
        if stale["on"]:
            body["stale"] = list(values)
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), patch)
    open_app(page, server)
    goto_section(page, "vehicle")
    page.click(".tab:has-text('Battery')")
    row = page.locator(".pt-row:has-text('Contactor detail')")
    assert wait_until(lambda: "+ Closed" in row.inner_text(), 5), row.inner_text()
    text = row.inner_text()
    assert "Pre Open" in text and "− Closed" in text and "DTC + 7" in text, text
    stale["on"] = True
    assert wait_until(lambda: "--" in row.inner_text(), 5), row.inner_text()


def test_bms_warnings_and_faults(page, server, api):
    """Issue #62: Battery shows the TeensyBMS cell warnings (0x41C byte 6) apart from the DTC
    faults (byte 5, bit 7 = cell limit); "--" while 0x41C is stale."""
    values = {"battery_warn_cell_overvoltage": False, "battery_warn_cell_undervoltage": False,
              "battery_warn_cell_overtemp": False, "battery_dtc_flags": 0}
    stale = {"on": False}

    def patch(route):
        response = route.fetch()
        body = response.json()
        body.update(values)
        body["stale"] = list(values) if stale["on"] else []
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), patch)
    open_app(page, server)
    goto_section(page, "vehicle")
    page.click(".tab:has-text('Battery')")
    warn = page.locator(".pt-row:has-text('BMS warnings')")
    fault = page.locator(".pt-row:has-text('BMS faults')")
    assert wait_until(lambda: "None" in warn.inner_text() and "None" in fault.inner_text(), 5), (warn.inner_text(), fault.inner_text())
    values.update(battery_warn_cell_overvoltage=True, battery_warn_cell_overtemp=True, battery_dtc_flags=128 + 8)
    assert wait_until(lambda: "Cell overvoltage, Cell overtemperature" in warn.inner_text(), 5), warn.inner_text()
    assert wait_until(lambda: "Contactor, Cell limit" in fault.inner_text(), 5), fault.inner_text()
    stale["on"] = True
    assert wait_until(lambda: "--" in warn.inner_text() and "--" in fault.inner_text(), 5)


def overlay_text(page):
    return page.evaluate("() => { const o = document.querySelector('.fault-overlay'); return o && !o.hidden ? o.innerText : ''; }")


def test_fault_overlay_log_and_detail(page, server, api):
    """Issue #61 (VCU-REQ-027): a new fault shows the overlay over the menu (closes with X); the
    Faults tab of the Energy Flow area lists it, a tap shows text and freeze frame."""
    open_app(page, server)
    page.wait_for_timeout(1200)
    assert overlay_text(page) == ""
    api.fault_event(211, "fault")
    assert wait_until(lambda: "Contactor manager fault" in overlay_text(page), 5), overlay_text(page)
    assert "FAULT" in overlay_text(page)  # upper case by CSS
    page.click(".fault-overlay-close")
    assert wait_until(lambda: overlay_text(page) == "", 3)
    goto_section(page, "faults")
    row = page.locator(".pt-row:has-text('Contactor manager fault')")
    row.wait_for()
    assert "active" in row.inner_text()
    row.click()
    detail = page.locator(".pt-fault-detail")
    detail.wait_for()
    text = detail.inner_text()
    assert "Stop safely" in text and "42 km/h" in text and "61.5 %" in text and "352.1 V" in text, text
    screenshot(page, "faults-detail")
    page.mouse.click(150, 300)  # beside the popup
    assert wait_until(lambda: page.locator(".pt-fault-detail").count() == 0, 3)
    assert not page.probe.errors and not page.probe.console_errors, (page.probe.errors, page.probe.console_errors)


def test_fault_overlay_warning_once_per_drive(page, server, api):
    """Issue #61: the same warning shows the overlay once per drive, a fault on every occurrence;
    a tap beside the overlay closes it."""
    open_app(page, server)
    page.wait_for_timeout(1200)
    api.fault_event(101, "warning")
    assert wait_until(lambda: "Cell overvoltage" in overlay_text(page), 5)
    page.mouse.click(30, 30)  # beside the panel
    assert wait_until(lambda: overlay_text(page) == "", 3)
    api.fault_event(101, "warning")
    page.wait_for_timeout(2000)
    assert overlay_text(page) == ""
    api.fault_event(220, "fault")
    assert wait_until(lambda: "Inverter error" in overlay_text(page), 5)
    page.click(".fault-overlay-close")
    api.fault_event(220, "fault")
    assert wait_until(lambda: "Inverter error" in overlay_text(page) and "2×" in overlay_text(page), 5), overlay_text(page)


def test_fault_log_clear_export_and_clock(page, server, api):
    """Issue #61: Export saves the log as a file, Clear log empties it after confirmation; the
    PWA gives the VCU its wall clock (clock_epoch)."""
    api.fault_event(230, "fault", active=False)
    api.fault_event(102, "warning", active=False)
    open_app(page, server)
    goto_section(page, "faults")
    page.locator(".pt-row:has-text('DC/DC fault')").wait_for()
    assert any(s["key"] == "clock_epoch" for s in api.stats()["sets"])
    with page.expect_download() as info:
        page.click(".pt-row:has-text('Export')")
    download = info.value
    assert download.suggested_filename.startswith("vcu-faults-") and download.suggested_filename.endswith(".json")
    data = json.loads(open(download.path(), encoding="utf-8").read())
    assert [e["title"] for e in data["entries"]] == ["Cell undervoltage", "DC/DC fault"], data
    page.click(".pt-row:has-text('Clear log')")
    page.click(".pt-popup-option[data-pt-option-value='1']")
    assert wait_until(lambda: "No entries" in page.locator(".pt-list").inner_text(), 5)


def test_pwa_requests_only_firmware_fields(page, server, api):
    """Issue #51 (review A-07): every field the PWA asks for in /api/live?fields= exists in the
    firmware (signal table plus the fields webinterface.cpp adds). A renamed or removed firmware
    field fails here instead of showing "--" in the car."""
    import mock_api
    known = mock_api.firmware_live_keys()
    assert len(known) > 200, len(known)
    requested = set()

    def collect(request):
        query = parse_qs(urlsplit(request.url).query)
        for value in query.get("fields", []):
            requested.update(f for f in value.split(",") if f)

    page.on("request", lambda request: collect(request) if "/api/live" in request.url else None)
    open_app(page, server)
    for engineering in (False, True):
        if engineering:
            enable_engineering(page)
        for section in SECTIONS:
            if not page.evaluate(f"() => {{ const b = document.querySelector(\".l1-icon[data-section='{section}']\"); return !!b && !b.hidden; }}"):
                continue
            goto_section(page, section)
            for tab in visible_tabs(page) or [None]:
                if tab is not None:
                    page.click(f".tab[data-tab-index='{tab}']")
                page.wait_for_timeout(700)  # at least one poll with this view's fields
    unknown = sorted(requested - known)
    assert requested, "no fields= request seen"
    assert not unknown, unknown


def test_api_version_mismatch_warns(page, server, api):
    """Issue #51: a firmware with another api_version marks the clock like a lost connection and the
    network popup names the versions; the matching version does not."""
    version = {"api": 2}  # VCU_API_VERSION 2 since 2026-12-18 (wheel speeds renamed)

    def patch(route):
        response = route.fetch()
        body = response.json()
        body["api_version"] = version["api"]
        body["fw_version"] = "0.1.0 Dec 17 2026"
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), patch)
    open_app(page, server)
    page.wait_for_timeout(1200)
    assert not is_offline_marked(page)
    version["api"] = 3
    assert wait_until(lambda: is_offline_marked(page), 5)
    goto_section(page, "vehicle")  # the clock is shown on the vehicle pages, not on Home
    page.click("#topbarTime")
    page.wait_for_selector("[data-fw-version]")
    text = page.locator("[data-fw-version]").inner_text()
    assert "API 3" in text and "erwartet 2" in text, text


def test_missing_values_show_dash(page, server, api):
    """VCU-REQ-013: values listed in "stale" show "--" with their unit, never the old number."""
    def add_stale(route):
        response = route.fetch()
        body = response.json()
        body["stale"] = ["sdu_udc"]
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live\?"), add_stale)
    open_app(page, server)
    goto_section(page, "vehicle")
    page.wait_for_timeout(1500)
    text = page.evaluate("() => document.querySelector(\"[data-chart-key='sdu_udc']\").textContent")
    assert text == "--V", text


def test_night_mode_from_light_dimmer(page, server, api):
    """Night mode (user 2026-12-12): light dimmer 0x520 above 80 darkens the screen, 80 or less not."""
    dimmer = {"value": 95}

    def set_dimmer(route):
        response = route.fetch()
        body = response.json()
        body["light_dimmer"] = dimmer["value"]
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), set_dimmer)
    open_app(page, server)
    page.wait_for_timeout(1500)
    assert page.evaluate("() => document.documentElement.classList.contains('is-night')")
    assert "brightness" in page.evaluate("() => getComputedStyle(document.getElementById('screenRoot')).filter")
    dimmer["value"] = 80
    page.wait_for_timeout(1500)
    assert not page.evaluate("() => document.documentElement.classList.contains('is-night')")


def test_trip_rows_show_dash_until_firmware_sends(page, server, api):
    """VCU-REQ-026: tabs "Since start" and "Total" (user 2026-12-18) each with distance, time, average
    speed, consumption, net and recuperated energy (no "Energy out"); energy "--" without BMS counters;
    reset only on "Total", it sends trip_reset=1."""
    labels = ["Distance", "Driving time", "Average speed", "Average consumption", "Net energy", "Energy recuperated"]
    open_app(page, server)
    goto_section(page, "stopwatch")
    for index, prefix, reset in [(0, "trip_", False), (1, "trip_total_", True)]:
        page.click(f".tab[data-tab-index='{index}']")
        page.wait_for_timeout(800)
        text = page.locator(".pt-list").inner_text()
        for label in labels:
            assert label in text, (index, label)
        assert ("Reset total" in text) == reset, index
        assert "Energy out" not in text
        key = prefix + "energy_regen_kwh"
        assert page.evaluate(f"() => document.querySelector(\"[data-chart-key='{key}']\").textContent") == "--kWh"
    page.click(".pt-row[data-pt-menu-key='opt:trip_reset']")
    page.click("[data-pt-option-key='opt:trip_reset'][data-pt-option-value='1']")
    assert wait_until(lambda: any(s["path"] == "/api/set" and s["key"] == "trip_reset" for s in api.stats()["sets"]), 5)


def test_energy_flow_lines_and_labels_follow_live_values(page, server, api):
    """Energy flow (user 2026-12-16): front junction box, heater and DC-DC wired in. Energy out of
    the battery green (drive, junction box), into it blue and reversed (recuperation, charging);
    charger, DC-DC and heater lines green with flow towards the load, else gray. The pipe animation
    runs from the last to the first rendered point, so the rendered first point is the flow target.
    Labels show kW, "Off" or "--"; SOC with the contactor state (only when not closed)."""
    values = {"sdu_power_kw": 42.4, "battery_charge_power_w": 0, "heater_active": True,
              "battery_pack_power_kw": 48.3, "dcdc_input_w": 400, "battery_soc_pct": 64.2,
              "battery_contactor_state": 4}

    def set_values(route):
        response = route.fetch()
        body = response.json()
        body.update(values)
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), set_values)
    open_app(page, server)
    goto_section(page, "ventilation")
    page.wait_for_timeout(1500)
    pipe_color = "(id) => document.querySelector(`[data-energy-image='${id}'] .coolant-pipe`).className"
    first_point = "(id) => document.querySelector(`[data-energy-image='${id}'] .coolant-pipe`).style.left"
    label = r"(id) => document.querySelector(`[data-energy-label='${id}']`).innerText.replace(/\s+/g, ' ')"
    assert page.evaluate(label, "label_drive") == "Drive 42kW"
    # Heater power from the shunt balance: battery - SDU - DC-DC + charger = 48.3 - 42.4 - 0.4 = 5.5
    assert page.evaluate(label, "label_heater") == "Heater 5.5kW"
    assert page.evaluate(label, "label_dcdc") == "DC-DC 0.40kW"
    assert page.evaluate(label, "label_charge") == "Charger Off"
    assert page.evaluate(label, "label_battery") == "Battery -48kW"  # display: + charging, - discharging
    assert page.evaluate(label, "label_soc") == "Closed 64%"
    battery_dimmed = "() => document.querySelector(\".energy-flow-item[data-energy-image='hv_battery']\").classList.contains('is-dimmed')"
    assert not page.evaluate(battery_dimmed)
    assert "green" in page.evaluate(pipe_color, "connection_battery_to_sdu")
    assert "green" in page.evaluate(pipe_color, "connection_battery_to_junction")
    battery_side = page.evaluate(first_point, "connection_battery_to_junction")
    assert battery_side == "427px"  # flow target: junction box
    assert page.evaluate(first_point, "connection_junction_to_heater") == "262px"  # flow target: heater
    assert "gray" in page.evaluate(pipe_color, "connection_charger_to_junction")
    assert page.evaluate("() => !document.querySelector(\"[data-energy-label='label_junction']\")")
    assert "green" in page.evaluate(pipe_color, "connection_junction_to_heater")
    assert "green" in page.evaluate(pipe_color, "connection_junction_to_dcdc")
    for image in ["front_junction_box", "cabin_heater"]:  # loaded (under test load later than 1.5 s, #52)
        assert wait_until(lambda: page.evaluate(
            f"() => document.querySelector(\"img[data-energy-image='{image}']\").naturalWidth") > 0, 5), image

    values.update({"sdu_power_kw": -12.0, "battery_charge_power_w": 7400, "heater_active": False,
                   "battery_pack_power_kw": -19.0})
    page.wait_for_timeout(1500)
    assert page.evaluate(label, "label_drive") == "Recuperation 12kW"
    assert page.evaluate(label, "label_charge") == "Charger 7.4kW"
    assert page.evaluate(label, "label_battery") == "Battery 19kW"
    assert "blue" in page.evaluate(pipe_color, "connection_battery_to_sdu")
    assert "blue" in page.evaluate(pipe_color, "connection_battery_to_junction")
    assert page.evaluate(first_point, "connection_battery_to_junction") == "668px"  # flow into the battery
    assert "blue" in page.evaluate(pipe_color, "connection_charger_to_junction")
    assert "blue" in page.evaluate(pipe_color, "connection_charge_port_to_charger")
    assert "gray" in page.evaluate(pipe_color, "connection_junction_to_heater")
    assert page.evaluate(label, "label_heater") == "Heater Off"

    values.update({"battery_contactor_state": 2})
    page.wait_for_timeout(1500)
    assert page.evaluate(label, "label_soc") == "Precharge 64%"
    values.update({"battery_contactor_state": 1})
    page.wait_for_timeout(1500)
    assert page.evaluate(battery_dimmed)
    assert page.evaluate(label, "label_soc") == "Open 64%"

    values.update({"sdu_power_kw": None, "stale": ["battery_charge_power_w"]})
    page.wait_for_timeout(1500)
    assert page.evaluate(label, "label_drive") == "Drive --kW"
    assert page.evaluate(label, "label_charge") == "Charger --kW"
    assert "gray" in page.evaluate(pipe_color, "connection_battery_to_sdu")
    assert not page.probe.errors


def test_energy_flow_animation_keeps_phase_across_updates(page, server, api):
    """Energy flow (user 2026-12-16): live updates re-render the lines; the animation must not jump
    back to the start (phase taken from the clock)."""
    open_app(page, server)
    goto_section(page, "ventilation")
    page.wait_for_timeout(1500)
    delay = "() => parseFloat(document.querySelector(\"[data-energy-image='connection_junction_to_dcdc'] .coolant-pipe\").style.getPropertyValue('--delay'))"
    first = page.evaluate(delay)
    page.wait_for_timeout(1300)
    second = page.evaluate(delay)
    assert first != second  # re-rendered with a later phase, not reset to the same start value
    assert not page.probe.errors


def test_start_screen_follows_loading_and_tap_skips(page, server, api):
    """Start screen (user 2026-12-16, from the my Porsche app): outline builds up with the loading
    progress up to 90 % without data, 100 % and hidden once data arrive; a tap skips it."""
    api.fault("slow", delay_ms=2500)
    page.goto(server + "/")
    page.wait_for_timeout(1200)
    pct = page.evaluate("() => parseInt(document.getElementById('introPct').textContent, 10)")
    assert 20 <= pct <= 90, pct
    assert page.evaluate("() => document.getElementById('screenRoot').hidden")
    page.wait_for_selector("#screenRoot:not([hidden])", timeout=6000)

    api.reset()
    page.goto(server + "/")
    page.wait_for_timeout(100)
    if page.evaluate("() => !!document.getElementById('introSplash')"):
        page.click("#introSplash", force=True)
    page.wait_for_selector("#screenRoot:not([hidden])", timeout=1000)
    assert not page.probe.errors


def test_car_pictures_front_lit_and_rear(page, server, api):
    """Car pictures (user 2026-12-16): home shows the front half with headlights on, the vehicle
    tab the rear half with tail lights on."""
    open_app(page, server)
    page.wait_for_timeout(800)
    assert page.evaluate("() => document.getElementById('homeHeroImage').getAttribute('src')").startswith("i/front-lit.webp")
    assert page.evaluate("() => document.getElementById('homeHeroImage').naturalWidth") > 0
    goto_section(page, "vehicle")
    page.click(".tab[data-tab-index='3']")
    page.wait_for_timeout(800)
    rear = "() => document.querySelector('.pt-front-stage img')"
    assert page.evaluate(rear + ".getAttribute('src')").startswith("i/rear.webp")
    assert page.evaluate(rear + ".naturalWidth") > 0
    assert not page.probe.errors


def test_clock_long_press_does_not_select_text(page, server, api):
    """Issue #37: the clock is the engineering access (long press); Android Chrome must neither
    select the time nor open a context menu. The field itself stays unchanged."""
    open_app(page, server)
    style = page.evaluate("() => { const s = getComputedStyle(document.getElementById('topbarTime'));"
                          " return [s.userSelect || s.webkitUserSelect, s.touchAction]; }")
    assert style == ["none", "none"], style
    prevented = page.evaluate("""() => {
        const el = document.getElementById('topbarTime');
        const menu = new MouseEvent('contextmenu', {bubbles: true, cancelable: true});
        const select = new Event('selectstart', {bubbles: true, cancelable: true});
        el.dispatchEvent(menu); el.dispatchEvent(select);
        return [menu.defaultPrevented, select.defaultPrevented];
    }""")
    assert prevented == [True, True]
    assert not page.probe.errors


def test_battery_cell_rows_open_min_chart(page, server, api):
    """Issue #36: tapping cell voltage / cell temperature on Vehicle > Battery opens the live chart
    of the min value (no own average)."""
    open_app(page, server)
    goto_section(page, "vehicle")
    page.click(".tab[data-tab-index='1']")
    page.wait_for_timeout(800)
    for label, key in [("Cell voltage", "battery_cell_v_min"), ("Cell temperature", "battery_cell_t_min_c")]:
        page.click(f".pt-row:has(.pt-row-copy strong:text-is('{label}'))")
        page.wait_for_selector("#metricChartCanvas", timeout=3000)
        assert page.evaluate("() => document.querySelector('[data-chart-close]') !== null")
        page.click("[data-chart-close]")
        page.wait_for_timeout(300)
        assert page.evaluate("() => !document.getElementById('metricChartCanvas')")
        assert page.evaluate(f"() => !!document.querySelector(\"[data-chart-key='{key}']\")")
    assert not page.probe.errors


def test_home_shows_dash_without_battery_data(page, server, api):
    """Issue #26 / review U-01: without data the home page shows "--", no invented values
    (formerly SoC 28 %, 85 km, 193 kW); with data the firmware fields are used."""
    values = {"battery_soc_pct": None, "battery_pack_power_kw": None, "sdu_udc": None, "sdu_idc": None,
              "battery_charging_active": False, "battery_charge_power_w": 0}

    def set_values(route):
        response = route.fetch()
        body = response.json()
        body.update(values)
        route.fulfill(response=response, json=body)

    page.route(re.compile(r"/api/live"), set_values)
    open_app(page, server)
    page.wait_for_timeout(1500)
    text = lambda key: page.evaluate(f"() => document.getElementById('{key}').textContent.trim()")
    assert text("homeBatteryPercentValue") == "--"
    assert text("homeBatteryRangeValue") == "--"
    assert text("homeBatteryPowerValue").startswith("--")
    values.update({"battery_soc_pct": 64.4, "battery_pack_power_kw": 12.3})
    page.wait_for_timeout(1500)
    assert text("homeBatteryPercentValue") == "64"
    assert text("homeBatteryRangeValue") == "196"
    assert text("homeBatteryPowerValue").startswith("12")
    assert not page.probe.errors
