// Follow a request back to whatever put it on the page, so the report can name the thing to fix.
import { accountOf, identify } from './vendors.js';

const frames = (initiator) => {
  const out = [];
  for (let stack = initiator?.stack; stack; stack = stack.parent) for (const f of stack.callFrames) out.push({ url: f.url, line: f.lineNumber + 1, column: f.columnNumber + 1 });
  return out;
};
const clean = (url) => url.split('#')[0];
const bare = (url) => clean(url).split('?')[0]; // some shops add ?currency=usd to their own address while the page loads: it's still the page

/** The chain of files behind a request, nearest first. */
export function chainOf(request, visit) {
  const byUrl = new Map();
  for (const r of visit.requests) if (!byUrl.has(clean(r.url))) byUrl.set(clean(r.url), r);
  const documents = new Set(visit.requests.filter((r) => r.type === 'Document').map((r) => bare(r.url)));
  const chain = [];
  const seen = new Set([clean(request.url)]);
  let current = request;
  for (let depth = 0; current && depth < 10; depth++) {
    const found = frames(current.initiator).filter((f) => f.url && /^https?:/.test(f.url));
    if (!found.length && current.initiator?.url) found.push({ url: current.initiator.url, line: (current.initiator.lineNumber ?? 0) + 1, column: (current.initiator.columnNumber ?? 0) + 1 });
    if (!found.length && current.redirectedFrom) found.push({ url: current.redirectedFrom, line: 0, column: 0 });
    let next = null;
    for (const f of found) {
      const key = clean(f.url);
      const inline = documents.has(bare(key)) && byUrl.get(key)?.type !== 'Script';
      const id = inline ? `${key}:${f.line}` : key;
      if (seen.has(id)) continue;
      seen.add(id);
      chain.push({ url: key, line: f.line, inline });
      next = byUrl.get(key) || null;
      if (chain.length > 14) return chain;
    }
    if (next === current) break;
    current = next;
  }
  return chain;
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
export const siteOf = (host) => {
  const parts = host.replace(/^www\./, '').split('.');
  const two = parts.slice(-2).join('.');
  return /^(co|com|net|org|gov|edu|ac)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join('.') : two;
};
const titled = (slug) => slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Consent, monitoring and speed tools wrap other scripts, so they show up in the call history of tags they did not add.
const WRAPPER = /consent|cookie|gdpr|ccpa|privacy|onetrust|speed|monitor/i;
const PASS_THROUGH = new Set(['consent', 'monitoring', 'security', 'cdn', 'platform', 'payments']);

/** Turn one step of a chain into something a person can go and find. */
function ownerOf(step, visit, tag) {
  const { url } = step;
  const path = (() => { try { return new URL(url).pathname; } catch { return ''; } })();
  let m;
  if ((m = url.match(/\/gtm\.js\?.*?\bid=(GTM-[A-Z0-9]+)/))) return { type: 'gtm', key: m[1], label: `Google Tag Manager, container ${m[1]}` };
  if ((m = path.match(/\/wp-content\/(plugins|mu-plugins)\/([^/]+)\//))) return WRAPPER.test(m[2]) || /rocket|litespeed|autoptimize|perfmatters|flying/i.test(m[2]) ? null : { type: 'wp-plugin', key: m[2], label: `WordPress plugin: ${titled(m[2])}` };
  if ((m = path.match(/\/wp-content\/themes\/([^/]+)\//))) return { type: 'wp-theme', key: m[1], label: `WordPress theme: ${titled(m[1])}` };
  if ((m = path.match(/\/web-pixel-(shopify-custom-pixel|\d+)(?:@|\/|$)/))) return { type: 'shopify-pixel', key: `pixel-${m[1]}`, label: /^\d+$/.test(m[1]) ? `Shopify customer events, pixel ${m[1]}` : 'Shopify customer events, custom pixel' };
  if (/\/wpm@|\/cdn\/wpm\/|\/web-pixels?(-manager)?@|\/web-pixels\//.test(path)) return { type: 'shopify-pixel', key: 'shopify-pixel', label: 'Shopify customer events (web pixel)', vague: true };
  if ((m = url.match(/cdn\.shopify\.com\/extensions\/[^/]+\/([a-z0-9-]+?)-\d+\//i))) return WRAPPER.test(m[1]) ? null : { type: 'shopify-app', key: m[1], label: `Shopify app: ${titled(m[1])}` };
  if ((m = url.match(/cdn\.shopify\.com\/.*\/t\/\d+\/assets\/([^/]+)/))) return { type: 'file', key: m[1], label: `Shopify theme file ${m[1]}` };
  if (/\/cdn-cgi\/zaraz\//.test(path)) return { type: 'zaraz', key: 'zaraz', label: 'Cloudflare Zaraz' };
  const known = step.inline ? null : identify(url);
  if (known) {
    const { vendor } = known;
    if (vendor.id === tag?.id) return null; // the vendor's own library is not the cause
    if (vendor.id === 'gtm' || PASS_THROUGH.has(vendor.kind)) return null; // gtag.js is a library too
    if (vendor.kind === 'tagmanager') { const account = accountOf(vendor, url); return { type: 'tagmanager', key: vendor.id, label: account ? `${vendor.name}, ${account}` : vendor.name }; }
    if (/youtube|vimeo/.test(vendor.id)) return { type: 'embed', key: vendor.id, label: vendor.name };
    if (tag && /google|floodlight|ga4/.test(tag.id) && /google|floodlight|ga4/.test(vendor.id)) return null;
    return { type: 'vendor', key: vendor.id, label: `${vendor.name}, which loads other tags` };
  }
  if (step.inline) {
    const inMain = bare(url) === bare(visit.finalUrl) || bare(url) === bare(visit.url);
    return { type: inMain ? 'inline' : 'frame', key: `${url}:${step.line}`, line: step.line, url, label: inMain ? `Script in the page’s HTML, line ${step.line}` : `Frame from ${hostOf(url)}` };
  }
  const own = siteOf(hostOf(url)) === siteOf(hostOf(visit.finalUrl));
  const file = decodeURIComponent(path.split('/').pop() || path);
  return { type: 'file', key: clean(url).split('?')[0], url: clean(url), line: step.line, label: own ? `Your file ${file}` : `File ${file} from ${hostOf(url)}` };
}

const PRIORITY = { gtm: 1, tagmanager: 1, zaraz: 1, 'shopify-pixel': 1, 'shopify-app': 1, 'wp-plugin': 1, embed: 1, vendor: 2, 'wp-theme': 3, file: 4, frame: 5, inline: 6 };

/** What put this tag on the page: the most specific owner found on the way back to the HTML. */
export function causeOf(request, visit, vendor) {
  const chain = chainOf(request, visit);
  const owners = chain.map((step) => ownerOf(step, visit, vendor)).filter(Boolean);
  const best = owners.map((o, i) => ({ o, rank: PRIORITY[o.type] * 100 + i + (o.vague ? 50 : 0) })).sort((a, b) => a.rank - b.rank)[0]?.o;
  const cause = best || { type: 'unknown', key: 'unknown', label: 'Could not be traced' };
  if (cause.type === 'inline') cause.snippet = snippet(visit.sources.get(cause.url) || visit.sources.get(visit.finalUrl), cause.line);
  return { ...cause, chain: chain.map((s) => ({ url: s.url, line: s.line, inline: s.inline })) };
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
