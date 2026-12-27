/* =====================================================================
 * Speed Test — Multi-Stream Speed Test Engine (Ookla-style)
 * ===================================================================== */

/**
 * CORS-enabled Cloudflare edge speed test endpoints (no backend server required).
 */
const DOWNLOAD_URL = "https://speed.cloudflare.com/__down";
const UPLOAD_URL = "https://speed.cloudflare.com/__up";

// Multi-stream measurement configuration
const PING_TOTAL_REQUESTS = 7; // First 2 discarded as warm-up; 5 measured
const PING_WARMUP_COUNT = 2;
const PING_TIMEOUT_MS = 10_000;

const DOWNLOAD_STREAMS = 4; // 4 parallel fetch streams
const DOWNLOAD_DURATION_MS = 8_000; // 8-second sustained download
const DOWNLOAD_WARMUP_MS = 1_000; // Ignore first 1,000 ms TCP slow-start
const DEFAULT_DOWNLOAD_CHUNK_BYTES = 20 * 1024 * 1024; // 20 MB per stream request

const UPLOAD_STREAMS = 3; // 3 parallel XHR POST streams
const UPLOAD_DURATION_MS = 7_500; // 7.5-second sustained upload
const UPLOAD_WARMUP_MS = 1_000; // Ignore first 1,000 ms warm-up
const UPLOAD_BLOB_BYTES = 4 * 1024 * 1024; // 4 MB pre-generated random blob

const UI_TICK_MS = 150; // Smooth live gauge & graph update interval
const EMA_PREV_WEIGHT = 0.7; // Exponential moving average smoothing
const EMA_INSTANT_WEIGHT = 0.3;

const HISTORY_KEY = "netpulse_history_v1";

// Precision SVG gauge geometry (250° arc centered at top)
const GAUGE_STOPS = [0, 5, 10, 50, 100, 250, 500, 1000];
const GAUGE_CX = 190;
const GAUGE_CY = 178;
const GAUGE_RADIUS = 136;
const GAUGE_START_DEG = 145;
const GAUGE_SWEEP_DEG = 250;
const NEEDLE_START_ROT = -125;

// City presets for Network Map
const CITY_PRESETS = {
  bhopal: { label: "Bhopal", lat: 23.2599, lng: 77.4126, zoom: 12 },
  rewa: { label: "Rewa", lat: 24.5362, lng: 81.3037, zoom: 13 },
};

// DOM References
const el = {
  body: document.body,
  brandHomeBtn: document.getElementById("brandHomeBtn"),
  navLinks: Array.from(document.querySelectorAll(".nav__link")),
  viewTargets: Array.from(document.querySelectorAll("[data-view-target]")),

  viewTest: document.getElementById("viewTest"),
  viewResults: document.getElementById("viewResults"),
  viewSettings: document.getElementById("viewSettings"),
  viewMap: document.getElementById("viewMap"),

  statItems: Array.from(document.querySelectorAll(".stat")),
  pingValue: document.getElementById("pingValue"),
  jitterValue: document.getElementById("jitterValue"),
  downloadValue: document.getElementById("downloadValue"),
  uploadValue: document.getElementById("uploadValue"),
  dlUnit: document.getElementById("dlUnit"),
  ulUnit: document.getElementById("ulUnit"),

  statusLine: document.getElementById("statusLine"),
  statusMessage: document.getElementById("statusMessage"),
  statusDismissBtn: document.getElementById("statusDismissBtn"),

  goBtn: document.getElementById("goBtn"),
  goBtnText: document.getElementById("goBtnText"),
  completeActions: document.getElementById("completeActions"),
  pinMapBtn: document.getElementById("pinMapBtn"),
  viewResultsQuickBtn: document.getElementById("viewResultsQuickBtn"),
  cancelTestBtn: document.getElementById("cancelTestBtn"),

  gaugeTrack: document.getElementById("gaugeTrack"),
  gaugeArc: document.getElementById("gaugeArc"),
  gaugeTicks: document.getElementById("gaugeTicks"),
  gaugeNeedleGroup: document.getElementById("gaugeNeedleGroup"),
  gaugeSpeed: document.getElementById("gaugeSpeed"),
  gaugeUnit: document.getElementById("gaugeUnit"),
  gaugePhase: document.getElementById("gaugePhase"),
  liveGraphCanvas: document.getElementById("liveGraphCanvas"),

  metaIsp: document.getElementById("metaIsp"),
  metaServer: document.getElementById("metaServer"),
  metaServerStatus: document.getElementById("metaServerStatus"),

  historyBody: document.getElementById("historyBody"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),

  sizeBtns: Array.from(document.querySelectorAll("[data-size]")),
  unitBtns: Array.from(document.querySelectorAll("[data-unit]")),
  settingIspSelect: document.getElementById("settingIspSelect"),
  settingEndpoint: document.getElementById("settingEndpoint"),

  mapModeBadge: document.getElementById("mapModeBadge"),
  cityBtns: Array.from(document.querySelectorAll("[data-city]")),
  locateMeBtn: document.getElementById("locateMeBtn"),
  filterIsp: document.getElementById("filterIsp"),
  filterTier: document.getElementById("filterTier"),
  openPinFromMapBtn: document.getElementById("openPinFromMapBtn"),
  mapTotalPins: document.getElementById("mapTotalPins"),
  mapAvgSpeed: document.getElementById("mapAvgSpeed"),
  mapDeadZones: document.getElementById("mapDeadZones"),
  mapStatusLine: document.getElementById("mapStatusLine"),
  mapStatusMessage: document.getElementById("mapStatusMessage"),
  mapStatusDismissBtn: document.getElementById("mapStatusDismissBtn"),

  pinModal: document.getElementById("pinModal"),
  closePinModalBtn: document.getElementById("closePinModalBtn"),
  cancelPinBtn: document.getElementById("cancelPinBtn"),
  pinForm: document.getElementById("pinForm"),
  modalDl: document.getElementById("modalDl"),
  modalUl: document.getElementById("modalUl"),
  modalPing: document.getElementById("modalPing"),
  ispBtns: Array.from(document.querySelectorAll("[data-isp]")),
  pinLocationNote: document.getElementById("pinLocationNote"),
  captureGpsBtn: document.getElementById("captureGpsBtn"),
  pinCityBtns: Array.from(document.querySelectorAll("[data-pin-city]")),
  pinCoordStatus: document.getElementById("pinCoordStatus"),
  pinLat: document.getElementById("pinLat"),
  pinLng: document.getElementById("pinLng"),
  pinFormError: document.getElementById("pinFormError"),
  submitPinBtn: document.getElementById("submitPinBtn"),
};

// Application State
const state = {
  isRunning: false,
  cancelled: false,
  downloadChunkBytes: DEFAULT_DOWNLOAD_CHUNK_BYTES,
  unit: "Mbps",
  ispLabel: "Local Network",
  selectedPinIsp: "Jio",

  // Reusable 4 MB random incompressible upload blob (generated once)
  uploadBlob: null,

  // Cancellation handles
  activeAbortControllers: new Set(),
  activeXhrs: new Set(),
  activeTimers: new Set(),

  lastResult: null,

  // Gauge animation state
  arcLength: 0,
  currentMbps: 0,
  targetMbps: 0,
  rafId: null,
  graphMode: "download",
  downloadSamples: [],
  uploadSamples: [],

  // Map state
  map: null,
  markersLayer: null,
  userMarker: null,
  tempPinMarker: null,
  autoLocatedOnce: false,
  allPins: [],
  mapInitialized: false,
};

/* =====================================================================
 * Helpers & Formatting
 * ===================================================================== */

function cacheBust() {
  return `t=${performance.now()}&r=${Math.random()}`;
}

function bytesToMbps(bytes, elapsedMs) {
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return 0;
  }
  return (bytes * 8) / ((elapsedMs / 1000) * 1_000_000);
}

function convertUnit(mbps) {
  return state.unit === "MB/s" ? mbps / 8 : mbps;
}

function formatSpeed(mbps) {
  const val = convertUnit(mbps);
  if (!Number.isFinite(val) || val < 0) return "0.00";
  if (val >= 100) return val.toFixed(1);
  return val.toFixed(2);
}

function formatMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  return ms < 10 ? ms.toFixed(1) : String(Math.round(ms));
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function jitterOf(values) {
  if (values.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < values.length; i++) {
    sum += Math.abs(values[i] - values[i - 1]);
  }
  return sum / (values.length - 1);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function getTier(dlMbps) {
  if (dlMbps > 20) return { key: "fast", label: "Good", color: "#22c55e" };
  if (dlMbps >= 5) return { key: "medium", label: "Moderate", color: "#eab308" };
  return { key: "slow", label: "Dead Zone", color: "#ef4444" };
}

function showMapStatus(msg, kind = "info") {
  if (!el.mapStatusLine || !el.mapStatusMessage) return;
  el.mapStatusLine.hidden = false;
  el.mapStatusLine.className = "status-line status-line--map";
  if (kind === "info") el.mapStatusLine.classList.add("is-info");
  if (kind === "ok") el.mapStatusLine.classList.add("is-ok");
  el.mapStatusMessage.textContent = msg;
}

function hideMapStatus() {
  if (el.mapStatusLine) el.mapStatusLine.hidden = true;
}

function showStatus(msg, kind = "error") {
  el.statusLine.hidden = false;
  el.statusLine.className = "status-line";
  if (kind === "info") el.statusLine.classList.add("is-info");
  if (kind === "ok") el.statusLine.classList.add("is-ok");
  el.statusMessage.textContent = msg;
}

function hideStatus() {
  el.statusLine.hidden = true;
}

function setStage(stage) {
  el.body.dataset.stage = stage;
}

function setPhase(phase, text) {
  el.body.dataset.phase = phase;
  if (text) el.gaugePhase.textContent = text;

  el.statItems.forEach((item) => {
    const k = item.dataset.stat;
    const active =
      (phase === "ping" && (k === "ping" || k === "jitter")) ||
      (phase === "download" && k === "download") ||
      (phase === "upload" && k === "upload");
    item.classList.toggle("is-active", active);
  });

  if (phase === "upload") {
    el.gaugeArc.setAttribute("stroke", "url(#ulArcGrad)");
    state.graphMode = "upload";
  } else {
    el.gaugeArc.setAttribute("stroke", "url(#dlArcGrad)");
    state.graphMode = "download";
  }
}

/**
 * Generate the 4 MB incompressible random Blob once and reuse it across uploads
 * so crypto.getRandomValues() never stalls the CPU during measurement.
 */
function getUploadBlob() {
  if (state.uploadBlob) return state.uploadBlob;
  const buffer = new Uint8Array(UPLOAD_BLOB_BYTES);
  const chunk = 65_536; // max allowed per crypto.getRandomValues() call
  for (let offset = 0; offset < UPLOAD_BLOB_BYTES; offset += chunk) {
    crypto.getRandomValues(buffer.subarray(offset, Math.min(offset + chunk, UPLOAD_BLOB_BYTES)));
  }
  state.uploadBlob = new Blob([buffer], { type: "application/octet-stream" });
  return state.uploadBlob;
}

/* =====================================================================
 * Precision Non-Linear SVG Arc Gauge
 * ===================================================================== */

function polar(cx, cy, r, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function arcPath(cx, cy, r, startDeg, endDeg) {
  const start = polar(cx, cy, r, startDeg);
  const end = polar(cx, cy, r, endDeg);
  const large = endDeg - startDeg <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function speedToRatio(mbps) {
  if (!Number.isFinite(mbps) || mbps <= 0) return 0;
  const max = GAUGE_STOPS[GAUGE_STOPS.length - 1];
  if (mbps >= max) return 1;

  for (let i = 0; i < GAUGE_STOPS.length - 1; i++) {
    const lo = GAUGE_STOPS[i];
    const hi = GAUGE_STOPS[i + 1];
    if (mbps >= lo && mbps <= hi) {
      return (i + (mbps - lo) / (hi - lo)) / (GAUGE_STOPS.length - 1);
    }
  }
  return 0;
}

function initGauge() {
  const d = arcPath(
    GAUGE_CX,
    GAUGE_CY,
    GAUGE_RADIUS,
    GAUGE_START_DEG,
    GAUGE_START_DEG + GAUGE_SWEEP_DEG
  );
  el.gaugeTrack.setAttribute("d", d);
  el.gaugeArc.setAttribute("d", d);

  state.arcLength = el.gaugeArc.getTotalLength();
  el.gaugeArc.style.strokeDasharray = `${state.arcLength}`;
  el.gaugeArc.style.strokeDashoffset = `${state.arcLength}`;

  const ns = "http://www.w3.org/2000/svg";
  el.gaugeTicks.innerHTML = "";
  const segCount = GAUGE_STOPS.length - 1;

  GAUGE_STOPS.forEach((stop, i) => {
    const ratio = i / segCount;
    const angle = GAUGE_START_DEG + ratio * GAUGE_SWEEP_DEG;
    const p1 = polar(GAUGE_CX, GAUGE_CY, GAUGE_RADIUS - 16, angle);
    const p2 = polar(GAUGE_CX, GAUGE_CY, GAUGE_RADIUS - 9, angle);
    const labelPos = polar(GAUGE_CX, GAUGE_CY, GAUGE_RADIUS - 32, angle);

    const tick = document.createElementNS(ns, "line");
    tick.setAttribute("class", "gauge__tick");
    tick.setAttribute("x1", p1.x.toFixed(1));
    tick.setAttribute("y1", p1.y.toFixed(1));
    tick.setAttribute("x2", p2.x.toFixed(1));
    tick.setAttribute("y2", p2.y.toFixed(1));
    el.gaugeTicks.appendChild(tick);

    const label = document.createElementNS(ns, "text");
    label.setAttribute("class", "gauge__tick-label");
    label.setAttribute("x", labelPos.x.toFixed(1));
    label.setAttribute("y", labelPos.y.toFixed(1));
    label.textContent = String(stop);
    el.gaugeTicks.appendChild(label);
  });
}

function animateGaugeFrame() {
  const delta = state.targetMbps - state.currentMbps;
  if (Math.abs(delta) < 0.04) {
    state.currentMbps = state.targetMbps;
    state.rafId = null;
  } else {
    state.currentMbps += delta * 0.22;
    state.rafId = requestAnimationFrame(animateGaugeFrame);
  }

  const ratio = speedToRatio(state.currentMbps);
  const offset = state.arcLength * (1 - ratio);
  el.gaugeArc.style.strokeDashoffset = offset.toFixed(2);

  const rotation = NEEDLE_START_ROT + ratio * GAUGE_SWEEP_DEG;
  el.gaugeNeedleGroup.style.transform = `rotate(${rotation.toFixed(2)}deg)`;
  el.gaugeSpeed.textContent = formatSpeed(state.currentMbps);
}

function setGaugeTarget(mbps) {
  state.targetMbps = Math.max(0, Number.isFinite(mbps) ? mbps : 0);
  if (!state.rafId) {
    state.rafId = requestAnimationFrame(animateGaugeFrame);
  }
}

/* =====================================================================
 * Subtle Flat Real-Time Area Graph (HTML5 Canvas)
 * ===================================================================== */

function drawLiveGraph() {
  const canvas = el.liveGraphCanvas;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 1);
  ctx.lineTo(w, h - 1);
  ctx.stroke();

  const series = state.graphMode === "upload" ? state.uploadSamples : state.downloadSamples;
  if (!series.length) return;

  const isUpload = state.graphMode === "upload";
  const stroke = isUpload ? "#bf71ff" : "#1cbfff";
  const fill = isUpload ? "rgba(191, 113, 255, 0.16)" : "rgba(28, 191, 255, 0.16)";
  const maxVal = Math.max(10, Math.max(...series) * 1.2);
  const topPad = 4;
  const plotH = h - topPad - 2;

  const pts =
    series.length === 1
      ? [
          { x: 0, y: topPad + plotH - (series[0] / maxVal) * plotH },
          { x: w, y: topPad + plotH - (series[0] / maxVal) * plotH },
        ]
      : series.map((v, idx) => ({
          x: (idx / (series.length - 1)) * w,
          y: topPad + plotH - Math.min(v / maxVal, 1) * plotH,
        }));

  ctx.beginPath();
  ctx.moveTo(pts[0].x, h - 1);
  ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) / 2, (prev.y + curr.y) / 2);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.lineTo(last.x, h - 1);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) / 2, (prev.y + curr.y) / 2);
  }
  ctx.lineTo(last.x, last.y);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
}

/* =====================================================================
 * Health Check
 * ===================================================================== */

async function checkServerStatus() {
  el.settingEndpoint.textContent = "speed.cloudflare.com";
  el.metaServer.textContent = "Cloudflare Edge Network";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${DOWNLOAD_URL}?bytes=0&${cacheBust()}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.arrayBuffer();
    el.metaServerStatus.textContent = "Edge ready";
    el.metaServerStatus.className = "meta-sub is-online";
  } catch {
    el.metaServerStatus.textContent = "Edge unreachable";
    el.metaServerStatus.className = "meta-sub is-offline";
  } finally {
    clearTimeout(timer);
  }
}

/* =====================================================================
 * 1. Ping & Jitter (7 sequential requests, discard first 2 warm-ups)
 * ===================================================================== */

async function runPingTest() {
  setPhase("ping", "MEASURING PING");
  const measured = [];

  for (let i = 0; i < PING_TOTAL_REQUESTS; i++) {
    if (state.cancelled) throw new DOMException("Cancelled", "AbortError");

    const controller = new AbortController();
    state.activeAbortControllers.add(controller);
    const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);

    try {
      const t0 = performance.now();
      const res = await fetch(`${DOWNLOAD_URL}?bytes=0&${cacheBust()}&i=${i}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Ping returned HTTP ${res.status}`);
      await res.arrayBuffer();
      const rtt = performance.now() - t0;

      if (i >= PING_WARMUP_COUNT) {
        measured.push(rtt);
        el.pingValue.textContent = formatMs(median(measured));
        if (measured.length >= 2) {
          el.jitterValue.textContent = formatMs(jitterOf(measured));
        }
      }
    } catch (err) {
      if (state.cancelled) throw new DOMException("Cancelled", "AbortError");
      if (err && err.name === "AbortError") {
        throw new Error("Ping timed out. Confirm the backend server is reachable.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
      state.activeAbortControllers.delete(controller);
    }
  }

  const pingMedian = median(measured);
  const pingMin = Math.min(...measured);
  const jitter = jitterOf(measured);

  el.pingValue.textContent = formatMs(pingMedian);
  el.jitterValue.textContent = formatMs(jitter);

  console.log("[Speed Test Ping]", {
    rawSamplesMs: measured.map((v) => Number(v.toFixed(2))),
    medianMs: Number(pingMedian.toFixed(2)),
    minMs: Number(pingMin.toFixed(2)),
    jitterMs: Number(jitter.toFixed(2)),
  });

  return {
    ping: Number(pingMedian.toFixed(1)),
    jitter: Number(jitter.toFixed(1)),
  };
}

/* =====================================================================
 * 2. Download Test (4 Parallel Fetch ReadableStreams, 8s, 1s Warm-Up)
 * ===================================================================== */

function runDownloadTest() {
  setPhase("download", "DOWNLOAD");
  state.downloadSamples = [];
  setGaugeTarget(0);
  drawLiveGraph();

  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    state.activeAbortControllers.add(controller);

    const startTime = performance.now();
    let totalBytesDownloaded = 0;
    let warmupBytes = 0;
    let warmupTime = null;
    let prevSampleBytes = 0;
    let prevSampleTime = startTime;
    let smoothedMbps = null;
    let finished = false;
    let firstError = null;
    let successfulReads = 0;

    function finish(err) {
      if (finished) return;
      finished = true;

      clearTimeout(endTimer);
      clearInterval(uiInterval);
      state.activeTimers.delete(endTimer);
      state.activeTimers.delete(uiInterval);
      state.activeAbortControllers.delete(controller);

      if (!controller.signal.aborted) {
        controller.abort();
      }

      if (err) {
        reject(err);
        return;
      }

      const endTime = performance.now();
      const totalElapsedMs = endTime - startTime;

      let measuredBytes;
      let measuredElapsedMs;
      if (warmupTime !== null && endTime - warmupTime > 100 && totalBytesDownloaded > warmupBytes) {
        measuredBytes = totalBytesDownloaded - warmupBytes;
        measuredElapsedMs = endTime - warmupTime;
      } else {
        measuredBytes = totalBytesDownloaded;
        measuredElapsedMs = Math.max(totalElapsedMs, 1);
      }

      const finalMbps = bytesToMbps(measuredBytes, measuredElapsedMs);

      setGaugeTarget(finalMbps);
      el.downloadValue.textContent = formatSpeed(finalMbps);
      state.downloadSamples.push(finalMbps);
      drawLiveGraph();

      console.log("[Speed Test Download]", {
        streams: DOWNLOAD_STREAMS,
        chunkBytesPerRequest: state.downloadChunkBytes,
        totalBytesDownloaded,
        warmupBytes,
        bytesAfterWarmup: measuredBytes,
        totalElapsedMs: Number(totalElapsedMs.toFixed(1)),
        elapsedMsAfterWarmup: Number(measuredElapsedMs.toFixed(1)),
        finalMbps: Number(finalMbps.toFixed(2)),
      });

      resolve(Number(finalMbps.toFixed(2)));
    }

    // Live UI EMA update tick (~150 ms)
    const uiInterval = setInterval(() => {
      const now = performance.now();
      const elapsed = now - startTime;
      const dt = now - prevSampleTime;
      const db = totalBytesDownloaded - prevSampleBytes;

      if (warmupTime === null && elapsed >= DOWNLOAD_WARMUP_MS) {
        warmupTime = now;
        warmupBytes = totalBytesDownloaded;
      }

      if (dt > 0 && db >= 0) {
        const instant = bytesToMbps(db, dt);
        smoothedMbps =
          smoothedMbps === null
            ? instant
            : smoothedMbps * EMA_PREV_WEIGHT + instant * EMA_INSTANT_WEIGHT;

        setGaugeTarget(smoothedMbps);
        el.downloadValue.textContent = formatSpeed(smoothedMbps);
        state.downloadSamples.push(smoothedMbps);
        drawLiveGraph();
      }

      prevSampleBytes = totalBytesDownloaded;
      prevSampleTime = now;
    }, UI_TICK_MS);

    // Stop cleanly after 8 seconds
    const endTimer = setTimeout(() => {
      if (state.cancelled) {
        finish(new DOMException("Cancelled", "AbortError"));
      } else if (successfulReads === 0 && firstError) {
        finish(firstError);
      } else {
        finish(null);
      }
    }, DOWNLOAD_DURATION_MS);

    state.activeTimers.add(uiInterval);
    state.activeTimers.add(endTimer);

    // Each worker loops fresh /download?bytes=... streams until the 8s abort fires
    async function worker(workerId) {
      while (!controller.signal.aborted && !finished) {
        try {
          const url = `${DOWNLOAD_URL}?bytes=${state.downloadChunkBytes}&${cacheBust()}&w=${workerId}`;
          const res = await fetch(url, {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`Download HTTP ${res.status}`);
          if (!res.body || !res.body.getReader) {
            throw new Error("ReadableStream not supported in this browser.");
          }

          const reader = res.body.getReader();
          while (!controller.signal.aborted && !finished) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength) {
              totalBytesDownloaded += value.byteLength;
              successfulReads += 1;
            }
          }
        } catch (err) {
          if (controller.signal.aborted || finished) return;
          firstError = err;
          return;
        }
      }
    }

    const workers = [];
    for (let i = 0; i < DOWNLOAD_STREAMS; i++) {
      workers.push(worker(i));
    }

    // If ALL workers abort unexpectedly with zero data, fail immediately instead of hanging 8s
    Promise.allSettled(workers).then(() => {
      if (!finished) {
        if (state.cancelled) {
          finish(new DOMException("Cancelled", "AbortError"));
        } else if (successfulReads === 0) {
          finish(firstError || new Error("All download streams failed."));
        } else {
          finish(null);
        }
      }
    });
  });
}

/* =====================================================================
 * 3. Upload Test (3 Parallel XHR Streams, 4MB Blob, 7.5s, 1s Warm-Up)
 * ===================================================================== */

function runUploadTest() {
  setPhase("upload", "UPLOAD");
  state.uploadSamples = [];
  setGaugeTarget(0);
  drawLiveGraph();

  // Generate reusable 4 MB random incompressible blob once
  const blob = getUploadBlob();

  return new Promise((resolve, reject) => {
    const startTime = performance.now();
    let totalBytesUploaded = 0;
    let warmupBytes = 0;
    let warmupTime = null;
    let prevSampleBytes = 0;
    let prevSampleTime = startTime;
    let smoothedMbps = null;
    let finished = false;
    let stopped = false;
    let firstError = null;
    let completedOrProgressed = 0;
    let activeCount = 0;
    const xhrs = new Set();

    function finish(err) {
      if (finished) return;
      finished = true;
      stopped = true;

      clearTimeout(endTimer);
      clearInterval(uiInterval);
      state.activeTimers.delete(endTimer);
      state.activeTimers.delete(uiInterval);

      xhrs.forEach((xhr) => {
        try {
          xhr.abort();
        } catch {
          // Ignore abort errors
        }
        state.activeXhrs.delete(xhr);
      });
      xhrs.clear();

      if (err) {
        reject(err);
        return;
      }

      const endTime = performance.now();
      const totalElapsedMs = endTime - startTime;

      let measuredBytes;
      let measuredElapsedMs;
      if (warmupTime !== null && endTime - warmupTime > 100 && totalBytesUploaded > warmupBytes) {
        measuredBytes = totalBytesUploaded - warmupBytes;
        measuredElapsedMs = endTime - warmupTime;
      } else {
        measuredBytes = totalBytesUploaded;
        measuredElapsedMs = Math.max(totalElapsedMs, 1);
      }

      const finalMbps = bytesToMbps(measuredBytes, measuredElapsedMs);

      setGaugeTarget(finalMbps);
      el.uploadValue.textContent = formatSpeed(finalMbps);
      state.uploadSamples.push(finalMbps);
      drawLiveGraph();

      console.log("[Speed Test Upload]", {
        streams: UPLOAD_STREAMS,
        blobBytesPerRequest: UPLOAD_BLOB_BYTES,
        totalBytesUploaded,
        warmupBytes,
        bytesAfterWarmup: measuredBytes,
        totalElapsedMs: Number(totalElapsedMs.toFixed(1)),
        elapsedMsAfterWarmup: Number(measuredElapsedMs.toFixed(1)),
        finalMbps: Number(finalMbps.toFixed(2)),
      });

      resolve(Number(finalMbps.toFixed(2)));
    }

    // Live UI EMA update tick (~150 ms)
    const uiInterval = setInterval(() => {
      const now = performance.now();
      const elapsed = now - startTime;
      const dt = now - prevSampleTime;
      const db = totalBytesUploaded - prevSampleBytes;

      if (warmupTime === null && elapsed >= UPLOAD_WARMUP_MS) {
        warmupTime = now;
        warmupBytes = totalBytesUploaded;
      }

      if (dt > 0 && db >= 0) {
        const instant = bytesToMbps(db, dt);
        smoothedMbps =
          smoothedMbps === null
            ? instant
            : smoothedMbps * EMA_PREV_WEIGHT + instant * EMA_INSTANT_WEIGHT;

        setGaugeTarget(smoothedMbps);
        el.uploadValue.textContent = formatSpeed(smoothedMbps);
        state.uploadSamples.push(smoothedMbps);
        drawLiveGraph();
      }

      prevSampleBytes = totalBytesUploaded;
      prevSampleTime = now;
    }, UI_TICK_MS);

    // Stop cleanly after 7.5 seconds
    const endTimer = setTimeout(() => {
      if (state.cancelled) {
        finish(new DOMException("Cancelled", "AbortError"));
      } else if (completedOrProgressed === 0 && firstError) {
        finish(firstError);
      } else {
        finish(null);
      }
    }, UPLOAD_DURATION_MS);

    state.activeTimers.add(uiInterval);
    state.activeTimers.add(endTimer);

    function spawnUpload(workerId) {
      if (stopped || finished || state.cancelled) return;

      const xhr = new XMLHttpRequest();
      let lastLoaded = 0;
      activeCount += 1;
      xhrs.add(xhr);
      state.activeXhrs.add(xhr);

      xhr.open("POST", `${UPLOAD_URL}?${cacheBust()}&w=${workerId}`, true);
      xhr.setRequestHeader("Content-Type", "application/octet-stream");

      xhr.upload.onprogress = (ev) => {
        if (stopped || finished || !ev.loaded) return;
        const delta = ev.loaded - lastLoaded;
        if (delta > 0) {
          totalBytesUploaded += delta;
          lastLoaded = ev.loaded;
          completedOrProgressed += 1;
        }
      };

      const doneHandler = (failedErr) => {
        xhrs.delete(xhr);
        state.activeXhrs.delete(xhr);
        activeCount -= 1;

        if (stopped || finished) return;
        if (failedErr) {
          firstError = failedErr;
          if (activeCount === 0 && completedOrProgressed === 0) {
            finish(firstError);
          }
          return;
        }

        // Immediately start another 4 MB upload on this worker until timer ends
        spawnUpload(workerId);
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          // Ensure any final unsent delta bytes from last progress event are counted
          const remaining = UPLOAD_BLOB_BYTES - lastLoaded;
          if (remaining > 0) {
            totalBytesUploaded += remaining;
            lastLoaded = UPLOAD_BLOB_BYTES;
          }
          completedOrProgressed += 1;
          doneHandler(null);
        } else {
          doneHandler(new Error(`Upload HTTP ${xhr.status}`));
        }
      };

      xhr.onerror = () => doneHandler(new Error("Upload network error."));
      xhr.ontimeout = () => doneHandler(new Error("Upload timed out."));
      xhr.send(blob);
    }

    for (let i = 0; i < UPLOAD_STREAMS; i++) {
      spawnUpload(i);
    }
  });
}

/* =====================================================================
 * Test Orchestrator & Cancel
 * ===================================================================== */

async function startSpeedTest() {
  if (state.isRunning) return;

  hideStatus();
  state.isRunning = true;
  state.cancelled = false;
  el.pingValue.textContent = "—";
  el.jitterValue.textContent = "—";
  el.downloadValue.textContent = "—";
  el.uploadValue.textContent = "—";
  el.completeActions.hidden = true;
  hideShareActions();
  state.downloadSamples = [];
  state.uploadSamples = [];
  setGaugeTarget(0);
  setStage("testing");

  // Pre-build upload blob before starting timer so CPU stays idle during tests
  getUploadBlob();

  setTimeout(drawLiveGraph, 60);

  try {
    const { ping, jitter } = await runPingTest();
    if (state.cancelled) throw new DOMException("Cancelled", "AbortError");

    const download = await runDownloadTest();
    if (state.cancelled) throw new DOMException("Cancelled", "AbortError");

    const upload = await runUploadTest();
    if (state.cancelled) throw new DOMException("Cancelled", "AbortError");

    const record = {
      ping,
      jitter,
      download,
      upload,
      isp: state.ispLabel,
      ts: Date.now(),
    };
    state.lastResult = record;
    saveHistoryRecord(record);

    setPhase("idle", "COMPLETE");
    setStage("complete");
    el.goBtnText.textContent = "TEST AGAIN";
    el.completeActions.hidden = false;
    el.openPinFromMapBtn.disabled = false;
    showShareActions({ download, upload, ping, jitter });
    el.metaServerStatus.textContent = "Edge ready";
    el.metaServerStatus.className = "meta-sub is-online";
  } catch (err) {
    setPhase("idle", "READY");
    setStage(state.lastResult ? "complete" : "idle");
    el.goBtnText.textContent = state.lastResult ? "TEST AGAIN" : "GO";

    if (state.cancelled || (err && err.name === "AbortError")) {
      showStatus("Test cancelled.", "info");
    } else {
      const msg =
        err && err.message && !/failed to fetch/i.test(err.message)
          ? err.message
          : "Unable to reach speed.cloudflare.com. Check your internet connection.";
      showStatus(msg, "error");
      el.metaServerStatus.textContent = "Edge unreachable";
      el.metaServerStatus.className = "meta-sub is-offline";
    }
  } finally {
    state.isRunning = false;
    state.cancelled = false;
    state.activeAbortControllers.clear();
    state.activeXhrs.clear();
    state.activeTimers.forEach((t) => {
      clearTimeout(t);
      clearInterval(t);
    });
    state.activeTimers.clear();
  }
}

function cancelSpeedTest() {
  state.cancelled = true;
  state.activeAbortControllers.forEach((c) => c.abort());
  state.activeXhrs.forEach((xhr) => {
    try {
      xhr.abort();
    } catch {
      // Ignore abort errors
    }
  });
  state.activeTimers.forEach((t) => {
    clearTimeout(t);
    clearInterval(t);
  });
}

/* =====================================================================
 * Navigation / Secondary Views
 * ===================================================================== */

function showView(name) {
  el.viewTest.hidden = name !== "test";
  el.viewResults.hidden = name !== "results";
  el.viewSettings.hidden = name !== "settings";
  el.viewMap.hidden = name !== "map";

  el.navLinks.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.viewTarget === name);
  });

  if (name === "results") renderHistory();
  if (name === "map") {
    ensureMap();
    // Hidden sections report 0px height until revealed; recalculate tile layout after paint
    setTimeout(() => {
      if (state.map) state.map.invalidateSize(true);
    }, 200);
  }
}

/* =====================================================================
 * Local Results History
 * ===================================================================== */

function readHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistoryRecord(record) {
  const next = [record, ...readHistory()].slice(0, 50);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues
  }
}

function renderHistory() {
  const rows = readHistory();
  if (!rows.length) {
    el.historyBody.innerHTML =
      '<tr><td colspan="6" class="table-empty">No completed tests yet. Run a test to record your first result.</td></tr>';
    return;
  }

  el.historyBody.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(formatDate(r.ts))}</td>
        <td>${escapeHtml(r.isp || "Local Network")}</td>
        <td class="num">${formatMs(r.ping)} ms</td>
        <td class="num">${formatMs(r.jitter)} ms</td>
        <td class="num" style="color:var(--teal)">${formatSpeed(r.download)} ${state.unit}</td>
        <td class="num" style="color:var(--violet)">${formatSpeed(r.upload)} ${state.unit}</td>
      </tr>`
    )
    .join("");
}

/* =====================================================================
 * Unit / Settings Sync
 * ===================================================================== */

function applyUnit(unit) {
  state.unit = unit;
  el.dlUnit.textContent = unit;
  el.ulUnit.textContent = unit;
  el.gaugeUnit.textContent = unit;
  el.unitBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.unit === unit));

  if (state.lastResult) {
    el.downloadValue.textContent = formatSpeed(state.lastResult.download);
    el.uploadValue.textContent = formatSpeed(state.lastResult.upload);
  }
}

/* =====================================================================
 * Network Dead-Zone Map (Leaflet + Firebase/localStorage fallback)
 * ===================================================================== */

const MAP_FALLBACK_KEY = "netpulse_map_pins_v1";

function readFallbackPins() {
  try {
    const raw = localStorage.getItem(MAP_FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFallbackPin(pin) {
  const clean = {
    id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    isp: String(pin.isp || "Wi-Fi"),
    note: String(pin.note || "").trim().slice(0, 80),
    lat: Number(pin.lat),
    lng: Number(pin.lng),
    download: Number(pin.download) || 0,
    upload: Number(pin.upload) || 0,
    ping: Number(pin.ping) || 0,
    jitter: Number(pin.jitter) || 0,
    createdAt: Date.now(),
  };
  const next = [clean, ...readFallbackPins()].slice(0, 500);
  localStorage.setItem(MAP_FALLBACK_KEY, JSON.stringify(next));
  return clean;
}

function placeTempPin(lat, lng) {
  if (!state.map) return;
  if (state.tempPinMarker) {
    state.tempPinMarker.setLatLng([lat, lng]);
  } else {
    state.tempPinMarker = L.circleMarker([lat, lng], {
      radius: 7,
      color: "#ffffff",
      weight: 2,
      dashArray: "3 3",
      fillColor: "#1cbfff",
      fillOpacity: 0.75,
    })
      .bindPopup("Selected pin location")
      .addTo(state.map);
  }
}

async function ensureMap() {
  if (state.mapInitialized && state.map) {
    await refreshPins();
    return;
  }

  if (typeof L === "undefined") {
    showMapStatus("Leaflet map library failed to load. Check your internet connection and reload.", "error");
    return;
  }

  const mapContainer = document.getElementById("networkMap");
  if (!mapContainer) return;

  // Prevent double-init if Leaflet already mounted on this DOM node
  if (mapContainer._leaflet_id) {
    mapContainer._leaflet_id = null;
  }

  state.mapInitialized = true;
  state.map = L.map(mapContainer, {
    center: [CITY_PRESETS.bhopal.lat, CITY_PRESETS.bhopal.lng],
    zoom: CITY_PRESETS.bhopal.zoom,
    zoomControl: true,
  });

  const tileLayer = L.tileLayer(
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }
  ).addTo(state.map);

  tileLayer.on("tileerror", () => {
    showMapStatus("Some map tiles failed to load. Check your internet connection.", "info");
  });

  state.markersLayer = L.layerGroup().addTo(state.map);

  // Clicking on the map drops a preview marker and sets coordinates for manual pinning
  state.map.on("click", (ev) => {
    const lat = Number(ev.latlng.lat.toFixed(5));
    const lng = Number(ev.latlng.lng.toFixed(5));
    el.pinLat.value = String(lat);
    el.pinLng.value = String(lng);
    el.pinCoordStatus.textContent = `Selected on map: ${lat}, ${lng}`;
    placeTempPin(lat, lng);

    if (state.lastResult) {
      showMapStatus(`Pin location set (${lat}, ${lng}) — click "Pin Last Test" to save your result.`, "info");
    } else {
      showMapStatus(`Selected location: ${lat}, ${lng}. Run a speed test to pin a result here.`, "info");
    }
  });

  // Trigger size recalculation after the tab becomes visible
  setTimeout(() => {
    if (state.map) state.map.invalidateSize(true);
  }, 200);

  await refreshPins();

  // Gently attempt to auto-center on user's location once if permitted
  if (!state.autoLocatedOnce && navigator.geolocation) {
    state.autoLocatedOnce = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!state.map) return;
        const { latitude, longitude } = pos.coords;
        state.map.flyTo([latitude, longitude], 13, { duration: 0.7 });
        if (state.userMarker) state.map.removeLayer(state.userMarker);
        state.userMarker = L.circleMarker([latitude, longitude], {
          radius: 6,
          color: "#1cbfff",
          weight: 2,
          fillColor: "#1cbfff",
          fillOpacity: 0.45,
        })
          .bindPopup("Your approximate location")
          .addTo(state.map);
      },
      () => {
        // Stay calmly centered on Bhopal if user denies or skips prompt
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
    );
  }
}

function updateMapBadge() {
  const mode = window.NetPulseDB ? window.NetPulseDB.getMode() : "local";
  el.mapModeBadge.textContent = mode === "firestore" ? "Firestore Sync" : "Local Mode";
}

async function refreshPins() {
  try {
    if (window.NetPulseDB) {
      state.allPins = await window.NetPulseDB.loadPins();
    } else {
      state.allPins = readFallbackPins();
    }
  } catch (err) {
    console.warn("[Speed Test Map] Falling back to localStorage pins:", err);
    state.allPins = readFallbackPins();
  }
  updateMapBadge();
  renderMarkers();
}

function renderMarkers() {
  if (!state.markersLayer) return;
  state.markersLayer.clearLayers();

  const isp = el.filterIsp.value;
  const tier = el.filterTier.value;

  const list = state.allPins.filter((pin) => {
    const t = getTier(Number(pin.download));
    return (
      (isp === "ALL" || pin.isp === isp) &&
      (tier === "ALL" || t.key === tier) &&
      Number.isFinite(Number(pin.lat)) &&
      Number.isFinite(Number(pin.lng))
    );
  });

  let dead = 0;
  let sum = 0;

  list.forEach((pin) => {
    const dl = Number(pin.download) || 0;
    const ul = Number(pin.upload) || 0;
    const ping = Number(pin.ping) || 0;
    const t = getTier(dl);
    sum += dl;
    if (t.key === "slow") dead += 1;

    L.circleMarker([Number(pin.lat), Number(pin.lng)], {
      radius: 8,
      color: "#141526",
      weight: 2,
      fillColor: t.color,
      fillOpacity: 0.92,
    })
      .bindPopup(
        `<div class="popup-head" style="color:${t.color}">${escapeHtml(pin.isp)} · ${t.label}</div>
         <div class="popup-grid">
           <span>Down</span><strong>${dl.toFixed(1)} Mbps</strong>
           <span>Up</span><strong>${ul.toFixed(1)} Mbps</strong>
           <span>Ping</span><strong>${formatMs(ping)} ms</strong>
         </div>
         ${pin.note ? `<div class="popup-note">${escapeHtml(pin.note)}</div>` : ""}
         <div class="popup-time">${escapeHtml(formatDate(pin.createdAt || Date.now()))}</div>`
      )
      .addTo(state.markersLayer);
  });

  el.mapTotalPins.textContent = String(list.length);
  el.mapAvgSpeed.textContent = list.length ? `${(sum / list.length).toFixed(1)} Mbps` : "—";
  el.mapDeadZones.textContent = String(dead);
}

function openPinModal() {
  if (!state.lastResult) return;
  el.modalDl.textContent = `${state.lastResult.download.toFixed(1)} Mbps`;
  el.modalUl.textContent = `${state.lastResult.upload.toFixed(1)} Mbps`;
  el.modalPing.textContent = `${formatMs(state.lastResult.ping)} ms`;
  el.pinFormError.hidden = true;
  el.pinModal.hidden = false;

  if (!el.pinLat.value && !el.pinLng.value && navigator.geolocation) {
    captureGps();
  }
}

function closePinModal() {
  el.pinModal.hidden = true;
}

function captureGps() {
  if (!navigator.geolocation) {
    el.pinCoordStatus.textContent = "Geolocation isn't supported here. Pick Bhopal/Rewa or click the map to drop a pin.";
    return;
  }
  el.captureGpsBtn.disabled = true;
  el.captureGpsBtn.textContent = "Locating…";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude.toFixed(5);
      const lng = pos.coords.longitude.toFixed(5);
      el.pinLat.value = lat;
      el.pinLng.value = lng;
      el.pinCoordStatus.textContent = `GPS captured: ${lat}, ${lng}`;
      el.captureGpsBtn.disabled = false;
      el.captureGpsBtn.textContent = "Use GPS";
    },
    (err) => {
      el.pinCoordStatus.textContent = `Location denied/unavailable (${err.message}). Choose Bhopal/Rewa or close this dialog and click directly on the map.`;
      el.captureGpsBtn.disabled = false;
      el.captureGpsBtn.textContent = "Use GPS";
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
  );
}

async function submitPin(ev) {
  ev.preventDefault();
  el.pinFormError.hidden = true;

  const lat = Number.parseFloat(el.pinLat.value);
  const lng = Number.parseFloat(el.pinLng.value);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    el.pinFormError.textContent = "Enter valid latitude and longitude coordinates.";
    el.pinFormError.hidden = false;
    return;
  }

  const payload = {
    isp: state.selectedPinIsp,
    note: el.pinLocationNote.value,
    lat,
    lng,
    download: state.lastResult.download,
    upload: state.lastResult.upload,
    ping: state.lastResult.ping,
    jitter: state.lastResult.jitter,
  };

  el.submitPinBtn.disabled = true;
  try {
    if (window.NetPulseDB) {
      await window.NetPulseDB.savePin(payload);
    } else {
      saveFallbackPin(payload);
    }
    el.pinLocationNote.value = "";
    if (state.tempPinMarker && state.map) {
      state.map.removeLayer(state.tempPinMarker);
      state.tempPinMarker = null;
    }
    closePinModal();
    showView("map");
    await refreshPins();
    if (state.map) {
      setTimeout(() => {
        if (state.map) {
          state.map.invalidateSize(true);
          state.map.flyTo([lat, lng], 13, { duration: 0.8 });
        }
      }, 220);
    }
    showMapStatus(`Pinned ${payload.isp} (${payload.download.toFixed(1)} Mbps) to the map.`, "ok");
  } catch (err) {
    el.pinFormError.textContent = err && err.message ? err.message : "Could not save pin.";
    el.pinFormError.hidden = false;
  } finally {
    el.submitPinBtn.disabled = false;
  }
}

/* =====================================================================
 * Events & Init
 * ===================================================================== */

function bindEvents() {
  el.brandHomeBtn.addEventListener("click", () => showView("test"));
  el.viewTargets.forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.viewTarget));
  });

  el.goBtn.addEventListener("click", startSpeedTest);
  el.cancelTestBtn.addEventListener("click", cancelSpeedTest);
  el.statusDismissBtn.addEventListener("click", hideStatus);
  el.pinMapBtn.addEventListener("click", openPinModal);
  el.viewResultsQuickBtn.addEventListener("click", () => showView("results"));

  el.clearHistoryBtn.addEventListener("click", () => {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
  });

  el.sizeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.downloadChunkBytes = Number(btn.dataset.size) || DEFAULT_DOWNLOAD_CHUNK_BYTES;
      el.sizeBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    });
  });

  el.unitBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyUnit(btn.dataset.unit));
  });

  el.settingIspSelect.addEventListener("change", () => {
    state.ispLabel = el.settingIspSelect.value;
    el.metaIsp.textContent = state.ispLabel;
    if (state.ispLabel !== "Local Network") {
      state.selectedPinIsp = state.ispLabel;
      el.ispBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.isp === state.selectedPinIsp));
    }
  });

  el.cityBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const city = CITY_PRESETS[btn.dataset.city];
      if (!city) return;
      ensureMap().then(() => {
        if (state.map) state.map.flyTo([city.lat, city.lng], city.zoom, { duration: 0.8 });
      });
    });
  });

  el.mapStatusDismissBtn.addEventListener("click", hideMapStatus);

  el.locateMeBtn.addEventListener("click", () => {
    if (!navigator.geolocation) {
      showMapStatus("Geolocation is not supported in this browser. Click on the map to choose a spot manually.", "error");
      return;
    }
    el.locateMeBtn.disabled = true;
    el.locateMeBtn.textContent = "Locating…";

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        ensureMap().then(() => {
          if (!state.map) return;
          state.map.flyTo([latitude, longitude], 14, { duration: 0.8 });
          if (state.userMarker) state.map.removeLayer(state.userMarker);
          state.userMarker = L.circleMarker([latitude, longitude], {
            radius: 6,
            color: "#1cbfff",
            weight: 2,
            fillColor: "#1cbfff",
            fillOpacity: 0.45,
          })
            .bindPopup("Your approximate location")
            .addTo(state.map);
        });
        showMapStatus(`Centered on your location (${latitude.toFixed(4)}, ${longitude.toFixed(4)}).`, "ok");
        el.locateMeBtn.disabled = false;
        el.locateMeBtn.textContent = "My Location";
      },
      (err) => {
        showMapStatus(
          `Location access denied/unavailable (${err.message}). Click anywhere on the map to drop a pin manually.`,
          "error"
        );
        el.locateMeBtn.disabled = false;
        el.locateMeBtn.textContent = "My Location";
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  });

  el.filterIsp.addEventListener("change", renderMarkers);
  el.filterTier.addEventListener("change", renderMarkers);
  el.openPinFromMapBtn.addEventListener("click", openPinModal);

  el.closePinModalBtn.addEventListener("click", closePinModal);
  el.cancelPinBtn.addEventListener("click", closePinModal);
  el.pinModal.addEventListener("click", (e) => {
    if (e.target === el.pinModal) closePinModal();
  });
  el.ispBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedPinIsp = btn.dataset.isp;
      el.ispBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    });
  });
  el.captureGpsBtn.addEventListener("click", captureGps);
  el.pinCityBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const city = CITY_PRESETS[btn.dataset.pinCity];
      if (!city) return;
      el.pinLat.value = city.lat.toFixed(5);
      el.pinLng.value = city.lng.toFixed(5);
      el.pinCoordStatus.textContent = `${city.label}: ${city.lat.toFixed(5)}, ${city.lng.toFixed(5)}`;
    });
  });
  el.pinForm.addEventListener("submit", submitPin);

  const handleViewportChange = () => {
    drawLiveGraph();
    if (state.map && !el.viewMap.hidden) {
      setTimeout(() => {
        if (state.map) state.map.invalidateSize(true);
      }, 150);
    }
  };

  window.addEventListener("resize", handleViewportChange);
  window.addEventListener("orientationchange", handleViewportChange);
}

function initFooterAndInfoModal() {
  const modal = document.getElementById("infoModal");
  const titleEl = document.getElementById("infoModalTitle");
  const bodyEl = document.getElementById("infoModalBody");
  const closeBtn = document.getElementById("closeInfoModalBtn");
  const doneBtn = document.getElementById("doneInfoModalBtn");
  const actionBtn = document.getElementById("infoModalActionBtn");
  const edgeBtn = document.getElementById("footerEdgeBtn");

  if (!modal || !titleEl || !bodyEl) return;

  const getStatusContent = () => {
    const statusText = el.metaServerStatus ? el.metaServerStatus.textContent : "Unknown";
    const isOffline = el.metaServerStatus && el.metaServerStatus.classList.contains("is-offline");
    return `
      <p>Speed tests connect directly from your browser to Cloudflare's global edge endpoints.</p>
      <div class="info-status-row">
        <span>Cloudflare Edge Network</span>
        <span class="info-status-badge${isOffline ? " is-offline" : ""}">${escapeHtml(statusText)}</span>
      </div>
      <div class="info-status-row">
        <span>Download Endpoint</span>
        <span class="mono">speed.cloudflare.com/__down</span>
      </div>
      <div class="info-status-row">
        <span>Upload Endpoint</span>
        <span class="mono">speed.cloudflare.com/__up</span>
      </div>
    `;
  };

  const modalCopy = {
    accuracy: {
      title: "How Accuracy Works",
      html: `
        <p>This app uses a multi-stream methodology modeled after Speedtest.net to saturate your real connection instead of a single throttled socket.</p>
        <ul>
          <li><strong>Ping &amp; Jitter:</strong> 7 sequential probes to Cloudflare edge. The first 2 warm-up requests are discarded; median RTT gives Ping and average consecutive delta gives Jitter.</li>
          <li><strong>Download (4 Parallel Streams):</strong> 4 concurrent <code>ReadableStream</code> downloads run for 8 seconds. The first 1,000 ms TCP slow-start window is ignored before computing final Mbps.</li>
          <li><strong>Upload (3 Parallel Streams):</strong> 3 concurrent XHR uploads send a pre-generated 4 MB random incompressible blob for 7.5 seconds, ignoring the first 1,000 ms warm-up.</li>
          <li><strong>Smooth Display:</strong> Live gauge updates run every ~150 ms using an exponential moving average (<code>prev * 0.7 + instant * 0.3</code>).</li>
        </ul>
      `,
    },
    privacy: {
      title: "Privacy Policy",
      html: `
        <p><strong>No personal tracking:</strong> This app does not use analytics trackers, advertising scripts, or tracking cookies.</p>
        <p><strong>Direct edge tests:</strong> Speed test traffic goes directly between your browser and Cloudflare's edge endpoints (<code>speed.cloudflare.com</code>).</p>
        <p><strong>Local storage only:</strong> Your test history and local dead-zone pins are stored only in your browser's <code>localStorage</code> unless you configure your own Firebase Cloud Firestore database.</p>
        <p><strong>Optional location:</strong> Geolocation is only requested when you tap "My Location" or "Use GPS" to center or pin the Network Dead-Zone Map.</p>
      `,
    },
    terms: {
      title: "Terms of Use",
      html: `
        <p>Speed Test is provided as-is for informational network diagnostics. Measured speeds vary based on device hardware, Wi-Fi interference, ISP routing, and network congestion.</p>
        <p>Do not submit inaccurate or misleading entries if you connect a shared map database.</p>
      `,
    },
  };

  const openModal = (key) => {
    if (key === "status") {
      titleEl.textContent = "Network Status";
      bodyEl.innerHTML = getStatusContent();
      actionBtn.hidden = false;
    } else if (modalCopy[key]) {
      titleEl.textContent = modalCopy[key].title;
      bodyEl.innerHTML = modalCopy[key].html;
      actionBtn.hidden = true;
    } else {
      return;
    }
    modal.hidden = false;
  };

  const closeModal = () => {
    modal.hidden = true;
  };

  document.querySelectorAll("[data-footer-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      showView(btn.dataset.footerView);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  if (edgeBtn) {
    edgeBtn.addEventListener("click", () => {
      showView("test");
      setTimeout(() => {
        if (el.metaServer) {
          el.metaServer.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 60);
    });
  }

  document.querySelectorAll("[data-info-modal]").forEach((btn) => {
    btn.addEventListener("click", () => openModal(btn.dataset.infoModal));
  });

  closeBtn.addEventListener("click", closeModal);
  doneBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  actionBtn.addEventListener("click", async () => {
    actionBtn.disabled = true;
    actionBtn.textContent = "Checking…";
    await checkServerStatus();
    bodyEl.innerHTML = getStatusContent();
    actionBtn.disabled = false;
    actionBtn.textContent = "Recheck Status";
  });

  // Dedicated Privacy Policy modal (#privacy-modal)
  const privacyModal = document.getElementById("privacy-modal");
  const privacyCloseBtn = document.getElementById("closePrivacyModalBtn");
  const privacyDoneBtn = document.getElementById("donePrivacyModalBtn");

  if (privacyModal) {
    const openPrivacyModal = (event) => {
      if (event) event.preventDefault();
      privacyModal.hidden = false;
      if (privacyCloseBtn) privacyCloseBtn.focus();
    };

    const closePrivacyModal = () => {
      privacyModal.hidden = true;
    };

    document.querySelectorAll("[data-open-privacy]").forEach((trigger) => {
      trigger.addEventListener("click", openPrivacyModal);
    });

    if (privacyCloseBtn) privacyCloseBtn.addEventListener("click", closePrivacyModal);
    if (privacyDoneBtn) privacyDoneBtn.addEventListener("click", closePrivacyModal);

    privacyModal.addEventListener("click", (event) => {
      if (event.target === privacyModal) closePrivacyModal();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (!privacyModal.hidden) {
        closePrivacyModal();
      } else if (!modal.hidden) {
        closeModal();
      }
    });
  }
}

function initThemeToggle() {
  const THEME_KEY = "speedtest_theme";
  const toggleBtn = document.getElementById("themeToggleBtn");
  const optionBtns = Array.from(document.querySelectorAll("[data-theme-option]"));
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const getSavedTheme = () => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  };

  const applyTheme = (theme) => {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);

    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore storage restrictions
    }

    if (themeMeta) {
      themeMeta.setAttribute("content", next === "light" ? "#f4f6fa" : "#141526");
    }

    if (toggleBtn) {
      const label = next === "light" ? "Switch to Dark Mode" : "Switch to Light Mode";
      toggleBtn.setAttribute("aria-label", label);
      toggleBtn.setAttribute("title", label);
    }

    optionBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.themeOption === next);
    });
  };

  applyTheme(getSavedTheme());

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      applyTheme(current === "light" ? "dark" : "light");
    });
  }

  optionBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeOption));
  });
}

let latestShareResult = null;
let copyResetTimer = null;

function showShareActions({ download, upload, ping, jitter }) {
  latestShareResult = {
    download: Number(download) || 0,
    upload: Number(upload) || 0,
    ping: Number(ping) || 0,
    jitter: Number(jitter) || 0,
    timestamp: Date.now(),
  };
  const container = document.getElementById("share-actions");
  if (container) {
    container.style.display = "flex";
  }
}

function hideShareActions() {
  const container = document.getElementById("share-actions");
  if (container) {
    container.style.display = "none";
  }
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function generateShareCardPng(result) {
  const isLight = document.documentElement.getAttribute("data-theme") === "light";
  const palette = isLight
    ? {
        bg: "#f4f6fa",
        surface: "#ffffff",
        border: "#d5dce8",
        text: "#111827",
        muted: "#526077",
        accent: "#0088cc",
        upload: "#7c3aed",
        amber: "#b45309",
      }
    : {
        bg: "#141526",
        surface: "#1c1e33",
        border: "#282b47",
        text: "#ffffff",
        muted: "#8f95b2",
        accent: "#1cbfff",
        upload: "#bf71ff",
        amber: "#f5c451",
      };

  const width = 960;
  const height = 540;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  // Outer flat background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle card frame
  drawRoundedRect(ctx, 40, 38, width - 80, height - 76, 18);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  // Header brand gauge icon (crisp vector arc + needle)
  ctx.save();
  ctx.beginPath();
  ctx.arc(102, 104, 15, (140 * Math.PI) / 180, (400 * Math.PI) / 180);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(102, 104);
  ctx.lineTo(110.5, 95.5);
  ctx.strokeStyle = palette.text;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(102, 104, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.restore();

  // Brand title
  ctx.fillStyle = palette.text;
  ctx.font = '700 22px "DM Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("SPEED TEST", 130, 104);

  // Formatted date/time (en-IN)
  const formattedTime = new Date(result.timestamp || Date.now()).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  ctx.fillStyle = palette.muted;
  ctx.font = '500 15px "DM Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = "right";
  ctx.fillText(formattedTime, width - 82, 104);

  // Header hairline divider
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(82, 146);
  ctx.lineTo(width - 82, 146);
  ctx.stroke();

  // Primary row: DOWNLOAD & UPLOAD
  const primaryCards = [
    {
      label: "DOWNLOAD",
      value: result.download.toFixed(2),
      unit: "Mbps",
      color: palette.accent,
      x: 82,
    },
    {
      label: "UPLOAD",
      value: result.upload.toFixed(2),
      unit: "Mbps",
      color: palette.upload,
      x: 496,
    },
  ];

  primaryCards.forEach((item) => {
    drawRoundedRect(ctx, item.x, 174, 382, 140, 12);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = item.color;
    ctx.font = '700 14px "DM Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(item.label, item.x + 28, 212);

    ctx.fillStyle = palette.text;
    ctx.font = '700 58px "DM Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(item.value, item.x + 28, 268);

    const valWidth = ctx.measureText(item.value).width;
    ctx.fillStyle = palette.muted;
    ctx.font = '500 20px "DM Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(item.unit, item.x + 38 + valWidth, 276);
  });

  // Secondary row: PING & JITTER
  const secondaryCards = [
    {
      label: "PING",
      value: String(Math.round(result.ping)),
      unit: "ms",
      color: palette.amber,
      x: 82,
    },
    {
      label: "JITTER",
      value: String(Math.round(result.jitter)),
      unit: "ms",
      color: palette.muted,
      x: 496,
    },
  ];

  secondaryCards.forEach((item) => {
    drawRoundedRect(ctx, item.x, 330, 382, 92, 12);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = item.color;
    ctx.font = '700 13px "DM Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(item.label, item.x + 28, 376);

    ctx.textAlign = "right";
    ctx.fillStyle = palette.muted;
    ctx.font = '500 17px "DM Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(item.unit, item.x + 354, 378);

    const unitWidth = ctx.measureText(item.unit).width;
    ctx.fillStyle = palette.text;
    ctx.font = '700 34px "DM Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(item.value, item.x + 344 - unitWidth, 376);
  });

  // Footer divider & watermark
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(82, 446);
  ctx.lineTo(width - 82, 446);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = palette.muted;
  ctx.font = '500 14px "DM Sans", system-ui, -apple-system, sans-serif';
  ctx.fillText("speed-test-frontend.vercel.app  •  Cloudflare Edge Network", width / 2, 474);

  return canvas.toDataURL("image/png");
}

function initShareActions() {
  const copyBtn = document.getElementById("copy-result-btn");
  const downloadBtn = document.getElementById("download-card-btn");

  if (copyBtn) {
    const defaultLabel = copyBtn.textContent;
    copyBtn.addEventListener("click", async () => {
      if (!latestShareResult) return;
      const summary = [
        "Speed Test Result",
        `Download: ${latestShareResult.download.toFixed(2)} Mbps`,
        `Upload: ${latestShareResult.upload.toFixed(2)} Mbps`,
        `Ping: ${Math.round(latestShareResult.ping)} ms`,
        `Jitter: ${Math.round(latestShareResult.jitter)} ms`,
        "Tested on: https://speed-test-frontend.vercel.app/",
      ].join("\n");

      try {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
          throw new Error("Clipboard unavailable");
        }
        await navigator.clipboard.writeText(summary);
        copyBtn.textContent = "✅ Copied!";
        if (copyResetTimer) clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          copyBtn.textContent = defaultLabel;
        }, 2000);
      } catch {
        alert(summary);
      }
    });
  }

  if (downloadBtn) {
    downloadBtn.addEventListener("click", () => {
      if (!latestShareResult) return;
      const dataUrl = generateShareCardPng(latestShareResult);
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `speed-test-${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    });
  }
}

function init() {
  initThemeToggle();
  initGauge();
  bindEvents();
  initShareActions();
  initFooterAndInfoModal();
  checkServerStatus();
  if (window.NetPulseDB) {
    window.NetPulseDB.init().then(updateMapBadge);
  }
}

init();

// Register Service Worker for PWA installability & offline app shell
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.warn("[Speed Test] Service Worker registration failed:", err);
    });
  });
}
