# Navigator Link

A read-only OBD2 helper page for a 2010 Lincoln Navigator. Open it in Chrome on Android, connect to a Bluetooth (BLE) OBD2 scanner, run a checkup, and share the report.

- Reads: VIN, check-engine status, stored/pending/permanent trouble codes, live engine data.
- Never writes: only standard read-only OBD2 requests are allowed (see `isAllowedCommand` in `obd.js`). Erasing codes and all control/reset commands are blocked.
- Tests: `node test.js`
