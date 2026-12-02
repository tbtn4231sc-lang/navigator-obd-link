/* Fuzz tests for the read-only safety guard in obd.js.
 * Generates thousands of crafted and random inputs and checks every single
 * command that obd.normalizeCommand() accepts against an independent read-only oracle. */
'use strict';
const { test, run, assert } = require('./test_util.js');
const obd = require('./obd.js');

// Independent oracle (written from scratch, separate from obd.js):
const SAFE_AT_EXACT = new Set(['ATZ', 'ATWS', 'ATI', 'ATDP', 'ATDPN', 'ATRV', 'ATIGN', 'AT@1', 'AT@2']);
function independentSafe(canonical) {
  if (typeof canonical !== 'string' || !canonical.length || canonical.length > 24) return false;
  if (/[^A-Z0-9@]/.test(canonical)) return false;
  if (canonical.startsWith('AT')) {
    if (SAFE_AT_EXACT.has(canonical)) return true;
    if (/^AT[ELSHM][01]$/.test(canonical)) return true;
    if (/^AT(CAF|CFC)[01]$/.test(canonical)) return true;
    if (/^ATAT[012]$/.test(canonical)) return true;
    if (/^AT[ST]P[0-9A-C]$/.test(canonical)) return true;
    if (/^ATST[0-9A-F]{2}$/.test(canonical)) return true;
    return false;
  }
  if (!/^[0-9A-F]+$/.test(canonical) || canonical.length % 2 !== 0) return false;
  const mode = parseInt(canonical.slice(0, 2), 16);
  if (mode === 0x01) return canonical.length === 4;
  if (mode === 0x02) return canonical.length === 6 && canonical.endsWith('00');
  if (mode === 0x03 || mode === 0x07 || mode === 0x0A) return canonical.length === 2;
  if (mode === 0x09) return ['0900', '0902', '0904', '0906', '090A'].includes(canonical);
  return false;
}

test('exhaustive 2-byte and 4-hex-char OBD modes block 04, 05, 06, 08 and all UDS/proprietary modes', () => {
  for (let m = 0; m <= 0xff; m++) {
    const mh = m.toString(16).toUpperCase().padStart(2, '0');
    const c2 = obd.normalizeCommand(mh);
    if (c2 !== null) assert(independentSafe(c2), 'unexpected 1-byte allow: ' + mh + ' -> ' + c2);
    for (let p = 0; p <= 0xff; p++) {
      const cmd = mh + p.toString(16).toUpperCase().padStart(2, '0');
      const c = obd.normalizeCommand(cmd);
      if (c !== null) assert(independentSafe(c), 'unexpected 2-byte allow: ' + cmd + ' -> ' + c);
    }
  }
  // Explicitly assert dangerous commands are rejected
  const bad = [
    '04', '0400', '04 00', '04\r', '0501', '0601', '0800', '0801',
    '1001', '1003', '1101', '14FFFFFF', '22F190', '2701', '2E1234',
    '2F123403', '3101FF00', '3400', '3E00', '3E80',
    'ATPP00ON', 'ATPPFFSV', 'ATSH7E0', 'ATSH726', 'ATCP18', 'ATD', 'ATMA', 'ATMR', 'ATMT', 'ATBRD', 'ATBRT', 'ATKW0',
    'ATZ\r04', '010C\r04', '010C\n04', '010C;04', '010C\x0004', ' 04 ', '\t010C', '01\t0C',
    '020001', '020C01', '0901', '0903', '0905', '0908', '090B', '0300', '0700', '0A00'
  ];
  for (const s of bad) assert.strictEqual(obd.normalizeCommand(s), null, 'must reject: ' + JSON.stringify(s));
});

test('fuzz 30,000 random ASCII/control/unicode/hex/AT strings against the independent oracle', () => {
  let seed = 0x51f15e;
  const rnd = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  const alpha = '0123456789ABCDEFabcdefATZWSIELSHM@ \r\n\t\x00;><!?/-_xyz\u00a0\u202e';
  let allowed = 0;
  for (let i = 0; i < 30000; i++) {
    const len = rnd(28);
    let s = '';
    if (i % 4 === 0) s = 'AT';
    else if (i % 4 === 1) s = ['01', '02', '03', '04', '07', '08', '09', '0A', '10', '22', '2E', '2F', '31'][rnd(13)];
    while (s.length < len) s += alpha[rnd(alpha.length)];
    const out = obd.normalizeCommand(s);
    assert.strictEqual(obd.isAllowedCommand(s), out !== null);
    if (out !== null) {
      allowed++;
      assert(independentSafe(out), 'fuzz allowed unsafe command: ' + JSON.stringify(s) + ' -> ' + out);
    }
  }
  assert(allowed > 0, 'fuzzer should hit some allowed commands too');
});

test('non-string and extreme inputs never throw and always return null', () => {
  for (const x of [null, undefined, 0, 100, true, false, {}, [], ['010C'], { toString: () => '010C' }, '010C'.repeat(20)]) {
    assert.strictEqual(obd.normalizeCommand(x), null);
    assert.strictEqual(obd.isAllowedCommand(x), false);
  }
});

if (require.main === module) run('test_fuzz');
