/*
 * Network layer for the VCU touch PWA.
 * - Every request has a timeout (a hung VCU never blocks the UI).
 * - Responses must be a JSON object; anything else is rejected.
 * - Set requests run one at a time; a newer value for the same key replaces a queued one.
 * - Polling pauses while the page is hidden and backs off after failures.
 * - Live values come pushed over the WebSocket /ws when it works; polling is the fallback.
 */
(function () {
  "use strict";

  const config = window.VCU_CONFIG || {};
  const API_BASE = typeof config.apiBase === "string" ? config.apiBase.replace(/\/+$/, "") : "";
  const DEFAULT_TIMEOUT_MS = 2500;

  function NetError(kind, message, status) {
    const error = new Error(message);
    error.kind = kind;
    error.status = status || 0;
    return error;
  }

  async function getJson(path, options) {
    const opts = options || {};
    const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? window.setTimeout(function () { controller.abort(); }, timeoutMs) : null;
    let response;
    try {
      response = await fetch(API_BASE + path, {
        method: opts.method || "GET",
        cache: "no-store",
        headers: opts.headers,
        body: opts.body,
        signal: controller ? controller.signal : undefined
      });
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw NetError("timeout", "timeout after " + timeoutMs + " ms");
      }
      throw NetError("network", "VCU not reachable");
    } finally {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    }
    if (!response.ok) {
      throw NetError("http", "HTTP " + response.status, response.status);
    }
    let text;
    try {
      text = await response.text();
    } catch (_) {
      throw NetError("network", "response interrupted");
    }
    if (text.length > 512 * 1024) {
      throw NetError("format", "response too large");
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw NetError("format", "invalid JSON");
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      throw NetError("format", "unexpected response");
    }
    return data;
  }

  /* Serialised set queue: one request in flight, latest value per key wins. */
  const pending = new Map();
  let draining = false;
  const listeners = [];

  function onSetResult(listener) {
    listeners.push(listener);
  }

  function emit(result) {
    listeners.forEach(function (listener) {
      try {
        listener(result);
      } catch (error) {
        console.error("set listener failed", error);
      }
    });
  }

  async function drain() {
    if (draining) {
      return;
    }
    draining = true;
    try {
      while (pending.size) {
        const entry = pending.entries().next().value;
        const key = entry[0];
        const job = entry[1];
        pending.delete(key);
        const query = new URLSearchParams();
        query.set(job.param, String(job.value));
        query.set("fields", job.param);  // small response instead of the whole /api/live (P-01)
        try {
          /* POST with the X-VCU header: the VCU rejects writes without it (review B-08). */
          const data = await getJson(job.endpoint + "?" + query.toString(),
            { timeoutMs: 3000, method: "POST", headers: { "X-VCU": "1" } });
          emit({ ok: true, key: job.param, value: job.value, data: data });
        } catch (error) {
          emit({ ok: false, key: job.param, value: job.value, error: error });
        }
      }
    } finally {
      draining = false;
    }
  }

  function set(param, value, endpoint) {
    const target = endpoint || "/api/set";
    pending.set(target + "|" + param, { endpoint: target, param: param, value: value });
    drain();
  }

  function isSetPending(param) {
    for (const job of pending.values()) {
      if (job.param === param) {
        return true;
      }
    }
    return false;
  }

  /* Poller with backoff and visibility handling. */
  function createPoller(task, options) {
    const opts = options || {};
    // intervalMs: number or function returning the current period (e.g. per page)
    function baseMs() {
      const value = typeof opts.intervalMs === "function" ? opts.intervalMs() : opts.intervalMs;
      return value || 1000;
    }
    const maxMs = opts.maxIntervalMs || 5000;
    let failures = 0;
    let timer = null;
    let running = false;
    let stopped = true;

    function nextDelay() {
      if (!failures) {
        return baseMs();
      }
      return Math.min(maxMs, baseMs() * Math.pow(2, failures - 1));
    }

    function schedule(delay) {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(tick, delay);
    }

    async function tick() {
      timer = null;
      if (stopped || running) {
        return;
      }
      if (document.hidden) {
        return; /* resumed by visibilitychange */
      }
      running = true;
      try {
        const ok = await task();
        failures = ok ? 0 : failures + 1;
      } catch (error) {
        failures += 1;
        console.error("poll task failed", error);
      } finally {
        running = false;
      }
      if (!stopped) {
        schedule(nextDelay());
      }
    }

    function kick() {
      if (!stopped && !running) {
        schedule(0);
      }
    }

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        kick();
      }
    });
    window.addEventListener("online", kick);
    window.addEventListener("focus", kick);

    return {
      start: function () {
        stopped = false;
        kick();
      },
      stop: function () {
        stopped = true;
        if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
      },
      kick: kick,
      failures: function () {
        return failures;
      }
    };
  }

  /* Live push (issue #56, VCU-DEC-023): WebSocket /ws. subscribe("fields=...&period=250") sends
   * the subscription (again only when it changed); every text frame is a /api/live object for
   * onData. healthy() is true while frames arrive in time; the caller polls otherwise.
   * Reconnects with backoff 2 s .. 30 s. */
  function createLiveSocket(onData) {
    const url = (function () {
      if (API_BASE) {
        return API_BASE.replace(/^http/, "ws") + "/ws";
      }
      return (window.location.protocol === "https:" ? "wss:" : "ws:") + "//" + window.location.host + "/ws";
    })();
    let socket = null;
    let open = false;
    let subscription = "";
    let sent = "";
    let periodMs = 1000;
    let lastFrameAt = 0;
    let retryMs = 2000;
    let retryTimer = null;

    function connect() {
      retryTimer = null;
      if (socket || typeof window.WebSocket !== "function" || document.hidden) {
        return;
      }
      try {
        socket = new window.WebSocket(url);
      } catch (_) {
        socket = null;
        scheduleRetry();
        return;
      }
      socket.onopen = function () {
        open = true;
        sent = "";
        flush();
      };
      socket.onmessage = function (event) {
        let data;
        try {
          data = JSON.parse(event.data);
        } catch (_) {
          return;
        }
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          return;
        }
        lastFrameAt = Date.now();
        retryMs = 2000;
        onData(data);
      };
      socket.onclose = function () {
        socket = null;
        open = false;
        lastFrameAt = 0;
        scheduleRetry();
      };
      socket.onerror = function () { /* onclose follows */ };
    }

    function scheduleRetry() {
      if (retryTimer === null) {
        retryTimer = window.setTimeout(connect, retryMs);
        retryMs = Math.min(30000, retryMs * 2);
      }
    }

    function flush() {
      if (open && subscription && subscription !== sent) {
        try {
          socket.send(subscription);
          sent = subscription;
        } catch (_) { /* onclose follows */ }
      }
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden && socket) {
        socket.close();  // no pushes for a hidden page; reconnect when visible
      } else if (!document.hidden && !socket && retryTimer === null) {
        connect();
      }
    });

    return {
      subscribe: function (query, period) {
        const changed = query + "&period=" + period !== subscription;
        subscription = query + "&period=" + period;
        periodMs = period;
        if (changed) {
          lastFrameAt = 0;  // the old frames do not carry the new fields: poll once
        }
        if (!socket && retryTimer === null) {
          connect();
        }
        flush();
      },
      healthy: function () {
        return open && lastFrameAt > 0 && Date.now() - lastFrameAt < Math.max(1500, 3 * periodMs);
      }
    };
  }

  window.VcuNet = {
    apiBase: API_BASE,
    getJson: getJson,
    set: set,
    isSetPending: isSetPending,
    onSetResult: onSetResult,
    createPoller: createPoller,
    createLiveSocket: createLiveSocket
  };
})();
