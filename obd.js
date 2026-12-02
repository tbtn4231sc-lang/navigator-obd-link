/* Navigator Link - core OBD2 logic (no screen code here, so it can be tested). */
'use strict';

// ---- SAFETY: only these kinds of messages may ever be sent to the car ----
// AT...  = settings for the adapter itself (not the car)
// 01 02 03 07 09 0A = "read only" standard OBD2 requests
// 04 (erase codes) and everything else is deliberately NOT allowed.
function isAllowedCommand(cmd) {
  const c = String(cmd).replace(/\s+/g, '').toUpperCase();
  if (/^AT[A-Z0-9]{1,12}$/.test(c)) return true;
  if (/^(01|02)[0-9A-F]{2}([0-9A-F]{2})?$/.test(c)) return true;
  if (/^(03|07|0A)$/.test(c)) return true;
  if (/^09(00|02|04|06|0A)$/.test(c)) return true;
  return false;
}

// Turn raw adapter text into a list of byte arrays (one per responding module).
function parseLines(raw) {
  const lines = String(raw)
    .replace(/>/g, '')
    .split(/[\r\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const out = [];
  let cur = null;
  for (const line of lines) {
    const u = line.toUpperCase();
    if (/SEARCHING|BUS INIT|STOPPED|^OK$|^ATZ|ELM|^\?$/.test(u)) continue;
    if (/NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS ERROR|BUFFER FULL|DATA ERROR|ERROR/.test(u)) { out.error = u; continue; }
    // multi-frame length line like "00A" (3 hex chars only)
    if (/^[0-9A-F]{3}$/.test(u.replace(/\s/g, '')) && !/\s/.test(u)) { cur = []; out.push(cur); continue; }
    const m = u.match(/^([0-9A-F]):\s*(.*)$/);
    let body = m ? m[2] : u;
    if (!m) { cur = null; }
    const bytes = body.replace(/[^0-9A-F]/g, '').match(/.{2}/g) || [];
    if (m && cur) { cur.push(...bytes.map(b => parseInt(b, 16))); }
    else { cur = bytes.map(b => parseInt(b, 16)); out.push(cur); }
  }
  return out;
}

// ---- Trouble codes ----
function decodeDTC(a, b) {
  const letters = ['P', 'C', 'B', 'U'];
  const l = letters[(a >> 6) & 3];
  const d1 = (a >> 4) & 3;
  const d2 = (a & 15).toString(16).toUpperCase();
  const d3 = ((b >> 4) & 15).toString(16).toUpperCase();
  const d4 = (b & 15).toString(16).toUpperCase();
  return `${l}${d1}${d2}${d3}${d4}`;
}

// mode: 0x43 (stored), 0x47 (pending), 0x4A (permanent)
function parseDTCs(raw, mode) {
  const frames = parseLines(raw);
  const codes = [];
  for (const f of frames) {
    if (f[0] !== mode) continue;
    let rest = f.slice(1);
    if (rest.length % 2 === 1) rest = rest.slice(1); // CAN adds a "how many codes" byte
    for (let i = 0; i + 1 < rest.length; i += 2) {
      if (rest[i] === 0 && rest[i + 1] === 0) continue;
      const c = decodeDTC(rest[i], rest[i + 1]);
      if (!codes.includes(c)) codes.push(c);
    }
  }
  return codes;
}

// Small helper table. (Not complete - the report tells me the code and I explain it.)
const DTC_HINTS = {
  P0016: 'Crank/cam position mismatch (bank 1)', P0017: 'Crank/cam position mismatch (bank 1 B)',
  P0128: 'Engine coolant not reaching normal temp (thermostat?)',
  P0171: 'Engine running lean (bank 1)', P0172: 'Engine running rich (bank 1)',
  P0174: 'Engine running lean (bank 2)', P0175: 'Engine running rich (bank 2)',
  P0300: 'Random / multiple cylinder misfire',
  P0301: 'Cylinder 1 misfire', P0302: 'Cylinder 2 misfire', P0303: 'Cylinder 3 misfire',
  P0304: 'Cylinder 4 misfire', P0305: 'Cylinder 5 misfire', P0306: 'Cylinder 6 misfire',
  P0307: 'Cylinder 7 misfire', P0308: 'Cylinder 8 misfire',
  P0340: 'Camshaft position sensor circuit', P0420: 'Catalyst efficiency low (bank 1)',
  P0430: 'Catalyst efficiency low (bank 2)', P0440: 'Evaporative (fuel vapor) system problem',
  P0442: 'Small evap leak (check gas cap)', P0455: 'Large evap leak (check gas cap)',
  P0456: 'Very small evap leak', P0562: 'System voltage low', P0563: 'System voltage high',
  P0603: 'Computer (PCM) memory error', P0605: 'Computer (PCM) ROM error',
  P0606: 'Computer (PCM) processor error', P1000: 'Self-test (readiness) not complete',
  P1450: 'Fuel tank vacuum problem', U0100: 'Lost communication with engine computer',
  U0121: 'Lost communication with ABS module'
};

// ---- Live data (standard mode 01 parameters) ----
const LIVE_PIDS = [
  { pid: '0104', name: 'Engine load', unit: '%', f: d => d[0] * 100 / 255 },
  { pid: '0105', name: 'Coolant temp', unit: '°F', f: d => (d[0] - 40) * 9 / 5 + 32 },
  { pid: '0106', name: 'Short fuel trim B1', unit: '%', f: d => (d[0] - 128) * 100 / 128 },
  { pid: '0107', name: 'Long fuel trim B1', unit: '%', f: d => (d[0] - 128) * 100 / 128 },
  { pid: '0108', name: 'Short fuel trim B2', unit: '%', f: d => (d[0] - 128) * 100 / 128 },
  { pid: '0109', name: 'Long fuel trim B2', unit: '%', f: d => (d[0] - 128) * 100 / 128 },
  { pid: '010C', name: 'Engine RPM', unit: 'rpm', f: d => (d[0] * 256 + d[1]) / 4 },
  { pid: '010D', name: 'Speed', unit: 'mph', f: d => d[0] * 0.621371 },
  { pid: '010F', name: 'Intake air temp', unit: '°F', f: d => (d[0] - 40) * 9 / 5 + 32 },
  { pid: '0110', name: 'Air flow (MAF)', unit: 'g/s', f: d => (d[0] * 256 + d[1]) / 100 },
  { pid: '0111', name: 'Throttle', unit: '%', f: d => d[0] * 100 / 255 },
  { pid: '012F', name: 'Fuel level', unit: '%', f: d => d[0] * 100 / 255 },
  { pid: '0133', name: 'Barometric pressure', unit: 'kPa', f: d => d[0] },
  { pid: '0142', name: 'Battery / module voltage', unit: 'V', f: d => (d[0] * 256 + d[1]) / 1000 }
];

// Find the data bytes of a mode-01 answer for a pid like "010C".
function parsePid(raw, pidCmd) {
  const want = [0x41, parseInt(pidCmd.slice(2), 16)];
  for (const f of parseLines(raw)) {
    for (let i = 0; i + 1 < f.length; i++) {
      if (f[i] === want[0] && f[i + 1] === want[1]) return f.slice(i + 2);
    }
  }
  return null;
}

// 0101: warning light status + readiness
function parseMIL(raw) {
  const d = parsePid(raw, '0101');
  if (!d || d.length < 4) return null;
  const on = !!(d[0] & 0x80);
  const count = d[0] & 0x7f;
  return { milOn: on, codeCount: count };
}

function parseVIN(raw) {
  let bytes = [];
  for (const f of parseLines(raw)) {
    const i = f.indexOf(0x49);
    if (i >= 0 && f[i + 1] === 0x02) { bytes = bytes.concat(f.slice(i + 3)); }
    else if (f.length > 10) { bytes = bytes.concat(f); }
  }
  const s = bytes.filter(b => b >= 0x30 && b <= 0x5a).map(b => String.fromCharCode(b)).join('');
  const m = s.match(/[A-HJ-NPR-Z0-9]{17}/);
  return m ? m[0] : (s.length >= 17 ? s.slice(-17) : null);
}

if (typeof module !== 'undefined') {
  module.exports = { isAllowedCommand, parseLines, decodeDTC, parseDTCs, parsePid, parseMIL, parseVIN, LIVE_PIDS, DTC_HINTS };
}
