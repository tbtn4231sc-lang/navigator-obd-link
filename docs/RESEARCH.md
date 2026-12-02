# Navigator Link: prior-art research

Research date: 2 December 2026. Vehicle: 2010 Lincoln Navigator, 5.4L 3-valve V8. Scanner: KINGBOLEN Ediag Elite. This is ordinary diagnostics research on the owner's own vehicle and scanner, using public app listings, open-source code, owner forums, NHTSA public data and Chrome documentation.

No VIN or personal data appears here. For recalls tied to the owner's vehicle, use https://www.nhtsa.gov/recalls and enter the VIN there.

## How to read the confidence labels

- **VERIFIED**: I read the primary source myself on 2 December 2026 (source code, an official API reply, a vendor or store page, or official documentation) and it says this.
- **REPORTED**: A third party says this (review site, shop, forum, reseller, search snippet of a page I could not open). I could not confirm it independently.
- **UNVERIFIED**: My inference, or I found no source. Treat it as a guess until someone tests it.

Pages that blocked my fetch tool or were unreachable: reddit.com (HTTP 403, so Reddit items come from search snippets only), forscan.org (not reachable from this environment, so FORScan statements come from the OBDLink Netherlands page, the FORScan forum and a forum copy of the FORScan adapter text), lincolnforums.com (403), go-powertrain.com (406), amazon.com.

---

## Executive summary (plain English)

1. **The Ediag Elite is a vendor-locked, "full-system" scanner, not a plain ELM327 adapter.** Every vendor and reseller page says you use it through the Ediag app. None says "ELM327". Its Bluetooth ids are not published anywhere I could find. Our web page only works with it if it happens to expose a simple serial-over-Bluetooth-LE channel, and there is no evidence either way. Nobody has published a test of it with Car Scanner, Torque, OBD Fusion or FORScan. This is the biggest risk for the project. (Section A)
2. **For Ford and Lincoln specific modules (air suspension, running boards, ABS, body, instrument cluster, TPMS), the established tool is FORScan.** The full version runs on Windows with a recommended adapter (OBDLink EX or vLinker FS). The phone version, FORScan Lite, wants an ELM327 style adapter (OBDLink MX+ recommended), is not on Google Play, and new Android licences have been paused since 10 December 2025. The Ediag Elite is not a listed FORScan adapter. (Section B)
3. **A vendor page says the Ediag Elite supports "MSCAN (Ford/Mazda medium-speed CAN)" and lists Ford.** That is the vendor's claim for the Ediag app. It is the best reason to try the Ediag app on the Navigator's body modules first, and it is untested by independent reviewers for this truck. (Section A)
4. **NHTSA lists zero recalls for the 2010 Navigator** when queried by model and year, but recalls follow VIN ranges, so check the VIN at nhtsa.gov/recalls. NHTSA has 16 owner complaints for this model year (brakes, electrical, lights, engine, running boards). Ford has many technical service bulletins on the 3-valve engine family, the HVAC blower and the transmission. (Section C)
5. **Chrome on a Samsung phone or tablet can talk only to Bluetooth Low Energy (BLE) devices, on HTTPS, after a tap.** Classic Bluetooth serial adapters (the most common cheap ELM327 type) cannot be reached from a web page on Android. If the Ediag Elite is BLE, the page can see it. Whether it answers ELM327 text commands is the open question. (Section D)
6. **Recommended path for the owner:** (a) try the web page with the Ediag Elite and copy the activity log it produces; (b) keep using the Ediag app for its own guided functions; (c) for deep Ford module work, use FORScan on the Windows laptop with an OBDLink EX; (d) if the web page and Ediag do not work together, a BLE ELM327 adapter from a reputable brand is the cheap fallback for the engine-code and live-data screens.

---

## A. What the KINGBOLEN Ediag Elite is

| Question | Finding | Status |
|---|---|---|
| Who makes the app? | The "Ediag" Android app (`com.kingbolen.ediag`) is published on Google Play by **THINKCAR TECH CO., LTD,** (the listing shows that developer, its support address at kingbolen.com, and a privacy policy hosted at mythinkcar.com). Page data shows a 4.33 average from 2,138 ratings, and "100K+" downloads appear in the page. Other apps from the same developer on that page: ThinkDiag+, Thinkcar Pro, MUCAR, Thinkcar Bay, ThinkEasy. https://play.google.com/store/apps/details?id=com.kingbolen.ediag | VERIFIED (listing). That Kingbolen hardware is part of the Thinkcar family is an inference from the shared developer. |
| Sibling brands and products | Kingbolen's own store lists LAUNCH Creader and Thinkdiag cables alongside Kingbolen items, and a "KINGBOLEN/EDIAG/LAUNCH tech support" page exists. Related Kingbolen products: Ediag Plus, Ediag Link, SOLOSCAN. Sister Thinkcar brands: ThinkDiag family, MUCAR. https://kingbolentool.com/products/kingbolen-ediag-elite-free-update-canfd-fca-all-system-diagnostic-tool-bidirectional-test-obd2-scanner , https://www.ediagtool.com/products/ediag-elite-bluetooth-obd2-scanner | VERIFIED (store menus). Same-factory design is UNVERIFIED. |
| Product type | Vendor spec table: "Pocket-sized Bluetooth bi-directional OBD2 scanner", battery powered via the 16-pin port, app "EDIAG App", iOS and Android. "Bluetooth 5.2, up to 33ft", Android 5.0 and iOS 15.6 or newer, "Lifetime Free Update", 120+ brands. https://www.ediagtool.com/products/ediag-elite-bluetooth-obd2-scanner | VERIFIED (vendor page) |
| BLE or classic? | Not stated. Bluetooth 5.2 hardware is BLE capable. It works with iPhones, and iPhones cannot use ordinary classic Bluetooth serial adapters (Car Scanner's author explains that: https://www.carscanner.info/choosing-obdii-adapter/ ), so the Elite must offer BLE for iOS. Whether it also offers classic Bluetooth is unknown. | BLE: REPORTED by inference from iOS support. Classic: UNVERIFIED. |
| ELM327 compatible? | No page I read says "ELM327". The vendor describes its own app, "all 10 OBDII modes", "CAN FD, GMLAN and MSCAN" and bidirectional tests, none of which the ELM327 chip does natively. A reviewer recommends the sister MUCAR BT200 Max over the Elite partly for "Car Scanner app support", which implies the Elite lacks it. https://iamcarhacker.com/kingbolen-ediag-elite-owners-review/ | REPORTED. The conclusion "not an ELM327 adapter" is an inference, not tested. |
| Third-party apps | A compatibility site says of the related ThinkDiag dongles that Thinkcar names no other app and it has "no evidence that a ThinkDiag connects" to others; it tells users to buy a generic ELM327 for Car Scanner, Torque or its own app. https://skanyx.com/scanner-compatibility/thinkcar . I found no report of a third-party app connecting to the Ediag Elite. | REPORTED for ThinkDiag. UNVERIFIED for Ediag Elite. |
| Bluetooth ids (GATT UUIDs) | Not published. No teardown, nRF Connect capture or open-source client found for Ediag, Ediag Elite or ThinkDiag. A GitHub repo about Thinkdiag 2 covers firmware only: https://github.com/porloc/thinkdiag2-reversing (no licence file). | UNVERIFIED (unknown) |
| Ford and Lincoln coverage | Vendor lists Ford among supported makes and says "MSCAN (Ford/Mazda medium-speed CAN networks)" is supported "across domestic, European, and Asian cars, trucks, and SUVs". An Amazon review quoted on the vendor page used it on a 1997 F-150. https://www.ediagtool.com/products/ediag-elite-bluetooth-obd2-scanner | REPORTED (vendor claim). No independent report for a 2010 Navigator or its air suspension, running board or GEM modules: UNVERIFIED. |
| Reviews | Independent review (March 2025): full-system scan, live data, actuation tests and about 15 resets worked on a VW Touareg; slow; no coding; works best on Android; a reader says iPhone saw about half the modules. https://iamcarhacker.com/kingbolen-ediag-elite-owners-review/ . Play listing 4.33 stars. | REPORTED |
| Cost model | Vendor: no subscription, lifetime updates, "no in-app purchases". Conflicting: a Reddit snippet (r/MechanicAdvice, 31 Jan 2025) says "all you can eat for 12 months then its about $90 per year", and a review of the related Ediag Link says it needs a subscription after year one. Check which product each source means. https://www.reddit.com/r/MechanicAdvice/comments/1ie4uhr/kingbolen_ediag_elite/ , https://iamcarhacker.com/kingbolen-ediag-link-review-the-cheapest-bidirectional-scanner-with-one-catch/ | Conflicting REPORTED |
| "Not intended for trucks" | One reseller page says "A compact Bluetooth OBD2 adapter for 12 V passenger cars ... Designed for passenger cars with an OBD2 port; not intended for trucks." The same site has a separate "For trucks" menu, so this most likely means heavy 24 V commercial trucks. A 12 V Navigator is a light vehicle. https://www.obddiags.com/en/ediag-elite-android-ios | REPORTED. My reading (heavy trucks only) is UNVERIFIED. |
| Known app complaints | Play Store reviews mention account login, firmware update loops and VIN recognition misses. These came from the prior worker's reading of the Play page, which I could not re-read because Play review text is not in the static page. | UNVERIFIED |

### What this means for our web page

- Our page sends ELM327 text commands (`ATZ`, `0100`, `03`) and reads text replies ending in `>`. That works only if the adapter exposes a serial-over-BLE channel carrying ELM327 traffic.
- If the Elite uses a proprietary protocol, the page will connect but get no usable replies. The page should say so plainly (already implemented as the NOT_ELM327 message in `ble.js`).
- Listing every service the adapter offers in the activity log gives the first public record of the Elite's layout. The owner's log is the single most useful research output.
- Ediag may also lock its Bluetooth link to one app at a time. Close the Ediag app before testing (REPORTED pattern for BLE adapters generally: https://www.carscanner.info/choosing-obdii-adapter/ says adapters connect to one app at a time; UNVERIFIED for Elite).

---

## B. Best tool for Ford and Lincoln specific modules on a 2010 Navigator

| Tool | What it does | Can the Ediag Elite run it? | Status |
|---|---|---|---|
| **FORScan for Windows** (free standard licence) | Reads codes and live data from Ford and Lincoln modules on HS-CAN and MS-CAN (engine, transmission, ABS, restraints, instrument cluster, body and others where fitted), service functions and tests. Configuration and programming need an Extended licence. | **No.** FORScan's adapter list: OBDLink EX (recommended USB), OBDLink MX+ (recommended Bluetooth for the Lite apps), OBDLink SX/LX/MX, ELS27, ELM327 compatibles ("we do not recommend any ELM327 anymore"), J2534 pass-thru. "FORD MS CAN (only for J2534-2, CANtieCAR, OBDLink EX/MX/MX+, ELS27 or modified ELM327)". https://community.cyanlabs.net/t/forscan-supported-adapters-protocols-and-platforms/5487 (excerpt of the FORScan home page) | REPORTED (excerpt copy, forscan.org unreachable) |
| **vLinker FS** (USB) | ELM327 protocol adapter with automatic HS/MS-CAN switching, marketed for FORScan. FORScan forum members cite it and the OBDLink EX as the two recommended adapters. https://www.fordownersclub.com/forums/topic/132773-which-obd-device-for-forscan/ | n/a | REPORTED |
| **OBDLink EX** | "Made for FORScan and recommended by the FORScan team", electronic MS-CAN/HS-CAN switch. https://www.obdlink.com/products/obdlink-ex/ | n/a | VERIFIED as vendor claim (search result text of the vendor page); FORScan recommendation also stated on forum.forscan.org/viewtopic.php?t=11845 |
| **FORScan Lite (Android and iOS)** | Phone version for Ford, Lincoln, Mercury, Mazda: trouble codes and live data from every module. No configuration or programming. Paid app. Free "FORScan Demo" (Android) and "FORScan Viewer" (iOS) let you check support first. FORScan names the OBDLink MX+ as the recommended Bluetooth adapter and says the MX+ supports Ford MS-CAN. https://obdlink.nl/en/obd-apps/forscan-lite | **No** (not a listed adapter; Lite wants ELM327 style, MX+ recommended). | VERIFIED (OBDLink Netherlands page, fetched) |
| FORScan Lite for Android availability | Removed from Google Play on 26 Sep 2020 for an alleged policy issue (FORScan forum announcement), reportedly again in 2022; offered as a download from forscan.org instead. Sales of new Android licences were paused on 10 December 2025 (obdlink.nl; FORScan forum thread of April 2026 says sales were "temporarily suspended" after download problems and low-quality adapter complaints). Existing licence holders keep support. https://forum.forscan.org/viewtopic.php?t=15224 , https://forum.forscan.org/viewtopic.php?t=30377 , https://iobd.io/forscan-android-sales-paused | VERIFIED (forum posts read) |
| **Ediag app with Ediag Elite** | Vendor: full-system scan, Ford among supported makes, MSCAN support, 15+ resets, bidirectional tests. Its resets and tests change vehicle state, so use them knowingly. | Yes (its own app) | REPORTED (vendor). For this truck: UNVERIFIED |
| **Car Scanner ELM OBD2** | Free generic OBD-II app, plus some enhanced data. Needs an ELM327 based adapter (classic Bluetooth, BLE 4.0 or Wi-Fi). Its author says an ELM327 usually cannot be used in "manufacturer mode" because the vendor documents are closed. https://www.carscanner.info/compatibility/ , https://www.carscanner.info/choosing-obdii-adapter/ | Unknown, probably not | VERIFIED (author's pages) for requirements. Ediag compatibility UNVERIFIED. |
| **Torque** (Android) | Generic OBD-II app using ELM327 style adapters. Play listing: 3.6 average from about 81,000 ratings, last updated 3 Feb 2025. https://play.google.com/store/apps/details?id=org.prowl.torque | Unknown, probably not | VERIFIED (listing stats). Adapter claims: REPORTED. |
| **OBD Fusion** (Android and iOS) | Generic OBD-II app with optional enhanced-PID add-ons, ELM327 style adapters. Vendor page: https://www.obdsoftware.net/software/obdfusion (fetched, page loads; I did not extract Ford module claims). | Unknown, probably not | REPORTED |
| **OBDLink app (OBDLink hardware)** | Vendor app for OBDLink adapters (the OBDLink product pages I tried for the app returned 404 from this environment). FORScan's own recommendation of OBDLink MX+ for phones is documented above. | No (needs OBDLink hardware) | UNVERIFIED for app features |

**Why cheap ELM327 adapters struggle with Ford body modules:** FORScan says MS-CAN needs a J2534, OBDLink EX/MX/MX+, ELS27 or a hardware-modified ELM327 (see above). A seller states the Veepeak OBDCheck BLE+ does not support MS-CAN in FORScan or AlfaOBD (REPORTED in the prior draft; I did not re-fetch that listing, so treat it as UNVERIFIED). FORScan's own people say that low-quality ELM327 clones caused many Android Lite failures (https://forum.forscan.org/viewtopic.php?t=30377, VERIFIED as their statement).

**Recommendation for the help text:** engine codes and live data: this web page (or Car Scanner with an ELM327 BLE adapter). Ford body, air suspension, running boards, ABS: first try the Ediag app on the truck, because the vendor claims Ford and MSCAN support. If the Ediag app cannot see a module, FORScan for Windows with an OBDLink EX is the proven route. The Windows laptop is already in the owner's device list.

---

## C. 2010 Navigator 5.4L 3V: known problems, recalls and bulletins

### Recalls (NHTSA)

I queried the NHTSA API on 2 December 2026 (VERIFIED, reply read):

- `https://api.nhtsa.gov/recalls/recallsByVehicle?make=lincoln&model=navigator&modelYear=2010` returned count 0. The same for "navigator extended" 2010 and for Ford Expedition 2010. `https://api.nhtsa.gov/products/vehicle/models?modelYear=2010&make=lincoln&issueType=r` lists NAVIGATOR and NAVIGATOR EXTENDED, so the model names are right.
- Neighbouring years of the same generation do have campaigns: 2007 (08V058000 door latch, 08V057000 fuel rail hose), 2008 (08V166000 TPMS on limo builder package, 08V058000), 2009 (09V232000 brake light switch), 2011 none, 2012 (12V034000 seat, 12V190000 and 16V248000 transmission control).
- Recalls follow VIN ranges and model-year labelling, so a zero here is not a clearance. Check the VIN at https://www.nhtsa.gov/recalls and on Ford's owner site.

### Owner complaints on file (NHTSA, 16 for model year 2010)

Query: `https://api.nhtsa.gov/complaints/complaintsByVehicle?make=lincoln&model=navigator&modelYear=2010` (VERIFIED). Counts by component: service brakes 4, electrical 4, exterior lighting 2, engine 2, power train 2, structure 2, and single reports for seats, wipers, electronic stability control, speed control, parking brake, other. Themes:

- Power running boards retracting and lowering while driving or stopped, with a foot trapped (ODI 10808669, "malfunctioned at 78000 miles"); another report of a running board closing on a passenger's feet (ODI 10455192, CPSC report).
- Headlight dropping out and returning when the switch is cycled (ODI 11662874, 10936002).
- Coolant leak while parked (ODI 11446390, 10487415).
- Stall and no start with electrical parts working (ODI 11388695; dealer unable to find the cause for months).
- Heated and cooled seat module overheating, ignition coil, 4x4 and wiper linkage listed together (ODI 10886246).
- Rear liftgate hydraulic strut failure (ODI 11242390), transmission failure at 73k miles (ODI 10899511), parking brake roll-away (ODI 10378176), brake line leak (ODI 11662872).

### Technical service bulletins

Source: https://www.carcomplaints.com/Lincoln/Navigator/2010/tsbs/ (republishes NHTSA records). I re-read the entries below on 2 December 2026 and the numbers and dates match. REPORTED because they are a third party republication, not Ford's own text.

| TSB | Date | NHTSA ID | Topic |
|---|---|---|---|
| SSM 47331 | Jun 2018 | 10143079 | 4.6/5.4/6.8L 3-valve engines built on or before 8 Jan 2016: upper-end noise, rough running, misfire, possible engine damage |
| TSB 14-0114 | May 2014 | 10056148 | Intermittent rattle from idle to about 1,200 rpm, 2004-2013 F-series, Expedition, Mark LT, Navigator |
| TSB 14-0084 | Apr 2014 | 10056338 | Codes P2270 or P2272 with MIL on; 2010-2012 several trucks including Expedition and Navigator |
| AS-21450 | Aug 2010 | 10039184 | Lack of power or rough running accelerating after a cold start; described as normal; 2009-2010 Expedition, Navigator, F-150 |
| TSB 11-1-5 | Feb 2011 | 10037561 | Rough running, hard start after refuelling, clicking under the hood, stored codes |
| SSM 46085 | Sep 2016 | 10109070 | Electronic throttle body diagnosis: do not use ETC_ACT and ETC_DSD PIDs |
| SSM 47797, SSM 48070 | Feb and Jul 2019 | 10156877, 10163573 | Inoperative or intermittent HVAC blower, 2009-2017 Expedition and Navigator and others (the blower motor resistor or module area) |
| TSB 14-0069 | Apr 2014 | 10055783 | Fluid leaking at the transmission bulkhead connector sleeve, 2009-2010 models incl. Navigator |
| TSB 10-18-1 | Sep 2010 | 10039725 | Delayed forward or reverse engagement with stored codes |
| SSM 46451, SSM 47976 | 2017, 2019 | 10099463, 10160931 | 6R80 valve body overhaul procedure; grease the torque converter pilot hub |
| SSM 46900 | Nov 2017 | 10127405 | No start with MIL and P161A after PCM replacement (parameter reset not done) |
| TSB 22-2219 | Jun 2022 | 10214754 | Grinding, clicking, ratcheting from front wheel area on 4WD, 2003-2020 Expedition and Navigator |
| SSM 46132 | Oct 2016 | 10090681 | SYNC vehicle health report may flag a brake warning |
| SSM 51536 | Apr 2023 | 10235153 | Swapping modules between vehicles for diagnosis is likely to cause errors |
| SSM 48130 | Aug 2019 | 10164508 | Glass etched by hydrofluoric acid in some car wash chemicals, 2010-2020 |
| TSB 44863 | Jul 2015 | 10057834 | Rear door window turbulence noise at highway speed; "no service action is recommended" |
| TSB 19-2026 | Feb 2019 | 10155551 | Aluminium body panel corrosion (bubbled paint) |

### Common failures for this vehicle family (repair sites, not Ford documents)

All REPORTED unless stated. Several are aggregator sites that restate Ford TSBs; treat their year ranges with care.

- **5.4L 3V cam phasers and timing chains.** Cold-start rattle, codes P0016, P0017, P0340 (and P0011, P0012 for the VCT solenoid). One source names "2004-2010 F-150, Expedition or Navigator". The risk is tied to oil level, interval and build rather than model year, and there is an oil pump angle. Sources: https://eskimoautorepair.com/problems/ford-54-triton-cam-phaser-failure , https://au7o.io/known-issues/ford-expedition (cites TSB 12-7-10; I did not find the bulletin text itself). Ford's own SSM 47331 and TSB 14-0114 above corroborate "upper end noise" on this engine family.
- **3V two-piece spark plugs.** Plugs can break on removal. Ford TSB 08-7-6 (published 1 April 2008 per ShopEarl) covers 2004-2008 trucks including Expedition and Navigator with the 5.4L 3V built **before 9 October 2007** (before 30 November 2007 for the 4.6L). A 2010 truck was built after that date, so it is probably outside the bulletin's scope, and its plug design is UNVERIFIED. Still, never pull plugs on a hot engine and do not use power tools (per the same sources). https://shopearl.com/blog/5-4-triton-engine/ , https://au7o.io/known-issues/ford-expedition
- **Coil-on-plug failures** (boot deterioration, P030x misfires): https://www.powertrainproducts.net/ford-triton-common-problems/ (REPORTED, prior draft; not re-read). One NHTSA complaint lists an ignition coil.
- **Fuel pump driver module (FPDM).** Strong reports of no-start and P1233 for **2004-2008 F-150** and an '05 Expedition 5.4L 3V (YouTube diagnostics). Whether a 2010 Navigator has the same module is UNVERIFIED. Symptom list: cranks but does not start, stall, intermittent stall. https://www.partcatalog.com/blogs/air-and-fuel-delivery/fuel-pump-driver-module-failure-signs-and-symptoms . The NHTSA stall-no-start complaint above has no stated cause.
- **Rear air suspension.** Leaking rear air springs, compressor running too long and failing, ride height sensors (four, one per wheel according to Strutmasters), a trunk-mounted on/off switch that must be OFF before jacking or towing. https://www.strutmasters.com/a/blog/fix-lincoln-navigator-air-suspension-problems (fetched, VERIFIED as the site's statements). Codes: sources disagree on C1725. A Navigator air ride video title pairs it with ride height, while an aggregator page defines C1725 as a steering torque sensor circuit; I could not resolve this, so **do not label C1725 as air suspension in the app** without a Ford source. Other codes quoted by a parts vendor (C1760 rear height sensor high, C1830 compressor relay circuit) are REPORTED: https://www.suncoreindustries.com/product/21010/lincoln-navigator-ford-expedition-air-suspension-diagnosis-troubleshooting . Air suspension faults live in a module that a generic OBD-II request does not reach.
- **Power running boards.** NHTSA complaints above. Parts sellers say the original motors and swivel brackets on 2007-2014 Navigators are prone to failure (https://runningboardmotor.com/lincolnnavigatorrunningboard.html, seller, REPORTED). A November 2026 forum thread title cites Ford TSB numbers 22-2141, 21-2085 and 24-2122 for cleaning and lubricating sticking boards, but the page returned 403 so I could not read it: UNVERIFIED. A Ford owner-manual FAQ page says to apply Motorcraft multi-purpose grease at the bushings (search snippet of fordservicecontent.com, REPORTED).
- **HVAC blower.** Ford SSM 47797 and 48070 above (blower inoperative or intermittent; blower motor resistor/module parts list 2009-2017 Expedition and Navigator). REPORTED.
- **TPMS.** No bulletin or recall found for a 2010 Navigator. Service sites describe that Ford TPMS sensors may need an activation or relearn tool (for 2011-2016 Expedition and Navigator: https://mitchell1.com/shopconnection/featured-tpms-tip-2011-2016-ford-expedition-lincoln-navigator-2-2/ ). Not model-year matched. 2008 recall 08V166000 applies to a limo builder package only. UNVERIFIED for 2010 specifics.
- **Power windows.** No Ford bulletin found other than the noise TSB above. RepairPal's page for a 2010 Navigator lists fuse or relay, motor or regulator as the typical causes of a window that will not move (a generic statistical page). https://repairpal.com/symptom/lincoln/navigator/2010/stuck-car-window . REPORTED, low confidence.
- **Wipers.** One NHTSA complaint (wiper linkage); nothing else found.

### What a generic read-only OBD-II scan can and cannot see for these

Our page reads generic powertrain codes (P0xxx), pending and permanent codes, readiness and a few live values from the engine module. That covers cam/crank correlation, misfire, throttle, O2 and fuel-system codes. It does **not** reach the air suspension, running board, ABS, body, instrument cluster, GEM, HVAC or TPMS modules. Those need FORScan or a tool like the Ediag app.

---

## D. Samsung phone or tablet with Chrome: Web Bluetooth capabilities and limits

| Topic | What the documentation says | Status |
|---|---|---|
| Availability | A subset of Web Bluetooth is available in ChromeOS, Chrome for Android 6.0 and newer, Mac (Chrome 56) and Windows 10 (Chrome 70). Chrome's doc page says "Last updated 2015-07-21 UTC", so read it as dated. MDN lists Chrome Android support. https://developer.chrome.com/docs/capabilities/bluetooth , https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API | VERIFIED |
| BLE only | It lets a page connect to Bluetooth Low Energy devices. A note says "For Bluetooth Classic devices exposing an RFCOMM service, consider using the Web Serial API". | VERIFIED |
| No classic on Android | Web Serial: "available on all desktop platforms (ChromeOS, Linux, macOS, and Windows) in Chrome 89"; on Android only USB serial through a WebUSB polyfill is mentioned. So a classic-Bluetooth ELM327 cannot be used from a web page on Android. https://developer.chrome.com/docs/capabilities/serial | VERIFIED |
| HTTPS | Made available only to secure contexts. GitHub Pages is HTTPS. Same text on MDN: "available only in secure contexts (HTTPS)". | VERIFIED |
| User gesture | `navigator.bluetooth.requestDevice` must be triggered by a user gesture such as a tap. Any long awaiting before the call can lose the gesture, so call it first. | VERIFIED |
| Choosing the device | `requestDevice` needs `filters` or `acceptAllDevices: true`. With `acceptAllDevices` you "must set `optionalServices` to be able to use the returned device". After pairing, the page can use only services listed in `filters.services` or `optionalServices`. https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/requestDevice | VERIFIED. This is why `ble.js` lists many service ids and uses `acceptAllDevices: true`, so an unknown name still shows up in the chooser. |
| Android permissions | Before Android 12, scanning for Bluetooth devices required the location permission, and a Stack Overflow answer by a Chrome Web Bluetooth engineer says to ensure Bluetooth and Location settings are on and that Location is not denied for Chrome. Android 12 and later split this into a "Nearby devices" permission; location is needed only when scan results are used for location. https://stackoverflow.com/questions/45831644/web-bluetooth-big-issue-chrome-is-not-finding-any-devices , https://developer.android.com/develop/connectivity/bluetooth/bt-permissions | REPORTED (Q&A and Android developer docs about apps; Chrome's exact prompts on a given Samsung are UNVERIFIED) |
| Device not showing | BLE devices may stop advertising once another app is connected. Close the Ediag app and any other scanner app first. | REPORTED (same Stack Overflow answer) |
| Debug page | `chrome://bluetooth-internals` (the Chrome doc writes `about://bluetooth-internals`) shows adapter details and lets you scan devices and view services, characteristics and descriptors. A Chrome engineer says it should show adapter details on Android. For the owner this is the best tool to see what the Ediag Elite advertises. | VERIFIED page exists in Chrome docs; Android availability REPORTED |
| Serialising GATT calls | Reading and writing characteristics in parallel may raise errors depending on the platform; queue operations. | VERIFIED (Chrome doc) |
| Write size | Default ATT MTU leaves a 20-byte write payload. Web Bluetooth gives no reliable way to learn a larger size today (a `maxWriteWithoutResponseSize` feature was at the prototype stage in Aug to Nov 2026), so clients chunk writes into 20 bytes. https://chromestatus.com/feature/5177569273053184 , https://www.januschka.com/chromium-webbluetooth-mtu.html | REPORTED |
| GATT blocklist | The Web Bluetooth specification blocks some sensitive services and characteristics. Not an issue for common UART ids. https://webbluetoothcg.github.io/web-bluetooth/ | REPORTED |
| iPhone | No Web Bluetooth in Safari or Chrome on iOS. Not relevant to an Android owner. | REPORTED |
| Pairing | A BLE device chosen in the Chrome chooser does not need to be paired in Android Bluetooth settings first. Classic adapters do, but they cannot be used here anyway. | UNVERIFIED (general experience) |

---

## E. Open-source prior art (Web Bluetooth, BLE and OBD2)

Licences and star counts read from the GitHub API on 2 December 2026. UUIDs and init sequences read from the source files named.

| Project | Licence | What it teaches | Status |
|---|---|---|---|
| AndrOBD, https://github.com/fr3ts0n/AndrOBD | GPL-3.0, 2,215 stars, active | `androbd/src/main/java/com/fr3ts0n/ecu/gui/androbd/BleCommService.java` holds a map from service to two characteristics for: FFE0 (FFE1 both ways), 18F0 (2AF0 and 2AF1), FFF0 (FFF1 and FFF2), Nordic UART, Microchip/ISSC, Telit TIO FEFB. It enables notifications by writing the 0x2902 descriptor. Comments note vendor naming differences ("read on microbit, write on adafruit"). Its entry order for Nordic and TIO does not match Nordic's own naming, so pick channels by characteristic properties (notify, write) instead of by position. | VERIFIED (source read) |
| SwiftOBD2, https://github.com/kkonteh97/SwiftOBD2 | MIT, 165 stars, last push Jan 2026 | `BLEConnection.swift` default services FFE0, FFF0, 18F0 ("e.g. VGate iCar Pro"). Init in `elm327.swift`: ATZ, ATE0, ATL0, ATS0, then ATH, ATSP0; reads ATDPN for the protocol number. | VERIFIED |
| LTSupportAutomotive, https://github.com/mickeyl/LTSupportAutomotive | MIT, 257 stars, last push Jul 2024 | `iOS/ViewController.m` scans service ids FFF0, FFE0, BEEF and E7810A71-73AE-499D-8C15-FAA9AEF0C3F2. | VERIFIED |
| esphome-obd2-ble, https://github.com/rubenmuehlhans/esphome-obd2-ble | no licence file, 13 stars | README documents two layouts found with nRF Connect: FFE0/FFE1/FFE1 and FFF0/FFF1/FFF2. Advice: find your dongle's ids with the nRF Connect app. | VERIFIED |
| hereiszee/obd-web, https://github.com/hereiszee/obd-web | no licence file, 0 stars, new | `js/ble.js`: service list FFF0, FFE0, 18F0, FFB0, FEE7, E7810A71 (characteristic bef8d6c9-9c21-4c9e-b632-bd58c1009f9f), Nordic UART, Microchip, plus Device Information 180A for manufacturer, model, hardware, firmware text. Chunks of 20 bytes, one write at a time, with-response writes by default for 18F0. `js/elm.js` init: ATWS or ATZ, then ATE0, ATL0, ATS0, ATH1, ATAT1, ATSP0, then ATRV, ATDPN, ATDP. Has an adapter info probe (ATI, AT@1, ATDP, 0100). | VERIFIED (source read) for the facts quoted; project maturity unknown |
| ranger-obd, https://github.com/Harry-Bastard/ranger-obd | no licence file, 1 star | Single-file web app for a Ford Ranger. Uses `acceptAllDevices: true` with a long `optionalServices` list (FFF0 to FFF8, FFE0, FFE1, FFE5, FFE9, FFB0, FF00, FEE7, FE9A and others, 18F0, AE00, FD00 and more) and has an "Inspect" tab that dumps services of any dongle. That inspect idea is the right approach for the Ediag Elite. | VERIFIED |
| obdscope, https://github.com/PaulJulius/obdscope | MIT, 3 stars | CLI and web dashboard for Veepeak OBDCheck BLE. Warns that `clear-dtc` erases codes and readiness. **Our app must not copy that.** Includes simulated vehicles for demo. | VERIFIED (README) |
| Stethos, https://github.com/s1v/Stethos | GPL-3.0, 0 stars | Small Web Bluetooth dashboard. Not re-read in this pass; the prior draft said it agrees on common ids. | UNVERIFIED |
| shinyorg/obd, https://github.com/shinyorg/obd | MIT, 10 stars | .NET ELM327 and OBDLink (STN) library. Lessons: auto-detect ELM327 vs STN with ATI; a timed-out command must not knock out the next one over BLE (wait for the late `>`); has an ELM327 emulator for tests. Also supports clearing codes, which we must not copy. | VERIFIED (README) |
| BlueDriver BLE reverse engineering, https://github.com/sjalkote/bluedriver-reverse-engineering | no licence file, 5 stars | Notes from capturing the BLE traffic of a BlueDriver scanner with an iOS app. Shows that a proprietary scanner can be studied with an HCI capture. Not read in depth. | REPORTED (search snippet) |
| Thinkdiag 2 firmware, https://github.com/porloc/thinkdiag2-reversing | no licence file, 1 star | Firmware only, nothing about Bluetooth ids for the Ediag. | REPORTED |

Not found: any open-source Web Bluetooth or Web Serial app or library that speaks to a Kingbolen, Thinkcar, Launch or Ediag adapter.

### Service and characteristic ids seen in the code above

| Service | Notify (adapter to phone) | Write (phone to adapter) | Typical use | Status |
|---|---|---|---|---|
| `0000fff0-0000-1000-8000-00805f9b34fb` | `0000fff1-...` | `0000fff2-...` | Very common ELM327 BLE clones | VERIFIED (AndrOBD, SwiftOBD2, esphome README) |
| `0000ffe0-0000-1000-8000-00805f9b34fb` | `0000ffe1-...` | same `0000ffe1-...` | HM-10 and CC254x serial modules | VERIFIED |
| `000018f0-0000-1000-8000-00805f9b34fb` | `00002af0-...` | `00002af1-...` | vLinker and some OBDLink style adapters | VERIFIED |
| `e7810a71-73ae-499d-8c15-faa9aef0c3f2` | `bef8d6c9-9c21-4c9e-b632-bd58c1009f9f` | same | "ELM327 BLE" 128-bit service | Service id VERIFIED (LTSupportAutomotive); characteristic id REPORTED (obd-web only) |
| `6e400001-b5a3-f393-e0a9-e50e24dcca9e` | `6e400003-...` | `6e400002-...` | Nordic UART Service | VERIFIED. Nordic's own SDK header `nus.h` names 6e400003 the TX characteristic (notify) and 6e400002 the RX characteristic (write), from the phone's point of view reversed. https://github.com/nrfconnect/sdk-nrf/blob/main/include/bluetooth/services/nus.h |
| `49535343-fe7d-4ae5-8fa9-9fafd205e455` | `49535343-1e4d-4bd9-ba61-23c647249616` | `49535343-8841-43f4-a8d4-ecbe34729bb3` | Microchip / ISSC transparent UART | VERIFIED (AndrOBD) |
| `0000fefb-0000-1000-8000-00805f9b34fb` | `00000002-0000-1000-8000-008025000000` | `00000001-0000-1000-8000-008025000000` | Telit TIO serial (rare) | VERIFIED for the ids (AndrOBD lists them with comments "WNR" for ...0001 and "N" for ...0002) |
| 16-bit `ffe5`, `ffb0`, `fee7`, `ff00`, `fd00`, `ae00`, `ae30` | varies | varies | Seen on a few clones | `ffb0` and `fee7` in obd-web, a longer list in ranger-obd. Channels must be discovered dynamically. REPORTED |
| `0000180a-...` Device Information | n/a | n/a | Manufacturer, model, firmware text for the log | standard |

**Init sequence used by open-source clients** (all read-only commands): reset (ATZ or ATWS), echo off (ATE0), line feeds off (ATL0), spaces off (ATS0), headers on or off (ATH1/ATH0), adaptive timing (ATAT1), automatic protocol (ATSP0), then optional read-outs (ATI, ATRV, ATDPN) and the first OBD request `0100`. VERIFIED in SwiftOBD2 and obd-web. These are settings commands for the adapter itself, not vehicle writes.

**Connection lessons:** try known service pairs, otherwise take the first characteristic with notify and the first with write on a non-standard service, log everything, 20-byte chunks, one write in flight, write timeout, close other apps first.

### Android and iPhone apps for comparison

| App | Needs | Notes |
|---|---|---|
| Car Scanner ELM OBD2 | ELM327 style adapter (classic, BLE or Wi-Fi) | Free, strong for generic data. https://www.carscanner.info/compatibility/ |
| Torque, OBD Fusion | ELM327 style adapter | Generic data, optional enhanced data. |
| FORScan Lite | ELM327 style, OBDLink MX+ recommended | Ford, Lincoln, Mercury, Mazda 1996 to 2022. Section B. |
| OBDLink app | OBDLink hardware | Vendor app. |
| Ediag app | Ediag hardware | The only documented app for the Elite. |

---

## F. Suggested app changes

These are suggestions for the integration team. This document changes no other file.

### 1. Adapter service list

`ble.js` `KNOWN_SERVICES` already contains the ids in Section E, including the corrected Nordic UART id (the earlier index.html used `6e400001-b5a3-f393-8969-766b22c3ea96`, which was wrong). The verified, reported and candidate labels in `ble.js` match this document, with one exception: `0000fffe-...` is listed as a candidate with no source I could find. That is fine as a harmless extra, but it should stay labelled "candidate".

Additions to consider (all optional, all REPORTED): 16-bit `ffe9`, `ffd0`, `ffc0`, `ffa0` from the ranger-obd list, so a stray vendor service is readable in the log.

### 2. Channel selection and chunking

- Choose the notify channel and write channel by characteristic properties on whatever service the adapter exposes, using the known table only as a hint (AndrOBD's order for Nordic and TIO shows why position-based choice is risky).
- 20-byte writes, one in flight, and a timeout (obd-web, Web Bluetooth MTU discussion).
- Read Device Information (180A) strings into the log when allowed.

### 3. Compatibility help text (plain English, suggested wording)

> **If your scanner will not connect**
> Chrome can only talk to Bluetooth Low Energy scanners. Some scanners work only with their own app. Your KINGBOLEN Ediag Elite is made to work with the Ediag app, so it may not answer this page. Tap Connect and watch the activity log. If it says the scanner connected but did not answer, that is the reason.
> 
> Things to try, in this order:
> 1. Close the Ediag app and any other scanner app (a scanner usually talks to one app at a time).
> 2. Turn Bluetooth and Location on, and allow Chrome "Nearby devices" or Location if Android asks.
> 3. Plug the scanner in fully, turn the key to ON, wait ten seconds, then tap Connect.
> 4. If nothing appears in the list, open chrome://bluetooth-internals in Chrome, tap Devices, tap Start scan and see if your scanner shows up there.
> 5. Share the activity log. It shows which Bluetooth services your scanner offers, which is what we need to add support.
> 
> **If this page does not work with your scanner**
> - Engine codes and live data: a Bluetooth Low Energy ELM327 adapter from a known maker works with this page and the free Car Scanner app.
> - Air suspension, running boards, ABS, body and other Ford modules: use FORScan on a Windows laptop with an OBDLink EX adapter, or try the Ediag app first.

### 4. Links to alternatives (all VERIFIED to load, or marked)

- FORScan, https://forscan.org (not reachable from my test environment, but referenced by the FORScan forum and the OBDLink pages).
- FORScan Lite overview: https://obdlink.nl/en/obd-apps/forscan-lite
- OBDLink EX: https://www.obdlink.com/products/obdlink-ex/
- Car Scanner: https://www.carscanner.info/compatibility/ and https://www.carscanner.info/choosing-obdii-adapter/
- Torque (Google Play): https://play.google.com/store/apps/details?id=org.prowl.torque
- Ediag (Google Play): https://play.google.com/store/apps/details?id=com.kingbolen.ediag
- NHTSA recalls by VIN: https://www.nhtsa.gov/recalls

### 5. What to try if connect fails (for the error panel)

1. Chrome is not the right browser, or Bluetooth or Location is off or denied.
2. Another app (Ediag, Torque, Car Scanner) still holds the link.
3. The scanner is classic Bluetooth only and never appears in Chrome. Check `chrome://bluetooth-internals`.
4. The scanner connects but its services are not in our list. The log lists them. Share it.
5. The scanner replies, but not to `ATZ`. It is probably a proprietary protocol.
6. The scanner answers `ATZ` but the car does not answer `0100`: key to ON, push the scanner in fully.

### 6. Safety wording

Do not describe or add any feature that clears codes, resets modules or runs actuator tests. Several open-source projects above (obdscope, shinyorg/obd) include code clearing; the lesson from them is only the warning text. The Ediag app's resets and bidirectional tests do change vehicle state, so our help text should say that the web page never does that.

### 7. Corrections made to the earlier draft of this document

- FORScan Lite left Google Play on 26 September 2020, not only in 2022. (forum.forscan.org/viewtopic.php?t=15224)
- The "not intended for trucks" wording most likely means heavy commercial trucks. It no longer is presented as a reason to doubt a 12 V SUV.
- Added the vendor's own MSCAN and Ford claims, which the earlier draft missed.
- C1725 is no longer called an air suspension code, because sources conflict.
- The 2010 build date is outside the TSB 08-7-6 scope, per the build-date cutoffs.
- Chrome Web Bluetooth facts now include `acceptAllDevices` rules from MDN, `chrome://bluetooth-internals`, and the Android permission history.

---

## G. What the owner should check with the real scanner

Please try these in order and write down or copy what happens. None of them clears codes or changes anything on the truck.

- [ ] On the Samsung, open the page in Chrome (not another browser). Turn Bluetooth on and Location on.
- [ ] Plug the Ediag Elite in, key to ON. Does its light come on?
- [ ] Close the Ediag app completely (swipe it away) before testing the web page.
- [ ] Tap Connect. Does "KINGBOLEN" or "Ediag" or any similar name appear in Chrome's list? Write down the exact name.
- [ ] If it does not appear, open `chrome://bluetooth-internals`, go to Devices, tap Start scan. Does it appear there? Tap Inspect and note the services listed (long ids like 0000fff0-...).
- [ ] If you can connect, copy the activity log (it should list the services and characteristics found). This settles whether the page can ever work with the Elite.
- [ ] Does the page report the engine codes, the VIN and readiness, or does it say the scanner did not answer?
- [ ] Separately, in the Ediag app: does it list the air suspension module, running boards, ABS, body control module and instrument cluster for this truck? Write down the module names it shows.
- [ ] Does the Ediag app show Ford MS-CAN modules (body and comfort) at all? That tests the vendor's MSCAN claim.
- [ ] Does the Ediag app ask for a subscription or login for this truck?
- [ ] Optional: install Car Scanner on the Samsung and see whether it can find the Elite. If not, that confirms the Elite is app-locked.
- [ ] Enter the VIN at https://www.nhtsa.gov/recalls and on Ford's owner site, and check for open recalls.
- [ ] If you get an OBDLink EX and use FORScan on the Windows laptop: scan all modules in read-only mode and note which modules respond. Do not run any tests or write functions.

---

## Sources

Product, vendor and reviews
- Ediag on Google Play (fetched 2 Dec 2026): https://play.google.com/store/apps/details?id=com.kingbolen.ediag
- Kingbolen Ediag Elite store page (fetched): https://kingbolentool.com/products/kingbolen-ediag-elite-free-update-canfd-fca-all-system-diagnostic-tool-bidirectional-test-obd2-scanner
- Vendor spec page (fetched): https://www.ediagtool.com/products/ediag-elite-bluetooth-obd2-scanner
- Reseller page (fetched): https://www.obddiags.com/en/ediag-elite-android-ios
- Review (fetched): https://iamcarhacker.com/kingbolen-ediag-elite-owners-review/
- Related Ediag Link review (search snippet): https://iamcarhacker.com/kingbolen-ediag-link-review-the-cheapest-bidirectional-scanner-with-one-catch/
- ThinkDiag compatibility notes (fetched): https://skanyx.com/scanner-compatibility/thinkcar
- Reddit threads (search snippets only, page blocked): https://www.reddit.com/r/MechanicAdvice/comments/1ie4uhr/kingbolen_ediag_elite/ , https://www.reddit.com/r/MechanicAdvice/comments/1ibzfvm/kdiag_vs_ediag_elite_vs_mucar/
- Thinkdiag 2 firmware repo: https://github.com/porloc/thinkdiag2-reversing

FORScan, adapters and phone apps
- OBDLink Netherlands FORScan Lite page (fetched): https://obdlink.nl/en/obd-apps/forscan-lite
- FORScan adapter excerpt (forum copy, fetched): https://community.cyanlabs.net/t/forscan-supported-adapters-protocols-and-platforms/5487
- FORScan forum: https://forum.forscan.org/viewtopic.php?t=15224 (Google Play removal 26 Sep 2020), https://forum.forscan.org/viewtopic.php?t=30377 (Android sales suspended), https://forum.forscan.org/viewtopic.php?t=11845 (OBDLink EX), https://forum.forscan.org/viewtopic.php?t=19101
- Sales pause news: https://iobd.io/forscan-android-sales-paused
- OBDLink EX: https://www.obdlink.com/products/obdlink-ex/
- Ford Owners Club adapter thread: https://www.fordownersclub.com/forums/topic/132773-which-obd-device-for-forscan/
- Car Scanner: https://www.carscanner.info/compatibility/ , https://www.carscanner.info/choosing-obdii-adapter/
- Torque listing: https://play.google.com/store/apps/details?id=org.prowl.torque
- OBD Fusion: https://www.obdsoftware.net/software/obdfusion

Recalls, complaints, bulletins and repair information
- NHTSA recalls API (queried): https://api.nhtsa.gov/recalls/recallsByVehicle?make=lincoln&model=navigator&modelYear=2010
- NHTSA complaints API (queried): https://api.nhtsa.gov/complaints/complaintsByVehicle?make=lincoln&model=navigator&modelYear=2010
- NHTSA recalls by VIN: https://www.nhtsa.gov/recalls
- CarComplaints TSB list (fetched): https://www.carcomplaints.com/Lincoln/Navigator/2010/tsbs/
- Air suspension: https://www.strutmasters.com/a/blog/fix-lincoln-navigator-air-suspension-problems , https://www.suncoreindustries.com/product/21010/lincoln-navigator-ford-expedition-air-suspension-diagnosis-troubleshooting
- 3V engine: https://eskimoautorepair.com/problems/ford-54-triton-cam-phaser-failure , https://au7o.io/known-issues/ford-expedition , https://shopearl.com/blog/5-4-triton-engine/ , https://www.powertrainproducts.net/ford-triton-common-problems/
- Fuel pump driver module: https://www.partcatalog.com/blogs/air-and-fuel-delivery/fuel-pump-driver-module-failure-signs-and-symptoms
- Running boards: https://runningboardmotor.com/lincolnnavigatorrunningboard.html
- TPMS: https://mitchell1.com/shopconnection/featured-tpms-tip-2011-2016-ford-expedition-lincoln-navigator-2-2/
- Windows: https://repairpal.com/symptom/lincoln/navigator/2010/stuck-car-window

Web Bluetooth and Android
- Chrome Web Bluetooth guide (fetched): https://developer.chrome.com/docs/capabilities/bluetooth
- Chrome Web Serial guide (fetched): https://developer.chrome.com/docs/capabilities/serial
- MDN requestDevice (fetched): https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/requestDevice
- Chrome Web Bluetooth device discovery Q&A: https://stackoverflow.com/questions/45831644/web-bluetooth-big-issue-chrome-is-not-finding-any-devices
- Android Bluetooth permissions: https://developer.android.com/develop/connectivity/bluetooth/bt-permissions
- Web Bluetooth write size: https://chromestatus.com/feature/5177569273053184 , https://www.januschka.com/chromium-webbluetooth-mtu.html
- Web Bluetooth specification: https://webbluetoothcg.github.io/web-bluetooth/
- Nordic UART service header: https://github.com/nrfconnect/sdk-nrf/blob/main/include/bluetooth/services/nus.h

Open-source code read for this document (raw files fetched 2 Dec 2026)
- https://github.com/fr3ts0n/AndrOBD , https://github.com/kkonteh97/SwiftOBD2 , https://github.com/mickeyl/LTSupportAutomotive , https://github.com/rubenmuehlhans/esphome-obd2-ble , https://github.com/hereiszee/obd-web , https://github.com/Harry-Bastard/ranger-obd , https://github.com/PaulJulius/obdscope , https://github.com/s1v/Stethos , https://github.com/shinyorg/obd , https://github.com/sjalkote/bluedriver-reverse-engineering
