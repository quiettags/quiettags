// Compare what each visitor's browser sent, and decide what it means.
import { KINDS, accountOf, byId, eventOf, identify, identifyCookie } from './vendors.js';
import { restriction } from './signals.js';
import { causeOf, siteOf, tagsInContainer } from './trace.js';

// Requests that never left the browser are not evidence of anything.
const neverSent = (r) => r.failed && !r.status && (/^blocked:/.test(r.failed) || /NAME_NOT_RESOLVED|CONNECTION_REFUSED|BLOCKED_BY_CLIENT|ADDRESS_UNREACHABLE|INTERNET_DISCONNECTED|PROXY_CONNECTION/.test(r.failed));
const RANK = { sent: 3, limited: 2, loaded: 1 };
const SHOW = new Set(['id', 'tid', 'ev', 'en', 'gcs', 'gcd', 'npa', 'rdp', 'dpo', 'dpoco', 'dpost', 'vdpo', 'asc', 'evt', 'us_privacy', 'usp', 'gpp_sid', 'gpp', 'ti', 'pid', 'event', 'sdkid', 'fmt', 'dpm', 'dpcc', 'dprc', 'opt_out']);

/** Keep the parts of a URL that prove what happened, and drop values that could identify someone. */
export function redact(raw) {
  try {
    const url = new URL(raw);
    const parts = [...url.searchParams].map(([k, v]) => (SHOW.has(k) ? `${k}=${v.slice(0, 40)}` : `${k}=…`));
    const query = parts.slice(0, 24).join('&') + (parts.length > 24 ? `&(${parts.length - 24} more)` : '');
    const path = url.pathname.length > 110 ? `${url.pathname.slice(0, 107)}…` : url.pathname;
    return `${url.host}${path}${query ? `?${query}` : ''}`;
  } catch { return String(raw).slice(0, 200); }
}

/**
 * In a restricted mode, Google's tag marks what it sends for conversions and remarketing, but not always two requests beside them: the page
 * view (ccm/collect) and the browser's ID on its own (ccm/s/collect). They count as marked if everything else from the same account is.
 */
function settleGoogle(found) {
  const sends = ['google-ads', 'floodlight'].flatMap((id) => (found.get(id)?.requests || []).filter((x) => x.action === 'send')
    .map((x) => ({ x, url: new URL(x.r.url), account: accountOf(found.get(id).vendor, x.r.url)?.replace(/^\D+/, '') })));
  const views = sends.filter((s) => s.url.pathname.endsWith('/ccm/collect'));
  const ids = sends.filter((s) => s.url.pathname.endsWith('/ccm/s/collect'));
  const others = sends.filter((s) => !views.includes(s) && !ids.includes(s));
  const settle = ({ x }, belongs) => { if (!x.limit && belongs.length && belongs.every((s) => s.x.limit)) x.limit = { ...belongs[0].x.limit, beside: true }; };
  for (const v of views) settle(v, others.filter((s) => s.account === v.account));
  for (const i of ids) settle(i, views.filter((v) => v.url.searchParams.get('auid') === i.url.searchParams.get('auid')));
}

/** Group one visit's requests by the service that received them. */
export function summarize(visit) {
  const site = siteOf(new URL(visit.finalUrl).hostname);
  const found = new Map();
  const unknown = new Map();
  const restricted = new Map();
  const onClick = new Set();
  for (const r of visit.requests) {
    if (neverSent(r)) continue;
    const hit = identify(r.url);
    // A choice has to hold on the next page. What the click itself set off is kept separately.
    if (visit.lane === 'decline' && r.phase !== 'next') {
      if (r.phase === 'click' && visit.calm && hit?.action === 'send' && r.sinceClick < 1500) onClick.add(hit.vendor.id);
      continue;
    }
    if (!hit) {
      const host = new URL(r.url).hostname;
      if (siteOf(host) !== site) {
        const u = unknown.get(host) || { host, requests: 0, cookies: false };
        u.requests++;
        u.cookies ||= r.cookiesSent.length > 0;
        unknown.set(host, u);
      }
      continue;
    }
    const { vendor, action, proxied } = hit;
    const entry = found.get(vendor.id) || { vendor, state: 'loaded', requests: [], accounts: new Set(), events: new Set(), limits: new Map(), proxied: false };
    let limit = null;
    if (action === 'send') {
      limit = restriction(vendor.id, r.url, r.body) || (r.redirectedFrom && restricted.get(r.redirectedFrom)) || null;
      if (limit) restricted.set(r.url, limit);
    }
    const account = accountOf(vendor, r.url);
    const event = action === 'send' ? eventOf(vendor, r.url, r.body) : null;
    if (account) entry.accounts.add(account);
    if (event) entry.events.add(event);
    entry.proxied ||= Boolean(proxied);
    entry.requests.push({ r, action, limit });
    found.set(vendor.id, entry);
  }
  settleGoogle(found);
  for (const entry of found.values()) {
    const sends = entry.requests.filter((x) => x.action === 'send');
    for (const { limit } of sends) if (limit) entry.limits.set(limit.by, limit);
    entry.state = !sends.length ? 'loaded' : sends.every((x) => x.limit) ? 'limited' : 'sent';
  }
  const cookies = new Map();
  for (const c of visit.cookies) {
    const vendor = identifyCookie(c.name, c.domain);
    if (vendor) cookies.set(vendor.id, [...(cookies.get(vendor.id) || []), c]);
  }
  return { visit, found, unknown, cookies, onClick };
}

/** What happened to one tag once the visitor had opted out. */
export function outcomeOf(rule, before, after) {
  if (rule === 'fine') return 'fine';
  if (!after) return before ? 'quiet' : 'absent';
  if (rule === 'review') return 'review';
  return { sent: 'loud', limited: 'limited', loaded: 'loaded' }[after];
}

/**
 * Google's libraries share one queue, so the copy that sends a hit may not be the one that was told to.
 * If the account number is only found inside a tag manager container, that container is where it was set up.
 */
function containerHolding(accounts, cause, visit) {
  if (!['inline', 'unknown'].includes(cause.type)) return null;
  const numbers = accounts.map((a) => a.replace(/^(AW|DC)-/, '')).filter((a) => a.length >= 6);
  if (!numbers.length) return null;
  const html = [...visit.sources].filter(([url]) => !/\/(gtm|utag)\.js/.test(url)).map(([, text]) => text).join('\n');
  if (numbers.some((n) => html.includes(n))) return null;
  for (const [url, text] of visit.sources) {
    const id = url.match(/\/gtm\.js\?.*?\bid=(GTM-[A-Z0-9]+)/)?.[1];
    if (id && numbers.some((n) => text.includes(n))) return { ...cause, type: 'gtm', key: id, label: `Google Tag Manager, container ${id}`, line: undefined, snippet: undefined, url: undefined };
  }
  return null;
}

/** The requests worth keeping as proof: those that name an event first, then the rest, in the order they were sent. */
function proof(requests, vendor, most = 6) {
  const named = requests.filter((x) => x.action === 'send' && eventOf(vendor, x.r.url, x.r.body));
  return [...named, ...requests.filter((x) => !named.includes(x))].slice(0, most).sort((a, b) => a.r.t - b.r.t);
}

const strongest = (states) => states.filter(Boolean).sort((a, b) => RANK[b] - RANK[a])[0] || null;
const union = (sets) => [...new Set(sets.flatMap((s) => [...(s || [])]))];

/**
 * @param {ReturnType<typeof summarize>[]} lanes every visit made, across pages and repeat runs
 */
export function compare(lanes) {
  const ids = union(lanes.map((l) => [...l.found.keys(), ...l.onClick]));
  // A page that never answered also made a request, the one for itself. No answer means nothing was tested, whatever the list of requests says.
  const answered = (v) => !v.error || (v.requests.length > 0 && (v.status ?? null) !== null);
  const of = (name) => lanes.filter((l) => l.visit.lane === name && !l.visit.incomplete && !l.visit.blocked && answered(l.visit));
  const [normal, signal] = [of('normal'), of('signal')];
  const decline = of('decline').filter((l) => l.visit.clicked);

  const tags = ids.map((id) => {
    const inLane = (group) => group.map((l) => l.found.get(id)).filter(Boolean);
    const [n, s, d] = [inLane(normal), inLane(signal), inLane(decline)];
    const vendor = byId.get(id);
    const { rule, label } = KINDS[vendor.kind];
    const state = { normal: strongest(n.map((e) => e.state)), signal: strongest(s.map((e) => e.state)), decline: decline.length ? strongest(d.map((e) => e.state)) : undefined };
    const outcome = outcomeOf(rule, state.normal, state.signal);
    const all = [...n, ...s, ...d];

    // Trace the request that matters most: one sent after the opt-out, if there is one.
    const source = [[signal, s], [decline, d], [normal, n]].find(([, entries]) => entries.length);
    let cause = null;
    let where = null;
    if (source && rule !== 'fine') {
      const entry = source[1].slice().sort((a, b) => RANK[b.state] - RANK[a.state])[0];
      where = source[0].find((l) => l.found.get(id) === entry);
      const pick = entry.requests.find((x) => x.action === 'send' && !x.limit) || entry.requests.find((x) => x.action === 'send') || entry.requests[0];
      const held = (found) => containerHolding(union(all.map((e) => e.accounts)), found, where.visit) || found;
      cause = held(causeOf(pick.r, where.visit, vendor));
      // Some messages carry no history, for example those sent while a page closes. The tag's other requests may know where it came from.
      if (cause.type === 'unknown') cause = held(entry.requests.filter((x) => x !== pick).map((x) => causeOf(x.r, where.visit, vendor)).find((c) => c.type !== 'unknown') || cause);
      if (cause.type === 'gtm') {
        const file = [...where.visit.sources].find(([url]) => url.includes(cause.key))?.[1];
        const hints = [...union(all.map((e) => e.accounts)), ...vendor.load.map((h) => h.split('/')[0]).filter((h) => !/^(www\.)?google/.test(h))];
        cause.container = tagsInContainer(file, hints).slice(0, 6);
      }
    }
    // Some tags fire once before the site applies the opt-out, then switch to restricted mode.
    const race = s.map((e) => { const sends = e.requests.filter((x) => x.action === 'send'); const open = sends.find((x) => !x.limit); const marked = sends.find((x) => x.limit); return open && marked && open.r.t < marked.r.t ? { sentAt: open.r.t, restrictedAt: marked.r.t } : null; }).find(Boolean) || null;
    const evidence = [[signal, 'signal'], [decline, 'decline'], [normal, 'normal']].flatMap(([group, lane]) => group.flatMap((l) => proof((l.found.get(id)?.requests || [])
      .filter((x) => rule !== 'fine' && (x.action === 'send' || lane !== 'normal')), vendor)
      .map((x) => ({
        lane, page: new URL(l.visit.finalUrl).pathname, t: x.r.t, method: x.r.method, action: x.action, request: redact(x.r.url), status: x.r.status,
        cookiesSent: x.r.cookiesSent.slice(0, 8), cookiesSet: x.r.cookiesSet.slice(0, 8), restricted: x.limit?.evidence || null, ...(x.limit?.beside && { beside: true }),
      })))).slice(0, 18);
    const cookieNames = (group) => union(group.map((l) => (l.cookies.get(id) || []).map((c) => c.name)));
    return {
      id, name: vendor.name, kind: vendor.kind, kindLabel: label, rule, outcome, state,
      declineOutcome: decline.length ? outcomeOf(rule, state.normal, state.decline) : null,
      firedOnDecline: rule === 'stop' && decline.some((l) => l.onClick.has(id)),
      accounts: union(all.map((e) => e.accounts)), events: union([...s, ...d, ...n].map((e) => e.events)).slice(0, 8),
      restrictedBy: union(s.map((e) => [...e.limits.values()].map((x) => x.by))),
      proxied: all.some((e) => e.proxied), cause, race: outcome === 'loud' ? race : null,
      cookies: { normal: cookieNames(normal), signal: cookieNames(signal) },
      pages: union([...signal, ...normal].filter((l) => l.found.has(id)).map((l) => [new URL(l.visit.finalUrl).pathname])),
      loudOn: union(signal.filter((l) => l.found.get(id)?.state === 'sent').map((l) => [new URL(l.visit.finalUrl).pathname])),
      evidence,
    };
  }).filter((t) => t.outcome !== 'absent' || t.state.decline || t.firedOnDecline);

  const order = { loud: 0, limited: 1, loaded: 2, review: 3, quiet: 4, absent: 5, fine: 6 };
  tags.sort((a, b) => order[a.outcome] - order[b.outcome] || (RANK[b.state.normal] || 0) - (RANK[a.state.normal] || 0) || a.name.localeCompare(b.name));
  const unknown = new Map();
  for (const lane of [...normal, ...signal]) for (const u of lane.unknown.values()) {
    const e = unknown.get(u.host) || { host: u.host, normal: 0, signal: 0, cookies: false };
    e[lane.visit.lane] += u.requests; e.cookies ||= u.cookies; unknown.set(u.host, e);
  }
  return {
    tags, tested: { normal: normal.length, signal: signal.length, decline: decline.length },
    unknown: [...unknown.values()].sort((a, b) => b.signal - a.signal).slice(0, 40),
  };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One plain sentence about the result, and the numbers behind it. */
export function verdictOf(tags, tested) {
  const count = (outcome, list = tags) => list.filter((t) => t.outcome === outcome).length;
  const stop = tags.filter((t) => t.rule === 'stop' && t.outcome !== 'absent');
  const numbers = { total: stop.length, loud: count('loud'), limited: count('limited', stop), loaded: count('loaded', stop), quiet: count('quiet', stop), review: count('review') };
  if (!tested.normal || !tested.signal) return { state: 'inconclusive', headline: 'This page could not be tested.', ...numbers };
  const { total, loud, limited, loaded, quiet } = numbers;
  if (!total) return { state: 'clean', headline: 'No ad tags found, with or without the opt-out.', ...numbers };
  if (loud === total) return { state: 'ignored', headline: total === 1 ? 'The opt-out changed nothing. The ad tag here kept sending.' : `The opt-out changed nothing. ${total === 2 ? 'Both' : `All ${total}`} ad tags kept sending.`, ...numbers };
  if (loud) return { state: 'partial', headline: `${loud} of ${plural(total, 'ad tag')} kept sending after the opt-out.`, ...numbers };
  if (limited) return { state: 'restricted', headline: `No ad tag sent unrestricted data after the opt-out. ${plural(limited, 'tag')} still sent in restricted mode.`, ...numbers };
  if (loaded) return { state: 'restricted', headline: `No ad tag reported this visit after the opt-out, but ${plural(loaded, 'ad library', 'ad libraries')} still loaded.`, ...numbers };
  return { state: 'honored', headline: quiet === 1 ? 'The ad tag here went quiet after the opt-out.' : `${quiet === 2 ? 'Both' : `All ${quiet}`} ad tags went quiet after the opt-out.`, ...numbers };
}

/** Group the tags that still send by what loads them, so one change can silence several. */
export function groupByCause(tags) {
  const problem = (t) => t.rule === 'stop' && (['loud', 'loaded', 'limited'].includes(t.outcome) || t.declineOutcome === 'loud' || t.firedOnDecline);
  // A tag that another ad tag brings in goes quiet with it, so it belongs to that tag's fix.
  const source = (tag) => {
    const seen = new Set();
    for (let at = tag; ;) {
      seen.add(at.id);
      const loader = at.cause?.type === 'vendor' && tags.find((t) => t.id === at.cause.key && problem(t));
      if (!loader || seen.has(loader.id)) return at;
      at = loader;
    }
  };
  const groups = new Map();
  for (const tag of tags) {
    if (!problem(tag)) continue;
    const from = source(tag);
    const cause = from.cause || { type: 'unknown', key: 'unknown', label: 'Could not be traced' };
    const key = `${cause.type}:${cause.key}`;
    const group = groups.get(key) || { type: cause.type, key: cause.key, label: cause.label, line: cause.line, snippet: cause.snippet || null, tags: [], also: [] };
    if (from === tag) group.tags.push(tag.id);
    else group.also.push({ id: tag.id, by: from.id });
    groups.set(key, group);
  }
  const loud = (g) => [...g.tags, ...g.also.map((a) => a.id)].filter((id) => tags.find((t) => t.id === id)?.outcome === 'loud').length;
  return [...groups.values()].sort((a, b) => loud(b) - loud(a) || b.tags.length + b.also.length - a.tags.length - a.also.length);
}
