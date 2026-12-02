# Navigator Link

A **strictly read-only** OBD2-over-Bluetooth web app designed for a **2010 Lincoln Navigator (5.4L V8)** on Android phones and tablets using Chrome.

- **Live page:** https://tbtn4231sc-lang.github.io/navigator-obd-link/
- **Plain-English summary:** [docs/SUMMARY.md](docs/SUMMARY.md)
- **Prior-art & scanner research:** [docs/RESEARCH.md](docs/RESEARCH.md)
- **Design notes:** [docs/DESIGN.md](docs/DESIGN.md)
- **Module API:** [docs/API.md](docs/API.md)

## Features
- **Guided 3-step flow:** Connect -> Check -> Share, plus Live Gauges and a Help screen.
- **Read-only by construction:** Only a fixed allowlist of adapter setup (`AT...`) and standard read-only OBD2 modes (`01`, `02` frame 00, `03`, `07`, `0A`, and `09` info PIDs) can ever be transmitted. Mode `04` (clear codes), resets, and all control/UDS writes are blocked in `obd.js` and re-checked in `ble.js`.
- **Plain-English results:** Translates trouble codes into everyday explanations with urgency hints and first things to check.
- **Built-in Demo Mode:** Try every screen (trouble codes, clean checkup, error state, live gauges, report sharing) with simulated data without being in the car.
- **Privacy first:** The shared report excludes the VIN unless you flip the toggle on, and never includes personal info or location.

## Files
- `index.html`, `style.css`, `ui.js` — responsive phone/tablet interface (instrument-cluster dark theme, self-hosted Barlow fonts in `fonts/`).
- `obd.js` — pure read-only command allowlist, ELM327 frame parser, DTC decoder, PID formulas, readiness & VIN parsers.
- `ble.js` — Web Bluetooth (BLE) transport, multi-adapter UUID discovery, 20-byte chunking, queueing, ELM327 session init, scan and live polling.
- `demo.js` — simulated adapter for Demo Mode.
- `test.js`, `test_ble.js`, `test_sim.js`, `test_fuzz.js` — Node unit, mock-adapter simulator, and fuzz test suites.
- `test_ui/run_ui_checks.py` — Playwright headless Chrome visual, accessibility, XSS, and mocked Web Bluetooth end-to-end checks.

## Running tests
```bash
node test.js
node test_ble.js
node test_fuzz.js
python3 test_ui/run_ui_checks.py
```
