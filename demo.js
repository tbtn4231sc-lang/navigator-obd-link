/* Navigator Link - demo adapter.
   Same API as the real adapter (NavLink.createAdapter), but every value is made up.
   It never touches Bluetooth and never talks to a car. Used by the "Try demo with fake data" button
   so the screen can be previewed without the car, and by the UI tests. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.NavLink = root.NavLink || {};
    root.NavLink.createDemoAdapter = api.createDemoAdapter;
    root.NavLink.DEMO_SCENARIOS = api.DEMO_SCENARIOS;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const DEMO_SCENARIOS = ['codes', 'clean', 'error'];

  // Same names and units as LIVE_PIDS in obd.js, so gauges behave the same in demo and real mode.
  const LIVE = [
    { pid: '0104', name: 'Engine load', unit: '%' },
    { pid: '0105', name: 'Coolant temp', unit: '°F' },
    { pid: '0106', name: 'Short fuel trim B1', unit: '%' },
    { pid: '0107', name: 'Long fuel trim B1', unit: '%' },
    { pid: '0108', name: 'Short fuel trim B2', unit: '%' },
    { pid: '0109', name: 'Long fuel trim B2', unit: '%' },
    { pid: '010C', name: 'Engine RPM', unit: 'rpm' },
    { pid: '010D', name: 'Speed', unit: 'mph' },
    { pid: '010F', name: 'Intake air temp', unit: '°F' },
    { pid: '0110', name: 'Air flow (MAF)', unit: 'g/s' },
    { pid: '0111', name: 'Throttle', unit: '%' },
    { pid: '012F', name: 'Fuel level', unit: '%' },
    { pid: '0133', name: 'Barometric pressure', unit: 'kPa' },
    { pid: '0142', name: 'Battery / module voltage', unit: 'V' }
  ];

  const DEMO_VIN = 'DEMO0DEMO0DEMO000'; // obviously fake, only used so the screen can show a VIN row

  function scanData(scenario, liveSnap) {
    const readiness = {
      misfire: 'ready', fuelSystem: 'ready', components: 'ready', catalyst: 'ready',
      heatedCatalyst: 'not_supported', evap: scenario === 'codes' ? 'not_ready' : 'ready',
      secondaryAir: 'not_supported', acRefrigerant: 'not_supported', o2Sensor: 'ready', o2SensorHeater: 'ready', egr: 'ready'
    };
    const base = {
      vin: DEMO_VIN, readiness, warnings: [], unsupported: [], live: liveSnap,
      protocol: '6', protocolName: 'ISO 15765-4 CAN (11 bit ID, 500 kbaud)', isCan: true, elmVersion: 'ELM327 v1.5 (demo)',
      deviceName: 'Demo scanner', time: new Date().toISOString()
    };
    if (scenario === 'clean') {
      return Object.assign(base, { stored: [], pending: [], permanent: [], milOn: false, dtcCount: 0, freezeFrame: null });
    }
    return Object.assign(base, {
      stored: [
        { code: 'P0303', desc: 'Cylinder 3 misfire', category: 'Engine and transmission' },
        { code: 'P0300', desc: 'Random or multiple cylinder misfire', category: 'Engine and transmission' },
        { code: 'P0455', desc: 'Large evap leak', category: 'Engine and transmission' }
      ],
      pending: [{ code: 'P0171', desc: 'System too lean (bank 1)', category: 'Engine and transmission' }],
      permanent: [],
      milOn: true, dtcCount: 3,
      freezeFrame: {
        code: 'P0303',
        values: {
          'Engine RPM': { value: 2210, unit: 'rpm' }, 'Speed': { value: 47, unit: 'mph' },
          'Coolant temp': { value: 198, unit: '°F' }, 'Engine load': { value: 63, unit: '%' }
        }
      }
    });
  }

  // Smooth made-up drive: idle, pull away, cruise, slow down. Repeats every 60 seconds.
  function liveModel(t, scenario) {
    const phase = (t % 60) / 60;
    const speed = Math.max(0, Math.round(32 * (1 - Math.cos(phase * 2 * Math.PI)) + 4 * Math.sin(t * 1.3)));
    const wobble = Math.sin(t * 2.7) * 18 + Math.sin(t * 7.1) * 9;
    const rpm = Math.round(Math.max(650, 720 + speed * 34 + wobble + (scenario === 'codes' ? Math.sin(t * 11) * 25 : 0)));
    const warm = Math.min(1, t / 90);
    const coolant = Math.round(148 + warm * 50 + Math.sin(t / 9) * 1.5);
    return {
      'Engine load': 20 + speed * 0.9 + Math.sin(t * 1.7) * 3,
      'Coolant temp': coolant,
      'Short fuel trim B1': Math.sin(t * 1.9) * 3 + (scenario === 'codes' ? 4 : 0),
      'Long fuel trim B1': scenario === 'codes' ? 11.7 + Math.sin(t / 5) * 0.4 : 1.6 + Math.sin(t / 7) * 0.3,
      'Short fuel trim B2': Math.sin(t * 2.3) * 3,
      'Long fuel trim B2': 1.1 + Math.sin(t / 8) * 0.3,
      'Engine RPM': rpm,
      'Speed': speed,
      'Intake air temp': 88 + Math.sin(t / 12) * 2,
      'Air flow (MAF)': 4 + speed * 0.45 + Math.sin(t * 2) * 0.4,
      'Throttle': 14 + speed * 0.6 + Math.sin(t * 1.4) * 2,
      'Fuel level': 62 - t / 600,
      'Barometric pressure': 99,
      'Battery / module voltage': 14.1 + Math.sin(t / 4) * 0.12
    };
  }

  function createDemoAdapter(opts) {
    opts = opts || {};
    let scenario = DEMO_SCENARIOS.indexOf(opts.scenario) >= 0 ? opts.scenario : 'codes';
    const speed = typeof opts.speed === 'number' ? opts.speed : 1; // 0 = no waiting, used by tests
    const handlers = {};
    const logLines = [];
    let state = 'idle';
    let connected = false;
    let cancelled = false;
    let liveTimer = null;
    let started = 0;
    let lastLive = {};
    const wait = ms => new Promise(r => setTimeout(r, Math.round(ms * speed)));

    function emit(evt, payload) {
      (handlers[evt] || []).slice().forEach(fn => { try { fn(payload); } catch (e) { /* a listener must not break the adapter */ } });
    }
    function setState(s, message) { state = s; emit('status', { state: s, message: message || '' }); }
    function say(s) { logLines.push(s); emit('log', s); if (typeof opts.onLog === 'function') opts.onLog(s); }
    function fail(userMessage, code) {
      const e = new Error(userMessage);
      e.userMessage = userMessage;
      e.code = code || 'UNKNOWN';
      return e;
    }

    const adapter = {
      demo: true,
      supported: true,
      get scenario() { return scenario; },
      get state() { return state; },
      get info() { return connected ? { deviceName: 'Demo scanner', protocolName: 'Demo (no car)', isCan: true } : null; },
      getLog() { return logLines.slice(); },
      setScenario(name) { if (DEMO_SCENARIOS.indexOf(name) >= 0) scenario = name; },
      on(evt, fn) {
        (handlers[evt] = handlers[evt] || []).push(fn);
        return () => adapter.off(evt, fn);
      },
      off(evt, fn) { handlers[evt] = (handlers[evt] || []).filter(f => f !== fn); return adapter; },
      cancel() { cancelled = true; },

      async connect() {
        setState('connecting', 'Looking for scanners...');
        say('Demo: pretending to look for a scanner');
        await wait(700);
        if (opts.failConnect) {
          const msg = 'The demo scanner was not found. This is a made-up problem so you can see what it looks like.';
          setState('error', msg);
          throw fail(msg, 'CONNECT_FAILED');
        }
        setState('initializing', 'Setting up the scanner...');
        say('Demo: pretending to set up the scanner');
        await wait(800);
        connected = true;
        setState('ready', 'Connected to Demo scanner');
        return { deviceName: 'Demo scanner' };
      },
      async reconnect() { return adapter.connect(); },

      async disconnect() {
        adapter.stopLive();
        const was = connected;
        connected = false;
        setState('disconnected', 'The scanner disconnected');
        if (was) emit('disconnect', { expected: true });
      },

      async runScan() {
        if (!connected) throw fail('Connect to the scanner first.', 'NOT_CONNECTED');
        const steps = [
          [8, 'wake', 'Waking up the car'],
          [24, 'warning-light', 'Checking the check engine light'],
          [42, 'stored', 'Reading stored codes'],
          [58, 'pending', 'Reading pending codes'],
          [72, 'permanent', 'Reading permanent codes'],
          [86, 'freeze-frame', 'Reading the saved snapshot'],
          [96, 'live', 'Reading a few live numbers']
        ];
        cancelled = false;
        setState('scanning', 'Checking your Navigator...');
        for (let i = 0; i < steps.length; i++) {
          emit('progress', { step: steps[i][1], label: steps[i][2], pct: steps[i][0] });
          say('Demo: ' + steps[i][2]);
          await wait(650);
          if (cancelled) {
            setState('ready', 'The check was stopped');
            throw fail('The check was stopped.', 'CANCELLED');
          }
          if (scenario === 'error' && i === 2) {
            const msg = 'The scanner is working, but the car did not answer. Turn the key to ON (the engine can stay off) and try again.';
            setState('error', msg);
            throw fail(msg, 'NO_CAR_RESPONSE');
          }
        }
        emit('progress', { step: 'live', label: 'Done', pct: 100 });
        setState('ready', 'Checkup finished');
        const m = liveModel(20, scenario);
        const snap = LIVE.map(x => ({ pid: x.pid, name: x.name, value: m[x.name], unit: x.unit }));
        return scanData(scenario, snap);
      },

      async startLive(pids, cb) {
        if (!connected) throw fail('Connect to the scanner first.', 'NOT_CONNECTED');
        adapter.stopLive();
        const want = (pids && pids.length ? pids : LIVE.map(x => x.pid)).map(String);
        const picks = LIVE.filter(x => want.indexOf(x.pid) >= 0 || want.indexOf(x.name) >= 0);
        started = Date.now();
        setState('live', 'Showing live data');
        const tick = () => {
          const t = (Date.now() - started) / 1000 + 20;
          const m = liveModel(t, scenario);
          const out = {};
          picks.forEach(p => { out[p.name] = { value: m[p.name], unit: p.unit }; });
          lastLive = out;
          try { cb(out); } catch (e) { say('Demo: live callback problem'); }
        };
        tick();
        liveTimer = setInterval(tick, Math.max(20, Math.round(500 * speed)));
      },

      async stopLive() {
        if (liveTimer) {
          clearInterval(liveTimer);
          liveTimer = null;
          if (connected) setState('ready', 'Live data stopped');
        }
      }
    };
    return adapter;
  }

  return { createDemoAdapter, DEMO_SCENARIOS };
});
