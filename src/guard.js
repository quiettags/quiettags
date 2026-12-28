// Writes a small script that keeps chosen tags quiet for visitors who opted out.
// It is a stopgap: it works on any site in one paste, while the lasting fix is made where each tag is loaded.
import { byId } from './vendors.js';

/** Tags that still did something after an opt-out, so they need silencing. */
export const needsQuiet = (t) => t.rule === 'stop' && (['loud', 'limited', 'loaded'].includes(t.outcome) || t.declineOutcome === 'loud' || Boolean(t.firedOnDecline));

// Google's tag can hand requests to a hidden frame, where a script on the page can't see them.
const EXTRA = { 'google-ads': ['googletagmanager.com/static/service_worker'], floodlight: ['googletagmanager.com/static/service_worker'] };

function addresses(id) {
  const vendor = byId.get(id);
  if (!vendor) return [];
  const all = [...new Set([...vendor.load, ...vendor.send, ...(EXTRA[id] || [])])];
  // "example.com/pixel" adds nothing when "example.com" is already listed.
  return all.filter((a) => !all.some((b) => b !== a && !b.includes('/') && (a.split('/')[0] === b || a.split('/')[0].endsWith(`.${b}`))));
}

/**
 * @param {{ id: string, name: string }[]} tags
 * @param {{ status?: boolean }} [options] status: also show "Opt-Out Request Honored" at the end of the page
 */
export function guardFor(tags, { status = true } = {}) {
  const list = tags.map((t) => ({ name: t.name, hosts: addresses(t.id) })).filter((t) => t.hosts.length);
  if (!list.length) return null;
  const services = list.map((t) => `    ${t.hosts.map((h) => `'${h}'`).join(', ')}, // ${t.name.replace(/[^\w .,()&/-]/g, '')}`).join('\n').replace(/,( \/\/ [^\n]*)$/, '$1');
  return `// Keeps ad tags quiet for visitors who opted out. Made by QuietTags (quiettags.com), MIT license.
// Paste it inside a <script> tag, as the first thing in <head>. Other visitors are not affected.
(function (w, d, n) {
  var services = [
${services}
  ];
  var choice = 'quiettags_optout';
  function optedOut() { return n.globalPrivacyControl === true || d.cookie.indexOf(choice + '=1') > -1; }

  // For your opt-out link: <a href="#" onclick="quietTags.optOut(); return false">Do Not Sell or Share My Personal Information</a>
  w.quietTags = {
    optedOut: optedOut,
    optOut: function () {
      d.cookie = choice + '=1; path=/; max-age=63072000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
      location.reload();
    }
  };
  if (!optedOut()) return;

  function blocked(address) {
    var url;
    try { url = new URL(address, d.baseURI); } catch (e) { return false; }
    var name = '.' + url.hostname.replace(/^www\\.google\\.[a-z.]+$/, 'google.com'); // google.de, google.com.pk and so on
    return services.some(function (s) {
      var cut = s.indexOf('/'), host = cut < 0 ? s : s.slice(0, cut), path = cut < 0 ? '/' : s.slice(cut);
      return name.slice(-host.length - 1) === '.' + host && url.pathname.indexOf(path) === 0;
    });
  }
  function drop(target) { setTimeout(function () { target.dispatchEvent(new Event('error')); }); }

  // Scripts, pixels and frames that other scripts add to the page.
  ['HTMLScriptElement', 'HTMLImageElement', 'HTMLIFrameElement'].forEach(function (name) {
    var proto = w[name].prototype, src = Object.getOwnPropertyDescriptor(proto, 'src'), set = proto.setAttribute;
    Object.defineProperty(proto, 'src', {
      configurable: true, enumerable: true, get: src.get,
      set: function (value) { if (blocked(value)) drop(this); else src.set.call(this, value); }
    });
    proto.setAttribute = function (key, value) {
      if (String(key).toLowerCase() === 'src' && blocked(value)) drop(this); else set.apply(this, arguments);
    };
  });

  // Data sent in the background.
  var beacon = n.sendBeacon, fetch = w.fetch, xhr = XMLHttpRequest.prototype, open = xhr.open, send = xhr.send;
  n.sendBeacon = function (url) { return blocked(url) || beacon.apply(n, arguments); };
  w.fetch = function (input) {
    return blocked((input && input.url) || input) ? Promise.resolve(new Response(null, { status: 204 })) : fetch.apply(w, arguments);
  };
  xhr.open = function (method, url) { this.quietTag = blocked(url); return open.apply(this, arguments); };
  xhr.send = function () { if (this.quietTag) drop(this); else send.apply(this, arguments); };

  // Tags written straight into the page's HTML.
  new MutationObserver(function (changes) {
    changes.forEach(function (change) {
      change.addedNodes.forEach(function (el) {
        if (!/^(SCRIPT|IMG|IFRAME)$/.test(el.tagName) || !el.src || !blocked(el.src)) return;
        if (el.tagName === 'SCRIPT') el.type = 'text/plain';
        el.removeAttribute('src');
      });
    });
  }).observe(d, { childList: true, subtree: true });
${status ? `
  // California asks sites to show that the opt-out was applied. Move or restyle this line as you like.
  d.addEventListener('DOMContentLoaded', function () {
    var line = d.createElement('p');
    line.textContent = 'Opt-Out Request Honored';
    line.style.cssText = 'margin:0;padding:10px 16px;text-align:center;font:14px/1.4 system-ui,sans-serif';
    d.body.appendChild(line);
  });
` : ''}})(window, document, navigator);
`;
}
