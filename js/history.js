/**
 * js/history.js
 * Persists the last 10 speed test results in localStorage and renders
 * the recent tests list, averages, and purple SVG sparkline.
 */

const STORAGE_KEY = "dataflash_speedtest_history_v1";
const MAX_HISTORY = 10;

export function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveResult(entry) {
  const history = loadHistory();
  history.unshift(entry);
  const trimmed = history.slice(0, MAX_HISTORY);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
}

export function clearHistory() {
  localStorage.removeItem(STORAGE_KEY);
}

export function renderSparkline(container, history) {
  if (!history.length) {
    container.innerHTML = `<span style="font-size:0.78rem;color:var(--text-muted)">Run a test to plot history</span>`;
    return;
  }

  const points = [...history].reverse().map(item => item.downloadMbps);
  if (points.length === 1) points.push(points[0]);

  const max = Math.max(...points, 10);
  const min = Math.min(...points, 0);
  const w = 240;
  const h = 54;
  const coords = points.map((val, idx) => {
    const x = (idx / (points.length - 1)) * w;
    const y = h - ((val - min) / Math.max(max - min, 1)) * (h - 10) - 5;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const areaCoords = `0,${h} ${coords.join(" ")} ${w},${h}`;
  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.45" />
          <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0" />
        </linearGradient>
      </defs>
      <polygon points="${areaCoords}" fill="url(#sparkFill)" />
      <polyline fill="none" stroke="#c084fc" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(" ")}" />
    </svg>
  `;
}

export function renderHistoryUI(dom, unit, formatSpeedNumber) {
  const history = loadHistory();
  const filter = dom.searchInput.value.trim().toLowerCase();
  const filtered = filter
    ? history.filter(item => new Date(item.timestamp).toLocaleString().toLowerCase().includes(filter))
    : history;

  if (!filtered.length) {
    dom.recentList.innerHTML = `<div class="recent-empty">No saved tests yet.</div>`;
  } else {
    dom.recentList.innerHTML = filtered.map(item => {
      const dt = new Date(item.timestamp);
      const timeStr = dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const dateStr = dt.toLocaleDateString([], { month: "short", day: "numeric" });
      return `
        <div class="recent-item">
          <div class="recent-item-top">
            <span>${dateStr}, ${timeStr}</span>
            <span>${Math.round(item.ping)} ms</span>
          </div>
          <div class="recent-item-speeds">
            <span>↓ ${formatSpeedNumber(item.downloadMbps)} ${unit}</span>
            <span>↑ ${formatSpeedNumber(item.uploadMbps)} ${unit}</span>
          </div>
        </div>
      `;
    }).join("");
  }

  if (history.length) {
    const avgD = history.reduce((sum, x) => sum + x.downloadMbps, 0) / history.length;
    const avgU = history.reduce((sum, x) => sum + x.uploadMbps, 0) / history.length;
    dom.avgDown.textContent = `${formatSpeedNumber(avgD)} ${unit}`;
    dom.avgUp.textContent = `${formatSpeedNumber(avgU)} ${unit}`;
  } else {
    dom.avgDown.textContent = "—";
    dom.avgUp.textContent = "—";
  }

  renderSparkline(dom.sparklineBox, history);
}
