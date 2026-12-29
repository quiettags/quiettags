// Run the experiment: the same page, opened by visitors who differ only in their opt-out.
import { introduce, visit, within } from './visit.js';
import { compare, groupByCause, summarize, verdictOf } from './compare.js';
import { readPolicy } from './page.js';
import { KINDS, identify } from './vendors.js';
import { guardFor, needsQuiet } from './guard.js';
import { containersIn, draftProblem } from './draft.js';

export const VERSION = '1.0.2';
export const SCHEMA = 1;
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

export function normalizeUrl(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('Enter a web address, such as example.com.');
  const local = /^(localhost|127\.|\[::1\]|[^/]+\.(test|local|localhost)(:|\/|$))/i.test(text);
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`); } catch { throw new Error(`“${text.slice(0, 80)}” is not a web address. Try something like example.com.`); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https addresses can be tested.');
  if (!url.hostname.includes('.') && url.hostname !== 'localhost' && !url.hostname.startsWith('[')) throw new Error(`“${url.hostname}” is missing its ending, such as .com.`);
  url.hash = '';
  return url.href;
}

/** Open a page briefly to read it, without any of the test machinery. */
async function peek(browser, url, fn, identity, timeoutMs = 15000) {
  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true });
  let session; let status = null; let onLoad;
  const loaded = new Promise((done) => { onLoad = done; });
  const stop = browser.listen(({ method, params, sessionId }) => {
    if (sessionId !== session) return;
    if (method === 'Page.loadEventFired') onLoad();
    if (method === 'Network.responseReceived' && params.type === 'Document') status = params.response.status;
  });
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
    session = (await browser.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    await browser.send('Page.enable', {}, session);
    await browser.send('Network.enable', {}, session);
    await browser.send('Emulation.setUserAgentOverride', { userAgent: introduce(browser.userAgent, identity), acceptLanguage: 'en-US,en' }, session);
    await browser.send('Page.navigate', { url }, session, timeoutMs);
    await within(loaded, timeoutMs);
    await sleep(900);
    const value = (await browser.send('Runtime.evaluate', { expression: `(${fn})()`, returnByValue: true }, session)).result?.value ?? null;
    return { status, value };
  } catch (error) {
    return { status, value: null, error: error.message };
  } finally {
    stop();
    await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

/** Pick pages that are likely to use different templates, because tags differ between them. */
export function choosePages(links, start, howMany) {
  const home = new URL(start).pathname;
  const groups = new Map();
  const priority = [/^\/(cart|basket|checkout)/, /^\/(products?|shop|store|p|item)\//, /^\/(collections?|category|categories|c)\//, /^\/(pricing|plans)/, /^\/(blog|news|articles?|stories|journal)\//, /^\/(contact|book|quote|demo|locations?)/];
  for (const link of links) {
    const path = new URL(link).pathname;
    if (path === home || path === '/' || /privacy|terms|login|logout|account|signin|wp-admin|cdn-cgi|feed/i.test(path)) continue;
    const rank = priority.findIndex((p) => p.test(path));
    const segments = path.split('/').filter(Boolean);
    const key = rank >= 0 ? `rank${rank}` : `${segments[0]}:${Math.min(segments.length, 2)}`;
    if (!groups.has(key)) groups.set(key, { rank: rank < 0 ? 50 : rank, links: [] });
    groups.get(key).links.push(link);
  }
  const ordered = [...groups.values()].sort((a, b) => a.rank - b.rank);
  const chosen = [];
  for (let i = 0; chosen.length < howMany && ordered.some((g) => g.links[i]); i++) for (const g of ordered) if (g.links[i] && chosen.length < howMany) chosen.push(g.links[i]);
  return chosen;
}

const MONTH = 30.4 * 864e5;
function ageInMonths(text, now = Date.now()) {
  const when = Date.parse(String(text).replace(/(\d{1,2}) ([a-z]+)\.? (\d{4})/i, '$2 $1, $3').replace(/([a-z]{3,})\./i, '$1'));
  return Number.isNaN(when) ? null : (now - when) / MONTH;
}

/** Checks a visitor or regulator can make by looking at the site. */
async function siteChecks(browser, lanes, verdict, tags, identity) {
  const checks = [];
  const add = (id, status, title, detail, rule) => checks.push({ id, status, title, detail, rule });
  const byLane = (name) => lanes.find((l) => l.visit.lane === name)?.visit;
  const [normal, signal, decline] = [byLane('normal'), byLane('signal'), byLane('decline')];
  const links = [...(normal?.page?.links || []), ...(signal?.page?.links || [])];
  const sells = verdict.total > 0;
  const origin = new URL(normal?.finalUrl || signal?.finalUrl).origin;
  const policyLink = links.find((l) => l.kind === 'policy' && l.href && /^https?:/.test(l.href));
  const optOut = links.find((l) => l.kind === 'opt-out') || links.find((l) => l.kind === 'choices');
  const sameDocument = (href) => !href || !/^https?:/.test(href) || href.split('#')[0] === normal?.finalUrl.split('#')[0];
  const [policy, optOutPage, wellKnown] = await Promise.all([
    policyLink ? peek(browser, policyLink.href, readPolicy, identity) : null,
    optOut && !sameDocument(optOut.href) && optOut.href !== policyLink?.href ? peek(browser, optOut.href, readPolicy, identity) : null,
    peek(browser, `${origin}/.well-known/gpc.json`, () => (document.body?.innerText || '').slice(0, 600), identity),
  ]);
  // A site that turns this test away may still open the page for its visitors, so that isn't the site's mistake.
  const refused = (page) => [401, 403, 429, 503].includes(page?.status);

  if (signal?.page) {
    if (signal.page.status) add('status', 'pass', 'Shows that the opt-out was honored', `Visitors who send the signal see “${signal.page.status}”.`, 'status');
    else if (sells) add('status', 'fail', 'Doesn’t show that the opt-out was honored', 'We looked for a message such as “Opt-Out Request Honored” and found none on the page.', 'status');
  }
  if (optOut) {
    const broken = optOutPage && ((optOutPage.status ?? 200) >= 400 || optOutPage.value?.missing);
    if (refused(optOutPage)) add('link', 'review', 'Open the opt-out link yourself', `We found “${optOut.text}”, but the site didn’t let this test open it (${optOutPage.status}).`, 'link');
    else if (broken) add('link', 'fail', 'The opt-out link is broken', `“${optOut.text}” leads to a page that returns an error${optOutPage.status >= 400 ? ` (${optOutPage.status})` : ''}.`, 'link');
    else add('link', 'pass', 'Has an opt-out link', `Found “${optOut.text}”.`, 'link');
  } else if (sells) {
    const settings = links.find((l) => l.kind === 'settings');
    add('link', 'fail', 'No opt-out link found', settings ? `We found “${settings.text}”, but cookie or privacy settings alone aren’t enough in California. The link should say “Your Privacy Choices” or “Do Not Sell or Share My Personal Information”.` : 'We looked for “Do Not Sell or Share My Personal Information” or “Your Privacy Choices”.', 'link');
  }

  const scripted = !policyLink && links.some((l) => l.kind === 'policy');
  if (scripted) add('policy', 'review', 'Open the privacy policy yourself', 'The link opens with a script, so this test couldn’t follow it.', 'policy');
  else if (!policyLink) { if (sells) add('policy', 'fail', 'No privacy policy link found', 'We looked for a link with “privacy” in its text.', 'policy'); }
  else if (refused(policy)) add('policy', 'review', 'Open the privacy policy yourself', `The site didn’t let this test open ${policyLink.href} (${policy.status}).`, 'policy');
  else if (!policy?.value || policy.status >= 400 || policy.value.missing) add('policy', policy?.status >= 400 || policy?.value?.missing ? 'fail' : 'review', 'The privacy policy didn’t open', `${policyLink.href} ${policy?.status ? `returned ${policy.status}` : 'didn’t load in time'}.`, 'policy');
  else {
    if (policy.value.mentionsSignal) add('policy-signal', 'pass', 'Privacy policy explains the signal', `It mentions “${policy.value.mentionsSignal}”.`, 'policy');
    else if (sells && policy.value.length < 2000) add('policy-signal', 'review', 'The privacy policy was too short to check', 'The page had little text, so the policy may open somewhere else.', 'policy');
    else if (sells) add('policy-signal', 'fail', 'Privacy policy doesn’t mention the signal', 'We found no mention of Global Privacy Control or opt-out preference signals.', 'policy');
    const age = policy.value.updated ? ageInMonths(policy.value.updated) : null;
    if (age !== null && age > 12.5) add('policy-date', 'fail', 'Privacy policy is more than a year old', `It says it was last updated ${policy.value.updated}.`, 'policy-date');
    else if (age !== null) add('policy-date', 'pass', 'Privacy policy was updated in the last year', `It is dated ${policy.value.updated}.`, 'policy-date');
    else add('policy-date', 'review', 'No “last updated” date found', 'We couldn’t find a date in the privacy policy.', 'policy-date');
  }
  if (decline?.banner?.banner && !decline.banner.decline) add('decline', 'review', 'The banner has no visible decline button', 'We saw a consent banner but no way to decline on its first screen.', 'symmetry');
  let json = null;
  try { json = JSON.parse(wellKnown?.value || ''); } catch { /* not JSON */ }
  if (wellKnown?.status === 200 && typeof json?.gpc === 'boolean') add('gpc-json', 'pass', 'Publishes a gpc.json file', `It says "gpc": ${json.gpc}${json.lastUpdate ? `, updated ${json.lastUpdate}` : ''}.`, 'gpc-json');
  else if (sells) add('gpc-json', 'review', 'No gpc.json file', 'This optional file tells browsers that you support the signal.', 'gpc-json');
  const adCookies = tags.filter((t) => t.rule === 'stop').flatMap((t) => t.cookies.signal);
  if (sells) add('cookies', adCookies.length ? 'fail' : 'pass', adCookies.length ? 'Ad cookies were saved after the opt-out' : 'No ad cookies were saved after the opt-out', adCookies.length ? `Saved: ${[...new Set(adCookies)].slice(0, 8).join(', ')}.` : 'We recognized none of the usual advertising cookies.', 'cookies');
  const weight = { fail: 0, review: 1, pass: 2 };
  return checks.sort((a, b) => weight[a.status] - weight[b.status]);
}

/** Times of each request, for drawing the visits side by side. */
function timeline(lanes) {
  const out = [];
  for (const { visit: v } of lanes) {
    const events = [];
    const offset = v.lane === 'decline' ? v.requests.find((r) => r.phase === 'next')?.t || 0 : 0;
    for (const r of v.requests) {
      if (v.lane === 'decline' && r.phase !== 'next') continue;
      const hit = identify(r.url);
      if (hit) events.push([hit.vendor.id, r.t - offset, hit.action === 'send' ? 1 : 0]);
    }
    out.push({ lane: v.lane, page: new URL(v.finalUrl).pathname, length: Math.max(0, (v.requests.at(-1)?.t || 0) - offset), events: events.slice(0, 600) });
  }
  return out;
}

/** Run jobs with a limit on how many are open at once. */
async function pool(jobs, limit) {
  const results = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, async () => { while (next < jobs.length) { const i = next++; results[i] = await jobs[i](); } }));
  return results;
}

const address = (url) => url.split(/[?#]/)[0];

/**
 * A tag can only be called quiet if its script had the chance to load. If a script or a frame never answered in one visit,
 * and it matters or it did answer for another visitor, that visit is made again, with more patience.
 */
async function completeVisits(visits, again, concurrency) {
  const answered = (v, script) => visits.some((o) => o !== v && o.url === v.url && o.requests.some((r) => r.status && address(r.url) === address(script)));
  const gaps = visits.map((v, i) => ({ v, i })).filter(({ v }) => !v.blocked && v.unanswered.some((s) => identify(s) || answered(v, s)));
  const repeats = await pool(gaps.map(({ v }) => () => again(v)), concurrency);
  repeats.forEach((v, k) => { if (!v.error && !v.blocked && v.unanswered.length <= gaps[k].v.unanswered.length) visits[gaps[k].i] = v; });
  return visits;
}

/** Which scripts and frames never answered, page by page: for opted-out visitors only (unfair), or for everyone (dead). */
function missingScripts(lanes) {
  const [unfair, dead] = [new Map(), new Map()];
  for (const url of new Set(lanes.map((l) => l.visit.url))) {
    const lost = (name) => {
      const lists = lanes.filter((l) => l.visit.url === url && l.visit.lane === name && l.visit.page && !l.visit.blocked).map((l) => l.visit.unanswered);
      return lists.length ? lists[0].filter((s) => lists.every((list) => list.some((x) => address(x) === address(s)))) : [];
    };
    const [before, after] = [lost('normal'), lost('signal')];
    for (const s of after) (before.some((x) => address(x) === address(s)) ? dead : unfair).set(address(s), s);
    for (const s of before) if (!unfair.has(address(s))) dead.set(address(s), s);
    // A decline visit that lost a script proves nothing, unless a tag was heard anyway.
    for (const l of lanes) if (l.visit.url === url && l.visit.lane === 'decline' && l.visit.unanswered.some((s) => !before.some((x) => address(x) === address(s)))) l.visit.incomplete = ![...l.found.values()].some((e) => e.state === 'sent' && KINDS[e.vendor.kind].rule === 'stop');
  }
  return { unfair: [...unfair.values()], dead: [...dead.values()] };
}

/** An error page or a picture has no tags either. Its silence says nothing about the site, so it is not called clean. */
function notAPage(visits) {
  if (!visits.length) return {};
  if (visits.every((v) => v.mime && !/html/.test(v.mime))) return { state: 'inconclusive', reason: 'not-a-page', headline: 'This address isn’t a web page.' };
  if (visits.every((v) => v.status >= 400)) return { state: 'inconclusive', reason: 'error-page', headline: `The page answered with an error (${visits[0].status}).` };
  return {};
}

/**
 * Test a site.
 * @param {import('./chrome.js').Browser} browser
 * @param {{ url: string, pages?: number, paths?: string[], samples?: number, decline?: boolean, concurrency?: number, location?: string,
 *   environment?: string, checks?: boolean, draft?: { container: string, auth: string, preview: string }, onProgress?: (p: {done:number,total:number,message:string}) => void } & Partial<import('./visit.js').visit>} options
 */
export async function scan(browser, options) {
  const { pages = 1, paths = [], samples = 1, decline = true, concurrency = 3, onProgress = () => {}, device = 'desktop' } = options;
  const start = normalizeUrl(options.url);
  const startedAt = new Date();
  const laneNames = { normal: 'an ordinary visitor', signal: 'a visitor with the opt-out signal on', decline: 'a visitor who presses decline' };
  let total = 0; let done = 0;
  const say = (message) => onProgress({ done, total, message });

  async function runPages(urls) {
    const jobs = urls.flatMap((url) => Array.from({ length: samples }, () => ['normal', 'signal', ...(decline ? ['decline'] : [])]).flat().map((lane) => async () => {
      say(`Opening ${new URL(url).pathname} as ${laneNames[lane]}`);
      const v = await visit(browser, { ...options, url, lane, device });
      done++;
      say(`Recorded ${v.requests.length} requests from ${laneNames[lane]}`);
      return v;
    }));
    total += jobs.length;
    const visits = await completeVisits(await pool(jobs, concurrency), (v) => {
      say(`Trying again as ${laneNames[v.lane]}, because part of the page was slow to answer`);
      return visit(browser, { ...options, url: v.url, lane: v.lane, device, patience: 2 * (options.patience || 1) });
    }, concurrency);
    return visits.map(summarize);
  }

  const first = [start, ...paths.map((p) => new URL(p, start).href).filter((u) => u !== start)];
  const lanes = await runPages(first);
  if (pages > first.length) {
    const links = lanes.find((l) => l.visit.page?.internal?.length)?.visit.page.internal || [];
    const more = choosePages(links, lanes[0]?.visit.finalUrl || start, pages - first.length);
    if (more.length) lanes.push(...await runPages(more));
  }

  const missing = missingScripts(lanes);
  const { tags, tested, unknown } = compare(lanes);
  const verdict = verdictOf(tags, tested);
  // Silence only counts if the tag could have spoken.
  const guess = ['honored', 'restricted'].includes(verdict.state) ? missing.unfair.length > 0 : verdict.state === 'clean' && (missing.unfair.length > 0 || missing.dead.some((s) => identify(s)));
  if (guess) Object.assign(verdict, { state: 'inconclusive', reason: 'slow', headline: 'Part of this page never answered, so we can’t tell.' });
  if (verdict.state === 'clean') Object.assign(verdict, notAPage(lanes.filter((l) => l.visit.lane === 'normal').map((l) => l.visit)));
  const usable = lanes.some((l) => l.visit.page && !l.visit.blocked);
  const visits = lanes.map((l) => l.visit);
  const noDraft = options.draft && verdict.state !== 'inconclusive' ? draftProblem(visits, options.draft) : null;
  if (noDraft) Object.assign(verdict, { state: 'inconclusive', reason: 'draft', headline: noDraft });
  say('Checking the opt-out links and privacy policy');
  const checks = options.checks === false || !usable ? [] : await siteChecks(browser, lanes, verdict, tags, options.identity).catch(() => []);
  const problem = lanes.find((l) => l.visit.blocked || l.visit.error)?.visit;
  if (verdict.state === 'inconclusive' && !verdict.reason) {
    verdict.reason = problem?.blocked === 'bot-protection' ? 'bot-protection' : problem?.blocked === 'login' ? 'login' : 'unreachable';
    verdict.headline = { 'bot-protection': 'The site’s bot protection blocked this test.', login: 'This page needs a login.', unreachable: 'The page didn’t open.' }[verdict.reason];
    verdict.error = problem?.error || null;
  }
  const shot = (name) => lanes.find((l) => l.visit.lane === name && l.visit.screenshot)?.visit.screenshot || null;
  const declined = lanes.filter((l) => l.visit.lane === 'decline' && !l.visit.incomplete);
  const main = lanes.find((l) => l.visit.lane === 'normal') || lanes[0];
  return {
    schema: SCHEMA, tool: `quiettags ${VERSION}`,
    url: main.visit.finalUrl || start, requestedUrl: start, title: main.visit.page?.title || null, platform: main.visit.page?.platform || null,
    startedAt: startedAt.toISOString(), seconds: Math.round((Date.now() - startedAt) / 100) / 10,
    browser: browser.version, device, environment: options.environment || (options.draft ? 'draft' : 'production'), location: options.location || null, samples,
    draft: options.draft ? { container: options.draft.container, preview: options.draft.preview } : null, containers: containersIn(visits),
    signalSent: lanes.filter((l) => l.visit.lane === 'signal').every((l) => l.visit.signalSent?.header && (l.visit.signalSent.property || !l.visit.page)),
    verdict, tags, causes: groupByCause(tags), checks, unknown,
    unanswered: [...missing.unfair, ...missing.dead].map((s) => address(s).replace(/^https?:\/\//, '')).slice(0, 8),
    decline: { tested: declined.some((l) => l.visit.clicked), banner: declined.some((l) => l.visit.banner?.banner), tool: declined.map((l) => l.visit.banner?.tool).find(Boolean) || null, button: declined.map((l) => l.visit.banner?.decline?.text).find(Boolean) || null, loud: tags.filter((t) => t.declineOutcome === 'loud').map((t) => t.id), firedOnClick: tags.filter((t) => t.firedOnDecline).map((t) => t.id) },
    pages: [...new Set(lanes.map((l) => l.visit.url))].map((url) => {
      const group = lanes.filter((l) => l.visit.url === url);
      return { url, status: group[0].visit.status, title: group.map((l) => l.visit.page?.title).find(Boolean) || null, blocked: group.map((l) => l.visit.blocked).find(Boolean) || null, error: group.map((l) => l.visit.error).find(Boolean) || null, loud: [...new Set(group.filter((l) => l.visit.lane === 'signal').flatMap((l) => [...l.found.values()].filter((e) => e.state === 'sent' && tags.find((t) => t.id === e.vendor.id)?.rule === 'stop').map((e) => e.vendor.id)))] };
    }),
    pageErrors: { normal: Math.max(0, ...lanes.filter((l) => l.visit.lane === 'normal').map((l) => l.visit.pageErrors)), signal: Math.max(0, ...lanes.filter((l) => l.visit.lane === 'signal').map((l) => l.visit.pageErrors)) },
    timeline: timeline(lanes.filter((l) => l.visit.url === lanes[0].visit.url)),
    screenshots: { normal: shot('normal'), signal: shot('signal'), decline: shot('decline') },
  };
}

/**
 * Prove a fix before anyone installs it: open the same pages again as an opted-out visitor,
 * with the stopgap script in place, and see which tags are still heard.
 */
export async function previewFix(browser, result, options = {}) {
  const targets = result.tags.filter(needsQuiet);
  const code = guardFor(targets);
  if (!code) return null;
  const urls = result.pages.filter((p) => !p.blocked && !p.error).map((p) => p.url).slice(0, options.maxPages || 5);
  const open = (url, patience = 1) => visit(browser, { ...options, url, lane: 'signal', device: result.device, inject: code, screenshot: false, patience });
  const lost = (v) => v.unanswered.filter((s) => !(result.unanswered || []).includes(address(s).replace(/^https?:\/\//, '')));
  const visits = await completeVisits(await pool(urls.map((url) => () => open(url)), options.concurrency || 3), (v) => open(v.url, 2), options.concurrency || 3);
  const lanes = visits.map(summarize);
  const usable = lanes.filter((l) => l.visit.page && !l.visit.blocked && !lost(l.visit).length);
  if (!usable.length) return { code, tested: false, tags: [], pages: 0, newErrors: 0 };
  const rank = { sent: 3, limited: 2, loaded: 1 };
  const after = (id) => usable.map((l) => l.found.get(id)?.state).filter(Boolean).sort((a, b) => rank[b] - rank[a])[0] || null;
  const tags = targets.map((t) => ({ id: t.id, name: t.name, before: t.state.signal, after: after(t.id) }));
  return {
    code, tested: true, pages: usable.length, tags,
    quiet: tags.filter((t) => !t.after).length, remaining: tags.filter((t) => t.after).map((t) => t.id),
    newErrors: Math.max(0, ...usable.map((l) => l.visit.pageErrors - result.pageErrors.signal)),
    statusShown: usable.some((l) => l.visit.page.status),
  };
}
