/**
 * js/measurement.js
 * Real browser network measurements against Cloudflare Speed Test endpoints:
 * - Ping & Jitter (20 small fetches, drop first, median & MAD)
 * - Download (parallel fetch streams over 10s, ignoring 1.5s TCP slow start)
 * - Upload (parallel XMLHttpRequest POSTs over 10s using upload.onprogress)
 */

export const DOWN_URL = "https://speed.cloudflare.com/__down";
export const UP_URL = "https://speed.cloudflare.com/__up";
export const META_URL = "https://speed.cloudflare.com/meta";

const PARALLEL_STREAMS = 4;

/**
 * Phase 1: Ping & Jitter
 * Sends 20 tiny requests (?bytes=0), drops the 1st (cold connection warmup),
 * computes median RTT and jitter (mean absolute difference of consecutive samples).
 */
export async function measurePingAndJitter(signal) {
  const samples = [];
  for (let i = 0; i < 20; i++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const start = performance.now();
    const res = await fetch(`${DOWN_URL}?bytes=0&t=${Date.now()}_${i}`, {
      cache: "no-store",
      signal
    });
    await res.arrayBuffer();
    const rtt = performance.now() - start;
    if (i > 0) samples.push(rtt);
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;

  let diffSum = 0;
  for (let i = 1; i < samples.length; i++) {
    diffSum += Math.abs(samples[i] - samples[i - 1]);
  }
  const jitter = samples.length > 1 ? diffSum / (samples.length - 1) : 0;

  return { ping: median, jitter };
}

/**
 * Phase 2: Download
 * Runs parallel fetch streams for 10 seconds, ignoring the first 1.5 seconds
 * (TCP slow start) when computing the final stable average Mbps.
 */
export async function measureDownload(signal, onProgressMbps) {
  const DURATION_MS = 10000;
  const WARMUP_MS = 1500;
  const CHUNK_BYTES = 25_000_000;

  const testStart = performance.now();
  const endTime = testStart + DURATION_MS;
  let totalBytes = 0;
  let stableBytes = 0;
  let stableStart = null;

  const uiTimer = setInterval(() => {
    const now = performance.now();
    const elapsedSec = Math.max((now - testStart) / 1000, 0.1);
    const liveMbps = (totalBytes * 8) / (elapsedSec * 1_000_000);
    onProgressMbps(liveMbps);
  }, 120);

  async function downloadWorker(workerIdx) {
    while (!signal.aborted && performance.now() < endTime) {
      const res = await fetch(`${DOWN_URL}?bytes=${CHUNK_BYTES}&w=${workerIdx}&t=${Date.now()}`, {
        cache: "no-store",
        signal
      });
      if (!res.ok || !res.body) throw new Error(`Download HTTP ${res.status}`);
      const reader = res.body.getReader();

      while (!signal.aborted && performance.now() < endTime) {
        const { done, value } = await reader.read();
        if (done) break;
        const len = value.byteLength;
        totalBytes += len;

        const now = performance.now();
        if (now - testStart >= WARMUP_MS) {
          if (stableStart === null) stableStart = now;
          stableBytes += len;
        }
      }
      try { await reader.cancel(); } catch (_) {}
    }
  }

  try {
    await Promise.all(
      Array.from({ length: PARALLEL_STREAMS }, (_, i) => downloadWorker(i))
    );
  } finally {
    clearInterval(uiTimer);
  }

  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  const stableSec = stableStart ? Math.max((performance.now() - stableStart) / 1000, 0.25) : DURATION_MS / 1000;
  const finalBytes = stableStart ? stableBytes : totalBytes;
  return (finalBytes * 8) / (stableSec * 1_000_000);
}

/**
 * Generates a 2 MB incompressible Blob in 64 KB chunks (respecting crypto.getRandomValues limit).
 */
function createUploadBlob(sizeBytes = 2_000_000) {
  const chunks = [];
  const step = 65536;
  for (let offset = 0; offset < sizeBytes; offset += step) {
    const buf = new Uint8Array(Math.min(step, sizeBytes - offset));
    crypto.getRandomValues(buf);
    chunks.push(buf);
  }
  return new Blob(chunks, { type: "application/octet-stream" });
}

/**
 * Phase 3: Upload
 * Runs parallel XMLHttpRequest POSTs to /__up using upload.onprogress for 10 seconds,
 * ignoring the first 1.5 seconds (TCP slow start) for the final stable average.
 */
export async function measureUpload(signal, activeXhrs, onProgressMbps) {
  const DURATION_MS = 10000;
  const WARMUP_MS = 1500;
  const payload = createUploadBlob(2_000_000);

  const testStart = performance.now();
  const endTime = testStart + DURATION_MS;
  let totalBytes = 0;
  let stableBytes = 0;
  let stableStart = null;

  const uiTimer = setInterval(() => {
    const elapsedSec = Math.max((performance.now() - testStart) / 1000, 0.1);
    const liveMbps = (totalBytes * 8) / (elapsedSec * 1_000_000);
    onProgressMbps(liveMbps);
  }, 120);

  function runSingleXhr() {
    return new Promise((resolve, reject) => {
      if (signal.aborted || performance.now() >= endTime) return resolve();

      const xhr = new XMLHttpRequest();
      let lastLoaded = 0;
      activeXhrs.add(xhr);

      xhr.open("POST", `${UP_URL}?t=${Date.now()}`, true);

      xhr.upload.onprogress = (evt) => {
        if (signal.aborted) return;
        const delta = Math.max(0, evt.loaded - lastLoaded);
        lastLoaded = evt.loaded;
        totalBytes += delta;

        const now = performance.now();
        if (now - testStart >= WARMUP_MS) {
          if (stableStart === null) stableStart = now;
          stableBytes += delta;
        }
        if (now >= endTime) {
          xhr.abort();
          resolve();
        }
      };

      xhr.onload = () => resolve();
      xhr.onerror = () => reject(new Error("Upload network error"));
      xhr.onabort = () => resolve();
      xhr.onloadend = () => activeXhrs.delete(xhr);

      xhr.send(payload);
    });
  }

  async function uploadWorker() {
    while (!signal.aborted && performance.now() < endTime) {
      await runSingleXhr();
    }
  }

  try {
    await Promise.all(
      Array.from({ length: PARALLEL_STREAMS }, () => uploadWorker())
    );
  } finally {
    clearInterval(uiTimer);
  }

  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  const stableSec = stableStart ? Math.max((performance.now() - stableStart) / 1000, 0.25) : DURATION_MS / 1000;
  const finalBytes = stableStart ? stableBytes : totalBytes;
  return (finalBytes * 8) / (stableSec * 1_000_000);
}
