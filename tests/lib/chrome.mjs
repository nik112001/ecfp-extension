// Drives the installed Google Chrome over the DevTools pipe. No npm dependencies.
// Always uses a throwaway profile, and every http(s) request a test page makes is
// answered from the mock, so nothing reaches a real mail account.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch(extensionDir) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ecfp-test-'));
  let child;
  // Synchronous, so it also works from an 'exit' handler. Touches only what we created.
  const cleanup = () => {
    child?.kill('SIGKILL');
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  process.on('exit', cleanup);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));

  // Load a snapshot, so a rebuild during the run cannot mix two builds.
  const snapshot = path.join(temp, 'extension');
  const skip = new Set(['node_modules', '.git', 'tests', 'src']);
  fs.cpSync(extensionDir, snapshot, {
    recursive: true,
    filter: (src) => !skip.has(path.relative(extensionDir, src).split(path.sep)[0]),
  });

  child = spawn(CHROME, [
    '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${path.join(temp, 'profile')}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1200,800',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  let nextId = 0;
  let buffer = '';
  const pending = new Map();
  const sessions = new Map(); // sessionId -> event handler
  const failAll = (why) => { for (const p of pending.values()) p.reject(new Error(why)); pending.clear(); };
  child.on('error', (e) => failAll(`could not start Chrome: ${e.message}`));
  child.on('exit', () => failAll('Chrome exited'));
  child.stdio[3].on('error', () => {});
  child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk;
    for (let end; (end = buffer.indexOf('\0')) >= 0;) {
      const msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (!msg.id) { sessions.get(msg.sessionId)?.(msg.method, msg.params); continue; }
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p?.resolve(msg.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++nextId, { resolve, reject, method });
    child.stdio[3].write(`${JSON.stringify({ id: nextId, method, params, sessionId })}\0`);
  });

  async function evaluate(sessionId, expression) {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  const { id: extensionId } = await send('Extensions.loadUnpacked', { path: snapshot });

  // Attach early: an attached service worker is not shut down for being idle.
  let worker = null;
  for (let i = 0; i < 20 && !worker; i++) {
    const { targetInfos } = await send('Target.getTargets');
    const t = targetInfos.find((x) => x.type === 'service_worker' && x.url.includes(extensionId));
    if (t) worker = (await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId;
    else await sleep(100);
  }

  /** Sends a message to one tab the way the toolbar button does: from the service worker. */
  async function sendToTab(urlPart, message) {
    if (!worker) throw new Error('the extension has no running service worker, so the toolbar button does nothing');
    return evaluate(worker, `(async () => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url?.includes(${JSON.stringify(urlPart)}));
      if (!tab) throw new Error('service worker cannot see the test tab');
      await new Promise((ok, fail) => chrome.tabs.sendMessage(tab.id, ${JSON.stringify(message)}, () => {
        const e = chrome.runtime.lastError?.message;
        // A listener that sends no reply is fine; a missing listener is not.
        e && !e.includes('port closed') ? fail(new Error(e)) : ok();
      }));
    })()`);
  }

  async function openPage() {
    // Own window per page, so each one is visible and keeps normal timers.
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cmd = (method, params) => send(method, params, sessionId);
    const errors = [];
    let html = '';
    sessions.set(sessionId, (method, params) => {
      if (method === 'Runtime.exceptionThrown') {
        const d = params.exceptionDetails;
        errors.push((d.exception?.description ?? d.text).split('\n')[0]);
      }
      if (method === 'Fetch.requestPaused') {
        const isDoc = params.resourceType === 'Document';
        cmd('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: isDoc ? 200 : 404,
          responseHeaders: [
            { name: 'content-type', value: 'text/html; charset=utf-8' },
            { name: 'content-security-policy', value: "require-trusted-types-for 'script'" },
          ],
          body: Buffer.from(isDoc ? html : '').toString('base64'),
        }).catch(() => {});
      }
    });
    await cmd('Page.enable');
    await cmd('Runtime.enable');
    await cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
    return {
      errors,
      evaluate: (expression) => evaluate(sessionId, expression),
      async navigate(url, content) {
        html = content;
        const r = await cmd('Page.navigate', { url });
        if (r.errorText) throw new Error(`navigation failed: ${r.errorText}`);
      },
      mouse: (type, x, y) => cmd('Input.dispatchMouseEvent', {
        type, x, y, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
      }),
      async close() {
        sessions.delete(sessionId);
        await send('Target.closeTarget', { targetId }).catch(() => {});
      },
    };
  }

  return {
    openPage,
    sendToTab,
    async close() {
      const gone = new Promise((r) => child.once('exit', r));
      send('Browser.close').catch(() => {});
      await Promise.race([gone, sleep(2000)]);
      cleanup();
    },
  };
}
