// Follow a request back to whatever put it on the page, so the report can name the thing to fix.
import { accountOf, byId, identify, realAddress } from './vendors.js';

const frames = (initiator) => {
  const out = [];
  for (let stack = initiator?.stack; stack; stack = stack.parent) for (const f of stack.callFrames) out.push({ url: f.url, line: f.lineNumber + 1 });
  return out;
};
const clean = (url) => url.split('#')[0];
const bare = (url) => clean(url).split('?')[0]; // some shops add ?currency=usd to their own address while the page loads: it's still the page

/** The HTML a line number belongs to. A page that loads itself again can have two different copies, so without an exact match only a single copy will do. */
function htmlAt(url, visit) {
  const exact = visit.sources?.get(url);
  if (exact) return exact;
  const copies = [...(visit.sources?.keys() || [])].filter((key) => bare(key) === bare(url));
  return copies.length === 1 ? visit.sources.get(copies[0]) : null;
}

/**
 * The line of a request that no script answers for. Chrome only says how far it had read the page at that moment: up to the tag itself, not yet up to it
 * (it looks ahead for files), or to the very end, when a tag sends something without leaving a trace. So the page's own HTML has to confirm the place.
 */
function lineInPage(request, visit) {
  const { url, lineNumber } = request.initiator;
  const line = (lineNumber ?? 0) + 1;
  const html = htmlAt(clean(url), visit);
  if (!html) return line;
  const { host, pathname } = new URL(request.url);
  const lines = html.split('\n');
  const nearest = (text) => { let best = null; lines.forEach((l, i) => { if (l.includes(text) && (best === null || Math.abs(i + 1 - line) < Math.abs(best - line))) best = i + 1; }); return best; };
  return nearest(host + pathname) ?? (host === new URL(url).host && pathname.length > 1 ? nearest(pathname) : null);
}

/** The chain of files behind a request, nearest first. Who loaded a helper says nothing about the tag, so the way back goes on from the file that used it. */
export function chainOf(request, visit, tag) {
  const byUrl = new Map();
  for (const r of visit.requests) if (!byUrl.has(clean(r.url))) byUrl.set(clean(r.url), r);
  const documents = new Set(visit.requests.filter((r) => r.type === 'Document').map((r) => bare(r.url)));
  const chain = [];
  const seen = new Set([clean(request.url)]);
  let current = request;
  for (let depth = 0; current && depth < 10; depth++) {
    const found = frames(current.initiator).filter((f) => f.url && /^https?:/.test(f.url));
    if (!found.length && current.initiator?.url) { const line = lineInPage(current, visit); if (line) found.push({ url: current.initiator.url, line }); }
    if (!found.length && current.redirectedFrom) found.push({ url: current.redirectedFrom, line: 0 });
    let next = null;
    for (const f of found) {
      const key = clean(f.url);
      const inline = documents.has(bare(key)) && byUrl.get(key)?.type !== 'Script';
      const id = inline ? `${key}:${f.line}` : key;
      if (seen.has(id)) continue;
      seen.add(id);
      const step = { url: key, line: f.line, inline, frame: inline && ![visit.url, visit.finalUrl].some((u) => bare(u) === bare(key)) };
      chain.push(step);
      if (!passesOn(step, tag)) next = byUrl.get(key) || null;
      if (chain.length > 14) return chain;
    }
    if (next === current) break;
    current = next;
  }
  return chain;
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return ''; } };
export const siteOf = (host) => {
  const parts = host.replace(/^www\./, '').split('.');
  const two = parts.slice(-2).join('.');
  return /^(co|com|net|org|gov|edu|ac)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join('.') : two;
};
const fileIn = (path) => { const name = path.split('/').pop() || path; try { return decodeURIComponent(name); } catch { return name; } };
const titled = (slug) => slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const CONTAINER = /\/gtm\.js\?.*?\bid=(GTM-[A-Z0-9]+)/;
const THEME_FILE = /(?:cdn\.shopify\.com\/.*|\/cdn\/shop)\/t\/\d+\/assets\/([^/?]+)/;
const ONE_WEB_PIXEL = /\/web-pixel-(shopify-custom-pixel|\d+)(?:@|\/|$)/;
const WEB_PIXELS = /\/wpm@|\/cdn\/wpm\/|\/web-pixels?(-manager)?@|\/web-pixels\//;
const LISTENER = /\/shop_events_listener-/; // Shopify's own: it hears every request on the page and loads nothing
/** Shopify and some consent tools serve their files from the shop's own address. */
const ON_THE_SITE = [[/\/cdn\/shopifycloud\//, 'shopify'], [/\/pandectes-[a-z]+(\.min)?\.js/, 'pandectes']];
/** The service a file belongs to. */
const vendorAt = (step) => { if (step.inline) return null; const here = ON_THE_SITE.find(([file]) => file.test(step.url)); return here ? byId.get(here[1]) : identify(realAddress(step.url))?.vendor || null; };
const pluginIn = (path) => path.match(/\/wp-content\/(?:plugins|mu-plugins)\/([^/]+)\//)?.[1];
const appIn = (url) => url.match(/cdn\.shopify\.com\/extensions\/[^/]+\/([a-z0-9-]+?)-\d+\//i)?.[1];

const GOOGLE = /^(google-|floodlight|ga4)/;
/** The tag's own library, or a frame of its own. Google's tags share theirs, but a Tag Manager container is somebody's choice, not a library. */
function ownCode(step, tag) {
  if (step.inline && !step.frame) return false;
  const id = identify(realAddress(step.url))?.vendor.id;
  return Boolean(id && tag) && !CONTAINER.test(step.url) && (id === tag.id || (GOOGLE.test(tag.id) && (GOOGLE.test(id) || id === 'gtm')));
}

// Consent tools, session recorders, error monitors and speed tools replace the browser's functions. So they stand first in the history of requests that others make.
const CONSENT = /consent|cookie|gdpr|ccpa|privacy|onetrust/i;
const SPEED = /speed|monitor|rocket|litespeed|autoptimize|perfmatters|flying/i;
const HELPERS = new Set(['consent', 'monitoring', 'replay', 'security', 'cdn', 'platform', 'payments']);
/** Does this file only carry other people's requests? gtag.js counts too: what it sends for others was set up elsewhere. */
function passesOn(step, tag) {
  if (step.inline || CONTAINER.test(step.url) || THEME_FILE.test(step.url) || ownCode(step, tag)) return false;
  const path = pathOf(step.url);
  if (LISTENER.test(path) || (WEB_PIXELS.test(path) && !ONE_WEB_PIXEL.test(path))) return true;
  const addon = pluginIn(path) || appIn(step.url);
  if (addon) return CONSENT.test(addon) || SPEED.test(addon);
  const vendor = vendorAt(step);
  return Boolean(vendor) && (vendor.id === 'gtm' || HELPERS.has(vendor.kind));
}

/** Shopify writes the scripts of some apps into one list in the page. That line is Shopify's, so the app has to change, not the page. */
const inAppList = (step, visit) => /function asyncLoad\(\)/.test((htmlAt(step.url, visit) || '').split('\n').slice(Math.max(0, step.line - 14), step.line).join('\n'));

/** Turn one step of a chain into something a person can go and find. `loaded` is the file that came next on the way to the tag. */
function ownerOf(step, visit, loaded) {
  const url = realAddress(step.url);
  const path = pathOf(url);
  let m;
  if ((m = url.match(CONTAINER))) return { type: 'gtm', key: m[1], label: `Google Tag Manager, container ${m[1]}` };
  if ((m = pluginIn(path))) return { type: 'wp-plugin', key: m, label: `WordPress plugin: ${titled(m)}` };
  if ((m = path.match(/\/wp-content\/themes\/([^/]+)\//))) return { type: 'wp-theme', key: m[1], label: `WordPress theme: ${titled(m[1])}` };
  if ((m = path.match(ONE_WEB_PIXEL))) return { type: 'shopify-pixel', key: `pixel-${m[1]}`, label: /^\d+$/.test(m[1]) ? `Shopify customer events, pixel ${m[1]}` : 'Shopify customer events, custom pixel' };
  if (WEB_PIXELS.test(path)) return { type: 'shopify-pixel', key: 'shopify-pixel', label: 'Shopify customer events (web pixel)' };
  if ((m = appIn(url))) return { type: 'shopify-app', key: m, label: `Shopify app: ${titled(m)}` };
  if ((m = url.match(THEME_FILE))) return { type: 'file', key: m[1], label: `Shopify theme file ${m[1]}` };
  if (/\/cdn-cgi\/zaraz\//.test(path)) return { type: 'zaraz', key: 'zaraz', label: 'Cloudflare Zaraz' };
  if (step.inline) {
    if (!step.frame && loaded && inAppList(step, visit)) { const file = bare(realAddress(loaded.url)).replace(/^https?:\/\//, ''); return { type: 'shopify-app', key: file, label: `Script of a Shopify app: ${fileIn(file)}`, rank: 250 }; }
    return { type: step.frame ? 'frame' : 'inline', key: `${url}:${step.line}`, line: step.line, url, label: step.frame ? `Frame from ${hostOf(url)}` : `Script in the page’s HTML, line ${step.line}` };
  }
  const vendor = vendorAt(step);
  if (vendor) {
    if (vendor.kind === 'tagmanager') { const account = accountOf(vendor, url); return { type: 'tagmanager', key: vendor.id, label: account ? `${vendor.name}, ${account}` : vendor.name }; }
    if (vendor.kind === 'consent') return { type: 'consent', key: vendor.id, label: `${vendor.name}, which releases other tags` };
    if (/youtube|vimeo/.test(vendor.id)) return { type: 'embed', key: vendor.id, label: vendor.name };
    return { type: 'vendor', key: vendor.id, label: `${vendor.name}, which loads other tags` };
  }
  const own = siteOf(hostOf(url)) === siteOf(hostOf(visit.finalUrl));
  // A file with a name like consent.js may only guard the others, so another file goes first.
  return { type: 'file', key: bare(url), url: clean(step.url), line: step.line, label: own ? `Your file ${fileIn(path)}` : `File ${fileIn(path)} from ${hostOf(url)}`, ...(CONSENT.test(path) || SPEED.test(path) ? { rank: 450 } : {}) };
}

const PRIORITY = { gtm: 1, tagmanager: 1, zaraz: 1, 'shopify-pixel': 1, 'shopify-app': 1, 'wp-plugin': 1, embed: 1, vendor: 2, 'wp-theme': 3, file: 4, frame: 5, inline: 6 };
const UNKNOWN = { type: 'unknown', key: 'unknown', label: 'Could not be traced' };

/** Do all these traces only show how the helpers in front of them got onto the page? A tag manager is never explained away: it can hold both. */
function onlyHelpers(real, steps, visit, tag) {
  const place = (s) => `${s.url}:${s.line}`;
  const theirs = new Set(steps.filter((s) => passesOn(s, tag)).flatMap((s) => { const r = visit.requests.find((x) => clean(x.url) === s.url); return r ? chainOf(r, visit, tag).map(place) : []; }));
  return real.every((s) => theirs.has(place(s)) && !CONTAINER.test(s.url));
}

/**
 * Nothing but helpers in the history. Some do add tags of their own: a consent tool releases what it held back, and shop systems have built-in pixels.
 * The others only pass requests on, and so does everyone when an unnamed script stands behind them.
 */
function helperBehind(steps, request) {
  if (frames(request.initiator).at(-1)?.url === '') return null;
  const adds = (s) => { const path = pathOf(s.url); const addon = pluginIn(path) || appIn(s.url); if (addon) return CONSENT.test(addon) ? 1 : 0; if (LISTENER.test(path)) return 0; if (WEB_PIXELS.test(path)) return 3; return { consent: 1, platform: 2, replay: 4 }[vendorAt(s)?.kind] || 0; };
  return steps.filter((s) => !s.inline && adds(s)).sort((a, b) => adds(a) - adds(b))[0] || null;
}

/** What put this tag on the page: the most specific owner found on the way back to the HTML. */
export function causeOf(request, visit, vendor) {
  const chain = chainOf(request, visit, vendor);
  let at = chain.findIndex((step) => ownCode(step, vendor));
  let [passed, steps, from, library] = [[], chain, request, null];
  if (at >= 0) {
    while (at + 1 < chain.length && ownCode(chain[at + 1], vendor)) at++;
    library = chain[at];
    // Files nearer than the tag's own library only passed its requests on. What counts is who loaded the library, then who called it. Google's tags share one, so there the caller goes first.
    from = visit.requests.find((r) => clean(r.url) === library.url) || request;
    const [callers, loaders] = [chain.slice(at + 1), from === request ? [] : chainOf(from, visit, vendor)];
    passed = chain.slice(0, at);
    steps = GOOGLE.test(vendor.id) ? [...callers, ...loaders] : [...loaders, ...callers];
    steps = steps.filter((s, i) => steps.findIndex((x) => x.url === s.url && x.line === s.line) === i);
  }
  let real = steps.filter((s) => !passesOn(s, vendor) && !ownCode(s, vendor) && !(s.inline && !s.line)); // line 0 is only an address that led to the page
  if (onlyHelpers(real, steps, visit, vendor)) real = [];
  const owners = (list) => list.map((step, i) => ownerOf(step, visit, list[i - 1] || library || (request.type === 'Script' ? request : null))).filter(Boolean);
  const best = owners(real).map((o, i) => ({ o, rank: (o.rank || PRIORITY[o.type] * 100) + i })).sort((a, b) => a.rank - b.rank)[0]?.o;
  // Nothing behind the library? A tag manager in front of it is still a good answer. Any other file there would be a guess.
  const manager = () => owners(passed.filter((s) => !passesOn(s, vendor))).find((o) => ['gtm', 'tagmanager', 'zaraz'].includes(o.type));
  const helper = () => { const step = helperBehind(steps, from); return step && ownerOf(step, visit); };
  const { rank, ...cause } = best || manager() || helper() || UNKNOWN;
  if (cause.type === 'inline') cause.snippet = snippet(htmlAt(cause.url, visit), cause.line);
  return { ...cause, chain: [...(library ? [library] : []), ...(real.length ? real : steps)].map((s) => ({ url: s.url, line: s.line, inline: s.inline })) };
}

function snippet(html, line) {
  if (!html || !line) return null;
  const lines = html.split('\n');
  const around = lines.slice(Math.max(0, line - 1), line + 1).join('\n').trim();
  return around ? around.slice(0, 220) : null;
}

/**
 * Look inside a Google Tag Manager container for the tag that carries a pixel ID.
 * The container file is public; this reads the copy the page already downloaded.
 */
export function tagsInContainer(source, needles) {
  const start = source?.indexOf('"tags":[');
  if (!start || start < 0) return [];
  let depth = 0; let inString = false; let end = -1;
  for (let i = start + 7; i < source.length; i++) {
    const c = source[i];
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue; }
    if (c === '"') inString = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) { end = i + 1; break; }
  }
  if (end < 0) return [];
  let tags;
  try { tags = JSON.parse(source.slice(start + 7, end)); } catch { return []; }
  const kinds = { __html: 'Custom HTML tag', __googtag: 'Google tag', __gaawe: 'GA4 event tag', __gaawc: 'GA4 configuration tag', __awct: 'Google Ads conversion tag', __sp: 'Google Ads remarketing tag', __flc: 'Floodlight counter tag', __fls: 'Floodlight sales tag', __baut: 'Microsoft Advertising tag', __img: 'Custom image tag', __pntr: 'Pinterest tag', __bzi: 'LinkedIn Insight tag', __twitter_website_tag: 'X pixel tag', __asp: 'AdRoll tag', __qpx: 'Quora tag', __cvt: 'Custom template tag' };
  const wantedNeedles = needles.filter(Boolean).map((n) => n.toLowerCase());
  return tags.map((t) => ({ text: JSON.stringify(t).toLowerCase(), fn: String(t.function || ''), id: t.tag_id }))
    .filter((t) => wantedNeedles.some((n) => t.text.includes(n)))
    .map((t) => ({ id: t.id, kind: kinds[t.fn] || (t.fn.startsWith('__cvt') ? 'Custom template tag' : 'Tag') }));
}
