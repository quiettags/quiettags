// One visit to one page by one kind of visitor, recorded from the network up.
import { readPage, findDecline } from './page.js';
import { identify } from './vendors.js';
import { draftAddress } from './draft.js';

export const DEVICES = {
  desktop: { width: 1366, height: 900, scale: 1, mobile: false },
  mobile: { width: 390, height: 844, scale: 2, mobile: true },
};

// The signal exactly as the specification defines it: a header plus a read-only property.
const SIGNAL_PROPERTY = `(() => {
  const proto = typeof WorkerNavigator === 'undefined' ? Navigator.prototype : WorkerNavigator.prototype;
  Object.defineProperty(proto, 'globalPrivacyControl', { get() { return true; }, configurable: true, enumerable: true });
})()`;

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const names = (list) => [...new Set(list)];
/** Wait for something, but not forever, and leave no timer behind. */
export function within(promise, ms) { let timer; return Promise.race([promise, new Promise((done) => { timer = setTimeout(done, ms); })]).finally(() => clearTimeout(timer)); }

/** Say who we are, in words that tag scripts don't mistake for a crawler (many refuse to run for "bot"). Every page we open gets this name. */
export const introduce = (agent, identity) => `${agent.replace('HeadlessChrome', 'Chrome')} ${identity || 'QuietTags/1.0 (+https://quiettags.com/scanner)'}`;

/**
 * @param {import('./chrome.js').Browser} browser
 * @param {{ url: string, lane: 'normal'|'signal'|'decline', device?: 'desktop'|'mobile', timeoutMs?: number,
 *   headers?: Record<string,string>, cookies?: {name:string,value:string}[], auth?: {username:string,password:string},
 *   timezone?: string, identity?: string, inject?: string, draft?: { container: string, auth: string, preview: string }, screenshot?: boolean, patience?: number, scriptWait?: number, onStep?: (step: string) => void }} options
 */
export async function visit(browser, options) {
  const { url, lane, device = 'desktop', timeoutMs = 20000, patience = 1, onStep = () => {} } = options;
  // How long to wait for a script or a frame that hasn't answered. It may be the one that loads a tag.
  const scriptWait = (options.scriptWait || 8000) * patience;
  const screen = DEVICES[device];
  const signal = lane === 'signal';
  const origin = new URL(url).origin;
  const result = {
    lane, device, url, finalUrl: url, status: null, startedAt: new Date().toISOString(), pageErrors: 0,
    signalSent: null, blocked: null, error: null, requests: [], cookies: [], page: null, banner: null, screenshot: null,
    unanswered: [], // scripts and frames that never arrived, so whatever they load is missing from this visit
    sources: new Map(), // bodies of the document and tag containers, kept in memory only
  };

  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true });
  const sessions = new Set();
  const hops = new Map(); // requestId -> one entry per redirect hop
  const sentExtra = new Map();
  const responseExtra = new Map();
  const wanted = new Map(); // requestId -> url, for bodies we want to read
  const pending = new Map(); // requestId -> script or frame that has not answered yet
  let started = null;
  let lastActivity = Date.now();
  let onLoad = () => {};
  let clickedAt = null;
  let nextAt = null;
  let main = null;
  let mainFrame = null;
  let reloads = 0; // some shops load their own page again with ?currency=usd, and then that copy is the one that counts

  const send = (method, params, session = main, ms) => browser.send(method, params, session, ms);
  const quietly = (promise) => promise.catch(() => null);
  const headerValue = (headers, name) => { for (const k in headers) if (k.toLowerCase() === name) return headers[k]; return undefined; };

  // Commands on one session run in order, so they can be sent together and the target resumed last.
  function prepare(session, type) {
    sessions.add(session);
    const isFrame = type === 'page' || type === 'iframe';
    // Without the runtime domain Chrome keeps one stack frame per request, which is not enough to find the cause.
    const jobs = [send('Runtime.enable', {}, session), send('Runtime.setAsyncCallStackDepth', { maxDepth: 24 }, session), send('Network.enable', { maxTotalBufferSize: 30e6, maxResourceBufferSize: 8e6, maxPostDataSize: 32768 }, session)];
    if (signal) {
      jobs.push(send('Network.setExtraHTTPHeaders', { headers: { 'Sec-GPC': '1' } }, session));
      jobs.push(isFrame
        ? send('Page.addScriptToEvaluateOnNewDocument', { source: SIGNAL_PROPERTY, runImmediately: true }, session)
        : send('Runtime.evaluate', { expression: SIGNAL_PROPERTY }, session));
    }
    if (options.inject && type === 'page') jobs.push(send('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === window.top) {\n${options.inject}\n}` }, session));
    if (options.userAgent) jobs.push(send('Emulation.setUserAgentOverride', options.userAgent, session));
    if (isFrame) {
      jobs.push(send('Page.enable', {}, session));
      jobs.push(send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, session));
    }
    const patterns = [...(options.headers || options.auth ? [`${origin}/*`] : []), ...(options.draft ? ['*/gtm.js?*'] : [])];
    if (patterns.length) jobs.push(send('Fetch.enable', { patterns: patterns.map((urlPattern) => ({ urlPattern })), handleAuthRequests: Boolean(options.auth) }, session));
    jobs.push(send('Runtime.runIfWaitingForDebugger', {}, session));
    return Promise.allSettled(jobs);
  }

  const stop = browser.listen(({ method, params, sessionId }) => {
    if (!sessions.has(sessionId)) return;
    switch (method) {
      case 'Target.attachedToTarget': prepare(params.sessionId, params.targetInfo.type); break;
      case 'Page.loadEventFired': if (sessionId === main) onLoad(); break;
      case 'Page.domContentEventFired': if (sessionId === main) { const go = onLoad; setTimeout(() => go(), Math.min(7000 * patience, scriptWait)); } break; // slow images should not hold up the test
      case 'Runtime.exceptionThrown': if (sessionId === main) result.pageErrors++; break;
      case 'Page.javascriptDialogOpening': quietly(send('Page.handleJavaScriptDialog', { accept: false }, sessionId)); break;
      case 'Fetch.requestPaused': {
        const { requestId, request } = params;
        const change = { requestId };
        // Private headers go only to the site being tested, never to the third parties on it.
        if (options.headers && new URL(request.url).origin === origin) change.headers = Object.entries({ ...request.headers, ...options.headers }).map(([name, value]) => ({ name, value: String(value) }));
        const draft = draftAddress(request.url, options.draft);
        if (draft) change.url = draft; // the page can't tell, and what we record is the address it asked for
        quietly(send('Fetch.continueRequest', change, sessionId));
        break;
      }
      case 'Fetch.authRequired': {
        const ours = options.auth && params.authChallenge.source === 'Server' && params.authChallenge.origin === origin && !params.retried;
        quietly(send('Fetch.continueWithAuth', { requestId: params.requestId, authChallengeResponse: ours ? { response: 'ProvideCredentials', ...options.auth } : { response: 'CancelAuth' } }, sessionId));
        break;
      }
      case 'Network.requestWillBeSent': {
        const { requestId, request, initiator, timestamp, wallTime, type, redirectResponse, documentURL, frameId } = params;
        if (!/^https?:/.test(request.url)) break;
        if (started === null) started = timestamp;
        const list = hops.get(requestId) || [];
        if (redirectResponse && list.length) list.at(-1).status = redirectResponse.status;
        list.push({
          url: request.url, method: request.method, type: type || 'Other', t: Math.round((timestamp - started) * 1000), at: wallTime * 1000,
          initiator, documentUrl: documentURL, frameId, body: request.postData || '', hasBody: Boolean(request.hasPostData), session: sessionId, requestId,
          status: null, failed: null, redirectedFrom: redirectResponse ? list.at(-1)?.url : null, cookiesSent: [], cookiesSet: [],
        });
        hops.set(requestId, list);
        const frame = type === 'Document' && frameId !== mainFrame;
        if (type === 'Script' || frame) pending.set(requestId, { url: request.url, since: Date.now(), sessionId, frameId, frame });
        if (/\/(gtm\.js|utag\.js)\b/.test(request.url) || (type === 'Document' && list.length === 1 && (wanted.size === 0 || (frameId === mainFrame && ++reloads < 5)))) wanted.set(requestId, { sessionId, document: type === 'Document' });
        lastActivity = Date.now();
        break;
      }
      case 'Network.requestWillBeSentExtraInfo': sentExtra.set(params.requestId, [...(sentExtra.get(params.requestId) || []), params]); break;
      case 'Network.responseReceivedExtraInfo': responseExtra.set(params.requestId, [...(responseExtra.get(params.requestId) || []), params]); break;
      case 'Network.responseReceived': {
        const hop = hops.get(params.requestId)?.at(-1);
        if (hop) { hop.status = params.response.status; hop.mime = params.response.mimeType; }
        // A frame from another site finishes loading in a process of its own, so its first answer is what counts.
        if (pending.get(params.requestId)?.frame && pending.delete(params.requestId)) lastActivity = Date.now();
        break;
      }
      case 'Target.detachedFromTarget': for (const [id, p] of pending) if (p.sessionId === params.sessionId) pending.delete(id); break;
      case 'Page.frameDetached': if (params.reason !== 'swap') for (const [id, p] of pending) if (p.frameId === params.frameId) pending.delete(id); break; // the page took the frame away again
      case 'Network.loadingFailed': { if (pending.delete(params.requestId)) lastActivity = Date.now(); const hop = hops.get(params.requestId)?.at(-1); if (hop) hop.failed = params.blockedReason ? `blocked: ${params.blockedReason}` : params.errorText; break; }
      case 'Network.loadingFinished': {
        if (pending.delete(params.requestId)) lastActivity = Date.now(); // it is about to run
        const want = wanted.get(params.requestId);
        if (!want) break;
        const hopUrl = hops.get(params.requestId)?.at(-1)?.url;
        want.body = quietly(send('Network.getResponseBody', { requestId: params.requestId }, want.sessionId)).then((r) => { if (r) result.sources.set(hopUrl, r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body); });
        break;
      }
      default:
    }
  });

  /** Wait until the network has been calm for a moment, and longer if a script or a frame still owes us an answer. */
  async function settle(minMs, maxMs, calmMs = 800) {
    let limit = Date.now() + maxMs * patience;
    const last = limit + scriptWait;
    await sleep(minMs * patience);
    for (let now = Date.now(); now < last; now = Date.now()) {
      const owed = [...pending.values()].some((s) => now - s.since > 300 && now - s.since < scriptWait);
      if (owed) limit = Math.max(limit, now + 1500 * patience); // give it time to run once it is here
      else if (now >= limit || now - lastActivity >= calmMs) break;
      await sleep(100);
    }
  }
  const evaluate = async (fn) => (await send('Runtime.evaluate', { expression: `(${fn})()`, returnByValue: true, awaitPromise: true, timeout: 8000 }, main, 12000)).result?.value ?? null;

  /** Behave like a person for a moment: many sites hold their tags back until someone moves. */
  async function interact() {
    const x = Math.round(screen.width / 2);
    if (screen.mobile) {
      await quietly(send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 500 }] }));
      await quietly(send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
    }
    for (const [dx, y] of [[-120, 260], [40, 380], [90, 420]]) await quietly(send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y }));
    for (let i = 0; i < 4; i++) {
      await quietly(send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y: 420, deltaX: 0, deltaY: 650 }, main, 4000));
      await sleep(180);
    }
  }

  async function load(go) {
    const loaded = new Promise((done) => { onLoad = done; });
    const answer = await go();
    if (answer?.errorText && !/ERR_ABORTED/.test(answer.errorText)) throw new Error(answer.errorText.replace('net::', ''));
    await within(loaded, timeoutMs);
  }

  async function run() {
    await quietly(browser.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId }));
    if (options.cookies?.length) await browser.send('Storage.setCookies', { browserContextId, cookies: options.cookies.map((c) => ({ ...c, url: origin })) });
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId, width: screen.width, height: screen.height });
    mainFrame = targetId; // Chrome gives a page's top frame the same ID as the page
    main = (await browser.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;

    const chrome = browser.version.split('/')[1].split('.')[0];
    if (screen.mobile) options.userAgent = { userAgent: introduce(`Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome}.0.0.0 Mobile Safari/537.36`, options.identity), platform: 'Linux armv81', acceptLanguage: 'en-US,en' };
    else options.userAgent = { userAgent: introduce(browser.userAgent, options.identity), acceptLanguage: 'en-US,en' };

    await prepare(main, 'page');
    await Promise.allSettled([
      send('Emulation.setDeviceMetricsOverride', { width: screen.width, height: screen.height, deviceScaleFactor: screen.scale, mobile: screen.mobile }),
      send('Emulation.setTouchEmulationEnabled', { enabled: screen.mobile }),
      send('Emulation.setTimezoneOverride', { timezoneId: options.timezone || 'America/Los_Angeles' }),
      send('Emulation.setLocaleOverride', { locale: 'en-US' }),
    ]);

    onStep('opening');
    await load(() => send('Page.navigate', { url }, main, timeoutMs + 5000));
    await settle(1500, 5000);

    if (lane === 'decline') {
      onStep('looking for the decline button');
      for (let i = 0; i < 9 && !result.banner?.decline; i++) {
        result.banner = await quietly(evaluate(findDecline));
        if (!result.banner?.decline) await sleep(500);
      }
      const spot = result.banner?.decline;
      if (spot) {
        onStep('pressing decline');
        await sleep(350); // let the banner finish sliding in
        const now = (await quietly(evaluate(findDecline)))?.decline || spot;
        result.calm = Date.now() - lastActivity > 700;
        clickedAt = Date.now();
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await quietly(send('Input.dispatchMouseEvent', { type, x: now.x, y: now.y, button: 'left', buttons: 1, clickCount: 1 }));
        await settle(1800, 4000);
        const left = await quietly(evaluate(findDecline));
        result.bannerStayed = Boolean(left?.decline) && left.decline.text === spot.text;
        onStep('opening the next page view');
        nextAt = Date.now();
        pending.clear();
        await load(() => send('Page.reload', {}));
        await settle(1500, 5000);
      }
    }

    onStep('scrolling');
    await interact();
    await settle(1300, 4500);
    result.unanswered = [...pending.values()].filter((s) => Date.now() - s.since > Math.min(3000, scriptWait) && (s.sessionId === main || identify(s.url))).map((s) => s.url);
    result.page = await quietly(evaluate(readPage));
    if (options.screenshot !== false) {
      // At once, even on pages that scroll smoothly. Otherwise the picture shows an empty area.
      await quietly(send('Runtime.evaluate', { expression: "window.scrollTo({ top: 0, left: 0, behavior: 'instant' })" }));
      await sleep(150);
      result.screenshot = (await quietly(send('Page.captureScreenshot', { format: 'webp', quality: 50, clip: { x: 0, y: 0, width: screen.width, height: screen.height, scale: screen.mobile ? 0.5 : 0.6 } }, main, 10000)))?.data || null;
    }
    result.cookies = ((await quietly(browser.send('Storage.getCookies', { browserContextId })))?.cookies || [])
      .map((c) => ({ name: c.name, domain: c.domain, days: c.session ? 0 : Math.max(0, Math.round((c.expires * 1000 - Date.now()) / 864e5)) }));
    await Promise.race([Promise.all([...wanted.values()].map((w) => w.body)), sleep(2500)]);
  }

  let timer;
  try {
    // Whatever was recorded before the deadline still counts.
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The visit took too long and was stopped.')), (options.deadlineMs || 45000) * patience); });
    const work = run();
    work.catch(() => {});
    await Promise.race([work, deadline]);
  } catch (error) {
    result.error = error.message;
  } finally {
    clearTimeout(timer);
    stop();
    await quietly(browser.send('Target.disposeBrowserContext', { browserContextId }));
  }

  for (const [id, list] of hops) {
    const out = sentExtra.get(id) || [];
    const back = responseExtra.get(id) || [];
    list.forEach((hop, i) => {
      const sent = out[i];
      if (sent) {
        hop.cookiesSent = names(sent.associatedCookies.filter((c) => !c.blockedReasons.length).map((c) => c.cookie.name));
        hop.signal = headerValue(sent.headers, 'sec-gpc') === '1';
      }
      hop.status ??= back[i]?.statusCode ?? null; // Chrome keeps some answers from the page, such as an error page where a script should be
      hop.cookiesSet = names((headerValue(back[i]?.headers || {}, 'set-cookie') || '').split('\n').map((line) => line.split('=')[0].trim()).filter(Boolean));
      if (clickedAt) { hop.phase = nextAt && hop.at >= nextAt ? 'next' : hop.at >= clickedAt ? 'click' : 'before'; hop.sinceClick = hop.at - clickedAt; }
      result.requests.push(hop);
    });
  }
  result.requests.sort((a, b) => a.at - b.at);
  const first = result.requests.find((r) => r.type === 'Document');
  const documents = result.requests.filter((r) => r.type === 'Document' && r.frameId === first?.frameId);
  result.finalUrl = documents.at(-1)?.url || url;
  result.status = documents.at(-1)?.status ?? null;
  result.mime = documents.at(-1)?.mime || null;
  if (signal) result.signalSent = { header: Boolean(first?.signal), property: Boolean(result.page?.signal) };
  if (result.page?.challenge || ([401, 403, 429, 503].includes(result.status) && (result.page?.textLength ?? 0) < 3000)) result.blocked = result.status === 401 ? 'login' : 'bot-protection';
  result.clicked = Boolean(clickedAt) && !result.bannerStayed;
  return result;
}
