# Navigator Link — Plain-English Summary

A read-only diagnostic web page built for a **2010 Lincoln Navigator (5.4L V8)** on an Android phone or Samsung Galaxy Tab in Chrome.

- **Live page:** https://tbtn4231sc-lang.github.io/navigator-obd-link/
- **Source code:** https://github.com/tbtn4231sc-lang/navigator-obd-link
- **Built-in Demo Mode:** Tap **Try demo with fake data** on the Connect screen to test every view without being in the car.

## Safety guarantee
Navigator Link is **strictly read-only**. Every command sent to the scanner passes through a tight allowlist in `obd.js` (and is re-checked in `ble.js`). Erasing codes (`Mode 04`), resetting modules, and bidirectional tests are blocked in code and verified by automated unit, simulator, and fuzz tests.

## What was reviewed and fixed
1. **Protocol and parser fixes (`obd.js`):** Fixed multi-frame ISO-TP reassembly so declared length headers (`00A`, `014`) trim padding properly and never leave empty frames, prevented English error text from ever being parsed as hex bytes, added proper CAN vs. non-CAN code parsing, VIN check-digit validation, freeze-frame reading, and plain-English trouble-code descriptions with beginner advice.
2. **Bluetooth transport hardening (`ble.js`):** Separated Bluetooth handling from the screen code; added 20-byte write chunking, single-operation GATT queueing with busy retry, write-with-response fallback, stale async disconnect guard on immediate reconnect, timeout/late-answer draining, non-ELM327 detection, wider BLE service UUID discovery (including corrected Nordic UART and additional clone UUIDs), and HTML/control-character stripping on Bluetooth device names.
3. **Redesigned phone and tablet interface (`index.html`, `style.css`, `ui.js`, `demo.js`):** Automotive instrument-cluster dark theme with large touch targets (44px+ everywhere), bottom navigation on phones, side rail on tablets, guided Connect -> Check -> Share steps, live SVG speed/RPM dials and engine tiles, plain-English trouble-code cards with urgency guidance, VIN off by default in shared reports, and a zero-risk Demo Mode.
4. **Automated testing:** 123 Node unit/simulator/fuzz tests plus headless Chrome Playwright UI checks across mobile (`390x844`) and tablet (`1280x800`), including an end-to-end test of the real `ble.js` against a mocked `navigator.bluetooth`.

## Existing apps and what works best
- **Your KINGBOLEN Ediag Elite:** Made by the Thinkcar/Ediag family for its own **Ediag** Android app (`com.kingbolen.ediag`). The vendor claims Ford and MS-CAN (medium-speed CAN) support inside the Ediag app, though it is not listed as an ELM327 adapter. Whether it answers standard ELM327 commands from our web page is **unverified until you try it at the car** — sharing the technical log from our page will tell us right away.
- **Best tool for Lincoln-specific modules (rear air suspension, power running boards, ABS, body computer, TPMS):**
  1. Try the **Ediag app** first since you already own the Ediag Elite.
  2. If it misses a module, **FORScan for Windows** (on your Windows laptop) paired with a wired **OBDLink EX** (or vLinker FS) USB adapter is the proven standard for 2010 Lincoln Navigators. (Note: FORScan Lite Android sales have been paused since December 2025, and FORScan does not support the Ediag Elite.)
- **Engine codes and live data fallback:** If the Ediag Elite uses a proprietary protocol and will not answer our web page, a reputable **BLE ELM327** adapter works with both Navigator Link and the free **Car Scanner ELM OBD2** app.

## 2010 Lincoln Navigator (5.4L 3V) items to watch
- **Recalls:** NHTSA lists 0 model-year recalls by model name, but always verify your exact VIN at https://www.nhtsa.gov/recalls.
- **Engine (readable by generic OBD2):** 5.4L 3V cam phasers/timing (`P0011/P0012/P0016/P0017/P0340`), ignition coil/misfires (`P0300-P0308`), fuel vapor/evap leaks (`P0442/P0455`), O2 sensor/rich/lean (`P0171/P0174/P2270/P2272`).
- **Body and chassis (needs Ediag app or FORScan):** Rear air suspension compressor/springs/height sensors (remember to turn OFF the trunk air-ride switch before jacking or towing), power running board motors/brackets, HVAC blower control module, ABS, and TPMS.

## Still unverified until you plug in at the car
- Whether the KINGBOLEN Ediag Elite advertises a BLE UART service visible to Chrome on your Android phone/tablet.
- Whether it responds to standard ELM327 commands (`ATZ`, `ATE0`, `0100`, `03`) or speaks a locked Ediag-only protocol.
- Which Lincoln-specific modules the Ediag app itself can read on a 2010 Navigator.
