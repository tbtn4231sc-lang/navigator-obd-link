/* Tests for the pure parts of ble.js: service table, channel picking, error mapping, source-level guard checks. */
'use strict';
const fs = require('fs');
const { test, run, assert } = require('./test_util.js');
const ble = require('./ble.js');
const obd = require('./obd.js');

const BASE = '-0000-1000-8000-00805f9b34fb';
const U = h => '0000' + h + BASE;
const ch = (uuid, ...props) => ({ uuid, properties: Object.fromEntries(props.map(p => [p, true])) });

test('KNOWN_SERVICES: well-formed, unique, lowercase 128-bit ids', () => {
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const seen = new Set();
  for (const k of ble.KNOWN_SERVICES) {
    assert(re.test(k.service), k.service);
    for (const c of [k.notify, k.write]) if (c) assert(re.test(c), c);
    assert(['verified', 'reported', 'candidate'].includes(k.status), k.service);
    assert(!seen.has(k.service)); seen.add(k.service);
  }
});
test('KNOWN_SERVICES contains the common ELM327 BLE adapter services', () => {
  const ids = ble.KNOWN_SERVICES.map(k => k.service);
  for (const s of [U('fff0'), U('ffe0'), U('18f0'), 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '6e400001-b5a3-f393-e0a9-e50e24dcca9e', '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    U('ffe5'), U('ffb0'), U('fee7'), U('ff00'), U('fd00'), U('ae00'), U('ae30'), U('fefb')]) assert(ids.includes(s), s);
});
test('KNOWN_SERVICES no longer lists the wrong Nordic UART id from the old index.html', () => {
  assert(!ble.getOptionalServices().includes('6e400001-b5a3-f393-8969-766b22c3ea96'));
  assert(ble.getOptionalServices().includes('6e400001-b5a3-f393-e0a9-e50e24dcca9e'));
});
test('getOptionalServices: unique, includes device info, accepts valid extra ids only', () => {
  const l = ble.getOptionalServices(['12345678-1234-1234-1234-123456789ABC', 'not a uuid', '<script>', null]);
  assert(l.includes('12345678-1234-1234-1234-123456789abc'));
  assert(!l.includes('not a uuid'));
  assert(l.includes(U('180a')));
  assert.strictEqual(new Set(l).size, l.length);
  assert(l.every(u => u === u.toLowerCase()));
});

test('pickChannels: FFF0 with separate notify (fff1) and write (fff2)', () => {
  const p = ble.pickChannels([{ uuid: U('1800'), characteristics: [ch(U('2a00'), 'read')] },
    { uuid: U('fff0'), characteristics: [ch(U('fff1'), 'read', 'notify'), ch(U('fff2'), 'write', 'writeWithoutResponse')] }]);
  assert.strictEqual(p.notify.uuid, U('fff1')); assert.strictEqual(p.write.uuid, U('fff2'));
});
test('pickChannels: one characteristic that does both (ffe1)', () => {
  const p = ble.pickChannels([{ uuid: U('ffe0'), characteristics: [ch(U('ffe1'), 'read', 'write', 'writeWithoutResponse', 'notify')] }]);
  assert.strictEqual(p.notify, p.write);
});
test('pickChannels: fff0 where fff1 does both and fff2 only writes still works', () => {
  const p = ble.pickChannels([{ uuid: U('fff0'), characteristics: [ch(U('fff1'), 'write', 'notify'), ch(U('fff2'), 'write')] }]);
  assert.strictEqual(p.notify.uuid, U('fff1'));
  assert(p.write);
});
test('pickChannels: Nordic UART picks tx/rx by role', () => {
  const s = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const p = ble.pickChannels([{ uuid: s, characteristics: [ch('6e400003-b5a3-f393-e0a9-e50e24dcca9e', 'notify'), ch('6e400002-b5a3-f393-e0a9-e50e24dcca9e', 'write', 'writeWithoutResponse')] }]);
  assert(p.notify.uuid.startsWith('6e400003')); assert(p.write.uuid.startsWith('6e400002'));
});
test('pickChannels: unknown service is discovered dynamically from properties', () => {
  const p = ble.pickChannels([{ uuid: 'abcdef01-0000-4000-8000-000000000001', characteristics: [ch('abcdef01-0000-4000-8000-0000000000a1', 'write'), ch('abcdef01-0000-4000-8000-0000000000a2', 'indicate')] }]);
  assert(p.write.uuid.endsWith('a1')); assert(p.notify.uuid.endsWith('a2'));
});
test('pickChannels: prefers a known service over an unknown one, never uses standard services', () => {
  const p = ble.pickChannels([
    { uuid: 'abcdef01-0000-4000-8000-000000000001', characteristics: [ch('abcdef01-0000-4000-8000-0000000000a1', 'write', 'notify')] },
    { uuid: U('180a'), characteristics: [ch(U('2a29'), 'read', 'notify', 'write')] },
    { uuid: U('ffe0'), characteristics: [ch(U('ffe1'), 'write', 'notify')] }]);
  assert.strictEqual(p.service.uuid, U('ffe0'));
  assert.strictEqual(ble.pickChannels([{ uuid: U('180a'), characteristics: [ch(U('2a29'), 'read', 'notify', 'write')] }]), null);
});
test('pickChannels: returns null when nothing is usable, handles split services', () => {
  assert.strictEqual(ble.pickChannels([]), null);
  assert.strictEqual(ble.pickChannels(null), null);
  assert.strictEqual(ble.pickChannels([{ uuid: U('ffe0'), characteristics: [ch(U('ffe1'), 'read')] }]), null);
  const p = ble.pickChannels([{ uuid: 'abcdef01-0000-4000-8000-000000000001', characteristics: [ch('abcdef01-0000-4000-8000-0000000000a1', 'notify')] },
    { uuid: 'abcdef02-0000-4000-8000-000000000001', characteristics: [ch('abcdef02-0000-4000-8000-0000000000b1', 'write')] }]);
  assert(p && p.split);
});

test('mapBluetoothError gives plain-English messages and codes', () => {
  const m = (name, message) => ble.mapBluetoothError(Object.assign(new Error(message), { name }));
  assert.strictEqual(m('NotFoundError', 'User cancelled the requestDevice() chooser.').code, 'USER_CANCELLED');
  assert.strictEqual(m('NotFoundError', 'No Services matching UUID fff0 found in Device.').code, 'NO_CHANNELS');
  assert.strictEqual(m('NotFoundError', 'Bluetooth adapter not available.').code, 'CONNECT_FAILED');
  assert.strictEqual(m('SecurityError', 'Must be handling a user gesture').code, 'BLOCKED');
  assert.strictEqual(m('NetworkError', 'GATT Server is disconnected.').code, 'CONNECT_FAILED');
  assert.strictEqual(m('Error', 'weird').code, 'UNKNOWN');
  for (const k of Object.keys(ble.ERROR_MESSAGES)) {
    const t = ble.ERROR_MESSAGES[k];
    assert(t.length > 6 && !/[\u2014\u2013]/.test(t) && !/Exception|GATT|UUID/.test(t), k + ': ' + t);
  }
});

test('source check: the only characteristic write calls live in _gattWrite, which is only called from _transmit', () => {
  const lines = fs.readFileSync(require.resolve('./ble.js'), 'utf8').split('\n').map(l => l.replace(/\/\/.*$/, ''));
  const src = lines.join('\n');
  const writes = [];
  lines.forEach((l, i) => { if (/\bwriteValue(WithoutResponse|WithResponse)?\b/.test(l)) writes.push(i + 1); });
  const fnStart = lines.findIndex(l => /async _gattWrite\(/.test(l)) + 1;
  const fnEnd = lines.findIndex((l, i) => i + 1 > fnStart && /^  \}\s*$/.test(l)) + 1;
  assert(writes.length >= 3, 'expected the write calls to exist');
  for (const n of writes) assert(n > fnStart && n < fnEnd, 'writeValue call outside _gattWrite at line ' + n);
  const callers = src.match(/_gattWrite\(/g).length;
  assert.strictEqual(callers, 2, '_gattWrite must be defined once and called once');
  assert(/async _transmit\([\s\S]*?normalizeCommand\(body\) !== body[\s\S]*?_gattWrite\(/.test(src), '_transmit must validate before writing');
  assert(!/\.write\(|sendRaw|rawSend/.test(src));
});
test('source check: obd.js and ble.js contain no way to build a command outside the allowlist', () => {
  const src = fs.readFileSync(require.resolve('./ble.js'), 'utf8');
  // every literal command string sent through send()/_q()/_try()/_readPid() must pass the guard
  const found = [...src.matchAll(/\b(?:send|_q|_try|_readPid|readCodes)\(\s*'([^']*)'\s*[,)]/g)].map(m => m[1]);
  assert(found.length >= 8, 'expected to find literal commands, found ' + found.length);
  for (const c of found) assert(obd.isAllowedCommand(c), 'literal command not allowed: ' + c);
});

if (require.main === module) run('test_ble');
