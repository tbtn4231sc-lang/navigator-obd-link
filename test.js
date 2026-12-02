/* Unit tests for obd.js, then runs every other test file. Run:  node test.js */
'use strict';
const { test, run, assert } = require('./test_util.js');
const o = require('./obd.js');

const VIN = '1HGCM82633A004352';                       // public sample VIN, not a real car
const hexOf = s => [...s].map(c => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

// ---------------------------------------------------------------- guard
const MUST_ALLOW = [
  'ATZ', 'atz', 'AT Z', 'ATE0', 'ATE1', 'ATL0', 'ATS0', 'ATH0', 'ATH1', 'ATSP0', 'ATSP6', 'ATSPA', 'ATTP6', 'ATDP', 'ATDPN', 'ATRV', 'ATI', 'AT@1', 'ATWS',
  'ATAT1', 'ATCAF1', 'ATST64', 'ATIGN', '0100', '0101', '010C', '01 0C', '01FF', '020200', '020C00', '03', '07', '0A', '0900', '0902', '0904', '0906', '090A', '0902\r', '03\r\n', ' 03 '
];
const MUST_BLOCK = [
  '04', '0400', '04 00', '0401', '05', '0501', '06', '0600', '08', '0801', '0802', '0A1', '0A00', '03 00', '0300', '07 01',
  '0903', '0905', '0907', '0908', '09FF', '0901', '090B', '09', '0200', '02', '020201', '010', '01', '0100 1', '010C1',
  '10 03', '1003', '1001', '11 01', '14', '14FFFF', '19', '1902', '22F190', '22 F1 90', '23', '27 01', '2701', '28', '2E', '2EF190', '2F1234', '2F', '30', '3101', '31', '34', '35', '36', '37', '3E', '3E00', '3F',
  '7DF', '7E0', '00', 'FF', 'AA', '0B', '0C', '0D', '0E', '0F', '12', '40', '41', '43', '47', '4A', '49', '42',
  'ATPP', 'ATPP 0A SV 00', 'ATPPS', 'ATBRD 23', 'ATBRT 10', 'ATD', 'ATSH 7E0', 'ATSH7E0', 'ATCRA 7E8', 'ATMA', 'ATLP', 'ATFI', 'ATSI', 'ATWM', 'ATAR', 'ATAL', 'ATPB', 'ATPC', 'ATSS', 'ATSW', 'ATFC',
  'ATZ;04', 'ATZ\r04', 'ATZ\n04', 'ATZ\r04\r', 'ATZ04', 'ATE', 'ATE2', 'ATSPD', 'ATSP', 'ATST', 'ATST6', 'ATST123', 'AT', 'ATZZ', 'ATDPNN',
  '03\r04', '03\n04', '0100\r04', '0100;04', '01\x0004', '0100\u0000', '０１００', '０４', '0\u00A0100', '01\u200B00', '03\u2028', '03\t04',
  '', ' ', '\r', '\n', '\x00', '>', '?', '*', null, undefined, 4, 0x04, {}, [], ['04'], ['03'], { toString: () => '03' }, true, 1e9, 'x'.repeat(5000)
];
test('guard allows the read-only commands the app needs', () => {
  for (const c of MUST_ALLOW) assert(o.isAllowedCommand(c), 'should allow ' + JSON.stringify(c));
});
test('guard blocks everything destructive or malformed', () => {
  for (const c of MUST_BLOCK) assert(!o.isAllowedCommand(c), 'should block ' + JSON.stringify(c));
});
test('guard blocks every mode except 01 02 03 07 09 0A, for every possible first byte', () => {
  for (let m = 0; m < 256; m++) {
    const mh = m.toString(16).toUpperCase().padStart(2, '0');
    for (const tail of ['', '00', '01', '0C', 'FF', '0000', 'F190', '00FF', '000000']) {
      const ok = o.isAllowedCommand(mh + tail);
      if (![1, 2, 3, 7, 9, 10].includes(m)) assert(!ok, 'mode ' + mh + ' tail ' + tail + ' must be blocked');
    }
  }
});
test('guard never allows mode 04 even with spacing, case or trailing characters', () => {
  for (const s of ['04', ' 04', '04 ', '0 4', '04\r', '04\r\n', '04 00', '0400', '04FF', '4', '004']) assert(!o.isAllowedCommand(s), JSON.stringify(s));
});
test('normalizeCommand returns canonical text and null otherwise', () => {
  assert.strictEqual(o.normalizeCommand('01 0c\r'), '010C');
  assert.strictEqual(o.normalizeCommand('at z'), 'ATZ');
  assert.strictEqual(o.normalizeCommand('04'), null);
  assert.strictEqual(o.normalizeCommand(5), null);
});
test('every live PID command passes the guard', () => {
  for (const p of o.LIVE_PIDS) assert(o.isAllowedCommand(p.pid), p.pid);
  assert.strictEqual(new Set(o.LIVE_PIDS.map(p => p.pid)).size, o.LIVE_PIDS.length);
});

// ---------------------------------------------------------------- parseLines
test('parseLines ignores prompt, SEARCHING and banner text', () => {
  const f = o.parseLines('SEARCHING...\r41 05 5A\r\r>');
  assert.deepStrictEqual([...f], [[0x41, 0x05, 0x5a]]);
  assert.deepStrictEqual(o.parseLines('\r\rELM327 v1.5\r\r>').length, 0);
});
test('parseLines never turns text into bytes (old bug: hex letters in words became data)', () => {
  assert.strictEqual(o.parseLines('OBDII to RS232 Interpreter\r>').length, 0);
  assert.strictEqual(o.parseLines('DEADBEEF CAFE BABE\rUNKNOWN CMD\r>').length, 1);   // pure hex is hex
  assert.strictEqual(o.parseLines('ABCDEFG\r>').length, 0);
  assert.strictEqual(o.parseLines('ATZ\r\rELM327 v1.5\r>').length, 0);
});
test('parseLines classifies adapter errors', () => {
  const cases = { 'NO DATA\r>': 'NO_DATA', 'UNABLE TO CONNECT\r>': 'UNABLE_TO_CONNECT', 'BUS INIT: ...ERROR\r>': 'BUS_INIT_ERROR', 'CAN ERROR\r>': 'CAN_ERROR',
    'BUS BUSY\r>': 'BUS_BUSY', 'BUFFER FULL\r>': 'BUFFER_FULL', '<DATA ERROR\r>': 'DATA_ERROR', 'STOPPED\r>': 'STOPPED', '?\r>': 'UNKNOWN_COMMAND', 'FB ERROR\r>': 'FB_ERROR', 'LV RESET\r>': 'LV_RESET' };
  for (const [raw, code] of Object.entries(cases)) assert.strictEqual(o.parseLines(raw).errorCode, code, raw);
  assert.strictEqual(o.parseLines('41 05 5A\r>').errorCode, null);
});
test('parseLines drops a data line marked with a data error', () => {
  assert.strictEqual(o.parseLines('41 0C 1A F8 <DATA ERROR\r>').length, 0);
});
test('parseLines joins multi-frame answers and respects the declared length', () => {
  const f = o.parseLines('00A\r0: 43 04 03 00 03 01\r1: 03 02 03 03 00 00\r\r>');
  assert.deepStrictEqual([...f], [[0x43, 4, 3, 0, 3, 1, 3, 2, 3, 3]]);      // padding after 0x0A bytes is cut
});
test('parseLines handles spaces off (ATS0) and mixed case', () => {
  const f = o.parseLines('00a\r0:430403000301\r1:030203030000\r>');
  assert.deepStrictEqual([...f], [[0x43, 4, 3, 0, 3, 1, 3, 2, 3, 3]]);
  assert.deepStrictEqual([...o.parseLines('410c1af8\r>')], [[0x41, 0x0c, 0x1a, 0xf8]]);
});
test('parseLines keeps separate modules apart', () => {
  const f = o.parseLines('006\r0: 43 02 01 33 02 01\r\r004\r0: 43 01 01 71\r>');
  assert.strictEqual(f.length, 2);
  assert.deepStrictEqual(f[1], [0x43, 1, 1, 0x71]);
});
test('parseLines copes with multi-frame data lines when there is no length line', () => {
  const f = o.parseLines('0: 49 02 01 31 48 47\r1: 43 4D 38 32 36 33 33\r2: 41 30 30 34 33 35 32\r>');
  assert.strictEqual(f.length, 1);
  assert.strictEqual(f[0].length, 20);
});
test('parseLines survives hostile input', () => {
  for (const raw of [null, undefined, 5, '', '\r\r\r', '>>>>', '0:', ':', '0: zz', 'A', '4', '41 0', '\u0000\u0001', '99999999999', 'x'.repeat(100000)]) {
    assert(Array.isArray(o.parseLines(raw)));
  }
});

// ---------------------------------------------------------------- DTC
test('decodeDTC maps all four letters and digits', () => {
  assert.strictEqual(o.decodeDTC(0x01, 0x71), 'P0171');
  assert.strictEqual(o.decodeDTC(0x03, 0x00), 'P0300');
  assert.strictEqual(o.decodeDTC(0x11, 0x23), 'P1123');
  assert.strictEqual(o.decodeDTC(0x21, 0x00), 'P2100');
  assert.strictEqual(o.decodeDTC(0x31, 0xff), 'P31FF');
  assert.strictEqual(o.decodeDTC(0x41, 0x23), 'C0123');
  assert.strictEqual(o.decodeDTC(0x80, 0x0a), 'B000A');
  assert.strictEqual(o.decodeDTC(0xc1, 0x00), 'U0100');
  assert.strictEqual(o.decodeDTC(0xff, 0xff), 'U3FFF');
});
test('decodeDTC rejects things that are not bytes', () => {
  for (const [a, b] of [[-1, 0], [256, 0], [0, 256], [1.5, 0], ['1', 0], [undefined, 1], [NaN, 0]]) assert.throws(() => o.decodeDTC(a, b), TypeError);
});
test('decodeDTC output always looks like a trouble code (exhaustive)', () => {
  for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b += 5) assert(/^[PCBU][0-3][0-9A-F]{3}$/.test(o.decodeDTC(a, b)));
});
test('parseDTCs: CAN style with count byte', () => {
  assert.deepStrictEqual(o.parseDTCs('43 02 03 00 01 71 00 00\r\r>', 0x43), ['P0300', 'P0171']);
});
test('parseDTCs: older style without count byte', () => {
  assert.deepStrictEqual(o.parseDTCs('43 01 33 00 00 00 00\r>', 0x43), ['P0133']);
  assert.deepStrictEqual(o.parseDTCs('43 01 33 00 00 00 00\r>', 0x43, { can: false }), ['P0133']);
});
test('parseDTCs: no codes and no data', () => {
  assert.deepStrictEqual(o.parseDTCs('43 00 00 00 00 00 00\r>', 0x43), []);
  assert.deepStrictEqual(o.parseDTCs('43 00\r>', 0x43, { can: true }), []);
  assert.deepStrictEqual(o.parseDTCs('NO DATA\r\r>', 0x47), []);
  assert.deepStrictEqual(o.parseDTCs('', 0x43), []);
});
test('parseDTCs: multi-frame answer', () => {
  assert.deepStrictEqual(o.parseDTCs('00A\r0: 43 04 03 00 03 01\r1: 03 02 03 03 00 00\r>', 0x43), ['P0300', 'P0301', 'P0302', 'P0303']);
});
test('parseDTCs with can=true uses the count byte and ignores padding (padded CAN frame that looks like old style)', () => {
  // [43][01][01 33][00 00 00]: 6 bytes after the mode byte would be misread as P0101 / P3300 without the count byte
  assert.deepStrictEqual(o.parseDTCs('43 01 01 33 00 00 00\r>', 0x43, { can: true }), ['P0133']);
});
test('parseDTCs ignores answers for another mode and removes duplicates', () => {
  assert.deepStrictEqual(o.parseDTCs('47 01 03 00\r>', 0x43), []);
  assert.deepStrictEqual(o.parseDTCs('43 02 03 00 03 00\r>', 0x43), ['P0300']);
});
test('parseDTCs merges several modules', () => {
  assert.deepStrictEqual(o.parseDTCs('004\r0: 43 01 03 00\r\r004\r0: 43 01 01 71\r>', 0x43), ['P0300', 'P0171']);
});
test('describeDTC always returns plain text for any code', () => {
  assert.strictEqual(o.describeDTC('P0300').desc, 'Random or multiple cylinder misfire');
  assert(o.describeDTC('P0300').hint);
  assert(o.describeDTC('P1234').desc.length > 10);
  assert(/manufacturer/.test(o.describeDTC('P1234').category));
  assert(/Module communication/.test(o.describeDTC('U0100').category));
  assert.strictEqual(o.describeDTC('bogus').category, 'Unknown');
  assert.strictEqual(o.describeDTC(undefined).code, 'UNDEFINED');
});
test('DTC tables are well formed and free of em dashes', () => {
  for (const [k, v] of Object.entries(o.DTC_HINTS)) { assert(/^[PCBU][0-3][0-9A-F]{3}$/.test(k), k); assert(v.length > 5 && !/[\u2014\u2013]/.test(v), k); }
  for (const [k, v] of Object.entries(o.DTC_ADVICE)) { assert(o.DTC_HINTS[k], 'advice without hint ' + k); assert(!/[\u2014\u2013]/.test(v), k); }
});

// ---------------------------------------------------------------- PIDs
test('parsePid finds the data bytes only when the answer is for that PID', () => {
  assert.deepStrictEqual(o.parsePid('41 0C 1A F8 \r>', '010C'), [0x1a, 0xf8]);
  assert.strictEqual(o.parsePid('SEARCHING...\r41 05 5A\r>', '0105')[0], 0x5a);
  assert.strictEqual(o.parsePid('NO DATA\r>', '0105'), null);
  assert.strictEqual(o.parsePid('41 0D 20\r>', '0105'), null);
  assert.strictEqual(o.parsePid('', '0105'), null);
});
test('parsePid does not match 41 xx in the middle of data (old bug)', () => {
  assert.strictEqual(o.parsePid('41 0C 41 05 33 44\r>', '0105'), null);
});
test('pidMismatch spots an answer meant for a different question', () => {
  assert(o.pidMismatch('41 0C 1A F8\r>', '0105'));
  assert(!o.pidMismatch('41 05 5A\r>', '0105'));
  assert(!o.pidMismatch('NO DATA\r>', '0105'));
});
test('PID formulas and US unit conversions', () => {
  const by = Object.fromEntries(o.LIVE_PIDS.map(p => [p.pid, p]));
  const near = (a, b, eps = 1e-6) => assert(Math.abs(a - b) < eps, a + ' vs ' + b);
  near(by['0105'].f([0x5a]), 122);                 // 90 C = 194 F ... (0x5A - 40) = 50 C = 122 F
  near(by['0105'].f([0x28]), 32);                  // 0 C
  near(by['0105'].f([0x00]), -40);                 // -40 C = -40 F
  near(by['0105'].f([0xff]), 419);                 // 215 C
  near(by['010F'].f([0x41]), 77);                  // 25 C
  near(by['010C'].f([0x1a, 0xf8]), 1726);
  near(by['010C'].f([0xff, 0xff]), 16383.75);
  near(by['010D'].f([100]), 62.1371);              // 100 km/h
  near(by['010D'].f([0]), 0);
  near(by['0104'].f([0xff]), 100);
  near(by['0111'].f([0x80]), 128 * 100 / 255);
  near(by['012F'].f([0x80]), 50.196078, 1e-5);
  near(by['0106'].f([0x80]), 0);
  near(by['0106'].f([0x00]), -100);
  near(by['0106'].f([0xff]), 99.2188, 1e-4);
  near(by['0110'].f([0x01, 0x90]), 4);
  near(by['0142'].f([0x35, 0x82]), 13.698);
  near(by['010E'].f([0x80]), 0);
  near(by['010B'].f([0x23]), 35);
  near(by['0133'].f([0x65]), 101);
  near(by['0131'].f([0x00, 0x64]), 62.1371);
  near(by['011F'].f([0x01, 0x00]), 256);
  near(by['015C'].f([0x6e]), 158);                 // 70 C
  near(by['0146'].f([0x41]), 77);
});
test('decodePid never returns NaN: too few bytes gives null', () => {
  const rpm = o.LIVE_PIDS.find(p => p.pid === '010C');
  assert.strictEqual(o.decodePid(rpm, [0x1a]), null);
  assert.strictEqual(o.decodePid(rpm, null), null);
  assert.strictEqual(o.decodePid(rpm, []), null);
  assert.strictEqual(o.decodePid(rpm, [0x1a, 0xf8]), 1726);
  assert.strictEqual(o.decodePid(rpm, [0x1a, 0xf8, 0x00, 0x00]), 1726);        // extra padding is fine
});
test('parseSupportedPids decodes the bitmap', () => {
  const l = o.parseSupportedPids('41 00 BE 3E A8 13\r>', 0);
  assert.deepStrictEqual(l, [0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x11, 0x13, 0x15, 0x1c, 0x1f, 0x20]);
  assert.deepStrictEqual(o.parseSupportedPids('41 20 80 00 00 01\r>', 0x20), [0x21, 0x40]);
  assert.strictEqual(o.parseSupportedPids('NO DATA\r>', 0), null);
  assert.strictEqual(o.parseSupportedPids('41 00 BE 3E\r>', 0), null);
});
test('parseMIL reports light, count and readiness', () => {
  const m = o.parseMIL('41 01 82 07 E5 00\r>');
  assert(m.milOn); assert.strictEqual(m.codeCount, 2);
  assert.strictEqual(m.readiness.misfire, 'ready');
  assert.strictEqual(m.readiness.catalyst, 'ready');
  assert.strictEqual(m.readiness.heatedCatalyst, 'not_supported');
  assert.strictEqual(m.readiness.egr, 'ready');
  const m2 = o.parseMIL('41 01 00 77 E5 21\r>');
  assert(!m2.milOn); assert.strictEqual(m2.codeCount, 0);
  assert.strictEqual(m2.readiness.misfire, 'not_ready');
  assert.strictEqual(m2.readiness.catalyst, 'not_ready');
  assert.strictEqual(m2.readiness.o2Sensor, 'not_ready');
  assert.strictEqual(m2.readiness.evap, 'ready');
  assert.strictEqual(o.parseMIL('NO DATA\r>'), null);
  assert.strictEqual(o.parseMIL('41 01 82\r>'), null);
});
test('parseReadiness recognizes diesel layout', () => {
  const r = o.parseReadiness([0, 0x0f, 0x41, 0x01]);
  assert(r.isDiesel); assert.strictEqual(r.nmhcCatalyst, 'not_ready'); assert.strictEqual(r.pmFilter, 'ready'); assert.strictEqual(r.egrVvt, 'not_supported');
  assert.strictEqual(o.parseReadiness([1, 2]), null);
});
test('parseFreezePid reads mode 02 answers', () => {
  assert.deepStrictEqual(o.parseFreezePid('42 02 00 03 00\r>', 2), [3, 0]);
  assert.deepStrictEqual(o.parseFreezePid('42 0C 00 1A F8\r>', '0C'), [0x1a, 0xf8]);
  assert.strictEqual(o.parseFreezePid('NO DATA\r>', 2), null);
  assert.strictEqual(o.parseFreezePid('41 0C 1A F8\r>', 0x0c), null);
});
test('parseVoltage reads the adapter voltage', () => {
  assert.strictEqual(o.parseVoltage('12.6V\r>'), 12.6);
  assert.strictEqual(o.parseVoltage('ATRV\r13.8V\r>'), 13.8);
  assert.strictEqual(o.parseVoltage('NO DATA'), null);
});

// ---------------------------------------------------------------- VIN
test('parseVIN assembles a CAN multi-frame VIN, spaces on and off', () => {
  const hex = hexOf(VIN);
  const spaced = `014\r0: 49 02 01 ${hex.slice(0, 3).join(' ')}\r1: ${hex.slice(3, 10).join(' ')}\r2: ${hex.slice(10).join(' ')}\r\r>`;
  assert.strictEqual(o.parseVIN(spaced), VIN);
  const tight = `014\r0:490201${hex.slice(0, 3).join('')}\r1:${hex.slice(3, 10).join('')}\r2:${hex.slice(10).join('')}\r>`;
  assert.strictEqual(o.parseVIN(tight), VIN);
});
test('parseVIN assembles an older-bus VIN (five frames with sequence numbers)', () => {
  const h = hexOf(VIN);
  const raw = ['49 02 01 00 00 00 ' + h[0], '49 02 02 ' + h.slice(1, 5).join(' '), '49 02 03 ' + h.slice(5, 9).join(' '), '49 02 04 ' + h.slice(9, 13).join(' '), '49 02 05 ' + h.slice(13).join(' ')].join('\r') + '\r>';
  assert.strictEqual(o.parseVIN(raw), VIN);
});
test('parseVIN returns null for garbage instead of inventing a VIN (old bug: it returned the last 17 characters)', () => {
  assert.strictEqual(o.parseVIN('NO DATA\r>'), null);
  assert.strictEqual(o.parseVIN(''), null);
  const j = hexOf('<>=<>=<>=<>=<>=<>='.slice(0, 17));
  assert.strictEqual(o.parseVIN(`014\r0: 49 02 01 ${j.slice(0, 3).join(' ')}\r1: ${j.slice(3, 10).join(' ')}\r2: ${j.slice(10).join(' ')}\r>`), null);
  assert.strictEqual(o.parseVIN('41 0C 1A F8 41 0C 1A F8 41 0C 1A F8 41 0C 1A F8\r>'), null);
});
test('parseVIN does not accept the letters I O Q', () => {
  const bad = VIN.replace('H', 'I');
  assert.strictEqual(o.parseVIN(`014\r0: 49 02 01 ${hexOf(bad).slice(0, 3).join(' ')}\r1: ${hexOf(bad).slice(3, 10).join(' ')}\r2: ${hexOf(bad).slice(10).join(' ')}\r>`), null);
});
test('vinCheckDigitOk validates the check digit', () => {
  assert(o.vinCheckDigitOk(VIN));
  assert(!o.vinCheckDigitOk(VIN.replace('3A004352', '3A004353')));
  assert(!o.vinCheckDigitOk('short'));
  assert(!o.vinCheckDigitOk(null));
  assert(o.vinCheckDigitOk('11111111111111111'));
});

// ---------------------------------------------------------------- adapter identification, misc
test('parseElmVersion, garbageRatio, parseProtocol', () => {
  assert.strictEqual(o.parseElmVersion('\r\rELM327 v1.5\r\r>'), 'ELM327 v1.5');
  assert.strictEqual(o.parseElmVersion('ELM327 v2.1'), 'ELM327 v2.1');
  assert.strictEqual(o.parseElmVersion('ATZ\r\rOBDLink MX+\r>'), 'OBDLink MX+');
  assert.strictEqual(o.parseElmVersion('hello there'), null);
  assert(o.garbageRatio('\u0001\u0002\u00ff\u00fe\u0010abc') > 0.5);
  assert.strictEqual(o.garbageRatio('ELM327 v1.5\r\r>'), 0);
  assert.strictEqual(o.garbageRatio(''), 0);
  assert.deepStrictEqual(o.parseProtocol('A6\r>'), { protocol: '6', auto: true, isCan: true, name: o.PROTOCOL_NAMES['6'] });
  assert.strictEqual(o.parseProtocol('3\r>').isCan, false);
  assert.strictEqual(o.parseProtocol('A3\r>').isCan, false);
  assert.strictEqual(o.parseProtocol('9').isCan, true);
  assert.strictEqual(o.parseProtocol('NO DATA'), null);
});
test('escapeHtml neutralizes markup', () => {
  assert.strictEqual(o.escapeHtml('<img src=x onerror="a()">&\'`'), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;&#96;');
});
test('obd.js leaks no globals when loaded in node and works as a namespace', () => {
  assert.strictEqual(typeof globalThis.isAllowedCommand, 'undefined');
  assert.strictEqual(typeof o.parseVIN, 'function');
});
test('obd.js attaches to NavLink in a browser-like environment', () => {
  const vm = require('vm'), fs = require('fs');
  const ctx = { self: {} };
  ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(require.resolve('./obd.js'), 'utf8'), ctx);
  assert.strictEqual(typeof ctx.NavLink.isAllowedCommand, 'function');
  assert.strictEqual(ctx.NavLink.isAllowedCommand('04'), false);
  vm.runInContext(fs.readFileSync(require.resolve('./ble.js'), 'utf8'), ctx);
  assert.strictEqual(typeof ctx.NavLink.createAdapter, 'function');
  assert(Array.isArray(ctx.NavLink.KNOWN_SERVICES));
});

require('./test_ble.js');
require('./test_sim.js');
require('./test_fuzz.js');
run('navigator-obd-link');
