# Navigator link: design notes

Owner: front-end (WS3). Files: `index.html`, `style.css`, `ui.js`, `demo.js`, `fonts/`, `test_ui/`, `shots/`.

## What the screen is for

A utility, not a landing page. The page opens straight into the working screen: one big status panel
that always says what is going on in plain words, one main button for the next step, and a short
list of what to do first. A novice on an Android phone should never have to guess what to tap.

## Layout

| Screen | Layout |
|---|---|
| Phone portrait (390x844) | Single column. Status panel on top, step content below, fixed bottom bar with five tabs: Connect, Check, Share, Gauges, Help. |
| Tablet landscape (1280x800) | Left rail holds the name, the read-only note and the five tabs. Status panel sits in a sticky left column, the step content fills the right. Gauges and Help use the full width. |

The three guided steps are **Connect, Check, Share**. The tabs show a green tick when a step is done.
The big button in the status panel always moves to the next step ("Connect to scanner", "Check my car",
"Share this report"), so the tabs are for going back, not for finding the way.

## Visual direction

Taken from the subject: a dash at night.

- Blue-black glass background (`#0a0f10`) with a faint green tint, like an unlit cluster.
- One accent, the ice-white backlight (`#8fd8ee`), used for the main button, the current tab and the progress bar.
- The three warning-lamp colors drivers already read: green `#62dc94`, amber `#ffb640`, red `#ff7b69`. They only ever mean ok, caution and stop.
- Needle orange (`#ff7b4a`) is used only on the gauge needles.
- No dark slate with purple, no beige.

Status is never color alone. Every tone comes with a word ("Fix soon", "Can wait", "Urgent", "Ready", "Not ready yet")
and a different icon shape (triangle, circle with i, tick, clock).

## Type

Two families, both Barlow (open license, self-hosted in `fonts/`, no outside requests):

- Barlow 400, 600, 700 for all text.
- Barlow Condensed 700 for the status headline, trouble codes, the brand name and big gauge numbers. Its tall narrow shapes look like cluster lettering and keep long numbers on one line.

Sizes are fixed by CSS variables:

| Token | Size | Used for |
|---|---|---|
| `--text-display` | 36px | Status headline and big gauge numbers (not body text) |
| `--text-heading` | 22px | Brand, section headings, trouble code names in the list |
| `--text-body` | 17px | Everything you read, buttons |
| `--text-small` | 14px | Captions, units, tab labels, urgency words |

So body text uses three sizes. Nothing is smaller than 14px. Numbers use `font-variant-numeric: tabular-nums`
so values do not jump while live gauges update. Labels are sentence case.

## Plain-English trouble codes

`ui.js` holds a dictionary of about 90 common codes (misfires P0300 to P0308, lean and rich P0171 to P0175,
catalyst P0420 and P0430, fuel vapor P0440 to P0457, cam timing P0011 to P0022, oxygen sensors, coils,
sensors, charging system, computer, transmission warning, U-codes, wheel speed sensor C-codes).
Each entry has a short name, an urgency, **what it means** and **what to do**. Codes that are not in the dictionary
fall back to a family description (for example "Brakes, steering or suspension code") plus the name the adapter supplies,
with generic safe advice.

Urgency has three levels in plain words: **Urgent** (stop driving soon and get help), **Fix soon** (in the next week or two),
**Can wait** (safe to drive). Misfire advice repeats that a flashing check engine light means stop driving.
The 5.4L 3V spark plug note ("plugs can snap when removed") is general model knowledge, not data from the car.

Results are grouped as the car groups them: stored, pending, permanent. Each group has one line explaining what the word means,
so the user learns the vocabulary without a glossary.

## Read-only, always visible

- The top bar says "Read-only. It never changes your car." on every screen.
- The Connect screen repeats it in plain words.
- There is no button, menu item or code path for clearing codes or changing anything. `ui.js` never sends commands itself, it only calls `connect`, `runScan`, `startLive`, `stopLive`, `cancel` and `disconnect` on the adapter. `test_ui/run_ui_checks.py` fails if a button label looks like a write action or if `ui.js` mentions the transport.

## Demo mode

"Try demo with fake data" runs the same screens against `NavLink.createDemoAdapter` (`demo.js`), which has exactly the adapter API from `docs/API.md`
(events, result shape, `demo: true`, error codes with `userMessage`). While it is active a solid ice-blue bar at the top of the screen says
"Demo data. Nothing on this screen comes from a real car." with an Exit demo button, and shared reports start with a "DEMO DATA" line.
A selector on the Connect screen chooses what the pretend car has: some codes, no codes, or a car that does not answer.
Opening `index.html?demo=codes` (or `clean`, `error`) starts demo mode directly. No fake values are ever produced by the real adapter path.

## Sharing and privacy

- Report text is built in `ui.js` from the scan result. It has the time, scanner name, light status, codes with explanations, self-check status, the saved snapshot and live readings.
- The VIN is **off by default**. A switch adds it. The technical log is also off by default, and when on it drops the VIN request line and masks any 17 character VIN-like text.
- No name, address, location, insurance or account data is collected or stored anywhere. Nothing is saved in `localStorage`.
- Share uses the Web Share API when the browser has it (file first, text second). Copy uses the clipboard, with a select-and-copy fallback for browsers that block the clipboard. Save as file downloads a `.txt`.

## Safety of the screen code

- No `innerHTML` anywhere in `ui.js` or `demo.js`. All adapter text (device name, code descriptions, warnings, units, log lines) goes through `textContent` or text nodes. Icons and gauges are built from fixed path strings with `createElementNS`.
- `test_ui/run_ui_checks.py` injects `<img onerror=...>` through every adapter text field and fails if anything runs or an image appears.

## Motion

Short transitions (160ms for controls, 300ms for the progress bar, 400ms for needles), ease-out `cubic-bezier(0.22, 1, 0.36, 1)`,
on named properties only (`transform`, `background-color`, `border-color`, `color`). No `transition: all`, no idle loops.
`@media (prefers-reduced-motion: reduce)` turns them all off (checked in the test).

## Touch

Every button, select, tab, list row and checkbox is at least 44px tall and wide (the test measures them). Checkboxes are drawn as 44px squares. Code rows are 60px tall and open on tap. The bottom bar respects the phone's safe area.

## Things deliberately left out

No marketing hero, no eyebrow labels, no decorative chips or badges, no "LIVE" dot, no numbered headings except the real 1 to 7 help list, no cards inside cards (sections are separated by 1px lines), no em-dashes in copy.

## Compatibility help panel

The Help tab lists, in order: BLE not classic Bluetooth, Chrome on Android, https, Bluetooth and Location and Nearby devices permissions, close other apps and forget the scanner in Android Bluetooth settings,
wake the car, and picking the right device in the list. It also shows a live check of this browser (Bluetooth available, secure page, share button), a link to `docs/RESEARCH.md` for other apps, and the technical log.

## How it was checked

`python3 test_ui/run_ui_checks.py` (system Chrome through Playwright) walks the screens at 390x844 and 1280x800 and fails on: console errors or failed requests, horizontal scroll, tap targets under 44px, text under 14px,
more than two font families or three body sizes, text contrast under 4.5 to 1 (3 to 1 for large text), HTML injection, VIN in the default report, write-looking buttons, `transition: all`, dashes, and a missing reduced-motion block.
It writes the screenshots in `shots/` (`navigator_<mobile|tablet>_<state>.png`).
