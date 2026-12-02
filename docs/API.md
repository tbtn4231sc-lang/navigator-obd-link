# Navigator Link adapter API (obd.js + ble.js)

Status: published by WS1. The UI (index.html, ui.js, demo.js) codes against this file.
Everything here is DOM-free and read-only. Load order in a page: `obd.js`, then `ble.js`, then your UI scripts.
Both files are UMD: in a browser they fill the global `NavLink`, in node they are `require()`-able.

```html
<script src="obd.js"></script>
<script src="ble.js"></script>
```

```js
const adapter = NavLink.createAdapter({ onLog: line => {} });   // bluetooth defaults to navigator.bluetooth
```

## createAdapter(opts)

| option | default | meaning |
|---|---|---|
| `bluetooth` | `navigator.bluetooth` | Injectable Web Bluetooth object (tests pass a mock) |
| `onLog` | none | Called with each log line (string). Same lines are also emitted as `log` events |
| `timeouts` | see below | Override timings in ms (tests use small values) |
| `chunkSize` | 20 | BLE write chunk size in bytes |

Timeout defaults (ms): `connect` 15000, `atz` 6000, `command` 5000, `first` 25000 (first search of the car), `search` 30000 (extension once the adapter prints SEARCHING...), `drain` 1500, `chunkRetryDelay` 25.

## Properties

- `adapter.demo === false` (the demo adapter sets `true`)
- `adapter.supported` boolean: false when no Web Bluetooth object exists (show the "open in Chrome on Android" message)
- `adapter.state`: one of `idle | connecting | initializing | ready | scanning | live | error | disconnected`
- `adapter.info`: `null` or `{ deviceName, serviceUuid, writeUuid, notifyUuid, elmVersion, protocol, protocolName, isCan, deviceInfo }` after connect
- `adapter.getLog()`: array of log lines so far (strings, safe to show with `textContent`)

## Events: `const off = adapter.on(evt, fn)` (returns an unsubscribe function; `adapter.off(evt, fn)` also works)

| event | payload |
|---|---|
| `status` | `{ state, message }` message is plain English, ready to show |
| `progress` | `{ step, label, pct }` step is a short id (`wake`, `protocol`, `vin`, `warning-light`, `stored`, `pending`, `permanent`, `freeze-frame`, `live`), label plain English, pct 0 to 100 |
| `log` | string (technical, for the activity log or report) |
| `disconnect` | `{ expected: boolean }` expected is true when you called `disconnect()` |

Status message examples: `Looking for scanners...`, `Connected to <name>`, `Checking your Navigator...`, `The scanner disconnected`.
`status.state === 'error'` always carries the same text as the `userMessage` of the error that caused it.

## Methods (all return promises; failures reject with an `Error` that has `.code` and `.userMessage`)

- `await adapter.connect(opts?)` returns `{ deviceName }`. Must be called from a tap handler (Chrome requires a user gesture for the chooser). `opts.acceptAllDevices` (default `true`) shows every nearby Bluetooth device; `false` filters by common adapter name prefixes. Steps: chooser, GATT connect, discover service, subscribe, `ATZ` and init, protocol is detected on first scan. Ends in state `ready`.
- `await adapter.reconnect()` reconnects to the last chosen device without the chooser (works only while the page stays open, may still need a tap).
- `await adapter.disconnect()` always safe to call.
- `adapter.cancel()` asks a running scan or live loop to stop at the next safe point (the scan promise then rejects with code `CANCELLED`).
- `await adapter.runScan(opts?)` (about 10 to 30 s). Result:

```js
{
  vin: 'string' | null,
  milOn: true | false | null,        // check engine light; null when it could not be read
  dtcCount: number | null,           // how many codes the car says it has
  stored:    [{ code:'P0300', desc:'Random or multiple cylinder misfire', hint?:'plain English advice', category:'Engine and transmission' }],
  pending:   [ same shape ],
  permanent: [ same shape ],
  readiness: { misfire:'ready'|'not_ready'|'not_supported', fuelSystem, components, catalyst, heatedCatalyst, evap, secondaryAir, acRefrigerant, o2Sensor, o2SensorHeater, egr } | null,
  freezeFrame: { code:'P0300'|null, values:{ 'Engine RPM':{value:1726,unit:'rpm'}, ... } } | null,
  live: [ { pid:'010C', name:'Engine RPM', value:1726, unit:'rpm' } ],   // one snapshot, only supported PIDs
  warnings: [ 'plain English string' ],            // things that were skipped or look odd
  unsupported: ['permanent', ...],                 // sections the car did not answer
  protocol: '6', protocolName: 'ISO 15765-4 CAN (11 bit ID, 500 kbaud)', isCan: true,
  elmVersion: 'ELM327 v1.5' | null, deviceName: 'string', time: 'ISO timestamp'
}
```

`opts.snapshot === false` skips the live snapshot. `value` is always a finite number. Units are US: `°F`, `mph`, `%`, `kPa`, `g/s`, `V`, `rpm`.

- `await adapter.startLive(pids, cb)` starts polling and resolves as soon as polling has started. `pids` is an array of PID commands (`'010C'`) or names (`'Engine RPM'`) from `NavLink.LIVE_PIDS`. `cb(values)` is called after every complete round: `{ 'Engine RPM': { value: 1726, unit: 'rpm' }, ... }` (names missing from a round are left out). State is `live`. If the car stops answering for several rounds the loop stops and `status` becomes `error`.
- `await adapter.stopLive()` stops the loop and returns to `ready`.

## Errors

`err.userMessage` is plain English, no jargon, safe for `textContent`. `err.code` is one of:

| code | meaning |
|---|---|
| `NO_BLUETOOTH` | Browser has no Web Bluetooth (use Chrome on Android) |
| `USER_CANCELLED` | Chooser closed without picking |
| `BLOCKED` | Bluetooth permission blocked, page not HTTPS, or no tap |
| `CONNECT_FAILED` | Could not open the connection (out of range, other app holds it) |
| `NO_CHANNELS` | Connected, but no send/receive channels were found (log lists what was found) |
| `NOT_ELM327` | Scanner is not speaking the common ELM327 language (private app only, encrypted, or wrong channel) |
| `NO_CAR_RESPONSE` | Scanner works, car did not answer (key not ON, or unsupported bus) |
| `DISCONNECTED` | Link dropped during the operation |
| `TIMEOUT` | Scanner stopped answering |
| `BUSY` | Another operation (scan or live) is already running |
| `NOT_CONNECTED` | Call `connect()` first |
| `CANCELLED` | `cancel()` was called |
| `COMMAND_BLOCKED` | Read-only guard refused a command (should never happen in normal use) |
| `UNKNOWN` | Anything else |

## Static helpers on `NavLink`

- `NavLink.KNOWN_SERVICES`: array of `{ service, name, notify?, write?, status, notes }` (service and characteristic ids as lowercase 128-bit strings). `NavLink.getOptionalServices()` returns the id list passed to `requestDevice`.
- `NavLink.LIVE_PIDS`: `[{ pid, name, unit, bytes, f(dataBytes) }]`
- `NavLink.describeDTC('P0300')` returns `{ code, desc, hint?, category }`. Always returns something, even for unknown codes (generic text by letter and number).
- `NavLink.isAllowedCommand(str)`: the read-only guard. `NavLink.normalizeCommand(str)` returns the canonical command or `null`.
- `NavLink.escapeHtml(str)`.
- Parsers (pure, used by tests): `parseLines, parseDTCs, parsePid, parseMIL, parseVIN, decodeDTC, parseSupportedPids, parseReadiness, parseFreezePid, parseVoltage, parseElmVersion`.

## Rendering safety notes for the UI (WS3)

1. Never put adapter-controlled text into `innerHTML`. The Bluetooth device name (`deviceName`, `adapter.info.deviceName`) is chosen by whoever owns the Bluetooth device and could contain `<img onerror=...>`. The old index.html did `setStatus('Connected: ' + device.name)` into `innerHTML`; that was a real injection hole. Use `textContent` / `createElement`, or `NavLink.escapeHtml`.
2. `ble.js` already strips control characters and caps `deviceName` at 40 characters, but that is defense in depth only.
3. DTC codes and VINs are validated by the parsers (`[PCBU][0-3][0-9A-F]{3}`, 17 VIN characters), yet render them with `textContent` anyway.
4. `log` lines contain raw adapter text; show them only with `textContent`.

## Read-only guarantee (summary)

Only these commands can ever reach the adapter: a strict list of `AT` setup commands (ATZ, ATE0/1, ATL0/1, ATS0/1, ATH0/1, ATM0/1, ATSP0..C, ATTP0..C, ATAT0..2, ATCAF0/1, ATCFC0/1, ATST hh, ATDP, ATDPN, ATRV, ATI, ATIGN, AT@1, AT@2, ATWS) and mode 01, 02 (frame 00), 03, 07, 09 (PIDs 00, 02, 04, 06, 0A) and 0A requests. Everything else, including mode 04, 05, 06, 08, UDS (10 to 3F, 22, 2E, 2F, 31, 34 to 37, 3E), ATPP, ATBRD, ATSH, ATD, ATMA, is refused twice: in `isAllowedCommand` and again at the single transmit function in `ble.js`. See docs/AUDIT.md.

## Demo adapter note (WS3)

`NavLink.createDemoAdapter(opts)` must expose exactly the same methods, events, result shape and `demo: true`.
