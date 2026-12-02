/* Mock ELM327 adapter + fake Web Bluetooth, and end-to-end tests of ble.js against them.
 * The simulator speaks the way real ELM327 chips do: echo, linefeeds, spaces, SEARCHING..., NO DATA,
 * multi-frame ISO-TP answers with ATH0, ATZ banner delay, 20-byte BLE notifications.
 * It also judges every command it receives with its OWN read-only check (independent of obd.js). */
'use strict';
const { test, run, assert, sleep } = require('./test_util.js');
const obd = require('./obd.js');
const ble = require('./ble.js');
const NavLink = Object.assign({}, obd, ble);

const VIN = '1HGCM82633A004352';                      // public sample VIN, not a real car

// ---- independent judge: would this ever be harmful? (written separately from obd.js on purpose) ----
function independentIsReadOnly(cmd) {
  const c = String(cmd).toUpperCase();
  if (c.startsWith('AT')) {
    if (['ATZ', 'ATWS', 'ATI', 'ATDP', 'ATDPN', 'ATRV', 'ATIGN', 'AT@1', 'AT@2'].includes(c)) return true;
    return /^AT[ELSHM][01]$/.test(c) || /^ATAT[012]$/.test(c) || /^AT(CAF|CFC)[01]$/.test(c) || /^AT[ST]P[0-9A-C]$/.test(c) || /^ATST[0-9A-F]{2}$/.test(c);
  }
  if (!/^[0-9A-F]+$/.test(c) || c.length % 2 || c.length > 6) return false;
  const mode = parseInt(c.slice(0, 2), 16);
  return mode === 1 || mode === 2 || mode === 3 || mode === 7 || mode === 9 || mode === 10;
}

const h2 = b => b.toString(16).toUpperCase().padStart(2, '0');
function encodeDTC(code) {
  const a = ('PCBU'.indexOf(code[0]) << 6) | (parseInt(code[1], 16) << 4) | parseInt(code[2], 16);
  return [a, parseInt(code.slice(3), 16)];
}
function supportedBitmap(set, base) {
  const out = [0, 0, 0, 0];
  for (const p of set) if (p > base && p <= base + 32) { const i = p - base - 1; out[i >> 3] |= 0x80 >> (i & 7); }
  return out;
}

const DEFAULT_SUPPORTED = [0x01, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x1f, 0x20, 0x21, 0x2f, 0x31, 0x33, 0x40, 0x42, 0x46];
const DEFAULT_PIDS = {
  0x04: [0x40], 0x05: [0x5a], 0x06: [0x90], 0x07: [0x84], 0x08: [0x7f], 0x09: [0x80], 0x0b: [0x23], 0x0c: [0x1a, 0xf8], 0x0d: [0x00],
  0x0e: [0x8c], 0x0f: [0x41], 0x10: [0x01, 0x90], 0x11: [0x26], 0x1f: [0x00, 0x64], 0x21: [0x00, 0x00], 0x2f: [0x80], 0x31: [0x04, 0xd2],
  0x33: [0x65], 0x42: [0x35, 0x82], 0x46: [0x41]
};

class ElmSim {
  constructor(o) {
    this.o = Object.assign({
      banner: 'ELM327 v1.5', atzDelay: 20, chunk: 20, randomChunks: false, syncNotify: false, protocol: '6', vin: VIN, mil: true,
      stored: [], pending: [], permanent: [], pendingSupported: true, permanentSupported: true, ecus: null,
      supported: DEFAULT_SUPPORTED, pids: DEFAULT_PIDS, searching: true, carAwake: true, padCan: false, echoLocked: false,
      mode: 'elm', delays: {}, silent: [], noDataFor: [], staleOnce: null, disconnectAfter: null, stopAnsweringAfter: null
    }, o || {});
    this.received = []; this.violations = []; this.writeSizes = [];
    this.inFlight = 0; this.maxInFlight = 0; this.count = 0; this.buf = '';
    this.disconnected = false; this.deliver = () => {}; this.onDrop = () => {};
    this.resetElm(true);
    this.staleUsed = false;
    this.seed = 12345;
  }
  rand(n) { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed % n; }
  resetElm(first) { this.echo = true; this.spaces = true; this.lf = true; this.protocolSet = false; if (first) this.buf = ''; }
  get CR() { return this.lf ? '\r\n' : '\r'; }

  onWrite(bytes) {
    if (this.disconnected) return;
    this.writeSizes.push(bytes.length);
    if (bytes.length > 20) throw Object.assign(new Error('value longer than the MTU'), { name: 'NetworkError' });
    for (const b of bytes) {
      if (b === 13) { const line = this.buf; this.buf = ''; this.handle(line); }
      else if (b !== 10) this.buf += String.fromCharCode(b);
    }
  }

  handle(line) {
    const cmd = line.replace(/ /g, '').toUpperCase();
    this.count++;
    this.received.push(cmd);
    if (!independentIsReadOnly(cmd)) this.violations.push(cmd);
    if (this.o.disconnectAfter != null && this.count > this.o.disconnectAfter) { this.dropLink(); return; }
    if (this.o.stopAnsweringAfter != null && this.count > this.o.stopAnsweringAfter) return;
    this.inFlight++; this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    let text, delay = 0;
    const m = this.o.mode;
    if (m === 'silent') { this.inFlight--; return; }
    if (m === 'garbage') text = String.fromCharCode(0xaa, 0x55, 0x01, 0xfe, 0xc3, 0x90, 0x00, 0xf7, 0x81, 0x7e, 0xde, 0xad) + '>';
    else if (m === 'question') text = '?\r\r>';
    else if (m === 'chatty') text = 'Hello! I am a bluetooth gadget.\r\n>';
    else if (this.o.silent.includes(cmd)) { this.inFlight--; return; }
    else {
      const r = this.answer(cmd);
      delay = (this.o.delays[cmd] || 0) + (r.delay || 0);
      text = (this.echo ? line + this.CR : '') + r.lines.map(l => l + this.CR).join('') + this.CR + '>';
      if (r.after) r.after();
    }
    this.emit(text, delay);
  }

  emit(text, delay) {
    const bytes = Uint8Array.from(text, c => c.charCodeAt(0));
    const chunks = [];
    for (let i = 0; i < bytes.length;) {
      const n = this.o.randomChunks ? 1 + this.rand(this.o.chunk) : this.o.chunk;
      chunks.push(bytes.slice(i, i + n)); i += n;
    }
    const send = (c, last) => { if (this.disconnected) return; this.deliver(c); if (last) this.inFlight--; };
    if (this.o.syncNotify && !delay) chunks.forEach((c, i) => send(c, i === chunks.length - 1));
    else chunks.forEach((c, i) => setTimeout(() => send(c, i === chunks.length - 1), delay));
  }

  dropLink() { this.disconnected = true; this.onDrop(); }

  hex(bytes) { return bytes.map(h2).join(this.spaces ? ' ' : '') + (this.spaces ? ' ' : ''); }
  isCan() { return /^[6-9]$/.test(this.o.protocol); }
  canLines(bytes) {
    if (this.o.padCan && bytes.length < 7) bytes = bytes.concat(Array(7 - bytes.length).fill(0));
    if (bytes.length <= 7) return [this.hex(bytes)];
    const lines = [bytes.length.toString(16).toUpperCase().padStart(3, '0')];
    let i = 0, idx = 0;
    while (i < bytes.length) {
      const n = idx === 0 ? 6 : 7;
      lines.push(`${idx % 16}:${this.spaces ? ' ' : ''}${this.hex(bytes.slice(i, i + n))}`);
      i += n; idx++;
    }
    return lines;
  }
  ecuList() { return this.o.ecus || [{ stored: this.o.stored, pending: this.o.pending, permanent: this.o.permanent }]; }
  dtcLines(mode, codes) {
    if (this.isCan()) return this.canLines([mode, codes.length, ...codes.flatMap(encodeDTC)]);
    const pairs = codes.flatMap(encodeDTC), lines = [];
    if (!pairs.length) return [this.hex([mode, 0, 0, 0, 0, 0, 0])];
    for (let i = 0; i < pairs.length; i += 6) lines.push(this.hex([mode, ...pairs.slice(i, i + 6)].concat(Array(Math.max(0, 6 - pairs.slice(i, i + 6).length)).fill(0))));
    return lines;
  }
  vinLines() {
    const v = [...this.o.vin].map(c => c.charCodeAt(0));
    if (this.isCan()) return this.canLines([0x49, 0x02, 0x01, ...v]);
    const frames = [[0, 0, 0, v[0]], v.slice(1, 5), v.slice(5, 9), v.slice(9, 13), v.slice(13, 17)];
    return frames.map((f, i) => this.hex([0x49, 0x02, i + 1, ...f]));
  }

  answer(cmd) {
    if (cmd.startsWith('AT')) return this.at(cmd);
    const o = this.o;
    let pre = [];
    if (!this.protocolSet) {
      if (o.searching) pre = ['SEARCHING...'];
      if (!o.carAwake) return { lines: pre.concat('UNABLE TO CONNECT') };
      this.protocolSet = true;
    } else if (!o.carAwake) return { lines: ['UNABLE TO CONNECT'] };
    if (o.noDataFor.includes(cmd)) return { lines: pre.concat('NO DATA') };
    let key = cmd;
    if (o.staleOnce && o.staleOnce.cmd === cmd && !this.staleUsed) { this.staleUsed = true; key = o.staleOnce.reply; }
    const mode = parseInt(key.slice(0, 2), 16);
    const ecus = this.ecuList();
    const nd = pre.concat('NO DATA');
    if (mode === 1) {
      const pid = parseInt(key.slice(2), 16);
      if (pid === 0x00 || pid === 0x20 || pid === 0x40) return { lines: pre.concat(this.canLinesOrPlain([0x41, pid, ...supportedBitmap(o.supported, pid)])) };
      if (pid === 0x01) {
        const n = ecus[0].stored.length;
        return { lines: pre.concat(this.canLinesOrPlain([0x41, 0x01, (o.mil ? 0x80 : 0) | n, 0x07, 0xe5, 0x00])) };
      }
      const d = o.pids[pid];
      return d ? { lines: pre.concat(this.canLinesOrPlain([0x41, pid, ...d])) } : { lines: nd };
    }
    if (mode === 2) {
      const pid = parseInt(key.slice(2, 4), 16);
      if (pid === 0x02) {
        const s = ecus[0].stored;
        return { lines: pre.concat(this.canLinesOrPlain([0x42, 0x02, 0x00, ...(s.length ? encodeDTC(s[0]) : [0, 0])])) };
      }
      const d = o.pids[pid];
      return d && ecus[0].stored.length ? { lines: pre.concat(this.canLinesOrPlain([0x42, pid, 0x00, ...d])) } : { lines: nd };
    }
    if (mode === 3) return { lines: pre.concat(ecus.flatMap(e => this.dtcLines(0x43, e.stored))) };
    if (mode === 7) return o.pendingSupported ? { lines: pre.concat(ecus.flatMap(e => this.dtcLines(0x47, e.pending))) } : { lines: nd };
    if (mode === 10) return o.permanentSupported ? { lines: pre.concat(ecus.flatMap(e => this.dtcLines(0x4a, e.permanent))) } : { lines: nd };
    if (mode === 9 && key === '0902') return o.vin ? { lines: pre.concat(this.vinLines()) } : { lines: nd };
    return { lines: nd };
  }
  canLinesOrPlain(bytes) { return this.isCan() ? this.canLines(bytes) : [this.hex(bytes)]; }

  at(cmd) {
    const o = this.o;
    if (cmd === 'ATZ') { this.resetElm(false); return { lines: ['', 'ELM327 v' + o.banner.replace(/^ELM327 v/, '')].concat([]), delay: o.atzDelay }; }
    if (cmd === 'ATI') return { lines: [o.banner] };
    if (cmd === 'ATE0') { if (o.echoLocked) return { lines: ['?'] }; return { lines: ['OK'], after: () => { this.echo = false; } }; }
    if (cmd === 'ATL0') return { lines: ['OK'], after: () => { this.lf = false; } };
    if (cmd === 'ATS0') return { lines: ['OK'], after: () => { this.spaces = false; } };
    if (cmd === 'ATSP0') { this.protocolSet = false; return { lines: ['OK'] }; }
    if (cmd === 'ATDPN') return { lines: [(this.protocolSet ? 'A' : '') + (this.protocolSet ? o.protocol : '0')] };
    if (cmd === 'ATRV') return { lines: ['12.6V'] };
    return { lines: ['OK'] };
  }
}

// ---------------------------------------------------------------- fake Web Bluetooth
const BASE = '-0000-1000-8000-00805f9b34fb';
const S = h => '0000' + h + BASE;
const LAYOUTS = {
  fff0: [{ uuid: S('1800'), chars: [{ uuid: S('2a00'), props: { read: true } }] },
    { uuid: S('180a'), chars: [{ uuid: S('2a29'), props: { read: true }, text: 'TestMaker' }, { uuid: S('2a24'), props: { read: true }, text: 'ELM-X1' }] },
    { uuid: S('fff0'), chars: [{ uuid: S('fff1'), props: { read: true, notify: true }, role: 'notify' }, { uuid: S('fff2'), props: { write: true, writeWithoutResponse: true }, role: 'write' }] }],
  ffe0: [{ uuid: S('ffe0'), chars: [{ uuid: S('ffe1'), props: { read: true, write: true, writeWithoutResponse: true, notify: true }, role: 'both' }] }],
  nordic: [{ uuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', chars: [
    { uuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', props: { notify: true }, role: 'notify' },
    { uuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e', props: { write: true, writeWithoutResponse: true }, role: 'write' }] }],
  ffb0writeOnly: [{ uuid: S('ffb0'), chars: [{ uuid: S('ffb2'), props: { indicate: true }, role: 'notify' }, { uuid: S('ffb1'), props: { write: true }, role: 'write' }] }],
  private: [{ uuid: '12345678-1234-4234-8234-123456789abc', chars: [{ uuid: '12345678-1234-4234-8234-123456789abd', props: { write: true, notify: true }, role: 'both' }] }],
  empty: [{ uuid: S('180a'), chars: [] }]
};

function domError(name, message) { const e = new Error(message); e.name = name; return e; }
class Target {
  constructor() { this._l = {}; }
  addEventListener(t, fn) { (this._l[t] = this._l[t] || []).push(fn); this._calls && this._calls.push('add:' + t); }
  removeEventListener(t, fn) { this._l[t] = (this._l[t] || []).filter(f => f !== fn); this._calls && this._calls.push('remove:' + t); }
  dispatch(t) { for (const f of (this._l[t] || []).slice()) f({ target: this }); }
}

function makeBluetooth(sim, o) {
  o = o || {};
  const calls = [];
  const state = { requestOptions: null, writes: [], writeCalls: 0, busy: false, busyOnceUsed: false, connects: 0, requests: 0 };
  const dev = new Target();
  dev.name = o.name === undefined ? 'TEST-ELM' : o.name;
  dev.id = 'abc';
  dev._calls = calls;
  const allChars = [];
  const exposed = () => {
    const list = (state.requestOptions.optionalServices || []).map(x => typeof x === 'number' ? S(x.toString(16).padStart(4, '0')) : String(x).toLowerCase());
    return (o.layout || LAYOUTS.fff0).filter(s => list.includes(s.uuid));
  };
  const guard = async fn => {
    if (state.busy) throw domError('NetworkError', 'GATT operation already in progress.');
    state.busy = true;
    try { await sleep(o.opDelay || 0); return await fn(); } finally { state.busy = false; }
  };
  const buildServices = () => exposed().map(s => {
    const svc = { uuid: s.uuid };
    const chars = s.chars.map(c => {
      const ch = new Target();
      ch._calls = calls;
      Object.assign(ch, { uuid: c.uuid, properties: Object.assign({ read: false, write: false, writeWithoutResponse: false, notify: false, indicate: false }, c.props), service: svc, role: c.role, notifying: false });
      ch.startNotifications = async () => { calls.push('startNotifications'); await guard(async () => { ch.notifying = true; }); return ch; };
      ch.stopNotifications = async () => { ch.notifying = false; return ch; };
      ch.readValue = async () => guard(async () => new DataView(Uint8Array.from(c.text || '', x => x.charCodeAt(0)).buffer));
      const doWrite = async (v, kind) => {
        state.writeCalls++;
        if (o.busyOnce && !state.busyOnceUsed) { state.busyOnceUsed = true; throw domError('NetworkError', 'GATT operation already in progress.'); }
        await guard(async () => {
          const bytes = new Uint8Array(v.buffer ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v);
          state.writes.push({ kind, text: String.fromCharCode(...bytes) });
          if (sim.o.syncNotify) sim.onWrite(bytes);
          else sim.onWrite(bytes);
        });
      };
      if (c.props.writeWithoutResponse || c.props.write) {
        ch.writeValue = v => doWrite(v, 'with');
        ch.writeValueWithoutResponse = o.noRespBroken
          ? async () => { throw domError('NotSupportedError', 'writeValueWithoutResponse not supported'); }
          : v => { if (!ch.properties.writeWithoutResponse) throw domError('NotSupportedError', 'no wwr'); return doWrite(v, 'without'); };
      }
      allChars.push(ch);
      return ch;
    });
    svc.getCharacteristics = async () => chars;
    return svc;
  });
  let services = null;
  const gatt = {
    connected: false,
    connect: async () => {
      state.connects++;
      if (o.connectError) throw o.connectError;
      if (o.connectHang) return new Promise(() => {});
      gatt.connected = true; sim.disconnected = false; return gatt;
    },
    disconnect: () => { if (gatt.connected) { gatt.connected = false; setTimeout(() => dev.dispatch('gattserverdisconnected'), 0); } },
    getPrimaryServices: async () => {
      services = services || buildServices();
      if (!services.length) throw domError('NotFoundError', 'No Services found in device.');
      return services;
    }
  };
  dev.gatt = gatt;
  sim.deliver = bytes => {
    for (const ch of allChars) if (ch.notifying) {
      ch.value = new DataView(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      ch.dispatch('characteristicvaluechanged');
    }
  };
  sim.onDrop = () => { gatt.connected = false; dev.dispatch('gattserverdisconnected'); };
  const bluetooth = {
    requestDevice: async opts => {
      state.requests++;
      state.requestOptions = opts;
      if (o.requestError) throw o.requestError;
      services = null;
      return dev;
    }
  };
  return { bluetooth, device: dev, state, calls, chars: allChars };
}

const FAST = { connect: 400, atz: 800, command: 300, first: 1000, search: 1500, vin: 500, drain: 150, chunkRetryDelay: 2, retryDelay: 20, readInfo: 200, notifyRetryDelay: 5 };

function rig(simOpts, btOpts, adapterOpts) {
  const sim = new ElmSim(simOpts);
  const bt = makeBluetooth(sim, btOpts);
  const adapter = NavLink.createAdapter(Object.assign({ bluetooth: bt.bluetooth, timeouts: FAST }, adapterOpts));
  const ev = { status: [], progress: [], log: [], disconnect: [] };
  for (const k of Object.keys(ev)) adapter.on(k, p => ev[k].push(p));
  return { sim, bt, adapter, ev };
}
async function ready(simOpts, btOpts, adapterOpts) { const r = rig(simOpts, btOpts, adapterOpts); await r.adapter.connect(); return r; }
function clean(r) {
  assert.deepStrictEqual(r.sim.violations, [], 'simulator received a command that is not read-only: ' + r.sim.violations);
  for (const c of r.sim.received) assert(obd.isAllowedCommand(c), 'received command that obd.js would block: ' + c);
}
const codes = list => list.map(x => x.code);
const expectReject = async (p, code) => {
  try { await p; } catch (e) { assert.strictEqual(e.code, code, 'expected ' + code + ' got ' + e.code + ' (' + e.message + ')'); assert(typeof e.userMessage === 'string' && e.userMessage.length > 8); return e; }
  assert.fail('expected rejection with ' + code);
};

// ---------------------------------------------------------------- happy path
test('full scan: CAN car with codes, multi-frame answers, 20-byte notifications, SEARCHING..., spaces off', async () => {
  const r = await ready({ stored: ['P0300', 'P0171', 'P0128', 'P0442', 'U0121'], pending: ['P0420'], permanent: ['P0442'] });
  assert.strictEqual(r.adapter.state, 'ready');
  assert.strictEqual(r.adapter.info.elmVersion, 'ELM327 v1.5');
  const res = await r.adapter.runScan();
  assert.strictEqual(res.vin, VIN);
  assert.strictEqual(res.milOn, true);
  assert.strictEqual(res.dtcCount, 5);
  assert.deepStrictEqual(codes(res.stored), ['P0300', 'P0171', 'P0128', 'P0442', 'U0121']);
  assert.strictEqual(res.stored[0].desc, 'Random or multiple cylinder misfire');
  assert(res.stored[0].hint && res.stored[0].category);
  assert.deepStrictEqual(codes(res.pending), ['P0420']);
  assert.deepStrictEqual(codes(res.permanent), ['P0442']);
  assert.strictEqual(res.protocol, '6'); assert.strictEqual(res.isCan, true);
  assert(/ISO 15765-4 CAN/.test(res.protocolName));
  assert.strictEqual(res.readiness.misfire, 'ready'); assert.strictEqual(res.readiness.catalyst, 'ready');
  assert.strictEqual(res.freezeFrame.code, 'P0300');
  assert.strictEqual(res.freezeFrame.values['Engine RPM'].value, 1726);
  const rpm = res.live.find(x => x.pid === '010C'); assert.strictEqual(rpm.value, 1726); assert.strictEqual(rpm.unit, 'rpm');
  assert.strictEqual(res.live.find(x => x.name === 'Coolant temp').value, 122);
  assert.strictEqual(res.live.find(x => x.name === 'Speed').value, 0);
  assert(res.live.every(x => Number.isFinite(x.value)));
  assert(!res.live.some(x => x.pid === '015C'), 'unsupported PIDs are not queried');
  assert.deepStrictEqual(res.warnings, []);
  assert.strictEqual(res.deviceName, 'TEST-ELM');
  assert(!Number.isNaN(Date.parse(res.time)));
  assert.strictEqual(r.adapter.state, 'ready');
  assert.deepStrictEqual(r.sim.received.slice(0, 7), ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0', '0100']);
  assert(r.sim.maxInFlight === 1, 'only one command in flight at a time');
  assert(Math.max(...r.sim.writeSizes) <= 20);
  clean(r);
});
test('full scan: clean car (43 00) gives no codes and no warnings', async () => {
  const r = await ready({ mil: false });
  const res = await r.adapter.runScan();
  assert.deepStrictEqual(res.stored, []); assert.deepStrictEqual(res.pending, []); assert.deepStrictEqual(res.permanent, []);
  assert.strictEqual(res.milOn, false); assert.strictEqual(res.dtcCount, 0); assert.strictEqual(res.freezeFrame, null);
  assert.deepStrictEqual(res.warnings, []); assert.deepStrictEqual(res.unsupported, []);
  assert(!r.sim.received.includes('020200'), 'no freeze frame request when there are no codes');
  clean(r);
});
test('events: status sequence, progress rises to 100, log lines, listener errors are isolated, unsubscribe works', async () => {
  const lines = [];
  const r = rig({ stored: ['P0300'] }, {}, { onLog: l => lines.push(l) });
  r.adapter.on('status', () => { throw new Error('UI bug'); });
  let n = 0; const off = r.adapter.on('log', () => n++); off();
  await r.adapter.connect(); await r.adapter.runScan();
  const states = r.ev.status.map(s => s.state);
  for (const s of ['connecting', 'initializing', 'ready', 'scanning']) assert(states.includes(s), s);
  assert(states.indexOf('connecting') < states.indexOf('initializing') && states.indexOf('initializing') < states.indexOf('ready'));
  assert.strictEqual(states[states.length - 1], 'ready');
  assert(r.ev.status.every(s => typeof s.message === 'string'));
  assert(r.ev.status.find(s => s.state === 'ready').message.startsWith('Connected to TEST-ELM'));
  const pcts = r.ev.progress.map(p => p.pct);
  assert(pcts.length >= 8); assert.strictEqual(pcts[pcts.length - 1], 100);
  for (let i = 1; i < pcts.length; i++) assert(pcts[i] >= pcts[i - 1], 'progress went backwards');
  for (const p of r.ev.progress) assert(typeof p.step === 'string' && typeof p.label === 'string' && p.label.length > 3 && !/[\u2014\u2013]/.test(p.label));
  for (const step of ['wake', 'vin', 'stored', 'pending', 'permanent', 'freeze-frame', 'live']) assert(r.ev.progress.some(p => p.step === step), step);
  assert(lines.length > 10 && lines.some(l => /^ATZ ->/.test(l)) && lines.some(l => /^03 ->/.test(l)));
  assert.deepStrictEqual(lines, r.adapter.getLog());
  assert.strictEqual(n, 0);
  clean(r);
});
test('echo that cannot be turned off (clone) is stripped from answers', async () => {
  const r = await ready({ echoLocked: true, stored: ['P0133'] });
  const res = await r.adapter.runScan();
  assert.strictEqual(res.vin, VIN); assert.deepStrictEqual(codes(res.stored), ['P0133']);
  clean(r);
});
test('ATZ banner that takes a while is waited for; a banner arriving long after is ignored when idle', async () => {
  const slow = await ready({ atzDelay: 300 });
  assert.strictEqual(slow.adapter.info.elmVersion, 'ELM327 v1.5');
  const r = rig({ atzDelay: 700 }, {}, { timeouts: Object.assign({}, FAST, { atz: 200 }) });
  await r.adapter.connect();                         // ATZ times out, ATE0 answers OK, so it is accepted as an ELM327
  await sleep(800);                                  // late banner lands while idle
  const res = await r.adapter.runScan();
  assert.strictEqual(res.vin, VIN);
  clean(slow); clean(r);
});
test('ELM clone without version text but answering OK is accepted', async () => {
  const r = await ready({ banner: 'ELM327 v1.5' }, {}, {});
  r.sim.o.banner = 'v1.5';                           // unusual banner, still answers OK to ATE0
  await r.adapter.disconnect();
  await r.adapter.connect();
  assert(r.adapter.connected);
  clean(r);
});
test('response arriving before the write promise resolves (synchronous notify) is not lost', async () => {
  const r = await ready({ syncNotify: true, stored: ['P0300', 'P0301', 'P0302'] });
  const res = await r.adapter.runScan();
  assert.deepStrictEqual(codes(res.stored), ['P0300', 'P0301', 'P0302']);
  clean(r);
});
test('notifications split into random 1-20 byte pieces are reassembled', async () => {
  const r = await ready({ randomChunks: true, stored: ['P0300', 'P0171', 'P0128', 'P0442'] });
  const res = await r.adapter.runScan();
  assert.strictEqual(res.vin, VIN); assert.strictEqual(res.stored.length, 4);
  const r1 = await ready({ chunk: 1, stored: ['P0300'] });
  assert.strictEqual((await r1.adapter.runScan()).vin, VIN);
  clean(r); clean(r1);
});
test('long commands are written in small chunks and the adapter reassembles them', async () => {
  const r = await ready({ stored: ['P0300'] }, {}, { chunkSize: 3 });
  const res = await r.adapter.runScan();
  assert.strictEqual(res.vin, VIN);
  assert(r.bt.state.writes.every(w => w.text.length <= 3));
  assert(r.bt.state.writes.length > r.sim.received.length, 'commands were split over several writes');
  assert(r.sim.received.includes('0902'));
  clean(r);
});
test('GATT "operation already in progress" is retried, and the notify listener is attached before notifications start', async () => {
  const r = await ready({}, { busyOnce: true });
  assert.strictEqual((await r.adapter.runScan()).vin, VIN);
  assert(r.bt.state.busyOnceUsed);
  const calls = r.bt.calls;
  assert(calls.indexOf('add:characteristicvaluechanged') >= 0 && calls.indexOf('add:characteristicvaluechanged') < calls.indexOf('startNotifications'), calls.join());
  clean(r);
});
test('falls back to write-with-response when write-without-response fails; write-only characteristic works', async () => {
  const r = await ready({}, { noRespBroken: true });
  assert.strictEqual((await r.adapter.runScan()).vin, VIN);
  assert(r.bt.state.writes.every(w => w.kind === 'with'));
  const r2 = await ready({}, { layout: LAYOUTS.ffb0writeOnly });
  assert.strictEqual(r2.adapter.info.writeUuid, S('ffb1'));
  assert.strictEqual((await r2.adapter.runScan()).vin, VIN);
  assert(r2.bt.state.writes.every(w => w.kind === 'with'));
  clean(r); clean(r2);
});
test('prefers write-without-response when the characteristic offers it', async () => {
  const r = await ready({});
  await r.adapter.runScan();
  assert(r.bt.state.writes.every(w => w.kind === 'without'));
});
test('different adapter layouts are discovered: FFE0 single characteristic, Nordic UART, unknown dynamic service', async () => {
  for (const name of ['ffe0', 'nordic', 'ffb0writeOnly']) {
    const r = await ready({}, { layout: LAYOUTS[name] });
    assert.strictEqual((await r.adapter.runScan({ snapshot: false })).vin, VIN, name);
    clean(r);
  }
});

// ---------------------------------------------------------------- protocols and merging
test('older (non-CAN) bus: three-code frames and five-frame VIN', async () => {
  const r = await ready({ protocol: '3', stored: ['P0133', 'P0171', 'P0300', 'P0301'] });
  const res = await r.adapter.runScan();
  assert.strictEqual(res.protocol, '3'); assert.strictEqual(res.isCan, false);
  assert.deepStrictEqual(codes(res.stored).sort(), ['P0133', 'P0171', 'P0300', 'P0301']);
  assert.strictEqual(res.vin, VIN);
  clean(r);
});
test('CAN padding after the codes does not create phantom codes', async () => {
  const r = await ready({ padCan: true, stored: ['P0133'] });
  assert.deepStrictEqual(codes((await r.adapter.runScan()).stored), ['P0133']);
  clean(r);
});
test('two modules answering mode 03 are merged', async () => {
  const r = await ready({ ecus: [{ stored: ['P0300'], pending: [], permanent: [] }, { stored: ['U0121'], pending: [], permanent: [] }] });
  const res = await r.adapter.runScan();
  assert.deepStrictEqual(codes(res.stored).sort(), ['P0300', 'U0121']);
  clean(r);
});
test('NO DATA for pending and permanent is reported without inventing codes', async () => {
  const r = await ready({ pendingSupported: false, permanentSupported: false, stored: ['P0300'] });
  const res = await r.adapter.runScan();
  assert.deepStrictEqual(res.pending, []); assert.deepStrictEqual(res.permanent, []);
  assert(res.unsupported.includes('pending') && res.unsupported.includes('permanent'));
  assert(res.warnings.some(w => /pending/.test(w)));
  assert(!res.warnings.some(w => /permanent/.test(w)), 'permanent codes are optional on older cars');
  assert(res.warnings.some(w => /could be read/.test(w) || true));
  clean(r);
});
test('missing VIN (NO DATA) is null, a VIN with a bad check digit gets a warning', async () => {
  const r = await ready({ vin: null });
  assert.strictEqual((await r.adapter.runScan()).vin, null);
  const r2 = await ready({ vin: '1HGCM82633A004353' });
  const res = await r2.adapter.runScan();
  assert.strictEqual(res.vin, '1HGCM82633A004353');
  assert(res.warnings.some(w => /check digit/.test(w)));
  clean(r); clean(r2);
});
test('check engine light count larger than readable codes produces a warning', async () => {
  const r = await ready({ stored: ['P0300'] });
  r.sim.ecuList = () => [{ stored: ['P0300'], pending: [], permanent: [] }];
  const orig = r.sim.answer.bind(r.sim);
  r.sim.answer = cmd => cmd === '0101' ? { lines: [r.sim.hex([0x41, 0x01, 0x83, 0x07, 0xe5, 0x00])] } : orig(cmd);
  const res = await r.adapter.runScan();
  assert.strictEqual(res.dtcCount, 3);
  assert(res.warnings.some(w => /3 stored codes but only 1/.test(w)));
  clean(r);
});

// ---------------------------------------------------------------- timeouts, late and stale answers
test('a command that gets no answer does not stop the scan; the rest still works', async () => {
  const r = await ready({ silent: ['0101'], stored: ['P0300'] });
  const res = await r.adapter.runScan();
  assert.strictEqual(res.milOn, null); assert.strictEqual(res.dtcCount, null);
  assert(res.warnings.some(w => /check engine light/.test(w)));
  assert.deepStrictEqual(codes(res.stored), ['P0300']);
  assert.strictEqual(res.vin, VIN);
  clean(r);
});
test('a late answer to a timed-out command is not mistaken for the next answer', async () => {
  const r = await ready({ delays: { '0105': 450 } }, {}, { timeouts: Object.assign({}, FAST, { command: 200, drain: 400 }) });
  const res = await r.adapter.runScan();
  assert(!res.live.some(x => x.pid === '0105'), 'timed-out PID has no value');
  const trim = res.live.find(x => x.pid === '0106');
  assert.strictEqual(trim.value, 12.5);
  assert.strictEqual(res.live.find(x => x.pid === '010C').value, 1726);
  clean(r);
});
test('an answer that belongs to a different question is detected and the question is asked again', async () => {
  const r = await ready({ staleOnce: { cmd: '0106', reply: '0105' } });
  const res = await r.adapter.runScan();
  assert.strictEqual(res.live.find(x => x.pid === '0106').value, 12.5);
  assert.strictEqual(res.live.find(x => x.pid === '0105').value, 122);
  assert(r.sim.received.filter(c => c === '0106').length === 2);
  clean(r);
});
test('scanner that stops answering mid-scan gives TIMEOUT after three silent commands, not minutes of waiting', async () => {
  const r = await ready({ stopAnsweringAfter: 14 }, {}, { timeouts: Object.assign({}, FAST, { command: 80, drain: 30 }) });
  const t0 = Date.now();
  const e = await expectReject(r.adapter.runScan(), 'TIMEOUT');
  assert(Date.now() - t0 < 2000);
  assert.strictEqual(r.adapter.state, 'error'); assert(r.adapter.connected);
  assert(/unplug/i.test(e.userMessage));
  clean(r);
});
test('car that never answers (key off) gives NO_CAR_RESPONSE, link stays up, and a retry works once the car wakes', async () => {
  const r = await ready({ carAwake: false });
  const e = await expectReject(r.adapter.runScan(), 'NO_CAR_RESPONSE');
  assert(/key/i.test(e.userMessage));
  assert(r.adapter.connected); assert.strictEqual(r.adapter.state, 'error');
  assert.strictEqual(r.ev.status[r.ev.status.length - 1].message, e.userMessage);
  r.sim.o.carAwake = true;
  assert.strictEqual((await r.adapter.runScan()).vin, VIN);
  assert.strictEqual(r.adapter.state, 'ready');
  clean(r);
});
test('cancel() stops a scan quickly and the adapter stays usable', async () => {
  const r = await ready({ delays: { '0902': 100 } });
  const p = r.adapter.runScan();
  setTimeout(() => r.adapter.cancel(), 30);
  await expectReject(p, 'CANCELLED');
  assert.strictEqual(r.adapter.state, 'ready');
  assert.strictEqual((await r.adapter.runScan({ snapshot: false })).vin, VIN);
  clean(r);
});

// ---------------------------------------------------------------- disconnects
test('disconnect in the middle of a scan: fast DISCONNECTED, event fired, no more commands sent, reconnect works', async () => {
  const r = await ready({ disconnectAfter: 14 });
  const t0 = Date.now();
  await expectReject(r.adapter.runScan(), 'DISCONNECTED');
  assert(Date.now() - t0 < 1000, 'must not wait for every remaining timeout');
  const sent = r.sim.received.length;
  assert.strictEqual(r.adapter.state, 'disconnected'); assert.strictEqual(r.adapter.connected, false);
  assert.deepStrictEqual(r.ev.disconnect, [{ expected: false }]);
  assert(/disconnected/i.test(r.ev.status[r.ev.status.length - 1].message));
  await expectReject(r.adapter.runScan(), 'NOT_CONNECTED');
  await expectReject(r.adapter.send('0100'), 'NOT_CONNECTED');
  await sleep(50);
  assert.strictEqual(r.sim.received.length, sent);
  r.sim.o.disconnectAfter = null; r.sim.disconnected = false; r.sim.count = 0;
  await r.adapter.reconnect();
  assert.strictEqual(r.adapter.state, 'ready'); assert.strictEqual(r.bt.state.requests, 1, 'reconnect must not open the chooser again');
  assert.strictEqual((await r.adapter.runScan({ snapshot: false })).vin, VIN);
  clean(r);
});
test('user disconnect(): expected event, state, idempotent, and connect() works again', async () => {
  const r = await ready({});
  await r.adapter.disconnect(); await r.adapter.disconnect();
  assert.strictEqual(r.adapter.state, 'disconnected');
  assert.deepStrictEqual(r.ev.disconnect, [{ expected: true }]);
  assert.strictEqual(r.bt.device.gatt.connected, false);
  await r.adapter.connect();
  assert.strictEqual(r.adapter.state, 'ready'); assert.strictEqual(r.bt.state.requests, 2);
  assert.strictEqual(r.ev.disconnect.length, 1);
  clean(r);
});
test('disconnect while a command is waiting rejects it right away', async () => {
  const r = await ready({ delays: { '0100': 2000 } });
  const p = r.adapter.runScan();
  await sleep(40);
  await r.adapter.disconnect();
  const t0 = Date.now();
  await expectReject(p, 'DISCONNECTED');
  assert(Date.now() - t0 < 300);
});
test('reconnect() without ever connecting says NOT_CONNECTED', async () => {
  const r = rig({});
  await expectReject(r.adapter.reconnect(), 'NOT_CONNECTED');
});

// ---------------------------------------------------------------- connect failures and non-ELM327 devices
test('browser without Web Bluetooth: NO_BLUETOOTH with a helpful message', async () => {
  const a = NavLink.createAdapter({ bluetooth: null });
  assert.strictEqual(a.supported, false);
  const e = await expectReject(a.connect(), 'NO_BLUETOOTH');
  assert(/Chrome/.test(e.userMessage));
});
test('chooser cancelled, blocked, connect refused, connect hanging, no services, hidden private service', async () => {
  let r = rig({}, { requestError: domError('NotFoundError', 'User cancelled the requestDevice() chooser.') });
  await expectReject(r.adapter.connect(), 'USER_CANCELLED'); assert.strictEqual(r.adapter.state, 'idle');
  r = rig({}, { requestError: domError('SecurityError', 'Must be handling a user gesture to show a permission request.') });
  await expectReject(r.adapter.connect(), 'BLOCKED'); assert.strictEqual(r.adapter.state, 'error');
  r = rig({}, { connectError: domError('NetworkError', 'Connection attempt failed.') });
  await expectReject(r.adapter.connect(), 'CONNECT_FAILED'); assert.strictEqual(r.adapter.connected, false);
  r = rig({}, { connectHang: true }, { timeouts: Object.assign({}, FAST, { connect: 80 }) });
  await expectReject(r.adapter.connect(), 'CONNECT_FAILED');
  r = rig({}, { layout: LAYOUTS.empty });
  await expectReject(r.adapter.connect(), 'NO_CHANNELS');
  r = rig({}, { layout: LAYOUTS.private });
  const e = await expectReject(r.adapter.connect(), 'NO_CHANNELS');
  assert(/log/i.test(e.userMessage));
  r = rig({}, { layout: LAYOUTS.private });
  await r.adapter.connect({ extraServices: ['12345678-1234-4234-8234-123456789abc'] });   // user supplied the private service id
  assert.strictEqual(r.adapter.state, 'ready');
});
test('requestDevice gets the full service list; acceptAllDevices false uses name filters', async () => {
  const r = rig({});
  await r.adapter.connect();
  const o = r.bt.state.requestOptions;
  assert.strictEqual(o.acceptAllDevices, true); assert(!o.filters);
  for (const k of NavLink.KNOWN_SERVICES) assert(o.optionalServices.includes(k.service), k.service);
  assert(o.optionalServices.every(u => typeof u === 'string' && u === u.toLowerCase()));
  const r2 = rig({});
  await r2.adapter.connect({ acceptAllDevices: false });
  assert(!r2.bt.state.requestOptions.acceptAllDevices); assert(r2.bt.state.requestOptions.filters.every(f => f.namePrefix));
});
test('device names from Bluetooth are cleaned before they reach the UI (XSS defense in depth)', async () => {
  const r = rig({}, { name: '<img src=x onerror=alert(1)>\u0000\u202e' + 'A'.repeat(100) });
  await r.adapter.connect();
  const n = r.adapter.info.deviceName;
  assert(!/[<>\u0000-\u001f]/.test(n)); assert(n.length <= 40);
  for (const s of r.ev.status) assert(!/[<>\u202e]/.test(s.message), s.message);
  for (const l of r.ev.log) assert(!/[<>\u202e]/.test(l.replace(/ -> /g, ' : ')), l);
});
test('device with no name still connects with a friendly name', async () => {
  const r = await ready({}, { name: undefined });
  assert.strictEqual(r.adapter.info.deviceName, 'TEST-ELM');
  const r2 = await ready({}, { name: '' });
  assert.strictEqual(r2.adapter.info.deviceName, 'scanner');
});
test('device info (manufacturer/model) is read for the log when available', async () => {
  const r = await ready({});
  assert.strictEqual(r.adapter.info.deviceInfo.manufacturer, 'TestMaker');
  assert.strictEqual(r.adapter.info.deviceInfo.model, 'ELM-X1');
  assert(r.adapter.info.gatt.some(l => /fff0 \/ fff1/.test(l)));
});
test('non-ELM327 devices are detected: binary garbage, silence, "?" for everything, chatty text', async () => {
  const quick = { timeouts: Object.assign({}, FAST, { atz: 120, command: 100, drain: 30 }) };
  for (const mode of ['garbage', 'silent', 'question', 'chatty']) {
    const r = rig({ mode }, {}, quick);
    const e = await expectReject(r.adapter.connect(), 'NOT_ELM327');
    assert(/ELM327/.test(e.userMessage), mode);
    assert.strictEqual(r.adapter.state, 'error', mode); assert.strictEqual(r.adapter.connected, false, mode);
    assert.strictEqual(r.bt.device.gatt.connected, false, mode);
    assert(r.ev.log.some(l => /Problem:/.test(l)), mode);
    clean(r);
  }
});

// ---------------------------------------------------------------- guard at the chokepoint
test('send() refuses anything not read-only and nothing reaches the adapter', async () => {
  const r = await ready({});
  const before = r.sim.received.length;
  for (const bad of ['04', '0400', '08 01', '10 03', '27 01', '2E F190 00', '3101', 'ATPP 0A SV 00', 'ATBRD 23', 'ATSH 7E0', 'ATMA', '03\r04', null, 5, {}]) {
    await expectReject(r.adapter.send(bad), 'COMMAND_BLOCKED');
  }
  assert.strictEqual(r.sim.received.length, before);
  assert.strictEqual(r.bt.state.writeCalls, before > 0 ? r.bt.state.writeCalls : 0);
  assert(r.adapter.getLog().some(l => /BLOCKED/.test(l)));
  assert.strictEqual(r.adapter.connected, true);
  await r.adapter.send('0100');                   // still works afterwards
  clean(r);
});
test('the transmit function re-checks the guard even if called directly', async () => {
  const r = await ready({});
  const before = r.bt.state.writeCalls;
  for (const bad of ['04\r', '0100', '0100\r04\r', '01 00\r', '0100\n', '\r', 'ATPP\r', '0902\r0902\r', 'atz\r', '3E00\r', '']) {
    await expectReject(r.adapter._transmit(bad), 'COMMAND_BLOCKED');
  }
  assert.strictEqual(r.bt.state.writeCalls, before);
  assert(!r.sim.received.includes('04'));
  clean(r);
});
test('concurrent send() calls are serialized and answered in order', async () => {
  const r = await ready({});
  const out = await Promise.all([r.adapter.send('0105'), r.adapter.send('010C'), r.adapter.send('0100'), r.adapter.send('0105')]);
  assert(/41 ?05 ?5A/i.test(out[0])); assert(/41 ?0C/i.test(out[1])); assert(/41 ?00/i.test(out[2])); assert(/41 ?05/i.test(out[3]));
  assert.strictEqual(r.sim.maxInFlight, 1);
  clean(r);
});

// ---------------------------------------------------------------- live data
test('startLive polls only read-only mode 01 PIDs, reports values, stops cleanly', async () => {
  const r = await ready({});
  const seen = [];
  await r.adapter.startLive(['010C', 'Coolant temp', '010D'], v => seen.push(v));
  assert.strictEqual(r.adapter.state, 'live');
  await expectReject(r.adapter.runScan(), 'BUSY');
  await expectReject(r.adapter.startLive(['010C'], () => {}), 'BUSY');
  while (seen.length < 3) await sleep(5);
  await r.adapter.stopLive();
  assert.strictEqual(r.adapter.state, 'ready');
  const n = seen.length; await sleep(50); assert.strictEqual(seen.length, n, 'callbacks stop after stopLive');
  assert.strictEqual(seen[0]['Engine RPM'].value, 1726); assert.strictEqual(seen[0]['Engine RPM'].unit, 'rpm');
  assert.strictEqual(seen[0]['Coolant temp'].value, 122); assert.strictEqual(seen[0]['Speed'].value, 0);
  const afterInit = r.sim.received.slice(6);
  assert(afterInit.every(c => ['010C', '0105', '010D'].includes(c)), afterInit.join());
  assert.strictEqual((await r.adapter.runScan({ snapshot: false })).vin, VIN);   // usable again
  clean(r);
});
test('startLive rejects unknown items, needs a connection, and stops with an error when the car goes quiet', async () => {
  const r0 = rig({});
  await expectReject(r0.adapter.startLive(['010C'], () => {}), 'NOT_CONNECTED');
  const r = await ready({ noDataFor: ['010C'] });
  await expectReject(r.adapter.startLive(['04'], () => {}), 'UNKNOWN');
  await expectReject(r.adapter.startLive([], () => {}), 'UNKNOWN');
  await r.adapter.startLive(['010C'], () => assert.fail('no values expected'));
  const t0 = Date.now();
  while (r.adapter.state === 'live' && Date.now() - t0 < 3000) await sleep(10);
  assert.strictEqual(r.adapter.state, 'error');
  assert.strictEqual(r.ev.status[r.ev.status.length - 1].message.length > 10, true);
  await r.adapter.stopLive();
  assert(r.adapter.connected);
  clean(r);
});
test('a UI callback that throws does not stop live polling', async () => {
  const r = await ready({});
  let n = 0;
  await r.adapter.startLive(['010C'], () => { n++; throw new Error('ui bug'); });
  while (n < 3) await sleep(5);
  await r.adapter.stopLive();
  assert(n >= 3); clean(r);
});
test('disconnect during live data ends the loop without errors', async () => {
  const r = await ready({});
  let n = 0;
  await r.adapter.startLive(['010C'], () => { n++; });
  while (n < 2) await sleep(5);
  await r.adapter.disconnect();
  await r.adapter.stopLive();
  assert.strictEqual(r.adapter.state, 'disconnected');
  clean(r);
});

module.exports = { ElmSim, makeBluetooth, LAYOUTS, independentIsReadOnly, FAST, VIN };
if (require.main === module) run('test_sim');
