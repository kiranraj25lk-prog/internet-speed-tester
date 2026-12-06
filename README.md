# DataFlash — Internet Speed Tester

A zero-framework, liquid-glass internet speed test web app using real browser measurements against Cloudflare's Speed Test edge endpoints.

## Project Structure

- `index.html` — Semantic HTML layout, SVG speedometer dial, metric cards, and right-column panels
- `styles.css` — Liquid-glass dark UI, ambient glows, responsive breakpoints, and `prefers-reduced-motion` support
- `js/gauge.js` — 240° non-linear speedometer dial rendering and `requestAnimationFrame` needle easing
- `js/measurement.js` — Real Ping/Jitter, multi-stream Download, and `XMLHttpRequest` Upload measurements
- `js/history.js` — `localStorage` persistence (last 10 runs) and SVG sparkline rendering
- `js/app.js` — Main test orchestrator, connection detection, unit toggling (`Mbps` / `MB/s`), and UI events
- `vercel.json` — Static hosting configuration for Vercel
