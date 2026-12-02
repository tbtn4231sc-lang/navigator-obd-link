/* Navigator Link - core OBD2 logic.
 * Pure functions only: no screen code, no Bluetooth code, so it can be tested in node.
 * UMD: node => module.exports, browser => fills the global NavLink.
 * READ-ONLY by design: see normalizeCommand() for the only things that may ever be sent. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.NavLink = root.NavLink || {}; Object.assign(root.NavLink, api); }
}(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// ======================================================================
// SAFETY: the only messages that may ever be sent to the adapter.
//
// Allowed:
//   * a short fixed list of AT setup commands (talk to the adapter, never to the car)
//   * mode 01 (live data), 02 (freeze frame, frame 00), 03 / 07 / 0A (read stored,
//     pending, permanent codes), 09 PIDs 00 02 04 06 0A (vehicle info, VIN)
// Everything else is refused: 04 (clear codes), 05, 06, 08 (actuator control),
// 10-3F and all UDS services (session control, security access, read/write by id,
// routine control, download/upload, tester present), ATPP / ATBRD / ATSH / ATD / ATMA ...
// Mode 05 and 06 are read requests by the standard, but the app never needs them, so
// they stay blocked: the smaller the list, the easier it is to prove it is safe.
// ======================================================================
const AT_ALLOWED = [
  /^AT(Z|WS|I|DP|DPN|RV|IGN|@1|@2)$/,          // reset (warm/full), identify, describe protocol, voltage, ignition pin
  /^AT(E|L|S|H|M)[01]$/,                       // echo, linefeeds, spaces, headers, memory
  /^AT(CAF|CFC)[01]$/,                         // CAN auto formatting, CAN flow control
  /^ATAT[0-2]$/,                               // adaptive timing
  /^AT(SP|TP)[0-9A-C]$/,                       // select / try protocol (0 = automatic)
  /^ATST[0-9A-F]{2}$/                          // response timeout
];
const OBD_ALLOWED = [
  /^01[0-9A-F]{2}$/,                           // mode 01 live data
  /^02[0-9A-F]{2}00$/,                         // mode 02 freeze frame (frame 00)
  /^(03|07|0A)$/,                              // stored / pending / permanent codes
  /^09(00|02|04|06|0A)$/                       // vehicle info (supported list, VIN, cal id, CVN, ECU name)
];

// Returns the canonical command text ("010C", "ATZ") or null when it is not allowed.
function normalizeCommand(cmd) {
  if (typeof cmd !== 'string' || cmd.length === 0 || cmd.length > 24) return null;
  const s = cmd.replace(/[\r\n]+$/, '');                    // one trailing CR/LF is fine
  if (/[^\x20-\x7E]/.test(s)) return null;                 // no control or non-ASCII characters at all
  const c = s.replace(/ /g, '').toUpperCase();
  if (!c) return null;
  if (AT_ALLOWED.some(r => r.test(c))) return c;
  if (OBD_ALLOWED.some(r => r.test(c))) return c;
  return null;
}
function isAllowedCommand(cmd) { return normalizeCommand(cmd) !== null; }

// ======================================================================
// Turning adapter text into bytes
// ======================================================================

// ELM327 error / status lines -> short code
const ERROR_LINES = [
  [/UNABLE TO CONNECT/, 'UNABLE_TO_CONNECT'],
  [/BUS INIT:?\s*\.*\s*ERROR|BUS INIT: ?ERR/, 'BUS_INIT_ERROR'],
  [/NO DATA/, 'NO_DATA'],
  [/CAN ERROR/, 'CAN_ERROR'],
  [/BUS BUSY/, 'BUS_BUSY'],
  [/BUS ERROR/, 'BUS_ERROR'],
  [/BUFFER FULL/, 'BUFFER_FULL'],
  [/FB ERROR/, 'FB_ERROR'],
  [/LV RESET/, 'LV_RESET'],
  [/ACT ALERT/, 'ACT_ALERT'],
  [/DATA ERROR|RX ERROR/, 'DATA_ERROR'],
  [/^STOPPED$/, 'STOPPED'],
  [/^\?+$/, 'UNKNOWN_COMMAND'],
  [/ERROR/, 'ERROR']
];

function matchErrorLine(u) {
  for (const [re, code] of ERROR_LINES) if (re.test(u)) return code;
  return null;
}

// Turn raw adapter text into a list of byte arrays (one per responding module).
// Expects headers off (ATH0). Lines that are not pure hex are never turned into bytes.
// The array also gets: .error (last error text), .errorCode (short code), .text (non-hex lines).
function parseLines(raw) {
  const out = [];
  out.error = null; out.errorCode = null; out.text = [];
  const lines = String(raw == null ? '' : raw).replace(/>/g, '\r').split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
  let cur = null, curLen = null;
  const closeGroup = () => {
    if (cur) {
      if (cur.length === 0 && out[out.length - 1] === cur) out.pop();
      else if (curLen != null && curLen < cur.length) cur.length = curLen;
    }
    cur = null; curLen = null;
  };
  const toBytes = hex => { const h = hex.replace(/ /g, ''); return h.length % 2 ? null : (h.match(/../g) || []).map(b => parseInt(b, 16)); };
  for (const line of lines) {
    const u = line.toUpperCase();
    const ec = matchErrorLine(u);
    if (ec) { closeGroup(); out.error = u; out.errorCode = ec; continue; }
    if (/^[0-9A-F]{3}$/.test(u)) {                      // multi-frame header: total byte count in hex, e.g. "014"
      closeGroup(); cur = []; curLen = parseInt(u, 16); out.push(cur); continue;
    }
    let m = u.match(/^([0-9A-F]):\s*([0-9A-F ]*)$/);     // multi-frame data line "0: 49 02 01 ..."
    if (m) {
      const bytes = toBytes(m[2]);
      if (!bytes) { out.text.push(line); continue; }
      if (cur && (m[1] !== '0' || cur.length === 0)) cur.push(...bytes);
      else { closeGroup(); cur = bytes; curLen = null; out.push(cur); }
      continue;
    }
    if (/^[0-9A-F ]+$/.test(u)) {                       // plain single frame
      const bytes = toBytes(u);
      closeGroup();
      if (!bytes) { out.text.push(line); continue; }
      out.push(bytes); continue;
    }
    closeGroup();
    out.text.push(line);                                 // banner, SEARCHING..., echo, garbage
  }
  closeGroup();
  return out;
}

// ======================================================================
// Trouble codes
// ======================================================================
function decodeDTC(a, b) {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || a > 255 || b < 0 || b > 255) throw new TypeError('decodeDTC needs two bytes');
  const letters = ['P', 'C', 'B', 'U'];
  const l = letters[(a >> 6) & 3];
  const d1 = (a >> 4) & 3;
  const d2 = (a & 15).toString(16).toUpperCase();
  const d3 = ((b >> 4) & 15).toString(16).toUpperCase();
  const d4 = (b & 15).toString(16).toUpperCase();
  return `${l}${d1}${d2}${d3}${d4}`;
}

// mode: 0x43 (stored), 0x47 (pending), 0x4A (permanent)
// opts.can: true  = CAN style answer  [mode, count, pairs...]  (count byte is used, padding ignored)
//           false = older style answers [mode, pairs...] (always 3 pairs per frame)
//           undefined = guess from the length (odd number of bytes after the mode byte means a count byte)
function parseDTCs(raw, mode, opts) {
  const can = opts && typeof opts.can === 'boolean' ? opts.can : undefined;
  const codes = [];
  for (const f of parseLines(raw)) {
    if (f[0] !== mode) continue;
    let rest = f.slice(1);
    if (can === true) rest = rest.slice(1, 1 + 2 * (rest[0] || 0));
    else if (can === undefined && rest.length % 2 === 1) rest = rest.slice(1);
    for (let i = 0; i + 1 < rest.length; i += 2) {
      if (rest[i] === 0 && rest[i + 1] === 0) continue;
      const c = decodeDTC(rest[i], rest[i + 1]);
      if (!codes.includes(c)) codes.push(c);
    }
  }
  return codes;
}

// Plain-English meanings. Short on purpose. Not complete: describeDTC() falls back to a generic line.
const DTC_HINTS = {
  P0010: 'Intake cam timing control circuit problem (bank 1)', P0011: 'Intake cam timing too far advanced (bank 1)',
  P0012: 'Intake cam timing too far retarded (bank 1)', P0016: 'Crankshaft and camshaft position do not match (bank 1)',
  P0017: 'Crankshaft and exhaust camshaft position do not match (bank 1)',
  P0020: 'Intake cam timing control circuit problem (bank 2)', P0021: 'Intake cam timing too far advanced (bank 2)',
  P0022: 'Intake cam timing too far retarded (bank 2)',
  P0100: 'Air flow sensor (MAF) circuit problem', P0101: 'Air flow sensor (MAF) reading is out of range',
  P0102: 'Air flow sensor (MAF) signal too low', P0103: 'Air flow sensor (MAF) signal too high',
  P0106: 'Manifold pressure sensor reading is out of range', P0112: 'Intake air temperature sensor signal too low',
  P0113: 'Intake air temperature sensor signal too high', P0117: 'Coolant temperature sensor signal too low',
  P0118: 'Coolant temperature sensor signal too high', P0121: 'Throttle position sensor reading is out of range',
  P0122: 'Throttle position sensor signal too low', P0123: 'Throttle position sensor signal too high',
  P0125: 'Engine took too long to warm up enough for normal fuel control',
  P0128: 'Engine coolant not reaching normal temperature (thermostat?)',
  P0131: 'Oxygen sensor 1 bank 1 signal too low', P0132: 'Oxygen sensor 1 bank 1 signal too high',
  P0133: 'Oxygen sensor 1 bank 1 slow to respond', P0134: 'Oxygen sensor 1 bank 1 not active',
  P0135: 'Oxygen sensor 1 bank 1 heater circuit problem', P0137: 'Oxygen sensor 2 bank 1 signal too low',
  P0138: 'Oxygen sensor 2 bank 1 signal too high', P0140: 'Oxygen sensor 2 bank 1 not active',
  P0141: 'Oxygen sensor 2 bank 1 heater circuit problem', P0151: 'Oxygen sensor 1 bank 2 signal too low',
  P0152: 'Oxygen sensor 1 bank 2 signal too high', P0153: 'Oxygen sensor 1 bank 2 slow to respond',
  P0154: 'Oxygen sensor 1 bank 2 not active', P0155: 'Oxygen sensor 1 bank 2 heater circuit problem',
  P0157: 'Oxygen sensor 2 bank 2 signal too low', P0158: 'Oxygen sensor 2 bank 2 signal too high',
  P0160: 'Oxygen sensor 2 bank 2 not active', P0161: 'Oxygen sensor 2 bank 2 heater circuit problem',
  P0171: 'Engine running lean, too much air or too little fuel (bank 1)',
  P0172: 'Engine running rich, too much fuel (bank 1)',
  P0174: 'Engine running lean, too much air or too little fuel (bank 2)',
  P0175: 'Engine running rich, too much fuel (bank 2)',
  P0201: 'Fuel injector cylinder 1 circuit problem', P0202: 'Fuel injector cylinder 2 circuit problem',
  P0203: 'Fuel injector cylinder 3 circuit problem', P0204: 'Fuel injector cylinder 4 circuit problem',
  P0205: 'Fuel injector cylinder 5 circuit problem', P0206: 'Fuel injector cylinder 6 circuit problem',
  P0207: 'Fuel injector cylinder 7 circuit problem', P0208: 'Fuel injector cylinder 8 circuit problem',
  P0230: 'Fuel pump relay circuit problem', P0231: 'Fuel pump circuit signal too low', P0232: 'Fuel pump circuit signal too high',
  P0300: 'Random or multiple cylinder misfire',
  P0301: 'Cylinder 1 misfire', P0302: 'Cylinder 2 misfire', P0303: 'Cylinder 3 misfire',
  P0304: 'Cylinder 4 misfire', P0305: 'Cylinder 5 misfire', P0306: 'Cylinder 6 misfire',
  P0307: 'Cylinder 7 misfire', P0308: 'Cylinder 8 misfire', P0316: 'Misfire detected right after starting',
  P0325: 'Knock sensor 1 circuit problem (bank 1)', P0335: 'Crankshaft position sensor circuit problem',
  P0340: 'Camshaft position sensor circuit problem (bank 1)', P0345: 'Camshaft position sensor circuit problem (bank 2)',
  P0351: 'Ignition coil 1 circuit problem', P0352: 'Ignition coil 2 circuit problem', P0353: 'Ignition coil 3 circuit problem',
  P0354: 'Ignition coil 4 circuit problem', P0355: 'Ignition coil 5 circuit problem', P0356: 'Ignition coil 6 circuit problem',
  P0357: 'Ignition coil 7 circuit problem', P0358: 'Ignition coil 8 circuit problem',
  P0401: 'Exhaust gas recirculation (EGR) flow too low', P0402: 'Exhaust gas recirculation (EGR) flow too high',
  P0420: 'Catalytic converter not working well enough (bank 1)', P0430: 'Catalytic converter not working well enough (bank 2)',
  P0440: 'Evaporative (fuel vapor) system problem', P0441: 'Evaporative system purge flow is wrong',
  P0442: 'Small leak in the evaporative (fuel vapor) system', P0443: 'Evaporative purge valve circuit problem',
  P0446: 'Evaporative vent valve circuit problem', P0455: 'Large leak in the evaporative (fuel vapor) system',
  P0456: 'Very small leak in the evaporative (fuel vapor) system', P0457: 'Fuel vapor leak, gas cap loose or missing',
  P0500: 'Vehicle speed sensor problem', P0505: 'Idle control system problem', P0506: 'Idle speed lower than expected',
  P0507: 'Idle speed higher than expected', P0562: 'System voltage low', P0563: 'System voltage high',
  P0571: 'Brake switch circuit problem', P0600: 'Computer (PCM) communication link problem',
  P0603: 'Computer (PCM) memory error', P0605: 'Computer (PCM) ROM error', P0606: 'Computer (PCM) processor error',
  P0700: 'Transmission control system problem', P0705: 'Transmission range sensor circuit problem',
  P0715: 'Transmission input speed sensor problem', P0720: 'Transmission output speed sensor problem',
  P0731: 'Transmission gear 1 ratio is wrong', P0732: 'Transmission gear 2 ratio is wrong',
  P0733: 'Transmission gear 3 ratio is wrong', P0734: 'Transmission gear 4 ratio is wrong',
  P0735: 'Transmission gear 5 ratio is wrong', P0741: 'Torque converter clutch not working properly',
  P1000: 'Self-tests (readiness monitors) have not finished yet', P1450: 'Fuel tank vacuum problem',
  U0073: 'Control module communication bus is off', U0100: 'Lost communication with engine computer (PCM)',
  U0101: 'Lost communication with transmission computer', U0121: 'Lost communication with ABS module',
  U0140: 'Lost communication with body control module', U0155: 'Lost communication with instrument cluster'
};

// Short, careful advice for the most common codes. Never a diagnosis, only the cheap first checks.
const DTC_ADVICE = {
  P0011: 'Check the engine oil level and condition first; cam timing relies on clean oil.',
  P0012: 'Check the engine oil level and condition first; cam timing relies on clean oil.',
  P0021: 'Check the engine oil level and condition first; cam timing relies on clean oil.',
  P0022: 'Check the engine oil level and condition first; cam timing relies on clean oil.',
  P0128: 'Often a thermostat that stays open. Not urgent, but fuel economy and cabin heat can suffer.',
  P0171: 'Look for an air leak after the air filter, or a dirty air flow sensor.',
  P0174: 'Look for an air leak after the air filter, or a dirty air flow sensor.',
  P0300: 'Worn spark plugs or ignition coils are common causes. If the check engine light flashes, stop driving soon.',
  P0420: 'Often an aging catalytic converter or a bad downstream oxygen sensor. Rarely urgent.',
  P0430: 'Often an aging catalytic converter or a bad downstream oxygen sensor. Rarely urgent.',
  P0442: 'Tighten the gas cap until it clicks, then drive normally for a few days to see if it returns.',
  P0455: 'Check the gas cap first.', P0456: 'Check the gas cap first.', P0457: 'Check the gas cap first.',
  P0562: 'Check the battery and charging system.',
  U0100: 'Low battery voltage can cause network codes. Check the battery first.'
};
['P0301','P0302','P0303','P0304','P0305','P0306','P0307','P0308'].forEach(c => {
  DTC_ADVICE[c] = 'Check the spark plug and ignition coil on that cylinder. If the check engine light flashes, stop driving soon.';
});

function dtcCategory(code) {
  const l = code[0], d = code[1];
  const manu = d === '1' || d === '3';
  const std = manu ? 'manufacturer-specific code' : 'standard code';
  if (l === 'P') return 'Engine and transmission (' + std + ')';
  if (l === 'C') return 'Chassis, brakes and suspension (' + std + ')';
  if (l === 'B') return 'Body (' + std + ')';
  return 'Module communication (' + std + ')';
}

function describeDTC(code) {
  const c = String(code).toUpperCase();
  const category = /^[PCBU][0-3][0-9A-F]{3}$/.test(c) ? dtcCategory(c) : 'Unknown';
  const out = { code: c, desc: DTC_HINTS[c] || null, category };
  if (!out.desc) {
    out.desc = category === 'Unknown' ? 'Unrecognized code'
      : 'No plain-English entry for this code yet. Share the report and we will look it up.';
  }
  if (DTC_ADVICE[c]) out.hint = DTC_ADVICE[c];
  return out;
}

// ======================================================================
// Live data (mode 01) - formulas from SAE J1979, converted to US units
// ======================================================================
const LIVE_PIDS = [
  { pid: '0104', name: 'Engine load', unit: '%', bytes: 1, f: d => d[0] * 100 / 255 },
  { pid: '0105', name: 'Coolant temp', unit: '°F', bytes: 1, f: d => (d[0] - 40) * 9 / 5 + 32 },
  { pid: '0106', name: 'Short fuel trim B1', unit: '%', bytes: 1, f: d => (d[0] - 128) * 100 / 128 },
  { pid: '0107', name: 'Long fuel trim B1', unit: '%', bytes: 1, f: d => (d[0] - 128) * 100 / 128 },
  { pid: '0108', name: 'Short fuel trim B2', unit: '%', bytes: 1, f: d => (d[0] - 128) * 100 / 128 },
  { pid: '0109', name: 'Long fuel trim B2', unit: '%', bytes: 1, f: d => (d[0] - 128) * 100 / 128 },
  { pid: '010B', name: 'Intake manifold pressure', unit: 'kPa', bytes: 1, f: d => d[0] },
  { pid: '010C', name: 'Engine RPM', unit: 'rpm', bytes: 2, f: d => (d[0] * 256 + d[1]) / 4 },
  { pid: '010D', name: 'Speed', unit: 'mph', bytes: 1, f: d => d[0] * 0.621371 },
  { pid: '010E', name: 'Timing advance', unit: '°', bytes: 1, f: d => d[0] / 2 - 64 },
  { pid: '010F', name: 'Intake air temp', unit: '°F', bytes: 1, f: d => (d[0] - 40) * 9 / 5 + 32 },
  { pid: '0110', name: 'Air flow (MAF)', unit: 'g/s', bytes: 2, f: d => (d[0] * 256 + d[1]) / 100 },
  { pid: '0111', name: 'Throttle', unit: '%', bytes: 1, f: d => d[0] * 100 / 255 },
  { pid: '011F', name: 'Engine run time', unit: 's', bytes: 2, f: d => d[0] * 256 + d[1] },
  { pid: '0121', name: 'Distance with check engine light on', unit: 'mi', bytes: 2, f: d => (d[0] * 256 + d[1]) * 0.621371 },
  { pid: '012F', name: 'Fuel level', unit: '%', bytes: 1, f: d => d[0] * 100 / 255 },
  { pid: '0131', name: 'Distance since codes cleared', unit: 'mi', bytes: 2, f: d => (d[0] * 256 + d[1]) * 0.621371 },
  { pid: '0133', name: 'Barometric pressure', unit: 'kPa', bytes: 1, f: d => d[0] },
  { pid: '0142', name: 'Battery / module voltage', unit: 'V', bytes: 2, f: d => (d[0] * 256 + d[1]) / 1000 },
  { pid: '0146', name: 'Outside air temp', unit: '°F', bytes: 1, f: d => (d[0] - 40) * 9 / 5 + 32 },
  { pid: '015C', name: 'Oil temp', unit: '°F', bytes: 1, f: d => (d[0] - 40) * 9 / 5 + 32 }
];

// Apply the formula, never returns NaN: null when there are too few bytes.
function decodePid(def, data) {
  if (!def || !data || data.length < def.bytes) return null;
  const v = def.f(data);
  return Number.isFinite(v) ? v : null;
}

// Find the data bytes of a mode-01 answer for a pid like "010C". Returns null if absent.
function parsePid(raw, pidCmd) {
  const pid = parseInt(String(pidCmd).slice(2), 16);
  for (const f of parseLines(raw)) {
    if (f.length >= 2 && f[0] === 0x41 && f[1] === pid) return f.slice(2);
  }
  return null;
}

// Does the answer contain a mode-01 reply for a DIFFERENT pid than we asked for? (late answer to an older command)
function pidMismatch(raw, pidCmd) {
  const pid = parseInt(String(pidCmd).slice(2), 16);
  return parseLines(raw).some(f => f.length >= 2 && f[0] === 0x41 && f[1] !== pid);
}

// Mode 02 (freeze frame) answer: 42 <pid> <frame> data...
function parseFreezePid(raw, pid) {
  const want = typeof pid === 'string' ? parseInt(pid, 16) : pid;
  for (const f of parseLines(raw)) {
    if (f.length >= 3 && f[0] === 0x42 && f[1] === want) return f.slice(3);
  }
  return null;
}

// Supported-PID bitmap answer (0100, 0120, 0140...). base = 0x00, 0x20 ...
// Returns the list of supported pid numbers, or null if there is no usable answer.
function parseSupportedPids(raw, base) {
  const d = parsePid(raw, '01' + base.toString(16).toUpperCase().padStart(2, '0'));
  if (!d || d.length < 4) return null;
  const out = [];
  for (let i = 0; i < 32; i++) if (d[i >> 3] & (0x80 >> (i & 7))) out.push(base + i + 1);
  return out;
}

const MONITOR_BITS_COMMON = [['misfire', 0], ['fuelSystem', 1], ['components', 2]];
const MONITOR_SPARK = [['catalyst', 0], ['heatedCatalyst', 1], ['evap', 2], ['secondaryAir', 3], ['acRefrigerant', 4], ['o2Sensor', 5], ['o2SensorHeater', 6], ['egr', 7]];
const MONITOR_DIESEL = [['nmhcCatalyst', 0], ['noxAftertreatment', 1], ['boostPressure', 3], ['exhaustSensor', 5], ['pmFilter', 6], ['egrVvt', 7]];

// 0101 data bytes A B C D -> readiness
function parseReadiness(d) {
  if (!d || d.length < 4) return null;
  const diesel = !!(d[1] & 0x08);
  const out = { isDiesel: diesel };
  const st = (sup, notDone) => !sup ? 'not_supported' : (notDone ? 'not_ready' : 'ready');
  for (const [n, b] of MONITOR_BITS_COMMON) out[n] = st(d[1] & (1 << b), d[1] & (1 << (b + 4)));
  for (const [n, b] of (diesel ? MONITOR_DIESEL : MONITOR_SPARK)) out[n] = st(d[2] & (1 << b), d[3] & (1 << b));
  return out;
}

// 0101: warning light status + readiness
function parseMIL(raw) {
  const d = parsePid(raw, '0101');
  if (!d || d.length < 4) return null;
  return { milOn: !!(d[0] & 0x80), codeCount: d[0] & 0x7f, readiness: parseReadiness(d) };
}

// ATRV answer like "12.6V" (adapter's own voltage reading)
function parseVoltage(raw) {
  const m = String(raw).match(/(\d{1,2}(?:\.\d{1,2})?)\s*V/i);
  const v = m ? parseFloat(m[1]) : NaN;
  return Number.isFinite(v) ? v : null;
}

// ======================================================================
// VIN
// ======================================================================
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
function parseVIN(raw) {
  // Group frames per module: on CAN each module answer is one array, on older buses a
  // new module answer starts when the sequence byte is 1.
  const groups = [];
  for (const f of parseLines(raw)) {
    if (f[0] !== 0x49 || f[1] !== 0x02) continue;
    if (f[2] === 1 || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(...f.slice(3));
  }
  for (const bytes of groups) {
    const s = bytes.filter(b => b >= 0x30 && b <= 0x5a).map(b => String.fromCharCode(b)).join('');
    const m = s.match(/[A-HJ-NPR-Z0-9]{17}/);
    if (m) return m[0];
  }
  return null;
}

// North American VINs have a check digit in position 9. Returns true/false.
function vinCheckDigitOk(vin) {
  if (typeof vin !== 'string' || !VIN_RE.test(vin)) return false;
  const vals = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
  const w = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) { const ch = vin[i]; sum += (/\d/.test(ch) ? +ch : vals[ch]) * w[i]; }
  const r = sum % 11;
  return vin[8] === (r === 10 ? 'X' : String(r));
}

// ======================================================================
// Adapter identification
// ======================================================================
function parseElmVersion(raw) {
  const m = String(raw).match(/ELM\s?327\s*(?:v|V)?\s*([0-9]+(?:\.[0-9]+)*)/) || String(raw).match(/(ELM\d{3}|OBDLINK[^\r\n>]*|STN\d{4}[^\r\n>]*|SCANTOOL[^\r\n>]*)/i);
  if (!m) return null;
  return m[0].replace(/\s+/g, ' ').trim().slice(0, 40);
}

// Fraction of characters that are not plain printable text (binary / encrypted data looks like this).
function garbageRatio(raw) {
  const s = String(raw);
  if (!s.length) return 0;
  let bad = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); if (!(c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127))) bad++; }
  return bad / s.length;
}

const PROTOCOL_NAMES = {
  '0': 'Automatic', '1': 'SAE J1850 PWM (41.6 kbaud)', '2': 'SAE J1850 VPW (10.4 kbaud)', '3': 'ISO 9141-2 (5 baud init)',
  '4': 'ISO 14230-4 KWP (5 baud init)', '5': 'ISO 14230-4 KWP (fast init)', '6': 'ISO 15765-4 CAN (11 bit ID, 500 kbaud)',
  '7': 'ISO 15765-4 CAN (29 bit ID, 500 kbaud)', '8': 'ISO 15765-4 CAN (11 bit ID, 250 kbaud)',
  '9': 'ISO 15765-4 CAN (29 bit ID, 250 kbaud)', 'A': 'SAE J1939 CAN (29 bit ID, 250 kbaud)', 'B': 'User CAN 1', 'C': 'User CAN 2'
};
// ATDPN answer like "A6" or "6" -> { protocol:'6', auto:true, isCan:true, name }
function parseProtocol(raw) {
  for (const l of String(raw).replace(/>/g, '\r').split(/[\r\n]+/)) {
    const m = l.trim().toUpperCase().match(/^(A?)([0-9A-C])$/);
    if (m) return { protocol: m[2], auto: m[1] === 'A', isCan: /[6-9]|[BC]/.test(m[2]), name: PROTOCOL_NAMES[m[2]] };
  }
  return null;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
}

return {
  isAllowedCommand, normalizeCommand, parseLines, decodeDTC, parseDTCs, describeDTC, parsePid, pidMismatch, parseMIL,
  parseReadiness, parseSupportedPids, parseFreezePid, parseVoltage, parseVIN, vinCheckDigitOk, parseElmVersion,
  parseProtocol, garbageRatio, decodePid, escapeHtml, matchErrorLine,
  LIVE_PIDS, DTC_HINTS, DTC_ADVICE, PROTOCOL_NAMES
};
}));
