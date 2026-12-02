#!/usr/bin/env python3
"""Navigator link UI checks and screenshots.

Renders index.html in headless Chrome at phone portrait (390x844) and tablet landscape (1280x800),
walks the real screens (using the built-in demo adapter, plus a fake adapter for the safety checks),
saves screenshots to shots/, and fails if any rule is broken:
  no console errors, no horizontal scroll, tap targets >= 44px, <= 2 font families,
  <= 3 body font sizes, AA text contrast, nothing above 13px rule broken, no unsafe HTML from the
  adapter, no write actions in the UI, VIN off by default in the shared report.

Setup (once):  pip install playwright   (uses the system Google Chrome, no browser download)
Run:           python3 test_ui/run_ui_checks.py            (screenshots go to shots/)
Options:       --no-shots   run checks only
Exit code 0 means every check passed.
"""
import argparse
import functools
import http.server
import json
import os
import re
import sys
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, 'shots')
VIEWPORTS = {'mobile': (390, 844), 'tablet': (1280, 800)}
FAILS = []
NOTES = []


def fail(msg):
    FAILS.append(msg)
    print('FAIL  ' + msg)


def ok(msg):
    print('ok    ' + msg)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_server():
    handler = functools.partial(Quiet, directory=ROOT)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/index.html' % srv.server_address[1]


PAGE_AUDIT_JS = r"""
() => {
  const out = {scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
               small: [], tap: [], overflow: [], sizes: {}, families: {}, contrast: []};
  const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const label = e => (e.id ? '#' + e.id : e.tagName.toLowerCase()) + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') + ' "' + (e.textContent || '').trim().slice(0, 30) + '"';
  // tap targets
  document.querySelectorAll('button, select, summary, input, a[href]').forEach(e => {
    if (!vis(e)) return;
    let box = e.getBoundingClientRect();
    if (e.tagName === 'INPUT') { const l = e.closest('label'); if (l) { const lb = l.getBoundingClientRect(); box = {width: Math.max(box.width, lb.width), height: Math.max(box.height, lb.height)}; } }
    if (box.width < 44 - 0.5 || box.height < 44 - 0.5) out.tap.push(label(e) + ' ' + Math.round(box.width) + 'x' + Math.round(box.height));
  });
  // overflow of text boxes
  document.querySelectorAll('body *').forEach(e => {
    if (!vis(e) || e.closest('svg') || e.tagName === 'TEXTAREA' || e.tagName === 'PRE') return;
    const r = e.getBoundingClientRect();
    if (r.right > window.innerWidth + 1 || r.left < -1) out.overflow.push(label(e) + ' right=' + Math.round(r.right));
  });
  // font sizes + families + contrast
  const parse = s => { let m = s.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    m = s.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ \/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; } return null; };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const bgOf = e => { const chain = []; for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c[3] > 0) { chain.push(c); if (c[3] >= 1) break; } }
    let base = [10, 15, 16, 1]; for (let i = chain.length - 1; i >= 0; i--) base = over(chain[i], base); return base; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  document.querySelectorAll('body *').forEach(e => {
    if (!vis(e)) return;
    const own = Array.from(e.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own) return;
    const cs = getComputedStyle(e);
    const px = Math.round(parseFloat(cs.fontSize) * 10) / 10;
    const display = e.matches('h1, .dial-value, .tile-value');
    const key = display ? 'display' : String(px);
    out.sizes[key] = (out.sizes[key] || 0) + 1;
    if (px < 13.5) out.small.push(label(e) + ' ' + px + 'px');
    const fam = cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
    out.families[fam] = (out.families[fam] || 0) + 1;
    const fg = parse(cs.color); const bg = bgOf(e);
    if (fg) { const f2 = over(fg, bg); const L1 = lum(f2), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const big = px >= 24 || (px >= 18.66 && parseInt(cs.fontWeight) >= 700);
      if (ratio < (big ? 3 : 4.5)) out.contrast.push(label(e) + ' ratio ' + ratio.toFixed(2)); }
  });
  // SVG tick labels
  document.querySelectorAll('svg text').forEach(t => { if (!vis(t)) return; const cs = getComputedStyle(t); out.sizes['svg:' + cs.fontSize] = 1; });
  return out;
}
"""


def audit(page, tag):
    r = page.evaluate(PAGE_AUDIT_JS)
    if r['scrollW'] > r['innerW']:
        fail('%s: horizontal scroll (%d > %d)' % (tag, r['scrollW'], r['innerW']))
    for t in r['tap']:
        fail('%s: tap target under 44px: %s' % (tag, t))
    for t in r['overflow'][:5]:
        fail('%s: element outside the screen: %s' % (tag, t))
    for t in r['small'][:5]:
        fail('%s: text under 14px: %s' % (tag, t))
    for t in r['contrast'][:8]:
        fail('%s: low contrast: %s' % (tag, t))
    body_sizes = [k for k in r['sizes'] if not k.startswith('svg:') and k != 'display']
    if len(body_sizes) > 3:
        fail('%s: more than 3 body font sizes: %s' % (tag, body_sizes))
    if len(r['families']) > 2:
        fail('%s: more than 2 font families: %s' % (tag, list(r['families'])))
    return r


def snap(page, vp, name, shots, full=False):
    if not shots:
        return
    path = os.path.join(SHOTS, 'navigator_%s_%s.png' % (vp, name))
    page.screenshot(path=path, full_page=full)


def wait_title(page, text, timeout=15000):
    page.wait_for_function("t => document.getElementById('heroTitle').textContent.includes(t)", arg=text, timeout=timeout)


def walk(browser, url, vp, shots, vp_stub=True):
    w, h = VIEWPORTS[vp]
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if vp == 'mobile' else 1,
                              has_touch=(vp == 'mobile'), is_mobile=(vp == 'mobile'))
    page = ctx.new_page()
    if vp_stub:
        # Headless Chrome has no Bluetooth. A bare stub makes the page behave as on Android Chrome (tap handlers are demo only).
        page.add_init_script("if (!navigator.bluetooth) Object.defineProperty(navigator, 'bluetooth', { value: {}, configurable: true });")
    errors = []
    page.on('console', lambda m: errors.append('console ' + m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.on('requestfailed', lambda r: errors.append('requestfailed: ' + r.url))
    page.on('response', lambda r: errors.append('http %d: %s' % (r.status, r.url)) if r.status >= 400 else None)
    page.goto(url)
    page.wait_for_selector('#primaryBtn')
    page.evaluate('document.fonts.ready')

    # not connected
    assert 'Not connected' in page.inner_text('#heroTitle'), page.inner_text('#heroTitle')
    audit(page, vp + ' not connected'); snap(page, vp, 'not_connected', shots)
    if page.is_visible('#demobar'):
        fail(vp + ': demo bar visible in real mode')

    # help
    page.click('.nav-btn[data-view=help]'); page.wait_for_timeout(200)
    audit(page, vp + ' help'); snap(page, vp, 'help', shots); snap(page, vp, 'help_full', shots, full=True)
    page.click('.nav-btn[data-view=connect]')

    # demo mode on
    page.click('#demoStart')
    page.wait_for_timeout(350)
    if not page.is_visible('#demobar') or 'Demo data' not in page.inner_text('#demobar'):
        fail(vp + ': demo indicator not shown')
    snap(page, vp, 'connecting', shots)
    wait_title(page, 'Scanner connected')
    audit(page, vp + ' connected'); snap(page, vp, 'connected', shots)
    snap(page, vp, 'demo_mode', shots)

    # scanning
    page.click('#primaryBtn')
    page.wait_for_timeout(1700)
    audit(page, vp + ' scanning'); snap(page, vp, 'scanning', shots)
    wait_title(page, 'problems found')
    page.wait_for_timeout(250)
    audit(page, vp + ' results codes'); snap(page, vp, 'results', shots); snap(page, vp, 'results_full', shots, full=True)
    # open a second code detail
    page.click('.dtc:nth-of-type(2) > summary') if page.query_selector('.dtc:nth-of-type(2) > summary') else None
    detail = page.inner_text('#results')
    for needle in ('P0303', 'What it means', 'What to do', 'Fix soon', 'Pending codes'):
        if needle not in detail:
            fail('%s: results missing text %r' % (vp, needle))

    # share
    page.click('.nav-btn[data-view=share]'); page.wait_for_timeout(200)
    audit(page, vp + ' share'); snap(page, vp, 'share', shots)
    text = page.input_value('#reportBox')
    if re.search(r'DEMO0DEMO0DEMO000', text):
        fail(vp + ': VIN present in report by default')
    if 'DEMO DATA' not in text:
        fail(vp + ': demo report is not marked as demo data')
    page.check('#vinSwitch'); page.wait_for_timeout(100)
    if 'DEMO0DEMO0DEMO000' not in page.input_value('#reportBox'):
        fail(vp + ': VIN switch did not add the VIN')
    page.uncheck('#vinSwitch')

    # gauges
    page.click('.nav-btn[data-view=gauges]'); page.wait_for_timeout(200)
    audit(page, vp + ' gauges idle')
    page.click('#liveBtn'); page.wait_for_timeout(1800)
    audit(page, vp + ' gauges live'); snap(page, vp, 'gauges', shots); snap(page, vp, 'gauges_full', shots, full=True)
    spd = page.inner_text('#dials .dial:nth-child(1) .dial-value')
    if not re.match(r'^\d', spd):
        fail('%s: speed gauge shows %r' % (vp, spd))
    page.click('#liveBtn'); page.wait_for_timeout(200)

    # clean scenario
    page.click('.nav-btn[data-view=connect]')
    page.select_option('#demoScenario', 'clean')
    wait_title(page, 'Scanner connected')
    page.click('#primaryBtn'); wait_title(page, 'No trouble codes found', 20000); page.wait_for_timeout(250)
    audit(page, vp + ' results clean'); snap(page, vp, 'results_clean', shots)

    # error scenario
    page.click('.nav-btn[data-view=connect]')
    page.select_option('#demoScenario', 'error')
    wait_title(page, 'Scanner connected')
    page.click('#primaryBtn'); wait_title(page, 'did not finish', 20000); page.wait_for_timeout(250)
    audit(page, vp + ' error'); snap(page, vp, 'error', shots)

    # exit demo
    page.click('#demoExit'); page.wait_for_timeout(300)
    if page.is_visible('#demobar'):
        fail(vp + ': demo bar still visible after exit')

    # buttons never offer a write action
    labels = page.eval_on_selector_all('button', 'els => els.map(e => e.textContent.trim())')
    for l in labels:
        if re.search(r'\b(clear|erase|reset|delete|program|write)\b', l, re.I):
            fail('%s: button looks like a write action: %r' % (vp, l))

    real_errors = [e for e in errors]
    for e in real_errors:
        fail('%s: %s' % (vp, e))
    ctx.close()


def no_bluetooth_shots(browser, url, shots):
    for vp, (w, h) in VIEWPORTS.items():
        ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if vp == 'mobile' else 1)
        page = ctx.new_page()
        page.add_init_script("Object.defineProperty(navigator, 'bluetooth', { value: undefined, configurable: true });")
        page.goto(url); page.wait_for_selector('#primaryBtn')
        if 'not available' not in page.inner_text('#heroTitle'):
            fail(vp + ': no-Bluetooth message missing')
        audit(page, vp + ' no bluetooth'); snap(page, vp, 'no_bluetooth', shots)
        ctx.close()


def safety_checks(browser, url):
    """Fake adapter that tries to inject HTML through every text field."""
    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""
      window.__xss = 0; window.NAVLINK_DEMO_SPEED = 0;
      window.__shared = null; if (!navigator.bluetooth) Object.defineProperty(navigator, 'bluetooth', { value: {}, configurable: true });
      Object.defineProperty(navigator, 'share', { value: async d => { window.__shared = d; }, configurable: true });
    """)
    page.goto(url); page.wait_for_selector('#primaryBtn')
    page.evaluate("""() => {
      const bad = '<img src=x onerror="window.__xss=1">';
      const handlers = {};
      const adapter = {
        demo: false, supported: true, connected: false, state: 'idle',
        on(e, f) { (handlers[e] = handlers[e] || []).push(f); return () => {}; }, off() {},
        async connect() { this.connected = true; return { deviceName: bad }; },
        async disconnect() {}, cancel() {}, async stopLive() {},
        async startLive(p, cb) { cb({ 'Speed': { value: 12, unit: bad }, 'Engine RPM': { value: 900, unit: 'rpm' } }); },
        async runScan() { return { vin: 'ABCDEFGHJKLMNPRST', milOn: true, dtcCount: 1,
          stored: [{ code: 'P0300', desc: bad, hint: bad }, { code: 'P9999', desc: bad }], pending: [], permanent: [],
          readiness: { misfire: 'ready', evap: 'not_ready' }, freezeFrame: { code: 'P0300', values: { 'Engine RPM': { value: 1200, unit: bad } } },
          warnings: [bad], live: [{ pid: '010C', name: bad, value: 1, unit: bad }] }; }
      };
      window.NavLink.createAdapter = () => adapter;
    }""")
    page.click('#primaryBtn'); wait_title(page, 'Scanner connected', 8000)
    page.click('#primaryBtn'); wait_title(page, 'problems found', 8000)
    page.click('.nav-btn[data-view=gauges]'); page.click('#liveBtn'); page.wait_for_timeout(300)
    page.click('.nav-btn[data-view=share]'); page.check('#vinSwitch')
    page.wait_for_timeout(200)
    if page.evaluate('window.__xss') != 0:
        fail('safety: injected script ran')
    if page.query_selector('img'):
        fail('safety: adapter text created an <img> element')
    body = page.inner_text('body')
    if '<img src=x' not in body and '<img src=x' not in page.input_value('#reportBox'):
        fail('safety: adapter text was not shown literally')
    else:
        ok('adapter text is shown as plain text, nothing injected')
    # sharing: payload must follow the toggles
    page.click('#shareBtn'); page.wait_for_timeout(200)
    shared = page.evaluate('window.__shared')
    if not shared:
        fail('safety: Web Share was not used')
    else:
        txt = shared.get('text') or ''
        if 'VIN: ABCDEFGHJKLMNPRST' not in txt and not shared.get('files'):
            fail('safety: VIN switch on but VIN missing from shared text')
        ok('Web Share called with a report')
    page.uncheck('#vinSwitch'); page.wait_for_timeout(100)
    if 'ABCDEFGHJKLMNPRST' in page.input_value('#reportBox'):
        fail('safety: VIN still in report after switching it off')
    if errors:
        fail('safety: page errors ' + str(errors))
    ctx.close()


def copy_fallback_check(browser, url):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
    page = ctx.new_page()
    page.add_init_script("window.NAVLINK_DEMO_SPEED = 0; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });")
    page.goto(url + '?demo=codes')
    wait_title(page, 'Scanner connected', 8000)
    page.click('#primaryBtn'); wait_title(page, 'problems found', 8000)
    page.click('.nav-btn[data-view=share]')
    if page.is_visible('#shareBtn'):
        fail('copy: Share button shown although Web Share is missing')
    if 'primary' not in (page.get_attribute('#copyBtn', 'class') or ''):
        fail('copy: Copy is not the main button when Web Share is missing')
    page.click('#copyBtn'); page.wait_for_timeout(300)
    msg = page.inner_text('#shareFeedback')
    if not msg:
        fail('copy: no feedback after copy')
    else:
        ok('copy feedback: ' + msg)
    ctx.close()


def reduced_motion_check(browser, url):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    page = ctx.new_page(); page.goto(url)
    d = page.evaluate("getComputedStyle(document.getElementById('primaryBtn')).transitionDuration")
    if d not in ('0s',):
        fail('reduced motion: button transition is %s' % d)
    else:
        ok('reduced motion turns button transitions off')
    ctx.close()


def static_checks():
    files = {n: open(os.path.join(ROOT, n), encoding='utf-8').read() for n in ('index.html', 'style.css', 'ui.js', 'demo.js')}
    for n, s in files.items():
        if re.search(r'transition:\s*all', s):
            fail(n + ': uses transition: all')
        if '\u2014' in s or re.search(r'\s\u2013\s', s):
            fail(n + ': em dash or spaced en dash found')
        if re.search(r'eyebrow|kicker', s, re.I):
            fail(n + ': eyebrow or kicker markup')
    if 'prefers-reduced-motion' not in files['style.css']:
        fail('style.css: no prefers-reduced-motion block')
    if re.search(r'innerHTML|outerHTML|insertAdjacentHTML|document\.write', files['ui.js'] + files['demo.js']):
        fail('ui.js/demo.js: uses an HTML string API')
    fams = set(re.findall(r"font-family:\s*'([^']+)'", files['style.css']))
    if len(fams) > 2:
        fail('style.css: more than 2 font families declared: %s' % fams)
    if re.search(r'\b(clearDtc|eraseCodes|clearCodes|sendCommand\(|\\.send\(|\b04\b.*clear)', files['ui.js']):
        fail('ui.js: contains something that looks like a command sender')
    if re.search(r'(\.send\(|transmit|isAllowedCommand)', files['ui.js']):
        fail('ui.js: talks to the transport directly')
    ok('static checks done (no transition: all, no dashes, no HTML string APIs, no command sending in ui.js)')


def mocked_web_bluetooth_check(browser, url):
    """Exercise the real ble.js + obd.js + ui.js path against a mocked navigator.bluetooth in Chrome."""
    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append('console ' + m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.add_init_script("""
      (() => {
        const enc = new TextEncoder(), dec = new TextDecoder();
        const replies = {
          ATZ: 'ELM327 v1.5\\r\\r>', ATE0: 'OK\\r\\r>', ATL0: 'OK\\r\\r>', ATS0: 'OK\\r\\r>', ATH0: 'OK\\r\\r>', ATSP0: 'OK\\r\\r>',
          '0100': '4100BE3EA813\\r\\r>', ATDPN: 'A6\\r\\r>',
          '0120': '412080018001\\r\\r>', '0140': '414044000000\\r\\r>',
          '0902': '014\\r0:490201314847\\r1:434D3832363333\\r2:41303034333532\\r\\r>',
          '0101': '41018107E500\\r\\r>', '03': '43010303\\r\\r>', '07': '4700\\r\\r>', '0A': '4A00\\r\\r>',
          '020200': '4202000303\\r\\r>', '0104': '410440\\r\\r>', '0105': '41055A\\r\\r>',
          '0106': '410680\\r\\r>', '0107': '410782\\r\\r>', '0108': '410880\\r\\r>', '0109': '410981\\r\\r>',
          '010C': '410C1AF8\\r\\r>', '010D': '410D00\\r\\r>', '010F': '410F41\\r\\r>', '0110': '41100190\\r\\r>',
          '0111': '411126\\r\\r>', '012F': '412F80\\r\\r>', '0133': '413365\\r\\r>', '0142': '41423582\\r\\r>'
        };
        let buf = ''; const listeners = {};
        const notifyCh = {
          uuid: '0000fff1-0000-1000-8000-00805f9b34fb',
          properties: { read: true, notify: true, write: false, writeWithoutResponse: false, indicate: false },
          addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
          removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
          async startNotifications() { return this; },
          async stopNotifications() { return this; }
        };
        const emit = txt => {
          const b = enc.encode(txt);
          for (let i = 0; i < b.length; i += 20) {
            const chunk = b.slice(i, i + 20);
            setTimeout(() => {
              notifyCh.value = new DataView(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength));
              (listeners['characteristicvaluechanged'] || []).forEach(f => f({ target: notifyCh }));
            }, 2);
          }
        };
        const writeCh = {
          uuid: '0000fff2-0000-1000-8000-00805f9b34fb',
          properties: { read: false, notify: false, write: true, writeWithoutResponse: true, indicate: false },
          async writeValueWithoutResponse(v) {
            const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
            buf += dec.decode(bytes);
            if (buf.includes('\\r')) {
              const cmd = buf.replace(/[\\r\\n ]+/g, '').toUpperCase(); buf = '';
              window.__sentCmds = (window.__sentCmds || []).concat([cmd]);
              emit(replies[cmd] || 'NO DATA\\r\\r>');
            }
          }
        };
        const svc = { uuid: '0000fff0-0000-1000-8000-00805f9b34fb', async getCharacteristics() { return [notifyCh, writeCh]; } };
        const dev = {
          name: 'MOCK-BLE-ELM', addEventListener() {}, removeEventListener() {},
          gatt: { connected: false, async connect() { this.connected = true; return this; }, disconnect() { this.connected = false; }, async getPrimaryServices() { return [svc]; } }
        };
        Object.defineProperty(navigator, 'bluetooth', { value: { async requestDevice() { return dev; } }, configurable: true });
      })();
    """)
    page.goto(url)
    page.wait_for_selector('#primaryBtn')
    page.click('#primaryBtn')
    wait_title(page, 'Scanner connected', 10000)
    page.click('#primaryBtn')
    wait_title(page, '1 problem found', 15000)
    res_text = page.inner_text('#results')
    if 'P0303' not in res_text:
        fail('mocked Web Bluetooth: expected P0303 in results')
    sent = page.evaluate('window.__sentCmds || []')
    if '04' in sent or any(c.startswith('04') for c in sent):
        fail('mocked Web Bluetooth: sent clear-codes command!')
    if not sent or 'ATZ' not in sent or '03' not in sent:
        fail('mocked Web Bluetooth: expected real ble.js ELM commands, got ' + str(sent))
    else:
        ok('real ble.js + obd.js + ui.js ran full scan over mocked navigator.bluetooth (%d commands, all read-only)' % len(sent))
    for e in errors:
        fail('mocked Web Bluetooth: ' + e)
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--no-shots', action='store_true')
    args = ap.parse_args()
    shots = not args.no_shots
    os.makedirs(SHOTS, exist_ok=True)
    srv, url = start_server()
    static_checks()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        for vp in VIEWPORTS:
            print('--- ' + vp)
            walk(browser, url, vp, shots)
        print('--- no bluetooth')
        no_bluetooth_shots(browser, url, shots)
        print('--- mocked Web Bluetooth (real ble.js)')
        mocked_web_bluetooth_check(browser, url)
        print('--- safety and sharing')
        safety_checks(browser, url)
        copy_fallback_check(browser, url)
        reduced_motion_check(browser, url)
        browser.close()
    srv.shutdown()
    print()
    if FAILS:
        print('%d check(s) failed' % len(FAILS))
        sys.exit(1)
    print('ALL UI CHECKS PASSED')


if __name__ == '__main__':
    main()
