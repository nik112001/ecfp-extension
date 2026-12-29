#!/usr/bin/env node
// Browser tests for the eCFP extension.
//   node tests/browser.mjs [extension dir] [--only=text]
// The extension dir defaults to the repo root and must already be built.
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep } from './lib/chrome.mjs';
import * as m from './lib/mocks.mjs';

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).toLowerCase();
const extensionDir = path.resolve(args.find((a) => !a.startsWith('--')) ?? path.join(import.meta.dirname, '..'));

const MAX_PAGES = 8;
const TIME_LIMIT_MS = 58_000;
const NOTE = 'Illustrative estimate. Based on older figures that are under review.';
const IDLE = 'Open an email to see its footprint';
const GMAIL = 'https://mail.google.com/mail/u/0/';
const OUTLOOK = 'https://outlook.live.com/mail/0/';

// ── Expected numbers ─────────────────────────────────────────────────────────

const grams = (mb, recipients, sameDomain = false) =>
  (0.3 + 11 * Math.max(mb, 0.01) * (sameDomain ? 0.6 : 1)) * Math.min(1 + 0.25 * (recipients - 1), 3);
const tierOf = (g) => (g < 2 ? 'LOW' : g <= 10 ? 'MED' : 'HIGH');

// ── Widget reading and assertions ────────────────────────────────────────────

const READ_WIDGET = `(() => {
  const w = document.getElementById('ecfp-widget');
  if (!w) return { exists: false };
  const text = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
  const all = (s) => [...w.querySelectorAll(s)].map(text).filter(Boolean);
  const shown = w.innerText.replace(/\\s+/g, ' ').trim();
  const size = shown.match(/([\\d.]+) MB · (\\d+) recipients?/);
  return {
    exists: true, hidden: w.classList.contains('ecfp-hidden'), displayed: w.getClientRects().length > 0, shown,
    grams: shown.match(/([\\d.]+) ?g CO₂e/)?.[1] ?? null,
    tier: [...w.querySelectorAll('*')].filter((e) => !e.children.length).map(text).find((t) => /^(LOW|MED|HIGH)$/.test(t)) ?? null,
    mb: size ? Number(size[1]) : null, recipients: size ? Number(size[2]) : null,
    composing: /composing/i.test(shown), idle: all('.ecfp-idle'), tips: all('.ecfp-tip'), notes: all('.ecfp-note'),
  };
})()`;

const describe = (s) => (!s?.exists ? 'no widget' : `${s.hidden ? '[hidden] ' : ''}"${s.shown}"`);
const near = (a, b) => a !== null && Math.abs(Number(a) - b) < 0.0061; // two decimals shown

/** Checks a result; returns null when it matches, else what was wanted. */
function resultCheck({ mb = 0.01, recipients = 1, sameDomain = false, composing = false }) {
  const g = grams(mb, recipients, sameDomain);
  return {
    wanted: `${g.toFixed(2)} g ${tierOf(g)}, ${mb.toFixed(2)} MB, ${recipients} recipient(s)${composing ? ', composing' : ', not composing'}`,
    test: (s) => s.exists && !s.hidden && s.displayed && near(s.grams, g) && s.tier === tierOf(g)
      && near(s.mb, mb) && s.recipients === recipients && s.composing === composing,
  };
}
const idleCheck = {
  wanted: `idle message "${IDLE}"`,
  test: (s) => s.exists && !s.hidden && s.idle.length === 1 && s.idle[0] === IDLE && s.grams === null && !/unable|error/i.test(s.shown),
};

function assert(ok, message) { if (!ok) throw new Error(message); }

const resultsSeen = []; // every result any test looked at, for the note test
let marker = 0;

class Mail {
  constructor(browser, page, scenario) { Object.assign(this, { browser, page, scenario }); }

  /** Loads a mock at a mail URL. The marker lets the service worker find this tab. */
  async open(url, html) {
    this.marker = `ecfptest=${++marker}.`;
    const [base, hash] = url.split('#');
    await this.page.navigate(`${base}?${this.marker}${hash ? `#${hash}` : ''}`, html);
  }
  gmail(mail, compose) { return this.open(`${GMAIL}#inbox/FMfcgzQexampleA`, m.gmailPage(mail, compose)); }
  outlook(mail) { return this.open(`${OUTLOOK}inbox/id/AAQkexample`, m.outlookPage(mail)); }

  /** Replaces a mock region the way the mail app would, through its own Trusted Types policy. */
  swap(id, html, hash) {
    return this.page.evaluate(`(() => {
      window.mockPolicy ??= trustedTypes.createPolicy('mock', { createHTML: (x) => x });
      document.getElementById(${JSON.stringify(id)}).innerHTML = mockPolicy.createHTML(${JSON.stringify(html)});
      ${hash ? `location.hash = ${JSON.stringify(hash)};` : ''}
    })()`);
  }
  /** Unrelated page activity every 300 ms, as in a live inbox. */
  makeBusy() {
    return this.page.evaluate(`void setInterval(() => document.getElementById('noise').replaceChildren(document.createElement('b')), 300)`);
  }

  async state() {
    const s = await this.page.evaluate(READ_WIDGET);
    if (s.exists && !s.hidden && s.grams !== null) resultsSeen.push({ scenario: this.scenario, notes: s.notes });
    return s;
  }
  /** Waits for a state to appear within `within` ms, then requires it to last `hold` ms. */
  async expect({ wanted, test }, { within = 4000, hold = 700 } = {}) {
    const start = Date.now();
    let s = await this.state();
    while (!test(s)) {
      assert(Date.now() - start < within, `wanted ${wanted} within ${within} ms; got ${describe(s)}`);
      await sleep(50);
      s = await this.state();
    }
    for (const end = Date.now() + hold; Date.now() < end;) {
      await sleep(100);
      s = await this.state();
      assert(test(s), `wanted ${wanted} to last ${hold} ms; it changed to ${describe(s)}`);
    }
    return s;
  }
  result(options, timing) { return this.expect(resultCheck(options), timing); }

  /** A real mouse click on the close button, held for 100 ms. */
  async clickClose() {
    const p = await this.page.evaluate(`(() => {
      const b = document.getElementById('ecfp-close'); if (!b) return null;
      const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return { x, y, onTop: b.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert(p, 'no #ecfp-close button');
    assert(p.onTop, 'the close button is covered by something else');
    await this.page.mouse('mouseMoved', p.x, p.y);
    await this.page.mouse('mousePressed', p.x, p.y);
    await sleep(100);
    await this.page.mouse('mouseReleased', p.x, p.y);
  }
  toggle() { return this.browser.sendToTab(this.marker, { type: 'ECFP_TOGGLE_WIDGET' }); }
}

const HIDDEN = { wanted: 'the widget to be hidden', test: (s) => s.exists && s.hidden && !s.displayed };
const STEADY = { hold: 2500 }; // longer than any poll in the extension, for "must not happen" checks

// ── Tests ────────────────────────────────────────────────────────────────────

const tests = [];
const test = (name, run) => tests.push({ name, run });
const att = m.gmailAttachment;

test('Gmail: no email open shows the idle message', async (t) => {
  await t.open(`${GMAIL}#inbox`, m.gmailPage(m.gmailInbox));
  await t.expect(idleCheck, STEADY);
});
test('Outlook: no email open shows the idle message', async (t) => {
  await t.open(OUTLOOK, m.outlookPage('<div>Select an item to read</div>'));
  await t.expect(idleCheck, STEADY);
});
test('Gmail: simple external read is 0.41 g LOW', async (t) => {
  await t.gmail(m.gmailRead());
  await t.result({ mb: 0.01 });
});
test('Gmail: same-domain read gets the discount', async (t) => {
  await t.gmail(m.gmailRead({ from: 'bob@acme.com', attachments: [att('plan.pdf', '2 MB')] }));
  await t.result({ mb: 2, sameDomain: true });
});
test('Gmail: one outside recipient cancels the discount', async (t) => {
  await t.gmail(m.gmailRead({ from: 'bob@acme.com', to: [m.ME, 'x@vendor.com'] }));
  await t.result({ recipients: 2 });
});

test('Gmail: one 2 MB attachment is 22.30 g HIGH', async (t) => {
  await t.gmail(m.gmailRead({ attachments: [att('report.pdf', '2 MB')] }));
  await t.result({ mb: 2 });
});
test('Gmail: two attachments add up', async (t) => {
  await t.gmail(m.gmailRead({ attachments: [att('report.pdf', '2 MB'), att('photo.jpg', '512 KB')] }));
  await t.result({ mb: 2.5 });
});
test('Gmail: attachment without a visible size counts 0.5 MB', async (t) => {
  await t.gmail(m.gmailRead({ attachments: [att('notes.pdf')] }));
  await t.result({ mb: 0.5 });
});
test('Gmail: known and unknown attachment sizes add up', async (t) => {
  await t.gmail(m.gmailRead({ attachments: [att('report.pdf', '2 MB'), att('notes.pdf')] }));
  await t.result({ mb: 2.5 });
});
test('Gmail: "report 5 MB.pdf" is a name, not a size', async (t) => {
  await t.gmail(m.gmailRead({ attachments: [att('report 5 MB.pdf', '2 MB')] }));
  await t.result({ mb: 2 });
  await t.gmail(m.gmailRead({ attachments: [att('report 5 MB.pdf')] }));
  await t.result({ mb: 0.5 });
});

for (const busy of [false, true]) {
  test(`Gmail: switching emails updates within 2.5 s, ${busy ? 'page mutating every 300 ms' : 'quiet page'}`, async (t) => {
    await t.gmail(m.gmailRead());
    await t.result({});
    if (busy) { await t.makeBusy(); await sleep(700); }
    await t.swap('mail', m.gmailRead({ body: 'x'.repeat(m.MB) }), 'inbox/FMfcgzQexampleB');
    await t.result({ mb: 1 }, { within: 2500 });
    await t.swap('mail', m.gmailRead({ to: [m.ME, 'x@vendor.com'] }), 'inbox/FMfcgzQexampleC');
    await t.result({ recipients: 2 }, { within: 2500 });
  });
}
test('Gmail: going back to the list returns to the idle message', async (t) => {
  await t.gmail(m.gmailRead());
  await t.result({});
  await t.swap('mail', m.gmailInbox, 'inbox');
  await t.expect(idleCheck, { within: 2500 });
});
test('Gmail: idle page does not re-render over 4 s', async (t) => {
  await t.gmail(m.gmailRead());
  await t.result({}, { hold: 1500 });
  const changes = await t.page.evaluate(`new Promise((done) => {
    let n = 0;
    new MutationObserver((r) => { n += r.length; }).observe(document.getElementById('ecfp-widget'),
      { childList: true, characterData: true, subtree: true });
    setTimeout(() => done(n), 4000);
  })`);
  assert(changes === 0, `the widget changed ${changes} time(s) with nothing happening on the page`);
});

// A click is lost if the button is replaced between press and release. Watch the widget
// for two refresh cycles; if it keeps re-rendering, start the press 50 ms before the next one.
const WORST_MOMENT = `new Promise((done) => {
  const renders = [];
  new MutationObserver(() => renders.push(performance.now()))
    .observe(document.getElementById('ecfp-widget'), { childList: true, subtree: true });
  setTimeout(() => {
    if (renders.length < 2) return done();
    const last = renders.at(-1), period = last - renders.at(-2);
    let wait = last + period - 50 - performance.now();
    while (wait < 0) wait += Math.max(period, 50);
    setTimeout(done, wait);
  }, 1400);
})`;
for (const busy of [false, true]) {
  test(`Close button works on the first click, 4 tries, ${busy ? 'page mutating every 300 ms' : 'quiet page'}`, async (t) => {
    for (let i = 1; i <= 4; i++) {
      await t.gmail(m.gmailRead());
      await t.result({}, { hold: 0 });
      if (busy) await t.makeBusy();
      await t.page.evaluate(WORST_MOMENT);
      await t.clickClose();
      await t.expect(HIDDEN, { within: 400, hold: 200 }).catch((e) => { throw new Error(`try ${i}: ${e.message}`); });
    }
  });
}
test('Toolbar message shows a closed widget again, then hides it', async (t) => {
  await t.gmail(m.gmailRead());
  await t.result({});
  await t.clickClose();
  await t.expect(HIDDEN);
  await t.toggle();
  await t.result({}, { within: 1500 });
  await t.toggle();
  await t.expect(HIDDEN, { within: 1000, ...STEADY });
});

test('Gmail compose: one external recipient gets no discount', async (t) => {
  await t.gmail(m.gmailInbox, m.gmailComposePopup(['x@other.com']));
  await t.result({ composing: true });
});
test('Gmail compose: same-domain recipient gets the discount', async (t) => {
  await t.gmail(m.gmailInbox, m.gmailComposePopup(['bob@acme.com']));
  await t.result({ composing: true, sameDomain: true });
});
test('Gmail compose: opening then closing returns to read mode', async (t) => {
  await t.gmail(m.gmailRead({ attachments: [att('report.pdf', '2 MB')] }));
  await t.result({ mb: 2 });
  await t.swap('compose', m.gmailComposePopup(['x@other.com']));
  await t.result({ composing: true });
  await t.swap('compose', '');
  await t.result({ mb: 2 }, STEADY);
});
test('Gmail: inline reply is detected as composing', async (t) => {
  await t.gmail(m.gmailRead());
  await t.result({});
  await t.swap('mail', m.gmailRead({ reply: m.gmailInlineReply(['ann@vendor.com']) }));
  await t.result({ composing: true });
});
test('Gmail: an open email alone is not composing', async (t) => {
  await t.gmail(m.gmailRead());
  await t.result({ composing: false }, STEADY);
});

// Draft attachments: the file area changes inside a draft that is already open.
const DRAFT = { composing: true };
for (const [size, mb] of [['512K', 0.5], ['2,048K', 2], ['2 MB', 2]]) {
  test(`Gmail draft: adding a "${size}" file counts ${mb} MB, removing it returns to 0.41 g`, async (t) => {
    await t.gmail(m.gmailInbox, m.gmailComposePopup(['x@other.com']));
    await t.result(DRAFT);
    await t.swap('files', m.gmailDraftFile('deck.pdf', size));
    await t.result({ ...DRAFT, mb }, { within: 2500 });
    await t.swap('files', '');
    await t.result(DRAFT, { within: 2500 });
  });
}
test('Outlook draft: one external recipient gets no discount', async (t) => {
  await t.outlook(m.outlookCompose(['x@other.com']));
  await t.result(DRAFT);
});
test('Outlook draft: adding a 2 MB file is 22.30 g HIGH, removing it returns to 0.41 g', async (t) => {
  await t.outlook(m.outlookCompose(['x@other.com']));
  await t.result(DRAFT);
  await t.swap('files', m.outlookDraftFile('deck.pdf', '2 MB'));
  await t.result({ ...DRAFT, mb: 2 }, { within: 2500 });
  await t.swap('files', '');
  await t.result(DRAFT, { within: 2500 });
});

const older = { from: 'cy@other.com', to: [m.ME, 'x@vendor.com', 'y@vendor.com'], attachments: [att('old.zip', '5 MB')] };
const newest = { attachments: [att('report.pdf', '2 MB')] };
test('Gmail thread: only the last message counts', async (t) => {
  await t.gmail(m.gmailThread([m.gmailMessage(older), m.gmailCollapsed('di@other.com'), m.gmailMessage(newest)]));
  await t.result({ mb: 2 });
});
test('Gmail thread: a collapsed message after the last expanded one is ignored', async (t) => {
  await t.gmail(m.gmailThread([m.gmailMessage(older), m.gmailMessage(newest), m.gmailCollapsed('di@other.com')]));
  await t.result({ mb: 2 });
});

test('Outlook: three name-only recipients count as 3', async (t) => {
  await t.outlook(m.outlookRead({ to: ['Bob Ray', 'Cy Poe', 'Di Fox'] }));
  await t.result({ recipients: 3 });
});
test('Outlook: a "New message" button alone is not composing', async (t) => {
  await t.outlook(m.outlookRead());
  await t.result({ composing: false }, STEADY);
});
test('Outlook: a real compose surface is composing, then returns to read mode', async (t) => {
  await t.outlook(m.outlookRead());
  await t.result({});
  await t.swap('mail', m.outlookCompose(['x@other.com', 'y@other.com']));
  await t.result({ composing: true, recipients: 2 });
  await t.swap('mail', m.outlookRead());
  await t.result({}, STEADY);
});
test('Widget appears on outlook.cloud.microsoft', async (t) => {
  await t.open('https://outlook.cloud.microsoft/mail/', m.outlookPage(m.outlookRead()));
  await t.result({});
});

const people = (n) => Array.from({ length: n }, (_, i) => `p${i}@other.com`);
const ATTACHMENT_TIP = /attach|file/i;
const RECIPIENT_TIP = /recipient|people|\bcc\b/i;
async function expectTips(t, email, expected, { attachment, recipient }) {
  await t.gmail(m.gmailRead(email));
  const s = await t.result(expected);
  const got = `tips: ${JSON.stringify(s.tips)}`;
  assert(s.tips.some((x) => ATTACHMENT_TIP.test(x)) === attachment, `${attachment ? 'missing' : 'unexpected'} attachment tip; ${got}`);
  assert(s.tips.some((x) => RECIPIENT_TIP.test(x)) === recipient, `${recipient ? 'missing' : 'unexpected'} recipient tip; ${got}`);
  if (!attachment && !recipient) assert(s.tips.length === 0, `wanted no tip; ${got}`);
}
test('Tips: large file at HIGH shows the attachment tip', (t) =>
  expectTips(t, { attachments: [att('video.mp4', '8 MB')] }, { mb: 8 }, { attachment: true, recipient: false }));
test('Tips: more than 5 recipients shows the recipient tip, unless a large file outranks it', async (t) => {
  const small = [att('memo.pdf', '100 KB')];
  await expectTips(t, { to: people(6), attachments: small }, { mb: 100 / 1024, recipients: 6 }, { attachment: false, recipient: true });
  // Only one tip is ever shown: a large file outweighs a long recipient list.
  await expectTips(t, { to: people(8), attachments: [att('deck.pdf', '8 MB')] }, { mb: 8, recipients: 8 }, { attachment: true, recipient: false });
});
test('Tips: exactly 5 recipients at MED shows no recipient tip', (t) =>
  expectTips(t, { to: people(5), attachments: [att('memo.pdf', '100 KB')] }, { mb: 100 / 1024, recipients: 5 }, { attachment: false, recipient: false }));
test('Tips: none at LOW, even with 12 recipients (multiplier capped at 3)', (t) =>
  expectTips(t, { to: people(12) }, { recipients: 12 }, { attachment: false, recipient: false }));

for (const [app, open, file] of [
  ['Gmail', (t) => t.gmail(m.gmailInbox, m.gmailComposePopup(['x@other.com'])), m.gmailDraftFile('deck.pdf', '2 MB')],
  ['Outlook', (t) => t.outlook(m.outlookCompose(['x@other.com'])), m.outlookDraftFile('deck.pdf', '2 MB')],
]) {
  test(`${app} draft: the attachment tip and the note appear while composing`, async (t) => {
    await open(t);
    await t.swap('files', file);
    await t.expect({
      wanted: 'a HIGH draft result with the attachment tip and the note',
      test: (s) => s.composing && s.tier === 'HIGH' && s.tips.some((x) => ATTACHMENT_TIP.test(x)) && s.notes.length === 1 && s.notes[0] === NOTE,
    });
  });
}

// ── Checks that need no page of their own ────────────────────────────────────

function checkManifest() {
  const manifest = JSON.parse(fs.readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8'));
  const allowed = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft'];
  for (const key of ['permissions', 'optional_permissions', 'optional_host_permissions']) {
    assert(!manifest[key]?.length, `manifest asks for ${key}: ${manifest[key]}`);
  }
  const hosts = [...(manifest.host_permissions ?? []), ...manifest.content_scripts.flatMap((c) => c.matches)];
  for (const h of hosts) assert(allowed.some((a) => h === `https://${a}/*`), `unexpected host in manifest: ${h}`);
}
function checkNotes() {
  assert(resultsSeen.length, 'no result was ever shown');
  const bad = [...new Set(resultsSeen.filter((r) => r.notes.length !== 1 || r.notes[0] !== NOTE).map((r) => r.scenario))];
  assert(!bad.length, `missing or wrong in ${bad.length} test page(s), e.g. "${bad[0]}"`);
}

// ── Runner ───────────────────────────────────────────────────────────────────

const started = Date.now();
let passed = 0;
let failed = 0;
async function report(name, run) {
  const t0 = Date.now();
  let error = null;
  try { await run(); } catch (e) { error = e; }
  error ? failed++ : passed++;
  console.log(`${error ? 'FAIL' : 'PASS'}  ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)${error ? `\n      ${error.message}` : ''}`);
}

setTimeout(() => {
  console.log(`FAIL  the run passed its ${TIME_LIMIT_MS / 1000} s limit`);
  process.exit(2); // the exit handler removes Chrome and the profile
}, TIME_LIMIT_MS).unref();

const queue = tests.filter((t) => !only || t.name.toLowerCase().includes(only));
if (!queue.length) { console.log(`FAIL  no test matches "${only}"`); process.exit(1); }
console.log(`Extension: ${extensionDir}\n`);

let browser;
try {
  if (!only) await report('Manifest asks for no permissions beyond the mail hosts', checkManifest);
  browser = await launch(extensionDir);
  await Promise.all(Array.from({ length: MAX_PAGES }, async () => {
    for (let next; (next = queue.shift());) {
      const { name, run } = next;
      await report(name, async () => {
        const page = await browser.openPage();
        try {
          await run(new Mail(browser, page, name));
          assert(!page.errors.length, `uncaught error on the page: ${page.errors[0]}`);
        } finally { await page.close(); }
      });
    }
  }));
  if (!only) await report('The estimate note is on every result', checkNotes);
} catch (e) {
  failed++;
  console.log(`FAIL  test setup: ${e.message}`);
} finally {
  await browser?.close();
}
console.log(`\n${passed} passed, ${failed} failed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
