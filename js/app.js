/**
 * js/app.js
 * Main application controller: orchestrates speed test phases,
 * updates UI cards/checklists/verdicts, and wires event listeners.
 */

import { drawGauge, updateGaugeVisuals, setGaugeTarget, getDisplayedMbps } from "./gauge.js";
import { META_URL, measurePingAndJitter, measureDownload, measureUpload } from "./measurement.js";
import { saveResult, clearHistory, renderHistoryUI } from "./history.js";

const state = {
  running: false,
  hasCompletedOnce: false,
  unit: "Mbps",
  abortController: null,
  activeXhrs: new Set(),
  lastResult: {
    ping: null,
    jitter: null,
    downloadMbps: null,
    uploadMbps: null,
    timestamp: null
  }
};

const dom = {
  gaugeTrack: document.getElementById("gaugeTrack"),
  gaugeProgress: document.getElementById("gaugeProgress"),
  gaugeTicks: document.getElementById("gaugeTicks"),
  gaugeNeedle: document.getElementById("gaugeNeedle"),
  gaugeValue: document.getElementById("gaugeValue"),
  gaugeUnit: document.getElementById("gaugeUnit"),
  gaugePhase: document.getElementById("gaugePhase"),
  phaseBadge: document.getElementById("phaseBadge"),
  mainActionBtn: document.getElementById("mainActionBtn"),
  topNewTestBtn: document.getElementById("topNewTestBtn"),
  pingVal: document.getElementById("pingVal"),
  jitterVal: document.getElementById("jitterVal"),
  downloadVal: document.getElementById("downloadVal"),
  uploadVal: document.getElementById("uploadVal"),
  connIsp: document.getElementById("connIsp"),
  connType: document.getElementById("connType"),
  connOnline: document.getElementById("connOnline"),
  verdictText: document.getElementById("verdictText"),
  stepPing: document.getElementById("stepPing"),
  stepDownload: document.getElementById("stepDownload"),
  stepUpload: document.getElementById("stepUpload"),
  progressSummary: document.getElementById("progressSummary"),
  recentList: document.getElementById("recentList"),
  avgDown: document.getElementById("avgDown"),
  avgUp: document.getElementById("avgUp"),
  sparklineBox: document.getElementById("sparklineBox"),
  errorBanner: document.getElementById("errorBanner"),
  errorText: document.getElementById("errorText"),
  dismissErrorBtn: document.getElementById("dismissErrorBtn"),
  unitToggleBtn: document.getElementById("unitToggleBtn"),
  unitLabel: document.getElementById("unitLabel"),
  copyResultBtn: document.getElementById("copyResultBtn"),
  copyBtnText: document.getElementById("copyBtnText"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  searchInput: document.getElementById("searchInput")
};

function formatSpeedNumber(mbps) {
  if (mbps === null || mbps === undefined || Number.isNaN(mbps)) return "—";
  const val = state.unit === "MB/s" ? mbps / 8 : mbps;
  return val >= 100 ? val.toFixed(0) : val.toFixed(1);
}

function updateGauge(mbps) {
  setGaugeTarget(
    mbps,
    () => state.running,
    (smoothed) => updateGaugeVisuals(dom, smoothed, state.unit, formatSpeedNumber)
  );
}

function updateVerdict(downMbps, upMbps, pingMs) {
  if (downMbps === null) {
    dom.verdictText.textContent = "Run a test to see what your connection can handle smoothly.";
    return;
  }
  if (downMbps >= 100 && upMbps >= 20 && pingMs <= 35) {
    dom.verdictText.textContent = "Excellent for 4K streaming, low-latency gaming, and large cloud uploads.";
  } else if (downMbps >= 25 && upMbps >= 5) {
    dom.verdictText.textContent = "Good for 1080p streaming and video calls.";
  } else if (downMbps >= 8) {
    dom.verdictText.textContent = "Suitable for HD video streaming and everyday browsing.";
  } else {
    dom.verdictText.textContent = "Basic connectivity — best for messaging, email, and standard-definition video.";
  }
}

function setChecklistState(stepEl, status, label) {
  stepEl.classList.remove("is-active", "is-done");
  if (status === "active") stepEl.classList.add("is-active");
  if (status === "done") stepEl.classList.add("is-done");
  stepEl.querySelector(".check-state").textContent = label;
}

function renderCurrentMetrics() {
  const r = state.lastResult;
  dom.pingVal.innerHTML = r.ping !== null ? `${r.ping.toFixed(1)}<span>ms</span>` : `—<span>ms</span>`;
  dom.jitterVal.innerHTML = r.jitter !== null ? `${r.jitter.toFixed(1)}<span>ms</span>` : `—<span>ms</span>`;
  dom.downloadVal.innerHTML = `${formatSpeedNumber(r.downloadMbps)}<span class="speed-unit">${state.unit}</span>`;
  dom.uploadVal.innerHTML = `${formatSpeedNumber(r.uploadMbps)}<span class="speed-unit">${state.unit}</span>`;
  updateGaugeVisuals(dom, getDisplayedMbps(), state.unit, formatSpeedNumber);
}

function showError(msg) {
  dom.errorText.textContent = msg;
  dom.errorBanner.classList.add("is-visible");
}

function hideError() {
  dom.errorBanner.classList.remove("is-visible");
}

function setPhase(phaseText, badgeText) {
  dom.gaugePhase.textContent = phaseText;
  dom.phaseBadge.textContent = badgeText || phaseText;
}

function abortSpeedTest() {
  if (state.abortController) state.abortController.abort();
  state.activeXhrs.forEach(xhr => xhr.abort());
  state.activeXhrs.clear();
}

async function runSpeedTest() {
  if (state.running) {
    abortSpeedTest();
    return;
  }

  if (!navigator.onLine) {
    showError("You appear to be offline. Reconnect to the internet and try again.");
    setPhase("Offline", "Offline");
    return;
  }

  hideError();
  state.running = true;
  state.abortController = new AbortController();
  const { signal } = state.abortController;

  state.lastResult = { ping: null, jitter: null, downloadMbps: null, uploadMbps: null, timestamp: null };
  renderCurrentMetrics();
  updateGauge(0);

  dom.mainActionBtn.textContent = "STOP";
  dom.mainActionBtn.classList.add("is-running");
  dom.progressSummary.textContent = "0 / 3";
  setChecklistState(dom.stepPing, "active", "Running...");
  setChecklistState(dom.stepDownload, "pending", "Pending");
  setChecklistState(dom.stepUpload, "pending", "Pending");

  try {
    setPhase("Ping", "Testing Ping");
    const { ping, jitter } = await measurePingAndJitter(signal);
    state.lastResult.ping = ping;
    state.lastResult.jitter = jitter;
    renderCurrentMetrics();
    setChecklistState(dom.stepPing, "done", `${ping.toFixed(0)} ms`);
    dom.progressSummary.textContent = "1 / 3";

    setPhase("Download", "Testing Download");
    setChecklistState(dom.stepDownload, "active", "Running...");
    const downloadMbps = await measureDownload(signal, (liveMbps) => updateGauge(liveMbps));
    state.lastResult.downloadMbps = downloadMbps;
    updateGauge(downloadMbps);
    renderCurrentMetrics();
    setChecklistState(dom.stepDownload, "done", `${formatSpeedNumber(downloadMbps)} ${state.unit}`);
    dom.progressSummary.textContent = "2 / 3";

    setPhase("Upload", "Testing Upload");
    setChecklistState(dom.stepUpload, "active", "Running...");
    updateGauge(0);
    const uploadMbps = await measureUpload(signal, state.activeXhrs, (liveMbps) => updateGauge(liveMbps));
    state.lastResult.uploadMbps = uploadMbps;
    state.lastResult.timestamp = Date.now();
    updateGauge(downloadMbps);
    renderCurrentMetrics();
    setChecklistState(dom.stepUpload, "done", `${formatSpeedNumber(uploadMbps)} ${state.unit}`);
    dom.progressSummary.textContent = "3 / 3";

    updateVerdict(downloadMbps, uploadMbps, ping);
    saveResult({ ...state.lastResult });
    renderHistoryUI(dom, state.unit, formatSpeedNumber);
    state.hasCompletedOnce = true;
    setPhase("Complete", "Done");
  } catch (err) {
    if (err.name === "AbortError") {
      setPhase("Stopped", "Aborted");
      showError("Speed test was stopped before completion.");
    } else {
      setPhase("Error", "Blocked");
      showError(`Test failed: ${err.message || "Endpoint unreachable or blocked by network/CORS."}`);
    }
  } finally {
    state.running = false;
    state.activeXhrs.forEach(xhr => xhr.abort());
    state.activeXhrs.clear();
    dom.mainActionBtn.classList.remove("is-running");
    dom.mainActionBtn.textContent = state.hasCompletedOnce ? "Run again" : "START";
  }
}

async function detectConnectionInfo() {
  dom.connOnline.textContent = navigator.onLine ? "Online" : "Offline";
  const navConn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (navConn) {
    const typeLabel = [navConn.type, navConn.effectiveType].filter(Boolean).join(" / ").toUpperCase();
    dom.connType.textContent = typeLabel || "Broadband / Wi-Fi";
  } else {
    dom.connType.textContent = "Browser Network";
  }

  try {
    const res = await fetch(META_URL, { cache: "no-store" });
    if (res.ok) {
      const meta = await res.json();
      if (meta.asOrganization || meta.colo) {
        dom.connIsp.textContent = [meta.asOrganization, meta.colo ? `(${meta.colo})` : ""].filter(Boolean).join(" ");
      }
    }
  } catch {
    // Fallback label already shown
  }
}

function switchUnit(nextUnit) {
  state.unit = nextUnit;
  dom.unitLabel.textContent = nextUnit;
  renderCurrentMetrics();
  renderHistoryUI(dom, state.unit, formatSpeedNumber);
}

async function copyResultSummary() {
  const r = state.lastResult;
  if (r.downloadMbps === null) {
    showError("Run a speed test first before copying results.");
    return;
  }
  const summary = [
    "DataFlash Speed Test Result",
    `Download: ${formatSpeedNumber(r.downloadMbps)} ${state.unit}`,
    `Upload: ${formatSpeedNumber(r.uploadMbps)} ${state.unit}`,
    `Ping: ${r.ping.toFixed(1)} ms | Jitter: ${r.jitter.toFixed(1)} ms`,
    `Verdict: ${dom.verdictText.textContent}`
  ].join("\n");

  try {
    await navigator.clipboard.writeText(summary);
    dom.copyBtnText.textContent = "Copied!";
    setTimeout(() => { dom.copyBtnText.textContent = "Copy result"; }, 1800);
  } catch {
    showError("Clipboard permission denied. Copy manually from the dashboard.");
  }
}

// Event listeners
dom.mainActionBtn.addEventListener("click", runSpeedTest);
dom.topNewTestBtn.addEventListener("click", () => { if (!state.running) runSpeedTest(); });
dom.unitToggleBtn.addEventListener("click", () => switchUnit(state.unit === "Mbps" ? "MB/s" : "Mbps"));
dom.copyResultBtn.addEventListener("click", copyResultSummary);
dom.clearHistoryBtn.addEventListener("click", () => {
  clearHistory();
  renderHistoryUI(dom, state.unit, formatSpeedNumber);
});
dom.dismissErrorBtn.addEventListener("click", hideError);
dom.searchInput.addEventListener("input", () => renderHistoryUI(dom, state.unit, formatSpeedNumber));

window.addEventListener("online", () => { dom.connOnline.textContent = "Online"; hideError(); });
window.addEventListener("offline", () => { dom.connOnline.textContent = "Offline"; });

// Initialize app
drawGauge(dom);
updateGaugeVisuals(dom, 0, state.unit, formatSpeedNumber);
renderHistoryUI(dom, state.unit, formatSpeedNumber);
detectConnectionInfo();
