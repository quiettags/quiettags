// A small DevTools Protocol client that talks to Chrome over a pipe.
// No dependencies, and no debugging port is opened on the machine.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const MAC = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
];
const LINUX = ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge-stable'];
const WINDOWS = [
  'Google\\Chrome\\Application\\chrome.exe',
  'Microsoft\\Edge\\Application\\msedge.exe',
  'Chromium\\Application\\chrome.exe',
];

/** Find an installed Chromium-based browser, or return null. */
export function findChrome(env = process.env, platform = process.platform) {
  if (env.CHROME_PATH) return existsSync(env.CHROME_PATH) ? env.CHROME_PATH : null;
  if (platform === 'darwin') return MAC.find((p) => existsSync(p)) || null;
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const rel of WINDOWS) for (const root of roots) {
      const full = join(root, rel);
      if (existsSync(full)) return full;
    }
    return null;
  }
  for (const name of LINUX) for (const dir of (env.PATH || '').split(delimiter)) {
    const full = join(dir, name);
    if (dir && existsSync(full)) return full;
  }
  return null;
}

export class ChromeNotFound extends Error {
  constructor() {
    super('No Chrome, Chromium, Edge or Brave was found. Install Google Chrome, or set CHROME_PATH to the browser you want to use.');
    this.name = 'ChromeNotFound';
  }
}

/** Say why Chrome closed. Containers and root accounts often can't build its sandbox, and Chrome's own words for that help nobody. */
export function whyClosed(code, stderr) {
  if (/no usable sandbox|without --no-sandbox|setuid sandbox/i.test(stderr)) return 'Chrome couldn’t start its sandbox. That is common in containers and for the root user. If you trust the pages you are testing, set QUIETTAGS_NO_SANDBOX=1 and try again.';
  return `The browser closed (exit ${code}). ${stderr.trim().split('\n').pop() || ''}`.trim();
}

export class Browser {
  #child; #dir; #nextId = 0; #waiting = new Map(); #listeners = new Set(); #buffer = ''; #closed = false;

  /**
   * @param {{ headless?: boolean, proxyServer?: string, args?: string[], executablePath?: string }} [options]
   */
  static async launch(options = {}) {
    const bin = options.executablePath || findChrome();
    if (!bin) throw new ChromeNotFound();
    const browser = new Browser();
    browser.#dir = mkdtempSync(join(tmpdir(), 'quiettags-'));
    // A normal visitor's Chrome accepts third-party cookies. Fresh contexts would
    // otherwise behave like Incognito, block them, and make every site look better.
    mkdirSync(join(browser.#dir, 'Default'), { recursive: true });
    writeFileSync(join(browser.#dir, 'Default', 'Preferences'), JSON.stringify({
      profile: { cookie_controls_mode: 0, block_third_party_cookies: false },
    }));
    const args = [
      '--remote-debugging-pipe',
      `--user-data-dir=${browser.#dir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-default-apps',
      '--disable-background-networking', '--disable-component-update', '--disable-sync',
      '--disable-client-side-phishing-detection', '--disable-breakpad', '--metrics-recording-only',
      '--password-store=basic', '--use-mock-keychain', '--mute-audio', '--hide-scrollbars',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
      '--disable-dev-shm-usage', '--disable-features=Translate,MediaRouter,OptimizationHints',
      ...(options.headless === false ? [] : ['--headless=new']),
      ...(process.env.QUIETTAGS_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
      ...(options.proxyServer ? [
        `--proxy-server=${options.proxyServer}`,
        // Without this, Chrome skips the proxy for localhost and the filter could be bypassed.
        '--proxy-bypass-list=<-loopback>',
        '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ] : []),
      ...(options.args || []),
      'about:blank',
    ];
    browser.#child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    let stderr = '';
    browser.#child.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d; });
    browser.#child.stdio[4].setEncoding('utf8');
    browser.#child.stdio[4].on('data', (chunk) => browser.#read(chunk));
    browser.#child.stdio[3].on('error', () => {});
    browser.#child.on('error', (err) => browser.#fail(err));
    browser.#child.on('exit', (code) => browser.#fail(new Error(whyClosed(code, stderr))));
    const version = await browser.send('Browser.getVersion', {}, undefined, 20000);
    browser.version = version.product.replace('HeadlessChrome', 'Chrome');
    browser.userAgent = version.userAgent;
    // Newer Chrome has its own opt-out setting. Keep it off so each visit controls the signal itself.
    await browser.send('Browser.setGlobalPrivacyControl', { gpc: false }).catch(() => {});
    return browser;
  }

  #read(chunk) {
    this.#buffer += chunk;
    let end;
    while ((end = this.#buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(this.#buffer.slice(0, end));
      this.#buffer = this.#buffer.slice(end + 1);
      if (message.id) {
        const waiter = this.#waiting.get(message.id);
        if (!waiter) continue;
        this.#waiting.delete(message.id);
        clearTimeout(waiter.timer);
        if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
        else waiter.resolve(message.result);
      } else {
        for (const listener of this.#listeners) listener(message);
      }
    }
  }

  #fail(error) {
    this.#closed = true;
    for (const waiter of this.#waiting.values()) { clearTimeout(waiter.timer); waiter.reject(error); }
    this.#waiting.clear();
  }

  /** Send one protocol command. */
  send(method, params = {}, sessionId = undefined, timeoutMs = 30000) {
    if (this.#closed) return Promise.reject(new Error(`${method}: the browser is closed`));
    return new Promise((resolve, reject) => {
      const id = ++this.#nextId;
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new Error(`${method}: no answer after ${timeoutMs / 1000} seconds`));
      }, timeoutMs);
      this.#waiting.set(id, { resolve, reject, method, timer });
      this.#child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  /** Listen to every protocol event. Returns a function that stops listening. */
  listen(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get closed() { return this.#closed; }

  async close() {
    if (!this.#closed) await this.send('Browser.close', {}, undefined, 4000).catch(() => {});
    if (this.#child.exitCode === null && !this.#child.killed) {
      await new Promise((done) => {
        const force = setTimeout(() => { this.#child.kill('SIGKILL'); done(); }, 3000);
        this.#child.once('exit', () => { clearTimeout(force); done(); });
        if (this.#child.exitCode !== null) { clearTimeout(force); done(); }
      });
    }
    for (const stream of this.#child.stdio) stream?.destroy();
    this.#child.unref();
    await rm(this.#dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
