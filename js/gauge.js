/**
 * js/gauge.js
 * Speedometer SVG dial rendering, non-linear speed-to-angle mapping,
 * and smooth needle easing via requestAnimationFrame.
 */

export const GAUGE_TICKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000];
const ARC_START_DEG = -120;
const ARC_END_DEG = 120;
const GAUGE_CX = 180;
const GAUGE_CY = 175;
const GAUGE_R = 132;

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let targetMbps = 0;
let displayedMbps = 0;
let animFrameId = null;

/**
 * Converts polar angle (0 deg = straight up, -120 = bottom-left, +120 = bottom-right)
 * into SVG (x, y) coordinates around (GAUGE_CX, GAUGE_CY).
 */
function polarToCartesian(cx, cy, radius, angleDeg) {
  const rad = (angleDeg - 90) * (Math.PI / 180);
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad)
  };
}

/**
 * Builds an SVG arc path string between startDeg and endDeg.
 */
function describeArc(cx, cy, radius, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, radius, endDeg);
  const end = polarToCartesian(cx, cy, radius, startDeg);
  const largeArcFlag = endDeg - startDeg <= 180 ? "0" : "1";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Maps speed in Mbps to a gauge angle (-120 to +120 deg) using piecewise linear
 * interpolation across GAUGE_TICKS so low and high speeds are both readable.
 */
export function speedToAngle(mbps) {
  const clamped = Math.max(0, Math.min(mbps, GAUGE_TICKS[GAUGE_TICKS.length - 1]));
  const segments = GAUGE_TICKS.length - 1;
  const degPerSegment = (ARC_END_DEG - ARC_START_DEG) / segments;

  for (let i = 0; i < segments; i++) {
    const low = GAUGE_TICKS[i];
    const high = GAUGE_TICKS[i + 1];
    if (clamped <= high) {
      const ratio = (clamped - low) / (high - low);
      return ARC_START_DEG + (i + ratio) * degPerSegment;
    }
  }
  return ARC_END_DEG;
}

/**
 * Draws the static 240-degree dial track, major/minor tick marks, and numeric labels.
 */
export function drawGauge(dom) {
  dom.gaugeTrack.setAttribute("d", describeArc(GAUGE_CX, GAUGE_CY, GAUGE_R, ARC_START_DEG, ARC_END_DEG));

  const ticksFrag = document.createDocumentFragment();
  const segments = GAUGE_TICKS.length - 1;
  const degPerSegment = (ARC_END_DEG - ARC_START_DEG) / segments;

  GAUGE_TICKS.forEach((val, idx) => {
    const angle = ARC_START_DEG + idx * degPerSegment;
    const outer = polarToCartesian(GAUGE_CX, GAUGE_CY, GAUGE_R - 14, angle);
    const inner = polarToCartesian(GAUGE_CX, GAUGE_CY, GAUGE_R - 24, angle);
    const labelPos = polarToCartesian(GAUGE_CX, GAUGE_CY, GAUGE_R - 38, angle);

    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", outer.x.toFixed(1));
    line.setAttribute("y1", outer.y.toFixed(1));
    line.setAttribute("x2", inner.x.toFixed(1));
    line.setAttribute("y2", inner.y.toFixed(1));
    line.setAttribute("stroke", "rgba(255,255,255,0.45)");
    line.setAttribute("stroke-width", "2");
    line.setAttribute("stroke-linecap", "round");
    ticksFrag.appendChild(line);

    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", labelPos.x.toFixed(1));
    text.setAttribute("y", (labelPos.y + 4).toFixed(1));
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("fill", "#aba8c9");
    text.setAttribute("font-size", "11");
    text.setAttribute("font-weight", "600");
    text.textContent = val;
    ticksFrag.appendChild(text);

    if (idx < segments) {
      const midAngle = angle + degPerSegment / 2;
      const mOut = polarToCartesian(GAUGE_CX, GAUGE_CY, GAUGE_R - 15, midAngle);
      const mIn = polarToCartesian(GAUGE_CX, GAUGE_CY, GAUGE_R - 21, midAngle);
      const mLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
      mLine.setAttribute("x1", mOut.x.toFixed(1));
      mLine.setAttribute("y1", mOut.y.toFixed(1));
      mLine.setAttribute("x2", mIn.x.toFixed(1));
      mLine.setAttribute("y2", mIn.y.toFixed(1));
      mLine.setAttribute("stroke", "rgba(255,255,255,0.18)");
      mLine.setAttribute("stroke-width", "1.5");
      ticksFrag.appendChild(mLine);
    }
  });

  dom.gaugeTicks.appendChild(ticksFrag);
}

/**
 * Updates needle rotation, glowing progress arc, and center numerical readout.
 */
export function updateGaugeVisuals(dom, mbps, unit, formatSpeedNumber) {
  const angle = speedToAngle(mbps);
  dom.gaugeNeedle.setAttribute("transform", `rotate(${angle.toFixed(2)}, ${GAUGE_CX}, ${GAUGE_CY})`);

  if (angle <= ARC_START_DEG + 0.5) {
    dom.gaugeProgress.setAttribute("d", "");
  } else {
    dom.gaugeProgress.setAttribute("d", describeArc(GAUGE_CX, GAUGE_CY, GAUGE_R, ARC_START_DEG, angle));
  }

  dom.gaugeValue.textContent = formatSpeedNumber(mbps);
  dom.gaugeUnit.textContent = unit;
}

/**
 * Smoothly eases displayedMbps toward targetMbps.
 */
export function setGaugeTarget(mbps, isRunning, onRender) {
  targetMbps = Math.max(0, mbps);
  if (animFrameId) return;

  const tick = () => {
    const diff = targetMbps - displayedMbps;
    if (prefersReducedMotion || Math.abs(diff) < 0.05) {
      displayedMbps = targetMbps;
    } else {
      displayedMbps += diff * 0.16;
    }
    onRender(displayedMbps);

    if (isRunning() || Math.abs(targetMbps - displayedMbps) >= 0.05) {
      animFrameId = requestAnimationFrame(tick);
    } else {
      animFrameId = null;
    }
  };
  animFrameId = requestAnimationFrame(tick);
}

export function getDisplayedMbps() {
  return displayedMbps;
}
