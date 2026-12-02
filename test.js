const o=require('./obd.js');const assert=require('assert');
assert(o.isAllowedCommand('ATZ')&&o.isAllowedCommand('010C')&&o.isAllowedCommand('03')&&o.isAllowedCommand('0902'));
for(const bad of ['04','0400','2F1234','3101','2E','10 03','27 01','ATZ;04','0A1','0905','09FF'.slice(0,0)+'3E00']) assert(!o.isAllowedCommand(bad),bad);
assert.deepStrictEqual(o.parseDTCs('43 02 03 00 01 71 00 00\r\r>',0x43),['P0300','P0171']);  // CAN style
assert.deepStrictEqual(o.parseDTCs('4301330000000\r>'.replace('4301330000000','43013300000000'),0x43),['P0133']); // old style
assert.deepStrictEqual(o.parseDTCs('43 00 00 00 00 00 00\r>',0x43),[]);
assert.deepStrictEqual(o.parseDTCs('NO DATA\r\r>',0x47),[]);
assert.deepStrictEqual(o.parseDTCs('008\r0: 43 04 03 00 03 01\r1: 03 02 03 03 00 00\r>',0x43),['P0300','P0301','P0302','P0303']);
assert.equal(o.decodeDTC(0xC1,0x00),'U0100');assert.equal(o.decodeDTC(0x01,0x71),'P0171');
const rpm=o.parsePid('41 0C 1A F8 \r>','010C');assert.equal((rpm[0]*256+rpm[1])/4,1726);
assert.equal(o.parsePid('SEARCHING...\r41 05 5A\r>','0105')[0],0x5a);
assert.equal(o.parsePid('NO DATA\r>','0105'),null);
const m=o.parseMIL('41 01 82 07 E5 00\r>');assert(m.milOn&&m.codeCount===2);
const vin='5LMJJ2J52AEJ05756';const hex=[...vin].map(c=>c.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0'));
const raw=`014\r0: 49 02 01 ${hex.slice(0,3).join(' ')}\r1: ${hex.slice(3,10).join(' ')}\r2: ${hex.slice(10).join(' ')}\r>`;
assert.equal(o.parseVIN(raw),vin);
console.log('all tests pass');
