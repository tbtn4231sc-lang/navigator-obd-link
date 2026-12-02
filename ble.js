/* Navigator Link - Bluetooth transport + ELM327 session + scan flow.
 * No screen code here. Web Bluetooth is injected (createAdapter({bluetooth})) so node tests can use a mock.
 * UMD: node => module.exports, browser => adds to the global NavLink (load obd.js first).
 * READ-ONLY: every byte that goes to the scanner passes through NavAdapter._transmit(), which
 * re-checks the command against the strict allowlist in obd.js. See docs/API.md and docs/AUDIT.md. */
(function (root, factory) {
  'use strict';
  const isNode = typeof module === 'object' && module.exports;
  const obd = isNode ? require('./obd.js') : root.NavLink;
  if (!obd || !obd.normalizeCommand) throw new Error('ble.js needs obd.js to be loaded first');
  const api = factory(obd);
  if (isNode) module.exports = api;
  else Object.assign(root.NavLink, api);
}(typeof self !== 'undefined' ? self : this, function (obd) {
'use strict';

// ---------------------------------------------------------------------------
// Which Bluetooth services to look inside.
// Chrome only lets a page see services it names in optionalServices, so this list is wide.
// status: 'verified' = seen in several open-source apps, 'reported' = community reports only,
//         'candidate' = guess, we only enumerate it and discover the characteristics dynamically.
// The characteristics named here are hints. The real send/receive channels are always
// chosen from what the adapter actually offers (see pickChannels).
// ---------------------------------------------------------------------------
const BASE = '-0000-1000-8000-00805f9b34fb';
const u16 = n => ('0000' + n.toString(16)).slice(-4);
const full = n => '0000' + u16(n) + BASE;
const KNOWN_SERVICES = [
  { service: full(0xfff0), name: 'Common ELM327 BLE clones (Vgate / Veepeak style)', notify: full(0xfff1), write: full(0xfff2), status: 'verified', notes: 'Some units use fff1 for both directions' },
  { service: full(0xffe0), name: 'HM-10 / CC254x serial module', notify: full(0xffe1), write: full(0xffe1), status: 'verified', notes: 'One characteristic does both' },
  { service: full(0x18f0), name: 'vLinker / OBDLink style', notify: full(0x2af0), write: full(0x2af1), status: 'verified', notes: '' },
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', name: 'ELM327 BLE 128-bit service', notify: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', status: 'reported', notes: 'Service id verified, characteristic id from community repos' },
  { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', name: 'Nordic UART', notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e', status: 'verified', notes: 'The old index.html listed a wrong id for this service' },
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', name: 'Microchip / ISSC transparent UART', notify: '49535343-1e4d-4bd9-ba61-23c647249616', write: '49535343-8841-43f4-a8d4-ecbe34729bb3', status: 'verified', notes: '' },
  { service: full(0xffe5), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xffb0), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xfee7), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xff00), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xfd00), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xae00), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xae30), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xffe9), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xffd0), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xffc0), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xffa0), name: 'Seen on a few clones', status: 'reported', notes: 'Channels discovered dynamically' },
  { service: full(0xfffe), name: 'Candidate', status: 'candidate', notes: 'Channels discovered dynamically' },
  { service: full(0xfefb), name: 'Telit TIO serial', notify: '00000002-0000-1000-8000-008025000000', write: '00000001-0000-1000-8000-008025000000', status: 'verified', notes: 'Rare' }
];
// Standard services we may read for the log. Never used as the data channel.
const INFO_SERVICES = [full(0x1800), full(0x180a)];
const SKIP_SERVICES = new Set([full(0x1800), full(0x1801), full(0x180a), full(0x180f), full(0xfe59), '00001530-1212-efde-1523-785feabcd123']);
const DEVICE_INFO_CHARS = [[0x2a29, 'manufacturer'], [0x2a24, 'model'], [0x2a26, 'firmware'], [0x2a27, 'hardware']];
const NAME_PREFIXES = ['OBD', 'ELM', 'Vgate', 'iCar', 'VEEPEAK', 'Veepeak', 'OBDLink', 'KINGBOLEN', 'Kingbolen', 'Ediag', 'V-LINK', 'vLinker', 'Thinkcar', 'LAUNCH', 'Carista', 'BAFX', 'FIXD', 'Konnwei'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function getOptionalServices(extra) {
  const set = [];
  const add = u => { u = String(u).toLowerCase(); if (UUID_RE.test(u) && !set.includes(u)) set.push(u); };
  KNOWN_SERVICES.forEach(k => add(k.service));
  INFO_SERVICES.forEach(add);
  (extra || []).forEach(add);
  return set;
}

// ---------------------------------------------------------------------------
// Errors with plain-English messages
// ---------------------------------------------------------------------------
const MESSAGES = {
  NO_BLUETOOTH: 'This browser cannot use Bluetooth. Open this page in Chrome on an Android phone or tablet.',
  USER_CANCELLED: 'No scanner was chosen. Tap Connect and pick your scanner from the list.',
  BLOCKED: 'Chrome blocked Bluetooth. Check that Bluetooth and Location are on, that this page is open in Chrome, and tap Connect again.',
  CONNECT_FAILED: 'Could not connect to the scanner. Make sure it is plugged in, close any other app that uses it, stay close to it, and try again.',
  NO_CHANNELS: 'Connected to the scanner, but could not find its send and receive channels. Please share the activity log so support can be added.',
  NOT_ELM327: 'This scanner does not speak the common ELM327 language. It may only work with its own app. Please share the activity log so we can check.',
  NO_CAR_RESPONSE: 'The scanner is working, but the car did not answer. Turn the key to ON (engine running is fine), push the scanner in all the way, and try again.',
  DISCONNECTED: 'The scanner disconnected. Check that it still has power, move closer, and connect again.',
  TIMEOUT: 'The scanner stopped answering. Unplug it for a few seconds, plug it back in, and connect again.',
  BUSY: 'The scanner is busy with another task. Wait for it to finish.',
  NOT_CONNECTED: 'Not connected to a scanner yet. Tap Connect first.',
  CANCELLED: 'Checkup stopped.',
  COMMAND_BLOCKED: 'A command was blocked because it is not read-only. Nothing was sent to your car.',
  UNKNOWN: 'Something unexpected went wrong. Please try again, and share the activity log if it keeps happening.'
};

function makeError(code, detail, cause) {
  const e = new Error(detail || code);
  e.name = 'NavLinkError';
  e.code = code;
  e.userMessage = MESSAGES[code] || MESSAGES.UNKNOWN;
  if (cause) e.cause = cause;
  return e;
}

// Map a Web Bluetooth DOMException to one of our codes.
function mapBluetoothError(e) {
  if (e && e.userMessage && e.code) return e;
  const name = (e && e.name) || '', msg = String((e && e.message) || e || '');
  let code = 'UNKNOWN';
  if (name === 'NotFoundError') {
    if (/cancel/i.test(msg)) code = 'USER_CANCELLED';
    else if (/service/i.test(msg)) code = 'NO_CHANNELS';
    else code = 'CONNECT_FAILED';
  } else if (name === 'SecurityError' || name === 'NotAllowedError') code = 'BLOCKED';
  else if (name === 'NetworkError' || name === 'AbortError' || name === 'InvalidStateError' || name === 'NotSupportedError') code = 'CONNECT_FAILED';
  else if (/disconnect/i.test(msg)) code = 'DISCONNECTED';
  return makeError(code, msg, e);
}

// ---------------------------------------------------------------------------
// Pick the send and receive characteristics from whatever the adapter offers.
// services: [{ uuid, characteristics: [{ uuid, properties:{read,write,writeWithoutResponse,notify,indicate} }] }]
// Returns { service, notify, write } (the same objects that were passed in) or null.
// ---------------------------------------------------------------------------
const lc = s => String(s).toLowerCase();
const canNotify = c => !!(c.properties && (c.properties.notify || c.properties.indicate));
const canWrite = c => !!(c.properties && (c.properties.write || c.properties.writeWithoutResponse));

function pickInService(svc) {
  const chars = svc.characteristics || [];
  const known = KNOWN_SERVICES.find(k => k.service === lc(svc.uuid));
  let notify = null, write = null;
  if (known) {
    notify = chars.find(c => lc(c.uuid) === known.notify && canNotify(c)) || null;
    write = chars.find(c => lc(c.uuid) === known.write && canWrite(c)) || null;
  }
  if (!notify || !write) {
    const dedN = chars.find(c => canNotify(c) && !canWrite(c));
    const dedW = chars.find(c => canWrite(c) && !canNotify(c));
    const both = chars.find(c => canNotify(c) && canWrite(c));
    if (!notify) notify = (dedN && (dedW || !both)) ? dedN : (both || dedN || null);
    if (!write) write = (dedW && (dedN || !both)) ? dedW : (both || dedW || null);
  }
  return notify && write ? { service: svc, notify, write } : null;
}

function pickChannels(services) {
  let best = null, bestScore = -1;
  const usable = (services || []).filter(s => !SKIP_SERVICES.has(lc(s.uuid)));
  for (const svc of usable) {
    const p = pickInService(svc);
    if (!p) continue;
    const knownIdx = KNOWN_SERVICES.findIndex(k => k.service === lc(svc.uuid));
    const score = (knownIdx >= 0 ? 1000 - knownIdx : 0) + (p.notify === p.write ? 1 : 0);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  if (best) return best;
  // Split across services (rare): first notify and first write we can find.
  let n = null, w = null, ns = null, ws = null;
  for (const svc of usable) for (const c of svc.characteristics || []) {
    if (!n && canNotify(c)) { n = c; ns = svc; }
    if (!w && canWrite(c)) { w = c; ws = svc; }
  }
  return n && w ? { service: ns, notify: n, write: w, split: true, writeService: ws } : null;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROMPT_END = />\s*$/;
const flat = s => String(s).replace(/[\r\n>]+/g, ' | ').replace(/^[ |]+|[ |]+$/g, '');
const cleanName = n => String(n == null ? '' : n).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, 40) || 'scanner';
const shortId = u => { u = lc(u); return /^0000[0-9a-f]{4}-0000-1000-8000-00805f9b34fb$/.test(u) ? u.slice(4, 8) : u; };

function bytesOf(value) {
  if (!value) return new Uint8Array(0);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value === 'string') return Uint8Array.from(value, c => c.charCodeAt(0) & 255);
  return new Uint8Array(0);
}
function decodeAscii(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) { const b = bytes[i]; if (b !== 0) s += String.fromCharCode(b); }   // NUL padding is dropped
  return s;
}
function stripEcho(text, cmd) {
  const lines = String(text).replace(/>/g, '').split(/[\r\n]+/);
  while (lines.length && !lines[0].trim()) lines.shift();
  if (lines.length && lines[0].replace(/ /g, '').toUpperCase() === cmd) lines.shift();
  return lines.join('\r');
}

const DEFAULT_TIMEOUTS = {
  connect: 15000, atz: 6000, command: 5000, first: 25000, search: 30000, vin: 10000,
  drain: 1500, chunkRetryDelay: 25, retryDelay: 1000, readInfo: 2000, notifyRetryDelay: 300
};
const FATAL_CODES = ['DISCONNECTED', 'NOT_CONNECTED', 'CANCELLED', 'COMMAND_BLOCKED'];

// ---------------------------------------------------------------------------
// The adapter
// ---------------------------------------------------------------------------
class NavAdapter {
  constructor(opts) {
    opts = opts || {};
    this.bluetooth = opts.bluetooth || (typeof navigator !== 'undefined' && navigator.bluetooth) || null;
    this.supported = !!this.bluetooth;
    this.demo = false;
    this.t = Object.assign({}, DEFAULT_TIMEOUTS, opts.timeouts || {});
    this.chunkSize = Math.max(1, opts.chunkSize | 0 || 20);
    this.state = 'idle';
    this.info = null;
    this._onLog = typeof opts.onLog === 'function' ? opts.onLog : null;
    this._listeners = { status: [], progress: [], log: [], disconnect: [] };
    this._logLines = [];
    this._device = null; this._writeChar = null; this._notifyChar = null;
    this._notifyHandler = null; this._disconnectHandler = null;
    this._rx = ''; this._pending = null; this._queue = Promise.resolve();
    this._needDrain = false; this._drainWait = null; this._forceWriteWithResponse = false;
    this._connId = 0; this._link = false;
    this._busyOp = null; this._cancelled = false; this._liveStop = false; this._livePromise = null;
    this._timeoutStreak = 0;
  }

  get connected() { return this._link; }

  // ---- events ----
  on(evt, fn) {
    if (!this._listeners[evt]) throw new Error('Unknown event ' + evt);
    this._listeners[evt].push(fn);
    return () => this.off(evt, fn);
  }
  off(evt, fn) { const a = this._listeners[evt]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } }
  _emit(evt, payload) {
    for (const fn of (this._listeners[evt] || []).slice()) { try { fn(payload); } catch (e) { /* a broken UI handler must not break the session */ } }
  }
  _log(line) {
    line = String(line);
    this._logLines.push(line);
    if (this._logLines.length > 3000) this._logLines.shift();
    if (this._onLog) { try { this._onLog(line); } catch (e) { /* ignore */ } }
    this._emit('log', line);
  }
  getLog() { return this._logLines.slice(); }
  _setState(state, message) { this.state = state; this._emit('status', { state, message: message || '' }); }
  _progress(step, label, pct) { this._emit('progress', { step, label, pct: Math.max(0, Math.min(100, Math.round(pct))) }); }

  // ---- connection ----
  async connect(opts) {
    // NOTE: everything up to requestDevice() is synchronous so Chrome still sees the user's tap.
    opts = opts || {};
    if (!this.supported) { const e = makeError('NO_BLUETOOTH'); this._setState('error', e.userMessage); throw e; }
    if (this._link) return { deviceName: this.info ? this.info.deviceName : 'scanner' };
    if (this.state === 'connecting' || this.state === 'initializing') throw makeError('BUSY');
    this._setState('connecting', 'Looking for scanners...');
    const requestOptions = { optionalServices: getOptionalServices(opts.extraServices) };
    if (opts.acceptAllDevices === false) requestOptions.filters = NAME_PREFIXES.map(namePrefix => ({ namePrefix }));
    else requestOptions.acceptAllDevices = true;
    let device;
    try {
      device = await this.bluetooth.requestDevice(requestOptions);
    } catch (err) {
      const e = mapBluetoothError(err);
      this._log('Chooser problem: ' + (err && err.message));
      this._setState(e.code === 'USER_CANCELLED' ? 'idle' : 'error', e.userMessage);
      throw e;
    }
    if (!device) { const e = makeError('USER_CANCELLED'); this._setState('idle', e.userMessage); throw e; }
    this._device = device;
    this._log('Picked: ' + cleanName(device.name));
    return this._open();
  }

  async reconnect() {
    if (!this.supported) throw makeError('NO_BLUETOOTH');
    if (this._link) return { deviceName: this.info.deviceName };
    if (!this._device) throw makeError('NOT_CONNECTED');
    this._setState('connecting', 'Reconnecting to ' + cleanName(this._device.name) + '...');
    return this._open();
  }

  async _open() {
    const device = this._device;
    const myId = ++this._connId;
    const gone = () => { if (myId !== this._connId) throw makeError('DISCONNECTED'); };
    this._disconnectHandler = () => this._onGattDisconnected(myId);
    try { device.addEventListener('gattserverdisconnected', this._disconnectHandler); } catch (e) { /* mock without events */ }
    try {
      this._setState('connecting', 'Connecting to ' + cleanName(device.name) + '...');
      const server = await this._withTimeout(device.gatt.connect(), this.t.connect, 'CONNECT_FAILED', 'Timed out opening the Bluetooth link');
      gone();
      let services;
      try { services = await server.getPrimaryServices(); } catch (err) { throw mapBluetoothError(err); }
      gone();
      this._log('Services found: ' + services.length);
      const described = [];
      const gatt = [];
      for (const s of services) {
        let chars = [];
        try { chars = await s.getCharacteristics(); } catch (err) { this._log('  ' + shortId(s.uuid) + ' (could not list characteristics: ' + (err && err.message) + ')'); }
        gone();
        for (const c of chars) {
          const p = c.properties || {};
          const line = `  ${shortId(s.uuid)} / ${shortId(c.uuid)}  ${['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter(k => p[k]).join(',')}`;
          gatt.push(line); this._log(line);
        }
        described.push({ uuid: s.uuid, characteristics: chars, raw: s });
      }
      const deviceInfo = await this._readDeviceInfo(described);
      gone();
      const pick = pickChannels(described);
      if (!pick) throw makeError('NO_CHANNELS', 'No usable send/receive characteristics. Services: ' + described.map(d => shortId(d.uuid)).join(','));
      this._writeChar = pick.write; this._notifyChar = pick.notify;
      this._log(`Using service ${shortId(pick.service.uuid)} notify=${shortId(pick.notify.uuid)} write=${shortId(pick.write.uuid)}`);
      this.info = {
        deviceName: cleanName(device.name), serviceUuid: lc(pick.service.uuid), writeUuid: lc(pick.write.uuid), notifyUuid: lc(pick.notify.uuid),
        elmVersion: null, protocol: null, protocolName: null, isCan: undefined, deviceInfo, gatt
      };
      // Listener first, then start notifications, so the first bytes are never lost.
      this._rx = ''; this._pending = null; this._needDrain = false; this._forceWriteWithResponse = false;
      this._notifyHandler = ev => this._onNotify(myId, ev);
      pick.notify.addEventListener('characteristicvaluechanged', this._notifyHandler);
      await this._startNotifications(pick.notify);
      gone();
      this._link = true;
      this._setState('initializing', 'Setting up the scanner...');
      await this._initElm();
      gone();
      this._setState('ready', 'Connected to ' + this.info.deviceName);
      return { deviceName: this.info.deviceName };
    } catch (err) {
      if (myId !== this._connId) throw err.code ? err : makeError('DISCONNECTED');
      const e = mapBluetoothError(err);
      this._log('Problem: ' + (err && err.message));
      this._teardown(false, e.userMessage, myId, 'error');
      throw e;
    }
  }

  async _startNotifications(ch) {
    try { await ch.startNotifications(); }
    catch (err) {
      if (err && (err.name === 'NetworkError' || err.name === 'InvalidStateError')) { await sleep(this.t.notifyRetryDelay); await ch.startNotifications(); }
      else throw err;
    }
  }

  _withTimeout(promise, ms, code, detail) {
    let timer;
    const t = new Promise((_, rej) => { timer = setTimeout(() => rej(makeError(code, detail)), ms); });
    return Promise.race([promise, t]).finally(() => clearTimeout(timer));
  }

  async _readDeviceInfo(described) {
    const out = {};
    const svc = described.find(d => lc(d.uuid) === full(0x180a));
    if (!svc) return out;
    for (const [id, label] of DEVICE_INFO_CHARS) {
      const c = svc.characteristics.find(x => lc(x.uuid) === full(id));
      if (!c || !c.properties || !c.properties.read) continue;
      try {
        const v = await this._withTimeout(c.readValue(), this.t.readInfo, 'TIMEOUT', 'info read timeout');
        out[label] = cleanName(decodeAscii(bytesOf(v)));
        this._log(`  device ${label}: ${out[label]}`);
      } catch (e) { /* optional */ }
    }
    return out;
  }

  _onGattDisconnected(id) {
    if (id !== this._connId) return;
    if (this._device && this._device.gatt && this._device.gatt.connected) return;
    this._log('Scanner disconnected.');
    this._teardown(false, MESSAGES.DISCONNECTED, id, 'disconnected');
  }

  async disconnect() {
    if (!this._link && (this.state === 'idle' || this.state === 'disconnected' || this.state === 'error')) {
      try { if (this._device && this._device.gatt && this._device.gatt.connected) this._device.gatt.disconnect(); } catch (e) { /* ignore */ }
      return;
    }
    this._teardown(true, 'Disconnected', this._connId, 'disconnected');
  }

  // Common cleanup. Safe to call more than once.
  _teardown(expected, message, id, finalState) {
    if (id !== this._connId) return;
    const wasLink = this._link;
    this._connId++;
    this._link = false;
    this._liveStop = true;
    const dev = this._device;
    if (this._notifyChar && this._notifyHandler) { try { this._notifyChar.removeEventListener('characteristicvaluechanged', this._notifyHandler); } catch (e) { /* ignore */ } }
    if (dev && this._disconnectHandler) { try { dev.removeEventListener('gattserverdisconnected', this._disconnectHandler); } catch (e) { /* ignore */ } }
    if (this._notifyChar) { try { const p = this._notifyChar.stopNotifications && this._notifyChar.stopNotifications(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
    try { if (dev && dev.gatt && dev.gatt.connected) dev.gatt.disconnect(); } catch (e) { /* ignore */ }
    this._notifyHandler = null; this._disconnectHandler = null;
    this._writeChar = null; this._notifyChar = null;
    if (this._pending) {
      const p = this._pending; this._pending = null; clearTimeout(p.timer);
      p.reject(makeError('DISCONNECTED', 'Disconnected while waiting for ' + p.cmd));
    }
    if (this._drainWait) this._drainWait.finish();
    this._needDrain = false; this._rx = '';
    this._busyOp = null;
    this._setState(finalState, message);
    if (wasLink || finalState === 'disconnected') this._emit('disconnect', { expected: !!expected });
  }

  // ---- receiving ----
  _onNotify(id, ev) {
    if (id !== this._connId) return;
    const src = (ev && ev.target && ev.target.value) || (this._notifyChar && this._notifyChar.value);
    this._rx += decodeAscii(bytesOf(src));
    if (this._rx.length > 20000) this._rx = this._rx.slice(-20000);
    if (this._drainWait && PROMPT_END.test(this._rx)) { this._drainWait.finish(); return; }
    this._checkPending();
  }

  _checkPending() {
    const p = this._pending;
    if (!p) return;
    if (!p.extended && /SEARCHING/i.test(this._rx)) {            // protocol search can take a long time, give it more room
      p.extended = true; clearTimeout(p.timer);
      p.timer = setTimeout(() => this._onTimeout(p), Math.max(this.t.search, p.timeout));
    }
    if (PROMPT_END.test(this._rx)) {
      this._pending = null; clearTimeout(p.timer);
      const text = this._rx; this._rx = '';
      this._timeoutStreak = 0;
      p.resolve(stripEcho(text, p.cmd));
    }
  }

  _onTimeout(p) {
    if (this._pending !== p) return;
    this._pending = null;
    this._needDrain = true;                                      // a late answer may still be on its way
    this._timeoutStreak++;
    const partial = this._rx; this._rx = '';
    const e = makeError('TIMEOUT', 'No answer to ' + p.cmd + (partial ? ' (partial: ' + flat(partial).slice(0, 80) + ')' : ''));
    e.partial = partial;
    p.reject(e);
  }

  // Wait (briefly) for a late prompt so it is not mistaken for the next answer.
  _drain() {
    this._needDrain = false;
    if (PROMPT_END.test(this._rx)) { this._rx = ''; return Promise.resolve(); }
    return new Promise(resolve => {
      const finish = () => { clearTimeout(timer); this._drainWait = null; this._rx = ''; resolve(); };
      const timer = setTimeout(finish, this.t.drain);
      this._drainWait = { finish };
    });
  }

  // ---- sending (one at a time) ----
  send(cmd, opts) {
    const canon = obd.normalizeCommand(cmd);
    if (!canon) {
      this._log('BLOCKED (not read-only): ' + JSON.stringify(String(cmd)).slice(0, 60));
      return Promise.reject(makeError('COMMAND_BLOCKED', 'Blocked command'));
    }
    const run = this._queue.then(() => this._exchange(canon, opts || {}));
    this._queue = run.catch(() => {});
    return run;
  }

  async _exchange(cmd, opts) {
    const myId = this._connId;
    if (!this._link) throw makeError('NOT_CONNECTED');
    if (this._needDrain) await this._drain();
    if (myId !== this._connId || !this._writeChar) throw makeError('DISCONNECTED');
    this._rx = '';
    const timeout = opts.timeout || this.t.command;
    return new Promise((resolve, reject) => {
      const p = { cmd, resolve, reject, timeout, extended: false, timer: null };
      p.timer = setTimeout(() => this._onTimeout(p), timeout);
      this._pending = p;
      this._transmit(cmd + '\r').then(() => this._checkPending(), err => {
        if (this._pending === p) { this._pending = null; clearTimeout(p.timer); }
        reject(err && err.code ? err : mapBluetoothError(err));
      });
    });
  }

  // THE ONLY place that writes to the scanner. Re-checks the read-only guard.
  async _transmit(text) {
    const body = text.slice(0, -1);
    if (text.slice(-1) !== '\r' || obd.normalizeCommand(body) !== body) {
      this._log('BLOCKED at transmit: ' + JSON.stringify(text).slice(0, 60));
      throw makeError('COMMAND_BLOCKED', 'Blocked at transmit');
    }
    const data = Uint8Array.from(text, c => c.charCodeAt(0));
    for (let i = 0; i < data.length; i += this.chunkSize) {
      if (!this._writeChar) throw makeError('DISCONNECTED');
      await this._gattWrite(data.slice(i, i + this.chunkSize));
    }
  }

  async _gattWrite(chunk) {
    let tries = 0;
    for (;;) {
      const ch = this._writeChar;
      if (!ch) throw makeError('DISCONNECTED');
      const props = ch.properties || {};
      const noResp = props.writeWithoutResponse && typeof ch.writeValueWithoutResponse === 'function' && !this._forceWriteWithResponse;
      try {
        if (noResp) await ch.writeValueWithoutResponse(chunk);
        else if (typeof ch.writeValueWithResponse === 'function') await ch.writeValueWithResponse(chunk);
        else await ch.writeValue(chunk);
        return;
      } catch (err) {
        const msg = String((err && err.message) || '');
        if (/in progress|busy/i.test(msg) && tries++ < 10) { await sleep(this.t.chunkRetryDelay); continue; }     // only one GATT operation at a time
        if (noResp && props.write && !this._forceWriteWithResponse && (err && (err.name === 'NotSupportedError' || err.name === 'TypeError'))) {
          this._forceWriteWithResponse = true; this._log('Switching to write-with-response'); continue;
        }
        throw err;
      }
    }
  }

  // ---- ELM327 session ----
  async _try(cmd, timeout) {
    try { const r = await this.send(cmd, { timeout }); this._log(`${cmd} -> ${flat(r) || '(empty)'}`); return r; }
    catch (e) { if (FATAL_CODES.includes(e.code)) throw e; this._log(`${cmd} -> (no answer)`); return null; }
  }

  async _initElm() {
    await sleep(0);
    const atz = await this._try('ATZ', this.t.atz);                    // reset: banner arrives after about a second
    let version = atz ? obd.parseElmVersion(atz) : null;
    if (atz && obd.garbageRatio(atz) > 0.3) throw makeError('NOT_ELM327', 'Binary-looking answer to ATZ');
    const e0 = await this._try('ATE0', this.t.command);
    let elm = !!version || !!(e0 && /OK/i.test(e0));
    if (!elm) {
      const ati = await this._try('ATI', this.t.command);
      version = ati ? obd.parseElmVersion(ati) : null;
      elm = !!version || !!(ati && /OK/i.test(ati));
    }
    if (!elm) {
      const seen = [atz, e0].filter(Boolean).map(flat).join(' / ').slice(0, 100);
      throw makeError('NOT_ELM327', seen ? 'Unexpected answers: ' + seen : 'No answer to ATZ, ATE0 or ATI');
    }
    for (const c of ['ATL0', 'ATS0', 'ATH0', 'ATSP0']) {
      const r = await this._try(c, this.t.command);
      if (r !== null && !/OK/i.test(r)) this._log(`  note: ${c} did not say OK`);
    }
    this.info.elmVersion = version;
    this._log('Adapter: ' + (version || 'ELM327-compatible (no version text)'));
  }

  // ---- scan ----
  _requireLink() {
    if (!this._link) throw makeError('NOT_CONNECTED');
    if (this._busyOp) throw makeError('BUSY');
  }
  cancel() { this._cancelled = true; this._liveStop = true; }

  async runScan(opts) {
    opts = opts || {};
    this._requireLink();
    this._busyOp = 'scan'; this._cancelled = false;
    this._setState('scanning', 'Checking your vehicle...');
    try {
      const r = await this._scan(opts);
      this._busyOp = null;
      if (this._link) this._setState('ready', 'Check finished');
      return r;
    } catch (err) {
      this._busyOp = null;
      const e = err && err.code ? err : mapBluetoothError(err);
      if (e.code === 'CANCELLED') { if (this._link) this._setState('ready', 'Stopped'); }
      else if (e.code !== 'DISCONNECTED') this._setState('error', e.userMessage);
      throw e;
    }
  }

  async _q(cmd, timeout) {                                    // ask, tolerate timeouts, abort on link loss/cancel
    if (this._cancelled) throw makeError('CANCELLED');
    if (!this._link) throw makeError('DISCONNECTED');
    try {
      const r = await this.send(cmd, { timeout });
      this._log(`${cmd} -> ${flat(r) || '(empty)'}`);
      return r;
    } catch (e) {
      if (FATAL_CODES.includes(e.code)) throw e;
      this._log(`${cmd} -> (no answer)`);
      if (this._timeoutStreak >= 3) throw makeError('TIMEOUT', 'Three commands in a row got no answer');
      return '';
    }
  }

  async _readPid(cmd, timeout, mode) {                       // like _q, but retries once if the answer belongs to another PID
    let r = await this._q(cmd, timeout);
    if (!mode && r && obd.pidMismatch(r, cmd)) {
      this._log('  answer did not match the question, asking again');
      this._needDrain = true;
      r = await this._q(cmd, timeout);
    }
    return r;
  }

  async _scan(opts) {
    const t = this.t;
    const warnings = [], unsupported = [];
    const res = {
      vin: null, milOn: null, dtcCount: null, stored: [], pending: [], permanent: [], readiness: null, freezeFrame: null,
      live: [], warnings, unsupported, protocol: null, protocolName: null, isCan: null,
      elmVersion: this.info.elmVersion, deviceName: this.info.deviceName, time: new Date().toISOString()
    };
    const dtcObjs = codes => codes.map(c => obd.describeDTC(c));
    this._timeoutStreak = 0;

    // 1. wake the car's network (the first request also makes the adapter search for the protocol)
    this._progress('wake', 'Waking up the car\'s computer', 3);
    let supported = null, first = '';
    for (let attempt = 0; attempt < 3 && !supported; attempt++) {
      if (attempt) { this._log('Retrying: car did not answer yet'); await sleep(t.retryDelay); }
      first = await this._q('0100', attempt ? t.command * 2 : t.first);
      supported = obd.parseSupportedPids(first, 0);
      if (this._timeoutStreak >= 2) this._timeoutStreak = 0;     // a slow first search is expected
    }
    if (!supported) throw makeError('NO_CAR_RESPONSE', 'No usable answer to 0100: ' + flat(first).slice(0, 80));
    const supp = new Set(supported);

    // 2. what language does the car speak?
    this._progress('protocol', 'Checking how the car talks', 8);
    const proto = obd.parseProtocol(await this._q('ATDPN', t.command));
    if (proto) {
      Object.assign(this.info, { protocol: proto.protocol, protocolName: proto.name, isCan: proto.isCan });
      Object.assign(res, { protocol: proto.protocol, protocolName: proto.name, isCan: proto.isCan });
    } else warnings.push('Could not tell which car network is in use, so older style answers are guessed.');
    const can = proto ? proto.isCan : undefined;
    for (const base of [0x20, 0x40]) {
      if (!supp.has(base)) continue;
      const more = obd.parseSupportedPids(await this._q('01' + base.toString(16).toUpperCase(), t.command), base);
      if (more) more.forEach(p => supp.add(p));
    }

    // 3. VIN
    this._progress('vin', 'Reading the VIN', 14);
    const vinRaw = await this._q('0902', t.vin);
    res.vin = obd.parseVIN(vinRaw);
    if (res.vin && !obd.vinCheckDigitOk(res.vin)) warnings.push('The VIN the car reported fails its check digit. Treat it with caution.');

    // 4. warning light + readiness
    this._progress('warning-light', 'Checking the warning light', 22);
    const mil = obd.parseMIL(await this._q('0101', t.command));
    if (mil) { res.milOn = mil.milOn; res.dtcCount = mil.codeCount; res.readiness = mil.readiness; }
    else warnings.push('The car did not report the check engine light status.');

    // 5. trouble codes
    const readCodes = async (cmd, mode, key, step, label, pct, important) => {
      this._progress(step, label, pct);
      const raw = await this._q(cmd, t.command);
      const answered = obd.parseLines(raw).some(f => f[0] === mode);
      if (!answered) {
        unsupported.push(key);
        if (important) warnings.push(`The car did not answer the ${key} codes request, so "none" is not confirmed.`);
        return [];
      }
      return obd.parseDTCs(raw, mode, { can });
    };
    const stored = await readCodes('03', 0x43, 'stored', 'stored', 'Reading stored trouble codes', 32, true);
    const pending = await readCodes('07', 0x47, 'pending', 'pending', 'Reading pending trouble codes', 42, true);
    const permanent = await readCodes('0A', 0x4a, 'permanent', 'permanent', 'Reading permanent trouble codes', 50, false);
    res.stored = dtcObjs(stored); res.pending = dtcObjs(pending); res.permanent = dtcObjs(permanent);
    if (res.dtcCount != null && stored.length < res.dtcCount) {
      warnings.push(`The car says it has ${res.dtcCount} stored code${res.dtcCount === 1 ? '' : 's'} but only ${stored.length} could be read.`);
    }

    // 6. freeze frame (only when there is a stored code)
    if (stored.length) {
      this._progress('freeze-frame', 'Reading the snapshot taken when the problem happened', 58);
      const fr = obd.parseFreezePid(await this._q('020200', t.command), 0x02);
      let code = null;
      if (fr && fr.length >= 2 && (fr[0] || fr[1])) code = obd.decodeDTC(fr[0], fr[1]);
      const values = {};
      for (const hex of ['04', '05', '06', '07', '0B', '0C', '0D', '0F']) {
        const def = obd.LIVE_PIDS.find(d => d.pid === '01' + hex);
        const d = obd.parseFreezePid(await this._q('02' + hex + '00', t.command), hex);
        const v = def && obd.decodePid(def, d);
        if (v != null) values[def.name] = { value: v, unit: def.unit };
      }
      if (code || Object.keys(values).length) res.freezeFrame = { code, values };
    }

    // 7. one snapshot of live values
    if (opts.snapshot !== false) {
      const defs = obd.LIVE_PIDS.filter(d => supp.has(parseInt(d.pid.slice(2), 16)));
      let i = 0;
      for (const def of defs) {
        this._progress('live', 'Reading live data', 62 + 36 * (i++ / Math.max(1, defs.length)));
        const d = obd.parsePid(await this._readPid(def.pid, t.command), def.pid);
        const v = obd.decodePid(def, d);
        if (v != null) res.live.push({ pid: def.pid, name: def.name, value: v, unit: def.unit });
      }
    }
    this._progress('done', 'Finished', 100);
    return res;
  }

  // ---- live data ----
  async startLive(pids, cb) {
    this._requireLink();
    const defs = (pids || []).map(p => {
      const key = String(p).toUpperCase();
      const d = obd.LIVE_PIDS.find(x => x.pid === key || x.name.toUpperCase() === key);
      if (!d) throw makeError('UNKNOWN', 'Unknown live data item: ' + p);
      return d;
    });
    if (!defs.length) throw makeError('UNKNOWN', 'No live data items requested');
    this._busyOp = 'live'; this._cancelled = false; this._liveStop = false; this._timeoutStreak = 0;
    const myId = this._connId;
    this._setState('live', 'Reading live data...');
    this._livePromise = (async () => {
      let empty = 0;
      try {
        while (!this._liveStop && myId === this._connId) {
          const values = {};
          for (const def of defs) {
            if (this._liveStop) break;
            const d = obd.parsePid(await this._readPid(def.pid, this.t.command), def.pid);
            const v = obd.decodePid(def, d);
            if (v != null) values[def.name] = { value: v, unit: def.unit };
          }
          if (this._liveStop) break;
          if (!Object.keys(values).length) {
            if (++empty >= 5) throw makeError('NO_CAR_RESPONSE', 'Live data: five empty rounds');
          } else empty = 0;
          try { cb && cb(values); } catch (e) { /* UI errors must not stop polling */ }
          await sleep(0);
        }
      } catch (err) {
        const e = err && err.code ? err : mapBluetoothError(err);
        if (e.code !== 'CANCELLED' && e.code !== 'DISCONNECTED' && myId === this._connId) this._setState('error', e.userMessage);
      } finally {
        if (myId === this._connId) { this._busyOp = null; if (this.state === 'live') this._setState('ready', 'Connected to ' + this.info.deviceName); }
      }
    })();
  }

  async stopLive() {
    this._liveStop = true;
    if (this._livePromise) { try { await this._livePromise; } catch (e) { /* already handled */ } this._livePromise = null; }
  }
}

function createAdapter(opts) { return new NavAdapter(opts); }

return { createAdapter, KNOWN_SERVICES, getOptionalServices, pickChannels, mapBluetoothError, NAME_PREFIXES, ERROR_MESSAGES: MESSAGES };
}));
