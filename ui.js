/* Navigator Link - screen logic.
   Talks only to an "adapter" (real Bluetooth adapter from ble.js, or the demo adapter from demo.js).
   Strictly read-only: there is no code in this file that clears codes or changes anything in the car.
   Everything that comes from the adapter is shown with textContent / createTextNode, never as HTML. */
(function () {
  'use strict';

  // ---------- small helpers ----------
  const $ = id => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';

  function el(tag, props) {
    const n = document.createElement(tag);
    const p = props || {};
    Object.keys(p).forEach(k => {
      const v = p[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : String(v));
    });
    for (let i = 2; i < arguments.length; i++) append(n, arguments[i]);
    return n;
  }
  function append(parent, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(k => append(parent, k)); return; }
    parent.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

  // Icons are drawn from fixed path strings in this file (no outside data).
  const ICONS = {
    bluetooth: ['M7 7l10 10-5 5V2l5 5L7 17'],
    check: ['M5 12.5l4.5 4.5L19 7.5'],
    warn: ['M12 3.5l9.5 17h-19z', 'M12 10v4.5', 'M12 17.6v.1'],
    info: ['M12 3a9 9 0 100 18 9 9 0 000-18z', 'M12 11v5.5', 'M12 7.6v.1'],
    x: ['M6 6l12 12', 'M18 6L6 18'],
    lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 017 0v3'],
    engine: ['M6 9h8.5l2 2H20v6h-3.5l-2 2H8l-2-2H4v-5h2z', 'M10 9V6.5h4V9', 'M2 12.5v3'],
    gauge: ['M4 18a8.5 8.5 0 1116 0', 'M12 18l4-6', 'M4 18h2.5', 'M17.5 18H20'],
    share: ['M4.5 12v7.5h15V12', 'M12 15V3.5', 'M8 7.5l4-4 4 4'],
    help: ['M9 9.5a3 3 0 115.2 2c-1.2 1.2-2.2 1.7-2.2 3.4', 'M12 18v.1'],
    link: ['M4 12h6', 'M14 12h6', 'M9 8h-2a4 4 0 000 8h2', 'M15 8h2a4 4 0 010 8h-2'],
    clock: ['M12 3a9 9 0 100 18 9 9 0 000-18z', 'M12 7.5V12l3 2']
  };
  function icon(name, cls) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    s.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    (ICONS[name] || []).forEach(d => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }

  // ---------- plain-English trouble code explanations ----------
  // [short name, urgency, what it means, what to do]. urgency: urgent | soon | low
  const FLASH = ' If the check engine light is flashing, stop driving and get help.';
  const PLUGS = ' The 5.4L 3V engine has two-piece spark plugs that can snap when removed, so ask a shop that has done this job before.';
  const DTC = {
    P0011: ['Cam timing too far ahead (bank 1)', 'soon', 'The engine computer cannot put the camshaft where it wants it. Cam timing is controlled with engine oil pressure.', 'Check the oil level first and top it up if low. A shop should check the cam timing solenoids and phasers. Do not ignore it, a rattle at startup makes it more urgent.'],
    P0012: ['Cam timing too far behind (bank 1)', 'soon', 'The camshaft is running later than the computer wants. Low or dirty oil is a common cause.', 'Check the oil level and age. Have a shop check the cam timing solenoids and phasers.'],
    P0014: ['Exhaust cam timing off (bank 1)', 'soon', 'The exhaust camshaft is not where the computer wants it.', 'Check the oil level and age. Have a shop check the cam timing parts.'],
    P0015: ['Exhaust cam timing too far behind (bank 1)', 'soon', 'The exhaust camshaft is running later than the computer wants.', 'Check the oil level and age. Have a shop check the cam timing parts.'],
    P0016: ['Crank and cam positions do not match (bank 1)', 'soon', 'The computer sees the crankshaft and camshaft out of step. This can be a worn timing part or a sensor problem.', 'Have it checked soon. Do not keep driving hard if the engine rattles, runs rough, or lacks power.'],
    P0017: ['Crank and cam positions do not match (bank 1, exhaust)', 'soon', 'The computer sees the crankshaft and exhaust camshaft out of step.', 'Have it checked soon. Stop driving if the engine rattles or runs very rough.'],
    P0018: ['Crank and cam positions do not match (bank 2)', 'soon', 'The computer sees the crankshaft and camshaft out of step on the other side of the engine.', 'Have it checked soon. Stop driving if the engine rattles or runs very rough.'],
    P0019: ['Crank and cam positions do not match (bank 2, exhaust)', 'soon', 'The computer sees the crankshaft and exhaust camshaft out of step on bank 2.', 'Have it checked soon.'],
    P0021: ['Cam timing too far ahead (bank 2)', 'soon', 'The camshaft on bank 2 is running earlier than the computer wants.', 'Check the oil level and age. Have a shop check the cam timing parts.'],
    P0022: ['Cam timing too far behind (bank 2)', 'soon', 'The camshaft on bank 2 is running later than the computer wants.', 'Check the oil level and age. Have a shop check the cam timing parts.'],
    P0101: ['Air flow sensor reading odd', 'soon', 'The sensor that measures air coming into the engine is reading outside what is expected.', 'Check for a loose or cracked air intake hose. A shop can clean or test the air flow sensor.'],
    P0102: ['Air flow sensor reading too low', 'soon', 'The air flow sensor signal is lower than it should be.', 'Check the air intake hose and the sensor plug. A shop can test the sensor.'],
    P0103: ['Air flow sensor reading too high', 'soon', 'The air flow sensor signal is higher than it should be.', 'A shop can test the air flow sensor and its wiring.'],
    P0113: ['Intake air temperature sensor high', 'low', 'The sensor that reads the temperature of incoming air is giving a very hot or open reading.', 'The car usually drives fine. Have the sensor and plug checked at your next service.'],
    P0117: ['Coolant temperature sensor low', 'soon', 'The coolant temperature sensor says the engine is hotter than expected, or the sensor is failing.', 'Watch your temperature gauge. If it is not actually hot, the sensor or its plug may need replacing.'],
    P0118: ['Coolant temperature sensor high', 'soon', 'The coolant temperature sensor says the engine is very cold, or the sensor wiring is open.', 'Check the live gauges to see if the reading looks believable. A shop can test the sensor.'],
    P0125: ['Engine slow to warm up for closed loop', 'low', 'The engine took too long to reach normal temperature for the computer to fine tune fuel.', 'Often a thermostat that is stuck open. Can wait, but you will lose some fuel economy.'],
    P0128: ['Engine not reaching normal temperature', 'low', 'The coolant is not getting up to the normal temperature quickly enough. A thermostat stuck open is the usual cause.', 'Safe to drive. Replace the thermostat when convenient, it helps fuel economy and heater output.'],
    P0131: ['Oxygen sensor low (bank 1, sensor 1)', 'soon', 'The oxygen sensor in front of the catalytic converter on bank 1 is reading low.', 'A shop can test the sensor and look for exhaust or fuel problems.'],
    P0133: ['Oxygen sensor slow (bank 1, sensor 1)', 'soon', 'The oxygen sensor is responding slowly. Old sensors do this.', 'Have the sensor tested. Replacing it often fixes fuel economy too.'],
    P0134: ['Oxygen sensor not active (bank 1, sensor 1)', 'soon', 'The oxygen sensor is not giving a signal.', 'Have the sensor and its wiring checked.'],
    P0137: ['Oxygen sensor low (bank 1, sensor 2)', 'low', 'The oxygen sensor behind the catalytic converter on bank 1 is reading low.', 'Usually safe to drive. Have the sensor checked at your next service.'],
    P0138: ['Oxygen sensor high (bank 1, sensor 2)', 'low', 'The oxygen sensor behind the catalytic converter on bank 1 is reading high.', 'Usually safe to drive. Have the sensor checked at your next service.'],
    P0151: ['Oxygen sensor low (bank 2, sensor 1)', 'soon', 'The oxygen sensor in front of the catalytic converter on bank 2 is reading low.', 'A shop can test the sensor and look for exhaust or fuel problems.'],
    P0153: ['Oxygen sensor slow (bank 2, sensor 1)', 'soon', 'The oxygen sensor on bank 2 is responding slowly. Old sensors do this.', 'Have the sensor tested.'],
    P0171: ['Engine running lean (bank 1)', 'soon', 'The engine is getting too much air or too little fuel on one side (bank 1).', 'Common causes are a vacuum or air intake leak, a dirty air flow sensor, or a weak fuel pump. Have it checked soon, a lean engine can run hot.'],
    P0172: ['Engine running rich (bank 1)', 'soon', 'The engine is getting too much fuel or too little air on bank 1.', 'Common causes are a leaking injector, a dirty air filter, or a bad sensor. Have it checked soon. It wastes fuel and can damage the catalytic converter.'],
    P0174: ['Engine running lean (bank 2)', 'soon', 'The engine is getting too much air or too little fuel on the other side (bank 2).', 'When both P0171 and P0174 show up, look for a leak in the air intake or a dirty air flow sensor first. Have it checked soon.'],
    P0175: ['Engine running rich (bank 2)', 'soon', 'The engine is getting too much fuel or too little air on bank 2.', 'Have it checked soon. It wastes fuel and can damage the catalytic converter.'],
    P0217: ['Engine overheating', 'urgent', 'The computer has seen the engine get too hot.', 'Pull over somewhere safe and let the engine cool. Do not open the radiator cap while hot. Check coolant level and get help before driving far.'],
    P0300: ['Random misfire', 'soon', 'The engine is skipping fires in more than one cylinder, so it may shake, hesitate or feel weak.', 'Worn spark plugs and ignition coils are the usual cause.' + FLASH + PLUGS],
    P0316: ['Misfire right after starting', 'soon', 'The engine misfired during the first seconds after start up.', 'Have the spark plugs, coils and fuel pressure checked.' + FLASH],
    P0325: ['Knock sensor problem (bank 1)', 'soon', 'The sensor that listens for engine knock is not giving a good signal.', 'Have the sensor and its wiring checked. Avoid heavy loads until then.'],
    P0335: ['Crankshaft position sensor problem', 'urgent', 'The sensor that tells the computer how fast the engine spins is not working properly. The engine can stall or refuse to start.', 'Get it checked soon. Be ready for the engine to stall while driving.'],
    P0340: ['Camshaft position sensor problem', 'soon', 'The sensor that tells the computer where the camshaft is not working properly. It can cause hard starting or stalling.', 'Have the sensor and its wiring checked soon.'],
    P0351: ['Ignition coil 1 circuit problem', 'soon', 'The ignition coil for cylinder 1 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0352: ['Ignition coil 2 circuit problem', 'soon', 'The ignition coil for cylinder 2 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0353: ['Ignition coil 3 circuit problem', 'soon', 'The ignition coil for cylinder 3 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0354: ['Ignition coil 4 circuit problem', 'soon', 'The ignition coil for cylinder 4 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0355: ['Ignition coil 5 circuit problem', 'soon', 'The ignition coil for cylinder 5 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0356: ['Ignition coil 6 circuit problem', 'soon', 'The ignition coil for cylinder 6 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0357: ['Ignition coil 7 circuit problem', 'soon', 'The ignition coil for cylinder 7 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0358: ['Ignition coil 8 circuit problem', 'soon', 'The ignition coil for cylinder 8 is not working properly.', 'Replace the coil. When one coil fails, the others are often old too.'],
    P0420: ['Catalytic converter not working well (bank 1)', 'low', 'The exhaust cleaner on bank 1 is not cleaning as well as it should. Old age is common, but a misfire or bad oxygen sensor can cause it.', 'Safe to drive for now. Fix any misfire or lean codes first, then have the oxygen sensors and converter checked.'],
    P0430: ['Catalytic converter not working well (bank 2)', 'low', 'The exhaust cleaner on bank 2 is not cleaning as well as it should.', 'Safe to drive for now. Fix any misfire or lean codes first, then have the oxygen sensors and converter checked.'],
    P0440: ['Fuel vapor system problem', 'low', 'The system that traps fuel vapor has a problem or a leak.', 'Check that the gas cap is tight and the seal is not cracked. If the light stays on, have the vapor system smoke tested.'],
    P0441: ['Fuel vapor purge flow wrong', 'low', 'The fuel vapor system is not flowing the way the computer expects.', 'Usually a purge valve problem. Safe to drive, but have it checked at your next service.'],
    P0442: ['Small fuel vapor leak', 'low', 'The car found a small leak in the fuel vapor system. A loose or worn gas cap is the most common cause.', 'Tighten the gas cap until it clicks. If the light does not go out after a few days of driving, replace the cap or have the system smoke tested.'],
    P0443: ['Fuel vapor purge valve circuit problem', 'low', 'The valve that sends fuel vapor into the engine is not working electrically.', 'Safe to drive. Have the purge valve checked.'],
    P0446: ['Fuel vapor vent problem', 'low', 'The vent part of the fuel vapor system is blocked or not working.', 'Safe to drive, but fueling can be slow or the pump may click off early. Have the vent valve checked.'],
    P0449: ['Fuel vapor vent valve circuit problem', 'low', 'The vent valve for the fuel vapor system is not working electrically.', 'Safe to drive. Have the vent valve checked.'],
    P0455: ['Large fuel vapor leak', 'low', 'The car found a big leak in the fuel vapor system. The usual cause is a gas cap that is missing, loose or worn.', 'Check that the gas cap is on and clicks tight. Replace it if the seal looks cracked. If the light stays on, have the system smoke tested.'],
    P0456: ['Very small fuel vapor leak', 'low', 'The car found a tiny leak in the fuel vapor system. A gas cap or a small hose crack can cause it.', 'Tighten the gas cap until it clicks and drive normally. If the light returns, have the system smoke tested.'],
    P0457: ['Gas cap loose or missing', 'low', 'The car thinks the fuel cap is off or loose.', 'Tighten the gas cap until it clicks. The light should go out after some driving.'],
    P0480: ['Cooling fan control problem', 'soon', 'The electric fan that cools the engine is not controlled properly.', 'Watch the temperature gauge in traffic. Have the fan and relay checked soon.'],
    P0500: ['Speed sensor problem', 'soon', 'The computer is not getting a good vehicle speed signal.', 'The speedometer or shifting may act up. Have it checked soon.'],
    P0505: ['Idle speed control problem', 'low', 'The engine is not holding a steady idle.', 'A dirty throttle body is a common cause. Have it cleaned or checked.'],
    P0507: ['Idle speed too high', 'low', 'The engine idles faster than the computer wants.', 'Check for an air leak after the throttle and have the throttle body cleaned.'],
    P0520: ['Oil pressure sensor problem', 'soon', 'The oil pressure sensor or its wiring is not working properly.', 'Check the oil level now. If the oil pressure light or gauge shows low pressure, stop the engine and get help.'],
    P0524: ['Oil pressure too low', 'urgent', 'The engine oil pressure is reported as too low. That can destroy an engine quickly.', 'Stop driving and check the oil level. Do not drive on until the oil level and pressure are checked.'],
    P0562: ['System voltage low', 'soon', 'The electrical system voltage is lower than normal. The battery or alternator may be weak.', 'Have the battery and alternator tested soon, a failing alternator can leave you stranded.'],
    P0563: ['System voltage high', 'soon', 'The electrical system voltage is higher than normal. The alternator may be overcharging.', 'Have the charging system tested soon. Too much voltage can damage electronics.'],
    P0603: ['Engine computer memory problem', 'soon', 'The engine computer has a problem keeping its stored settings.', 'Check the battery and its connections first. If it comes back, the computer may need service.'],
    P0605: ['Engine computer program memory problem', 'soon', 'The engine computer found an error in its built in program.', 'Have it checked by a shop that can test or update the computer.'],
    P0606: ['Engine computer processor problem', 'soon', 'The engine computer found an error in its own processor check.', 'Have it checked by a shop that can test or update the computer.'],
    P0700: ['Transmission warning', 'soon', 'The transmission computer has set its own code. This code only says the transmission has a problem.', 'Read the transmission codes with a scanner that can talk to the transmission, and have it checked soon.'],
    P0720: ['Output speed sensor problem', 'soon', 'The transmission output speed sensor is not giving a good signal.', 'Shifts may feel odd. Have it checked soon.'],
    P0741: ['Torque converter clutch stuck off', 'soon', 'The torque converter is not locking up the way it should.', 'Fuel economy can drop and the transmission can run warm. Have it checked soon.'],
    P1000: ['Self-tests not finished yet', 'low', 'The car has not finished its self-checks since the battery was disconnected or codes were cleared.', 'Nothing is wrong. Drive normally for a few days, then check again.'],
    P1450: ['Fuel tank vacuum problem', 'low', 'The fuel tank is under more vacuum than expected.', 'Check the gas cap and the vapor vent. Safe to drive.'],
    U0073: ['Computer network problem', 'soon', 'The car\'s computer network (CAN bus) is reporting a failure.', 'Check the battery and its connections. A shop will need to trace which module is causing it.'],
    U0100: ['Lost contact with the engine computer', 'soon', 'Another module in the car could not talk to the engine computer.', 'Check the battery connections and fuses. A shop will need to trace the wiring or the computer.'],
    U0101: ['Lost contact with the transmission computer', 'soon', 'Another module could not talk to the transmission computer.', 'Check the battery connections and fuses. A shop will need to trace the wiring or the computer.'],
    U0121: ['Lost contact with the ABS module', 'soon', 'Another module could not talk to the anti-lock brake (ABS) module.', 'Your normal brakes still work, but ABS and traction control may be off. Have it checked soon.'],
    U0140: ['Lost contact with the body control module', 'soon', 'Another module could not talk to the body control module that runs lights, locks and similar items.', 'Check the battery connections. A shop will need to trace the cause.'],
    U0155: ['Lost contact with the instrument cluster', 'soon', 'Another module could not talk to the gauge cluster.', 'Gauges or warning lights may act up. Have it checked.'],
    C0035: ['Left front wheel speed sensor problem', 'soon', 'The ABS module is not getting a good signal from the front left wheel speed sensor.', 'Normal brakes still work. ABS and traction control may be off. Have the sensor and wiring checked.'],
    C0040: ['Right front wheel speed sensor problem', 'soon', 'The ABS module is not getting a good signal from the front right wheel speed sensor.', 'Normal brakes still work. ABS and traction control may be off. Have the sensor and wiring checked.'],
    C0045: ['Left rear wheel speed sensor problem', 'soon', 'The ABS module is not getting a good signal from the rear left wheel speed sensor.', 'Normal brakes still work. ABS and traction control may be off. Have the sensor and wiring checked.'],
    C0050: ['Right rear wheel speed sensor problem', 'soon', 'The ABS module is not getting a good signal from the rear right wheel speed sensor.', 'Normal brakes still work. ABS and traction control may be off. Have the sensor and wiring checked.']
  };

  const FAMILY = [
    [/^P030[1-8]$/, 'Misfire in one cylinder', 'soon', 'One cylinder is not firing well, so the engine may shake or feel weak.', 'On this engine a spark plug or ignition coil on that cylinder is a common cause.' + FLASH + PLUGS],
    [/^P01[0-9A-F]{2}$/, 'Fuel, air or sensor reading', 'soon', 'A sensor that measures air, fuel or temperature is reading outside what is expected.', 'Have the sensor and its wiring checked.'],
    [/^P02[0-9A-F]{2}$/, 'Fuel injector or fuel control', 'soon', 'The fuel injectors or fuel control have a problem.', 'Have it checked soon.'],
    [/^P03[0-9A-F]{2}$/, 'Ignition or timing sensor', 'soon', 'The ignition system or the sensors that watch engine rotation have a problem.', 'Have it checked soon.'],
    [/^P04[0-9A-F]{2}$/, 'Emissions control', 'low', 'A part that keeps the exhaust or fuel vapor clean has a problem.', 'Usually safe to drive. Check the gas cap, then have it looked at.'],
    [/^P05[0-9A-F]{2}$/, 'Speed, idle or electrical supply', 'soon', 'A speed, idle control or power supply problem was found.', 'Have it checked soon.'],
    [/^P06[0-9A-F]{2}$/, 'Engine computer problem', 'soon', 'The engine computer found a problem in itself or its outputs.', 'Check battery connections, then have it checked.'],
    [/^P0[789][0-9A-F]{2}$/, 'Transmission problem', 'soon', 'The transmission has a problem.', 'Have the transmission checked soon, driving on can make it worse.'],
    [/^P0[0-9A-F]{3}$/, 'Engine or emissions code', 'soon', 'A standard engine or emissions code that this page has no plain English note for yet.', 'Write the code down and share this report so it can be looked up for a 2010 Navigator.'],
    [/^P[13][0-9A-F]{3}$/, 'Ford specific engine code', 'soon', 'A code defined by Ford for this model. This page has no plain English note for it yet.', 'Write the code down and share this report so it can be looked up for a 2010 Navigator.'],
    [/^P2[0-9A-F]{3}$/, 'Engine or emissions code', 'soon', 'A standard engine or emissions code that this page has no plain English note for yet.', 'Write the code down and share this report so it can be looked up.'],
    [/^B/, 'Body or comfort system code', 'soon', 'A problem in a body system such as airbags, doors, seats, lights or the air suspension. This page has no plain English note for it yet.', 'If an airbag or seat belt warning light is on, treat it as important. Share this report so it can be looked up.'],
    [/^C/, 'Brakes, steering or suspension code', 'soon', 'A problem in brakes, steering, traction control or the suspension. This page has no plain English note for it yet.', 'If the brake warning light is on or the pedal feels odd, do not keep driving. Otherwise share this report so it can be looked up.'],
    [/^U/, 'Modules not talking to each other', 'soon', 'Two computers in the car cannot talk to each other. Weak batteries and loose connectors are common causes.', 'Check the battery connections, then have a shop trace the wiring.']
  ];

  const URGENCY = {
    urgent: { label: 'Urgent', tone: 'bad', icon: 'warn', long: 'Stop driving soon and get help.' },
    soon: { label: 'Fix soon', tone: 'warn', icon: 'info', long: 'Get it checked in the next week or two.' },
    low: { label: 'Can wait', tone: 'ok', icon: 'check', long: 'Safe to drive. Fix it when it suits you.' }
  };

  function explain(code, desc, hint) {
    const c = String(code || '').toUpperCase();
    const known = DTC[c];
    if (known) return { code: c, name: known[0], urgency: known[1], means: known[2], todo: known[3], known: true };
    const generic = 'Write the code down and share this report so it can be looked up for a 2010 Navigator.';
    for (let i = 0; i < FAMILY.length; i++) {
      if (FAMILY[i][0].test(c)) {
        const f = FAMILY[i];
        const own = desc || hint;
        return { code: c, name: own ? String(own) : f[1], urgency: f[2], means: f[3], todo: f[4] || generic, known: false };
      }
    }
    return { code: c, name: desc || hint || 'Unknown code', urgency: 'soon', means: 'This page has no plain English note for this code yet.', todo: generic, known: false };
  }

  // ---------- live gauges ----------
  const NAMES = {
    speed: 'Speed', rpm: 'Engine RPM', coolant: 'Coolant temp', battery: 'Battery / module voltage',
    load: 'Engine load', throttle: 'Throttle', fuel: 'Fuel level', intake: 'Intake air temp',
    ltrim1: 'Long fuel trim B1', ltrim2: 'Long fuel trim B2', maf: 'Air flow (MAF)'
  };
  const PID_BY_NAME = {
    'Engine load': '0104', 'Coolant temp': '0105', 'Long fuel trim B1': '0107', 'Long fuel trim B2': '0109',
    'Engine RPM': '010C', 'Speed': '010D', 'Intake air temp': '010F', 'Air flow (MAF)': '0110', 'Throttle': '0111',
    'Fuel level': '012F', 'Battery / module voltage': '0142'
  };
  const TILES = [
    { key: NAMES.coolant, label: 'Coolant temperature', dec: 0, judge: v => v < 120 ? ['Warming up', 'idle'] : v <= 230 ? ['Normal', 'ok'] : v <= 245 ? ['Running hot', 'warn'] : ['Too hot, stop driving', 'bad'] },
    { key: NAMES.battery, label: 'Battery voltage', dec: 1, judge: v => v < 11.8 ? ['Low', 'bad'] : v < 12.4 ? ['A bit weak', 'warn'] : v <= 15 ? ['Normal', 'ok'] : ['High', 'warn'] },
    { key: NAMES.load, label: 'Engine load', dec: 0 },
    { key: NAMES.throttle, label: 'Throttle opening', dec: 0 },
    { key: NAMES.fuel, label: 'Fuel level', dec: 0, judge: v => v < 12 ? ['Low', 'warn'] : ['OK', 'ok'] },
    { key: NAMES.intake, label: 'Intake air temperature', dec: 0 },
    { key: NAMES.ltrim1, label: 'Fuel trim, bank 1', dec: 1, judge: v => Math.abs(v) >= 15 ? ['Far from normal', 'warn'] : ['Near normal', 'ok'] },
    { key: NAMES.ltrim2, label: 'Fuel trim, bank 2', dec: 1, judge: v => Math.abs(v) >= 15 ? ['Far from normal', 'warn'] : ['Near normal', 'ok'] },
    { key: NAMES.maf, label: 'Air flow', dec: 1 }
  ];

  function fmtReading(x) {
    if (!x || typeof x.value !== 'number') return 'n/a';
    return fmtNum(x.value, Math.abs(x.value) < 100 && x.value % 1 ? 1 : 0) + (x.unit ? ' ' + x.unit : '');
  }
  function fmtNum(v, dec) {
    if (typeof v !== 'number' || !isFinite(v)) return 'n/a';
    return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function makeDial(cfg) {
    // 240 degree sweep. 0 degrees is straight up.
    const C = 85, R = 72, SPAN = 240, START = -120;
    const pt = (deg, r) => [C + r * Math.sin(deg * Math.PI / 180), C - r * Math.cos(deg * Math.PI / 180)];
    const arc = (a0, a1, r) => {
      const p0 = pt(a0, r), p1 = pt(a1, r);
      return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
    };
    const toDeg = v => START + SPAN * Math.min(1, Math.max(0, (v - cfg.min) / (cfg.max - cfg.min)));
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 170 134');
    svg.setAttribute('class', 'dial-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', cfg.label + ': no reading');
    const mk = (tag, attrs, text) => {
      const n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(k => n.setAttribute(k, attrs[k]));
      if (text !== undefined) n.textContent = text;
      svg.appendChild(n);
      return n;
    };
    mk('path', { d: arc(START, START + SPAN, R), class: 'dial-track' });
    if (cfg.redFrom !== undefined) mk('path', { d: arc(toDeg(cfg.redFrom), START + SPAN, R), class: 'dial-red' });
    for (let v = cfg.min; v <= cfg.max + 1e-9; v += cfg.step) {
      const a = toDeg(v), p0 = pt(a, R - 8), p1 = pt(a, R - 15), tp = pt(a, R - 27);
      mk('line', { x1: p0[0].toFixed(2), y1: p0[1].toFixed(2), x2: p1[0].toFixed(2), y2: p1[1].toFixed(2), class: 'dial-tick' });
      mk('text', { x: tp[0].toFixed(2), y: (tp[1] + 5).toFixed(2), class: 'dial-num', 'text-anchor': 'middle' }, String(v / (cfg.divide || 1)));
    }
    const needle = mk('g', { class: 'dial-needle' });
    needle.style.transformOrigin = C + 'px ' + C + 'px';
    needle.style.transform = 'rotate(' + START + 'deg)';
    const ln = document.createElementNS(NS, 'line');
    ln.setAttribute('x1', C); ln.setAttribute('y1', C + 6); ln.setAttribute('x2', C); ln.setAttribute('y2', C - (R - 10));
    ln.setAttribute('class', 'dial-pointer');
    needle.appendChild(ln);
    mk('circle', { cx: C, cy: C, r: 6, class: 'dial-hub' });

    const valueEl = el('span', { class: 'dial-value', text: 'Off' });
    const unitEl = el('span', { class: 'dial-unit', text: cfg.unit });
    const root = el('div', { class: 'dial' }, el('h3', { text: cfg.label }), svg, el('p', { class: 'dial-read' }, valueEl, ' ', unitEl));
    return {
      root,
      set(v) {
        if (typeof v !== 'number' || !isFinite(v)) {
          valueEl.textContent = 'n/a';
          needle.style.transform = 'rotate(' + START + 'deg)';
          svg.setAttribute('aria-label', cfg.label + ': no reading');
          return;
        }
        valueEl.textContent = fmtNum(v, 0);
        needle.style.transform = 'rotate(' + toDeg(v).toFixed(1) + 'deg)';
        svg.setAttribute('aria-label', cfg.label + ': ' + fmtNum(v, 0) + ' ' + cfg.unit);
      },
      reset() { valueEl.textContent = 'Off'; needle.style.transform = 'rotate(' + START + 'deg)'; svg.setAttribute('aria-label', cfg.label + ': off'); }
    };
  }

  // ---------- state ----------
  const S = {
    mode: 'real',            // 'real' or 'demo'
    scenario: 'codes',
    adapter: null,
    phase: 'idle',           // idle | connecting | connected | scanning | done | error
    errorWhere: null,        // 'connect' | 'scan'
    connected: false,
    deviceName: '',
    statusMessage: '',
    progress: null,          // {label, pct}
    result: null,
    resultTime: null,
    error: '',
    notice: '',
    view: 'connect',
    live: false,
    liveValues: null,
    liveSeen: false,
    shared: false,
    logLines: [],
    includeVin: false,
    includeLog: false,
    liveError: ''
  };

  const hasBluetooth = () => !!(typeof navigator !== 'undefined' && navigator.bluetooth);

  function userMessage(e, fallback) {
    if (e && typeof e.userMessage === 'string' && e.userMessage) return e.userMessage;
    return fallback;
  }

  function addLog(s) {
    S.logLines.push(String(s));
    if (S.logLines.length > 400) S.logLines.shift();
    const box = $('logBox');
    if (box) { box.textContent = S.logLines.join('\n'); box.scrollTop = box.scrollHeight; }
  }

  // ---------- adapter wiring ----------
  function demoSpeed() { return typeof window.NAVLINK_DEMO_SPEED === 'number' ? window.NAVLINK_DEMO_SPEED : 1; }

  function attach(adapter) {
    adapter.on('log', addLog);
    adapter.on('status', s => {
      if (!s) return;
      S.statusMessage = s.message || '';
      if (S.phase === 'connecting') renderHero();
      if (s.state === 'error' && S.live) {
        S.live = false; S.liveError = s.message || 'The car stopped answering, so live gauges stopped.';
        renderGaugesState();
      }
    });
    adapter.on('progress', p => {
      if (!p) return;
      S.progress = { label: String(p.label || ''), pct: Math.max(0, Math.min(100, Number(p.pct) || 0)) };
      if (S.phase === 'scanning') renderHero();
    });
    adapter.on('disconnect', d => {
      if (S.adapter !== adapter || (d && d.expected)) return;
      stopLiveQuiet();
      const was = S.connected;
      S.connected = false;
      if (S.phase === 'connected' || S.phase === 'done' || S.phase === 'scanning') {
        if (S.phase !== 'done') S.phase = 'idle';
        if (was) S.notice = 'The scanner disconnected. Make sure it is still plugged in, then connect again.';
      }
      render();
    });
    return adapter;
  }

  function makeAdapter() {
    if (S.mode === 'demo') {
      return attach(window.NavLink.createDemoAdapter({ scenario: S.scenario, speed: demoSpeed() }));
    }
    const NL = window.NavLink;
    if (!NL || typeof NL.createAdapter !== 'function') return null;
    return attach(NL.createAdapter({ bluetooth: navigator.bluetooth, onLog: addLog }));
  }

  async function doConnect() {
    if (S.phase === 'connecting' || S.phase === 'scanning') return;
    S.error = ''; S.notice = ''; S.errorWhere = null;
    if (S.mode === 'real' && !hasBluetooth()) { render(); return; }
    if (!S.adapter) S.adapter = makeAdapter();
    if (!S.adapter) {
      S.phase = 'error'; S.errorWhere = 'connect';
      S.error = 'The scanner part of this page did not load. Reload the page, or try the demo.';
      render();
      return;
    }
    S.phase = 'connecting'; S.statusMessage = ''; render();
    try {
      const info = await S.adapter.connect();
      S.connected = true;
      S.deviceName = (info && info.deviceName) ? String(info.deviceName) : 'your scanner';
      S.phase = 'connected';
      render();
      setView('check');
    } catch (e) {
      S.connected = false;
      S.phase = 'error'; S.errorWhere = 'connect';
      S.error = userMessage(e, 'The scanner did not connect. Check the help page for things to try.');
      addLog('Connect problem: ' + (e && e.message ? e.message : e));
      render();
    }
  }

  async function doScan() {
    if (!S.adapter || !S.connected) { doConnect(); return; }
    if (S.phase === 'scanning') return;
    await stopLive();
    S.error = ''; S.notice = ''; S.errorWhere = null; S.progress = { label: 'Starting', pct: 2 };
    S.phase = 'scanning'; S.shared = false; render();
    setView('check');
    try {
      const r = await S.adapter.runScan();
      S.result = normalizeResult(r);
      S.resultTime = new Date();
      S.phase = 'done';
    } catch (e) {
      if (e && e.code === 'CANCELLED') {
        S.phase = S.connected ? 'connected' : 'idle'; S.notice = ''; S.progress = null;
        render();
        return;
      }
      S.phase = 'error'; S.errorWhere = 'scan';
      S.error = userMessage(e, 'The check did not finish. Make sure the key is ON and the scanner is plugged in, then try again.');
      addLog('Scan problem: ' + (e && e.message ? e.message : e));
    }
    render();
  }

  async function doDisconnect() {
    await stopLive();
    try { if (S.adapter) await S.adapter.disconnect(); } catch (e) { addLog('Disconnect problem: ' + (e && e.message)); }
    S.connected = false; S.phase = 'idle'; S.notice = '';
    render();
  }

  function normalizeResult(r) {
    const list = a => (Array.isArray(a) ? a : []).map(x => typeof x === 'string' ? { code: x } : x).filter(x => x && x.code);
    r = r || {};
    return {
      vin: typeof r.vin === 'string' && r.vin ? r.vin : null,
      stored: list(r.stored), pending: list(r.pending), permanent: list(r.permanent),
      milOn: typeof r.milOn === 'boolean' ? r.milOn : null,
      dtcCount: typeof r.dtcCount === 'number' ? r.dtcCount : null,
      readiness: r.readiness && typeof r.readiness === 'object' ? r.readiness : null,
      freezeFrame: r.freezeFrame && typeof r.freezeFrame === 'object' && r.freezeFrame.values && typeof r.freezeFrame.values === 'object' ? r.freezeFrame : null,
      live: Array.isArray(r.live) ? r.live.filter(x => x && typeof x.value === 'number') : [],
      warnings: Array.isArray(r.warnings) ? r.warnings.map(String) : []
    };
  }

  // ---------- live gauges control ----------
  let dials = null;
  let tileEls = null;

  function buildGauges() {
    if (dials) return;
    dials = {
      speed: makeDial({ label: 'Speed', unit: 'mph', min: 0, max: 100, step: 20 }),
      rpm: makeDial({ label: 'Engine speed', unit: 'rpm', min: 0, max: 6000, step: 1000, divide: 1000, redFrom: 5200 })
    };
    $('dials').append(dials.speed.root, dials.rpm.root);
    tileEls = {};
    const wrap = $('tiles');
    TILES.forEach(t => {
      const v = el('span', { class: 'tile-value', text: 'Off' });
      const u = el('span', { class: 'tile-unit' });
      const note = el('p', { class: 'tile-note', text: '' });
      const node = el('div', { class: 'tile' }, el('h3', { text: t.label }), el('p', { class: 'tile-read' }, v, ' ', u), note);
      wrap.append(node);
      tileEls[t.key] = { node, v, u, note, cfg: t };
    });
  }

  function resetGauges() {
    if (!dials) return;
    dials.speed.reset(); dials.rpm.reset();
    TILES.forEach(t => {
      const e = tileEls[t.key];
      e.v.textContent = 'Off'; e.u.textContent = ''; e.note.textContent = ''; e.node.removeAttribute('data-tone');
    });
  }

  function onLive(values) {
    if (!values) return;
    S.liveValues = values; S.liveSeen = true;
    const get = k => { const x = values[k]; return x && typeof x.value === 'number' ? x.value : null; };
    dials.speed.set(get(NAMES.speed));
    dials.rpm.set(get(NAMES.rpm));
    TILES.forEach(t => {
      const e = tileEls[t.key];
      const x = values[t.key];
      if (!x || typeof x.value !== 'number') { e.v.textContent = 'n/a'; e.u.textContent = ''; e.note.textContent = 'Not reported by this car'; e.node.removeAttribute('data-tone'); return; }
      e.v.textContent = fmtNum(x.value, t.dec);
      e.u.textContent = x.unit ? String(x.unit) : '';
      if (t.judge) { const j = t.judge(x.value); e.note.textContent = j[0]; e.node.setAttribute('data-tone', j[1]); }
      else { e.note.textContent = ''; e.node.removeAttribute('data-tone'); }
    });
  }

  async function startLive() {
    if (!S.adapter || !S.connected || S.phase === 'scanning') return;
    buildGauges();
    try {
      S.liveError = '';
      S.live = true; renderGaugesState();
      const pids = Object.keys(PID_BY_NAME).map(k => PID_BY_NAME[k]);
      await S.adapter.startLive(pids, onLive);
    } catch (e) {
      S.live = false;
      S.liveError = userMessage(e, 'Live gauges could not start. Check the connection and try again.');
      addLog('Live problem: ' + (e && e.message ? e.message : e));
    }
    renderGaugesState();
  }
  async function stopLive() {
    if (!S.live) return;
    S.live = false;
    try { if (S.adapter) await S.adapter.stopLive(); } catch (e) { addLog('Stop live problem: ' + (e && e.message)); }
    renderGaugesState();
  }
  function stopLiveQuiet() { if (S.live) { S.live = false; try { S.adapter && S.adapter.stopLive(); } catch (e) { /* ignore */ } } }

  // ---------- severity + hero ----------
  function allCodes(r) {
    const seen = [];
    ['stored', 'pending', 'permanent'].forEach(k => r[k].forEach(c => { if (seen.indexOf(c.code) < 0) seen.push(c.code); }));
    return seen;
  }
  function summarize(r) {
    const codes = allCodes(r);
    const info = {};
    ['stored', 'pending', 'permanent'].forEach(k => r[k].forEach(c => { info[c.code] = explain(c.code, c.desc, c.hint); }));
    const urgent = codes.filter(c => info[c].urgency === 'urgent').length;
    if (!codes.length) {
      return { tone: 'ok', title: 'No trouble codes found', text: r.milOn ? 'The car reports the check engine light as on, but no codes were stored. Share the report so it can be looked at.' : 'The check engine light is off and the car has no codes saved. You are good to go.', total: 0, urgent: 0 };
    }
    const n = codes.length;
    const title = n + (n === 1 ? ' problem found' : ' problems found');
    const tone = urgent ? 'bad' : 'warn';
    let text = r.milOn ? 'The check engine light is on. ' : (r.milOn === false ? 'The check engine light is off, but the car has saved codes. ' : '');
    text += urgent ? (urgent === 1 ? 'One of them is urgent.' : urgent + ' of them are urgent.') + ' Read the details below.' : 'Here is what each code means and what to do.';
    return { tone, title, text, total: n, urgent };
  }

  function heroSpec() {
    const p = S.phase;
    if (S.mode === 'real' && !hasBluetooth() && !S.connected) {
      return { tone: 'bad', icon: 'bluetooth', title: 'Bluetooth is not available', text: 'Open this page in Chrome on an Android phone or tablet. You can still look around with fake data.', primary: { label: 'Try demo with fake data', act: () => startDemo('codes') }, secondary: { label: 'Open help', act: () => setView('help') } };
    }
    if (p === 'connecting') {
      return { tone: 'work', icon: 'bluetooth', title: 'Connecting', text: S.mode === 'demo' ? (S.statusMessage || 'Setting up the demo scanner') : (S.statusMessage && S.statusMessage !== 'Connecting' ? S.statusMessage + '. If a list pops up, pick your scanner.' : 'If a list pops up, pick your scanner.'), busy: true };
    }
    if (p === 'scanning') {
      return { tone: 'work', icon: 'engine', title: 'Checking your car', text: 'This takes about 30 seconds. Keep the key on and the scanner plugged in.', progress: S.progress || { label: 'Starting', pct: 2 }, secondary: { label: 'Stop the check', act: () => { try { S.adapter.cancel(); } catch (e) { /* ignore */ } } } };
    }
    if (p === 'error') {
      if (S.errorWhere === 'scan') {
        return { tone: 'bad', icon: 'x', title: 'The check did not finish', text: S.error, primary: S.connected ? { label: 'Try again', act: doScan } : { label: 'Connect again', act: doConnect }, secondary: { label: 'Open help', act: () => setView('help') } };
      }
      return { tone: 'bad', icon: 'x', title: 'Could not connect', text: S.error, primary: { label: 'Try again', act: doConnect }, secondary: { label: 'Open help', act: () => setView('help') } };
    }
    if (p === 'done' && S.result) {
      const sm = summarize(S.result);
      return { tone: sm.tone, icon: sm.tone === 'ok' ? 'check' : (sm.tone === 'bad' ? 'warn' : 'engine'), title: sm.title, text: sm.text, primary: S.view === 'share' ? (navigator.share ? { label: 'Share report', act: doShare } : { label: 'Copy report', act: doCopy }) : { label: 'Share this report', act: () => setView('share') }, secondary: S.connected ? { label: 'Check again', act: doScan } : { label: 'Connect again', act: doConnect }, note: S.notice };
    }
    if (p === 'connected' || (S.connected && p !== 'idle')) {
      return { tone: 'ok', icon: 'check', title: 'Scanner connected', text: 'Connected to ' + (S.deviceName || 'your scanner') + '. Next, check your car for trouble codes. It only looks and changes nothing.', primary: { label: 'Check my car', act: doScan }, secondary: { label: 'Disconnect', act: doDisconnect } };
    }
    // idle
    const text = S.notice || (S.mode === 'demo' ? 'This is a demo. Tap the button to connect to a pretend scanner.' : 'Plug the scanner into the car, turn the key to ON, then tap the button.');
    return { tone: S.notice ? 'warn' : 'idle', icon: 'bluetooth', title: S.notice ? 'Scanner disconnected' : 'Not connected', text, primary: { label: S.mode === 'demo' ? 'Connect to demo scanner' : 'Connect to scanner', act: doConnect } };
  }

  function renderHero() {
    const h = heroSpec();
    const hero = $('hero');
    hero.setAttribute('data-tone', h.tone);
    const lamp = clear($('lampIcon'));
    lamp.append(icon(h.icon));
    $('heroTitle').textContent = h.title;
    $('heroText').textContent = h.text || '';
    const prog = $('heroProgress');
    if (h.progress) {
      prog.hidden = false;
      $('heroProgressBar').style.transform = 'scaleX(' + (h.progress.pct / 100).toFixed(3) + ')';
      prog.setAttribute('aria-valuenow', String(Math.round(h.progress.pct)));
      $('heroStep').textContent = h.progress.label;
    } else { prog.hidden = true; $('heroStep').textContent = ''; }
    hero.setAttribute('aria-busy', h.busy || h.progress ? 'true' : 'false');
    const pb = $('primaryBtn'), sb = $('secondaryBtn');
    if (h.primary) { pb.hidden = false; pb.textContent = h.primary.label; pb.onclick = h.primary.act; } else { pb.hidden = true; pb.onclick = null; }
    if (h.secondary) { sb.hidden = false; sb.textContent = h.secondary.label; sb.onclick = h.secondary.act; } else { sb.hidden = true; sb.onclick = null; }
    $('heroNote').hidden = true;
    const key = h.tone + '|' + h.title;
    if (renderHero.last !== key) { $('announcer').textContent = h.title + '. ' + (h.text || ''); renderHero.last = key; }
  }

  // ---------- results ----------
  function codeItem(c, openIt) {
    const x = explain(c.code, c.desc, c.hint);
    const u = URGENCY[x.urgency];
    const sum = el('summary', { class: 'dtc-sum' },
      el('span', { class: 'dtc-code', text: x.code }),
      el('span', { class: 'dtc-name', text: x.name }),
      el('span', { class: 'dtc-urg', 'data-tone': u.tone }, icon(u.icon), el('span', { text: u.label }))
    );
    const body = el('dl', { class: 'dtc-body' },
      el('dt', { text: 'What it means' }), el('dd', { text: x.means }),
      el('dt', { text: 'How urgent' }), el('dd', { text: u.label + '. ' + u.long }),
      el('dt', { text: 'What to do' }), el('dd', { text: x.todo })
    );
    const d = el('details', { class: 'dtc' }, sum, body);
    if (openIt) d.open = true;
    return d;
  }

  function codeGroup(title, blurb, list, first) {
    const wrap = el('section', { class: 'group' }, el('h2', { text: title + (list.length ? ' (' + list.length + ')' : '') }), el('p', { class: 'muted', text: blurb }));
    if (!list.length) { wrap.append(el('p', { class: 'none', text: 'None' })); return wrap; }
    list.forEach((c, i) => wrap.append(codeItem(c, first && i === 0)));
    return wrap;
  }

  const READY_LABELS = {
    misfire: 'Misfire', fuelSystem: 'Fuel system', components: 'Sensors and parts', catalyst: 'Catalytic converter',
    heatedCatalyst: 'Heated catalytic converter', evap: 'Fuel vapor system', secondaryAir: 'Secondary air',
    acRefrigerant: 'A/C refrigerant', o2Sensor: 'Oxygen sensors', o2SensorHeater: 'Oxygen sensor heaters', egr: 'Exhaust gas recirculation'
  };
  // Returns [label, ready:boolean] rows. Tests the car does not support are left out.
  function readinessRows(rd) {
    const rows = [];
    Object.keys(rd).forEach(k => {
      const v = rd[k];
      if (v === 'ready') rows.push([READY_LABELS[k] || k, true]);
      else if (v === 'not_ready') rows.push([READY_LABELS[k] || k, false]);
    });
    return rows;
  }

  function renderResults() {
    const box = clear($('results'));
    if (!S.result) {
      const wait = S.phase === 'scanning';
      box.append(el('p', { class: 'placeholder', text: wait ? 'Results will appear here in a moment.' : S.phase === 'error' ? 'No results yet. Use the buttons above to try again.' : (S.connected ? 'Tap Check my car and your results will show up here.' : 'Connect to the scanner first. Your results will show up here.') }));
      return;
    }
    const r = S.result;
    const sm = summarize(r);
    const facts = el('dl', { class: 'facts' });
    facts.append(el('dt', { text: 'Check engine light' }), el('dd', { text: r.milOn === null ? 'Could not tell' : (r.milOn ? 'On' : 'Off') }));
    facts.append(el('dt', { text: 'Codes found' }), el('dd', { text: String(sm.total) }));
    if (r.vin) facts.append(el('dt', { text: 'VIN' }), el('dd', { text: r.vin }));
    box.append(el('section', { class: 'group' }, el('h2', { text: 'Summary' }), facts));
    if (r.milOn && allCodes(r).some(c => /^P030/.test(c))) {
      box.append(el('p', { class: 'callout', 'data-tone': 'warn' }, icon('warn'), el('span', { text: 'If the check engine light is flashing while you drive, that means a serious misfire. Slow down, stop safely and get help.' })));
    }
    r.warnings.forEach(w => box.append(el('p', { class: 'callout', 'data-tone': 'warn' }, icon('info'), el('span', { text: w }))));
    box.append(codeGroup('Stored codes', 'Problems the car has saved. These are the ones that turned the light on.', r.stored, true));
    box.append(codeGroup('Pending codes', 'Possible problems the car saw once. They may turn into stored codes.', r.pending, !r.stored.length));
    box.append(codeGroup('Permanent codes', 'Codes the car keeps until it re-tests itself and passes.', r.permanent, false));
    if (r.readiness) {
      const rows = readinessRows(r.readiness);
      if (rows.length) {
        const dl = el('dl', { class: 'facts' });
        rows.forEach(row => dl.append(el('dt', { text: row[0] }), el('dd', { class: 'rd', 'data-tone': row[1] === false ? 'warn' : 'ok' }, icon(row[1] === false ? 'clock' : 'check'), el('span', { text: row[1] === false ? 'Not ready yet' : 'Ready' }))));
        box.append(el('section', { class: 'group' }, el('h2', { text: 'Self-checks' }), el('p', { class: 'muted', text: 'The car runs its own tests while you drive. Not ready is normal after a battery was disconnected or codes were cleared.' }), dl));
      }
    }
    if (r.freezeFrame) {
      const vals = r.freezeFrame.values;
      const keys = Object.keys(vals);
      if (keys.length) {
        const dl = el('dl', { class: 'facts' });
        if (r.freezeFrame.code) dl.append(el('dt', { text: 'Code that saved it' }), el('dd', { text: String(r.freezeFrame.code) }));
        keys.forEach(k => dl.append(el('dt', { text: k }), el('dd', { text: fmtReading(vals[k]) })));
        box.append(el('section', { class: 'group' }, el('h2', { text: 'Snapshot when the problem happened' }), el('p', { class: 'muted', text: 'The car saves these readings at the moment a code was set.' }), dl));
      }
    }
  }

  // ---------- report ----------
  function redactLog(lines) {
    return lines
      .filter(l => !/\b0902\b|49 ?02/i.test(l))
      .map(l => l.replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, '[VIN removed]'));
  }

  function reportText() {
    const L = [];
    const r = S.result;
    L.push('Navigator Link report');
    L.push('Vehicle: 2010 Lincoln Navigator');
    if (S.mode === 'demo') L.push('DEMO DATA: this is made up and did not come from a real car.');
    L.push('Time: ' + (S.resultTime || new Date()).toLocaleString());
    if (S.deviceName) L.push('Scanner: ' + S.deviceName);
    if (S.includeVin && r && r.vin) L.push('VIN: ' + r.vin);
    if (!r) { L.push('', 'No checkup has been run yet.'); return L.join('\n'); }
    L.push('Check engine light: ' + (r.milOn === null ? 'unknown' : (r.milOn ? 'ON' : 'off')));
    const sec = (title, list) => {
      L.push('', title + ': ' + (list.length ? list.length : 'none'));
      list.forEach(c => {
        const x = explain(c.code, c.desc, c.hint);
        L.push('- ' + x.code + ' ' + x.name + ' [' + URGENCY[x.urgency].label + ']');
        L.push('  Means: ' + x.means);
        L.push('  Do: ' + x.todo);
      });
    };
    sec('Stored codes', r.stored); sec('Pending codes', r.pending); sec('Permanent codes', r.permanent);
    if (r.readiness) {
      const rows = readinessRows(r.readiness);
      if (rows.length) { L.push('', 'Self-checks:'); rows.forEach(x => L.push('- ' + x[0] + ': ' + (x[1] === false ? 'not ready yet' : 'ready'))); }
    }
    if (r.freezeFrame) {
      const vals = r.freezeFrame.values, keys = Object.keys(vals);
      if (keys.length) {
        L.push('', 'Snapshot when the problem happened' + (r.freezeFrame.code ? ' (' + r.freezeFrame.code + ')' : '') + ':');
        keys.forEach(k => L.push('- ' + k + ': ' + fmtReading(vals[k])));
      }
    }
    if (r.warnings.length) { L.push('', 'Notes:'); r.warnings.forEach(w => L.push('- ' + w)); }
    if (S.liveSeen && S.liveValues) {
      L.push('', 'Last live readings:');
      Object.keys(S.liveValues).forEach(k => { const v = S.liveValues[k]; if (v && typeof v.value === 'number') L.push('- ' + k + ': ' + v.value.toFixed(1) + (v.unit ? ' ' + v.unit : '')); });
    } else if (r.live && r.live.length) {
      L.push('', 'Live readings during the checkup:');
      r.live.forEach(x => L.push('- ' + x.name + ': ' + x.value.toFixed(1) + (x.unit ? ' ' + x.unit : '')));
    }
    if (S.includeLog && S.logLines.length) { L.push('', 'Technical log:'); redactLog(S.logLines).forEach(l => L.push(l)); }
    return L.join('\n');
  }

  function flash(msg) {
    const f = $('shareFeedback');
    f.textContent = msg;
  }

  function renderShare() {
    const has = !!S.result;
    $('reportBox').value = has ? reportText() : 'Run a checkup first. Your report will be written here.';
    ['shareBtn', 'copyBtn', 'saveBtn'].forEach(id => { $(id).disabled = !has; });
    $('shareNeeds').hidden = has;
    $('vinSwitch').disabled = !has || !(S.result && S.result.vin);
    $('shareBtn').hidden = !(navigator.share);
    $('copyBtn').className = navigator.share ? 'btn quiet' : 'btn primary';
  }

  async function doShare() {
    const text = reportText();
    try {
      const file = typeof File === 'function' ? new File([text], 'navigator-report.txt', { type: 'text/plain' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Navigator Link report' });
      else await navigator.share({ title: 'Navigator Link report', text });
      S.shared = true; flash('Shared.'); renderNav();
    } catch (e) {
      if (e && e.name === 'AbortError') flash('Share cancelled.');
      else flash('Sharing is not available here. Use Copy report instead.');
    }
  }
  async function doCopy() {
    const text = reportText();
    let ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { ok = false; }
    if (!ok) {
      const box = $('reportBox');
      box.focus(); box.select();
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    }
    if (ok) { S.shared = true; flash('Report copied. Paste it into a message.'); renderNav(); }
    else flash('Copy did not work. Press and hold the report text above, then choose Copy.');
  }
  function doSave() {
    const blob = new Blob([reportText()], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: 'navigator-report.txt' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    S.shared = true; flash('Report saved to your downloads.'); renderNav();
  }

  // ---------- help panel ----------
  function renderChecks() {
    const dl = clear($('checks'));
    const rows = [
      ['Bluetooth in this browser', hasBluetooth(), 'Yes', 'No. Use Chrome on Android.'],
      ['Secure page (https)', window.isSecureContext === true, 'Yes', 'No. The address must start with https.'],
      ['Share button', typeof navigator.share === 'function', 'Yes', 'No. Use Copy report instead.']
    ];
    rows.forEach(r => dl.append(el('dt', { text: r[0] }), el('dd', { class: 'rd', 'data-tone': r[1] ? 'ok' : 'warn' }, icon(r[1] ? 'check' : 'warn'), el('span', { text: r[1] ? r[2] : r[3] }))));
  }

  // ---------- navigation + whole-screen render ----------
  const VIEWS = ['connect', 'check', 'share', 'gauges', 'help'];
  const GUIDED = { connect: 1, check: 1, share: 1 };

  function setView(v) {
    if (VIEWS.indexOf(v) < 0) return;
    if (S.view === 'gauges' && v !== 'gauges') stopLive();
    S.view = v;
    VIEWS.forEach(n => { $('view-' + n).hidden = n !== v; });
    $('app').setAttribute('data-view', v);
    $('hero').hidden = !GUIDED[v];
    renderHero();
    if (v === 'share') renderShare();
    if (v === 'help') renderChecks();
    if (v === 'gauges') { buildGauges(); renderGaugesState(); }
    renderNav();
    window.scrollTo(0, 0);
    const h = $('view-' + v).querySelector('h2');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }

  function renderNav() {
    const done = { connect: S.connected, check: !!S.result, share: S.shared };
    document.querySelectorAll('.nav-btn').forEach(b => {
      const v = b.getAttribute('data-view');
      if (v === S.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      const mark = b.querySelector('.nav-done');
      if (mark) mark.hidden = !done[v];
      const hint = b.querySelector('.sr');
      if (hint) hint.textContent = done[v] ? ' (done)' : '';
    });
  }

  function renderGaugesState() {
    const ok = S.connected && S.phase !== 'scanning';
    const btn = $('liveBtn');
    btn.textContent = S.live ? 'Stop live gauges' : 'Start live gauges';
    btn.className = S.live ? 'btn quiet' : 'btn primary';
    btn.disabled = !ok;
    btn.setAttribute('aria-pressed', S.live ? 'true' : 'false');
    $('liveNeeds').hidden = ok;
    $('liveHint').textContent = S.liveError ? S.liveError : S.live ? 'Showing readings from the car, updated about twice a second.' : (S.connected ? 'Start the engine for the most useful readings. Nothing is changed in the car.' : '');
    if (!S.live) resetGaugesIfIdle();
  }
  function resetGaugesIfIdle() { if (dials && !S.liveSeen) resetGauges(); }

  function renderDemoBar() {
    const bar = $('demobar');
    bar.hidden = S.mode !== 'demo';
    document.body.setAttribute('data-mode', S.mode);
    $('demoScenario').value = S.scenario;
  }

  function render() {
    renderDemoBar();
    renderHero();
    renderResults();
    renderNav();
    if (S.view === 'share') renderShare();
    if (S.view === 'gauges') renderGaugesState();
  }

  // ---------- demo mode ----------
  async function startDemo(scenario) {
    await stopLive();
    try { if (S.adapter) await S.adapter.disconnect(); } catch (e) { /* ignore */ }
    resetSession();
    S.mode = 'demo'; S.scenario = scenario || 'codes';
    S.adapter = makeAdapter();
    render();
    setView('connect');
    doConnect();
  }
  async function exitDemo() {
    await stopLive();
    try { if (S.adapter) await S.adapter.disconnect(); } catch (e) { /* ignore */ }
    resetSession();
    S.mode = 'real';
    render();
    setView('connect');
  }
  function resetSession() {
    S.adapter = null; S.phase = 'idle'; S.connected = false; S.deviceName = ''; S.result = null; S.resultTime = null;
    S.error = ''; S.notice = ''; S.errorWhere = null; S.progress = null; S.live = false; S.liveValues = null; S.liveSeen = false; S.liveError = ''; S.shared = false;
    S.logLines = []; $('logBox').textContent = 'Nothing yet.';
    if (dials) resetGauges();
  }
  async function changeScenario(name) {
    if (S.mode !== 'demo') return;
    await startDemoSilent(name);
  }
  async function startDemoSilent(name) { await startDemo(name); }

  // ---------- start up ----------
  function init() {
    document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => setView(b.getAttribute('data-view'))));
    document.querySelectorAll('[data-icon]').forEach(n => n.append(icon(n.getAttribute('data-icon'))));
    $('demoStart').addEventListener('click', () => startDemo('codes'));
    $('demoExit').addEventListener('click', exitDemo);
    $('demoScenario').addEventListener('change', e => changeScenario(e.target.value));
    $('liveBtn').addEventListener('click', () => { if (S.live) stopLive(); else startLive(); });
    $('liveGoConnect').addEventListener('click', () => setView('connect'));
    $('shareGoCheck').addEventListener('click', () => setView('check'));
    $('shareBtn').addEventListener('click', doShare);
    $('copyBtn').addEventListener('click', doCopy);
    $('saveBtn').addEventListener('click', doSave);
    $('vinSwitch').addEventListener('change', e => { S.includeVin = e.target.checked; renderShare(); });
    $('logSwitch').addEventListener('change', e => { S.includeLog = e.target.checked; renderShare(); });
    $('helpDemo').addEventListener('click', () => startDemo('codes'));
    $('logBox').textContent = 'Nothing yet.';
    render();
    setView('connect');
    const q = new URLSearchParams(location.search).get('demo');
    if (q && window.NavLink && window.NavLink.createDemoAdapter) startDemo(['codes', 'clean', 'error'].indexOf(q) >= 0 ? q : 'codes');
  }

  window.NavUI = { state: S, explain, reportText, setView, startDemo, exitDemo, DTC };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
