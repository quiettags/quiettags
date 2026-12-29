// A pretend internet for tests. Chrome is told to send every address here, so sites such as
// loud.test can load "Meta" or "Google" tags without contacting those companies.
import { createServer as https } from 'node:https';
import { createServer as http } from 'node:http';
import { readFileSync } from 'node:fs';

const file = (name) => readFileSync(new URL(name, import.meta.url));
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/* ---------- Pretend vendor files. They behave like the real ones where it matters. ---------- */
const FBEVENTS = `(function(){var q=window.fbq&&window.fbq.queue||[],ids=[],dpo='';
function fbp(){if(!/_fbp=/.test(document.cookie))document.cookie='_fbp=fb.1.1700000000000.123456789;path=/;max-age=7776000'}
function send(id,ev){fbp();new Image().src='https://www.facebook.com/tr/?id='+id+'&ev='+ev+'&dl='+encodeURIComponent(location.href)+'&fbp=fb.1.1700000000000.123456789&dpo='+dpo+(dpo?'&dpoco=0&dpost=0':'')}
function run(a){if(a[0]==='dataProcessingOptions')dpo=(a[1]||[])[0]||'';if(a[0]==='init')ids.push(a[1]);if(a[0]==='track')ids.forEach(function(i){send(i,a[1])})}
[].slice.call(q).forEach(run);window.fbq.callMethod=function(){run(arguments)}})()`;
const GTAG = (id) => `(function(){var c={ad_storage:'granted',analytics_storage:'granted'};
function gcs(){return 'G1'+(c.ad_storage==='denied'?0:1)+(c.analytics_storage==='denied'?0:1)}
function hit(id){if(/^G-/.test(id)){document.cookie='_ga=GA1.1.1.1;path=/;max-age=63072000';navigator.sendBeacon('https://www.google-analytics.com/g/collect?v=2&tid='+id+'&en=page_view&gcs='+gcs()+'&cid=1.1')}
if(/^AW-/.test(id)){if(c.ad_storage!=='denied')document.cookie='_gcl_au=1.1.1;path=/;max-age=7776000';new Image().src='https://googleads.g.doubleclick.net/pagead/viewthroughconversion/'+id.slice(3)+'/?random=1&en=page_view&gcs='+gcs()}}
function run(a){if(a[0]==='consent')Object.assign(c,a[2]);if(a[0]==='config')hit(a[1])}
var d=window.dataLayer||[];[].slice.call(d).forEach(run);var p=d.push;d.push=function(a){run(a);return p.apply(d,arguments)}})()/*${id}*/`;
const TIKTOK = `(function(){var id=(document.currentScript.src.match(/sdkid=([A-Z0-9]+)/)||[])[1];document.cookie='_ttp=abc;path=/;max-age=7776000';fetch('https://analytics.tiktok.com/api/v2/pixel',{method:'POST',mode:'no-cors',body:JSON.stringify({event:'Pageview',context:{pixel:{code:id}}})})})()`;
const CONTAINER = (tags, code) => `(function(){var data={"resource":{"version":"7","macros":[{"function":"__e"}],"tags":${JSON.stringify(tags)},"predicates":[],"rules":[]}};
function html(s){var d=document.createElement('div');d.innerHTML=s;[].forEach.call(d.querySelectorAll('script'),function(o){var n=document.createElement('script');if(o.src)n.src=o.src;else n.text=o.text;document.head.appendChild(n)})}
${code}})()`;
const TT_SNIPPET = `<script>var t=document.createElement('script');t.async=true;t.src='https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=C4TESTPIXEL000000001&lib=ttq';document.head.appendChild(t)</script>`;
const AW_SNIPPET = `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('config','AW-987654321');var g=document.createElement('script');g.async=true;g.src='https://www.googletagmanager.com/gtag/js?id=AW-987654321';document.head.appendChild(g)</script>`;
const containerTags = [
  { function: '__html', metadata: ['map'], once_per_event: true, vtp_html: TT_SNIPPET, tag_id: 12 },
  { function: '__awct', vtp_conversionId: '987654321', tag_id: 15 },
];
const containers = {
  'GTM-LOUD001': CONTAINER(containerTags, `html(${JSON.stringify(TT_SNIPPET)});html(${JSON.stringify(AW_SNIPPET)});`),
  'GTM-GOOD001': CONTAINER(containerTags, `if(!navigator.globalPrivacyControl&&!/optout=1/.test(document.cookie)){html(${JSON.stringify(TT_SNIPPET)});html(${JSON.stringify(AW_SNIPPET)})}`),
};

// Versions nobody has published yet. Google hands these out only with the right key.
export const DRAFT = { auth: 'dr4ft-K3y_000', preview: '8' };
const drafts = {
  'GTM-LOUD001': containers['GTM-GOOD001'].replace('"version":"7"', '"version":"8"'),
  'GTM-GOOD001': containers['GTM-LOUD001'].replace('"version":"7"', '"version":"8"'),
};
const container = (q) => {
  if (!q.has('gtm_auth') && !q.has('gtm_preview')) return ['text/javascript', containers[q.get('id')] || ''];
  const right = q.get('gtm_auth') === DRAFT.auth && q.get('gtm_preview') === DRAFT.preview;
  return right && drafts[q.get('id')] ? ['text/javascript', drafts[q.get('id')]] : [403, 'text/html', '<title>Error 403 (Forbidden)!!1</title>'];
};

/* ---------- Pieces of pretend websites ---------- */
const PIXEL = (guard = '') => `<script>
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};n.queue=[];${guard ? `if(${guard}){` : ''}t=b.createElement(e);t.async=!0;t.src=v;b.head.appendChild(t)${guard ? '}' : ''}}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
${guard ? `if(${guard}){fbq('init','1234567890123456');fbq('track','PageView');}` : `fbq('init','1234567890123456');fbq('track','PageView');`}
</script>`;
const FRAME = (query) => `<script>addEventListener('DOMContentLoaded',function(){var f=document.createElement('iframe');f.width=f.height=1;f.src='https://frames.partner.example/tag.html?${query}';document.body.appendChild(f)})</script>`;
const GTM = (id) => `<script>(function(w,d,s,l,i){w[l]=w[l]||[];var j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;d.head.appendChild(j)})(window,document,'script','dataLayer','${id}');</script>`;
const GA4 = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-TESTLAB01"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('config','G-TESTLAB01')</script>`;
// Many themes scroll smoothly, so every pretend page does too.
const page = (title, head, body) => `<!doctype html><html lang="en" style="scroll-behavior:smooth"><head><meta charset="utf-8"><title>${title}</title>\n${head}\n</head><body style="font:16px system-ui;margin:40px;min-height:2600px"><h1>${title}</h1><p><a href="/products/lamp">Lamp</a> <a href="/collections/all">All products</a> <a href="/blog/news">Blog</a> <a href="/cart">Cart</a></p>${body}</body></html>`;
const BANNER = (onDecline) => `<div id="banner" role="dialog" style="position:fixed;bottom:0;left:0;right:0;background:#eee;padding:20px">We use cookies to improve your experience. <button onclick="document.getElementById('banner').remove()">Accept all</button> <button id="no" onclick="${onDecline};document.getElementById('banner').remove()">Decline all</button></div><script>if(/optout=1/.test(document.cookie))document.getElementById('banner').remove()</script>`;
const STATUS = `<p id="status"></p><script>if(navigator.globalPrivacyControl)document.getElementById('status').textContent='Opt-Out Request Honored'</script>`;
const FOOTER = `<footer><a href="/privacy">Privacy policy</a> <a href="/your-privacy-choices">Your Privacy Choices</a></footer>`;
const LONG = `<p>${'We collect the details you give us, such as your name, address and order history, and use them to run the shop and to improve it. '.repeat(24)}</p>`;
const recent = () => new Date(Date.now() - 60 * 864e5).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
const QUIET_IF = '!navigator.globalPrivacyControl&&!/optout=1/.test(document.cookie)';

const sites = {
  // Ignores every opt-out. Tags come from the page, a tag manager and a WordPress plugin.
  'loud.test': (path) => {
    if (path === '/privacy') return page('Privacy policy', '', `<p>Last updated: March 3, 2023. We value your privacy.</p>${LONG}`);
    if (path === '/wp-content/plugins/pin-tag/pin.js') return ['text/javascript', `new Image().src='https://ct.pinterest.com/v3/?tid=2612345678901&event=pagevisit&noscript=1'`];
    return page('Loud Lamps', `${GTM('GTM-LOUD001')}\n${PIXEL()}\n${GA4}\n<script src="/wp-content/plugins/pin-tag/pin.js" defer></script>`, `${BANNER('0')}<footer><a href="/privacy">Privacy policy</a> <button>Cookie settings</button></footer>`);
  },
  // Does everything right.
  'quiet.test': (path) => {
    if (path === '/privacy') return page('Privacy policy', '', `<p>Last updated: ${recent()}. We treat Global Privacy Control as a request to opt out of the sale and sharing of your personal information for this browser. You can also use Do Not Sell or Share My Personal Information.</p>`);
    if (path === '/your-privacy-choices') return page('Your Privacy Choices', '', '<p>Opt out here.</p>');
    if (path === '/.well-known/gpc.json') return ['application/json', '{"gpc":true,"lastUpdate":"2026-12-01"}'];
    return page('Quiet Lamps', `${GTM('GTM-GOOD001')}\n${PIXEL(QUIET_IF)}\n${GA4}`, `${STATUS}${BANNER("document.cookie='optout=1;path=/;max-age=9999999'")}${FOOTER}`);
  },
  // The tag manager listens, but a pasted pixel does not. Google switches to restricted mode.
  'partial.test': (path) => {
    if (path === '/privacy') return page('Privacy policy', '', `<p>Effective ${recent()}. Your choices matter.</p>${LONG}`);
    if (path === '/your-privacy-choices') return [404, 'text/html', page('Page not found', '', '')];
    return page('Partial Lamps', `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}if(navigator.globalPrivacyControl)gtag('consent','default',{ad_storage:'denied'});gtag('config','AW-987654321')</script><script async src="https://www.googletagmanager.com/gtag/js?id=AW-987654321"></script>\n${GTM('GTM-GOOD001')}\n${PIXEL()}`, FOOTER);
  },
  // Honors the signal, but turns the test away from its policy and its opt-out page.
  'refusing.test': (path) => (path === '/' ? page('Refusing Lamps', PIXEL(QUIET_IF), `${STATUS}${FOOTER}`) : [403, 'text/html', '<title>403 Forbidden</title>']),
  // Honors the signal, but pressing Decline all fires the pixel itself.
  'decline.test': () => page('Decline Lamps', `${PIXEL(QUIET_IF)}`, `${STATUS}${BANNER("fbq('init','1234567890123456');fbq('track','DeclineClicked');(function(){var t=document.createElement('script');t.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(t)})();document.cookie='optout=1;path=/;max-age=9999999'")}${FOOTER}`),
  // Its pixel arrives late, for everyone.
  'slow.test': () => page('Slow Lamps', PIXEL().replace('fbevents.js', 'fbevents.js?wait=2200'), FOOTER),
  // Its pixel never arrives when the opt-out is on. That must not look like an opt-out that works.
  'stuck.test': () => page('Stuck Lamps', PIXEL().replace('fbevents.js', 'fbevents.js?stuck=signal'), FOOTER),
  // Its pixel gets stuck once, and arrives the second time.
  'flaky.test': () => page('Flaky Lamps', PIXEL().replace('fbevents.js', 'fbevents.js?stuck=once'), FOOTER),
  // An error page without tags, one that still has a tag, and an address that isn't a page.
  'gone.test': () => [404, 'text/html', page('Page not found', '', '')],
  'gone-loud.test': () => [404, 'text/html', page('Page not found', PIXEL(), '')],
  'picture.test': () => [200, 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'],
  // Honors the opt-out, and also has an old script that answers nobody.
  'dead.test': () => page('Dead Lamps', `${PIXEL(QUIET_IF)}<script async src="https://cdn.oldwidget.example/widget.js?stuck=all"></script>`, FOOTER),
  // The same three stories, for a pixel that sits inside a frame from another site.
  'slow-frame.test': () => page('Slow Frame', FRAME('wait=2200'), FOOTER),
  'stuck-frame.test': () => page('Stuck Frame', FRAME('stuck=signal'), FOOTER),
  // A frame that the page takes away before it answers, and one that answers with nothing. Neither hides a tag.
  'removed-frame.test': () => page('Removed Frame', `${PIXEL(QUIET_IF)}${FRAME('stuck=all')}<script>addEventListener('load',function(){});setTimeout(function(){document.querySelector('iframe').remove()},700)</script>`, FOOTER),
  'empty-frame.test': () => page('Empty Frame', `${PIXEL(QUIET_IF)}${FRAME('nothing=1')}`, FOOTER),
  // Serves its container from its own address, as sites with server-side tagging do.
  'own-host.test': (path) => (path === '/gtm.js' ? ['text/javascript', containers['GTM-LOUD001']] : page('Own Lamps', GTM('GTM-LOUD001').replace('https://www.googletagmanager.com', ''), FOOTER)),
  // Loads its own page again with the visitor's currency. The second copy is longer, so its lines have other numbers.
  'currency.test': (path, q) => page('Currency Lamps', q.has('currency') ? `<!-- one -->\n<!-- two -->\n<!-- three -->\n${PIXEL()}` : `<script>location.replace('/?currency=usd')</script>`, FOOTER),
  'clean.test': () => page('Clean Lamps', '', '<p>No tags here.</p>'),
  'guarded.test': () => [403, 'text/html', '<!doctype html><title>Just a moment...</title><p>Verify you are human</p>'],
};

const vendors = {
  'connect.facebook.net': () => ['text/javascript', FBEVENTS],
  'www.facebook.com': () => ['image/gif', GIF, { 'set-cookie': 'fr=0abc; Max-Age=7776000; Domain=.facebook.com; Path=/; Secure; HttpOnly; SameSite=None' }],
  'www.googletagmanager.com': (path, q) => (path === '/gtm.js' ? container(q) : ['text/javascript', GTAG(q.get('id'))]),
  'googleads.g.doubleclick.net': (path, q) => [302, 'text/plain', '', { location: `https://www.google.com/pagead/1p-user-list/987654321/?random=1&gcs=${q.get('gcs')}`, 'set-cookie': 'IDE=x; Max-Age=7776000; Domain=.doubleclick.net; Path=/; Secure; HttpOnly; SameSite=None' }],
  'frames.partner.example': (path, q) => (q.has('nothing') ? [204, 'text/html', ''] : ['text/html', `<!doctype html><title>Tag</title>${PIXEL()}`]),
  'analytics.tiktok.com': (path) => (path.endsWith('.js') ? ['text/javascript', TIKTOK] : ['application/json', '{}']),
};

/** @param {{ sites?: object, vendors?: object }} more extra pretend sites and vendors, such as the demo shop's */
export async function startLab(more = {}) {
  const hits = [];
  const allSites = { ...sites, ...more.sites };
  const allVendors = { ...vendors, ...more.vendors };
  let stuckOnce = 0;
  const answer = async (req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    const url = new URL(req.url, `https://${host}`);
    hits.push({ host, path: url.pathname, query: url.search, signal: req.headers['sec-gpc'] || null, secret: req.headers['x-staging-key'] || null, cookie: req.headers.cookie || '', agent: req.headers['user-agent'] || '' });
    const stuck = url.searchParams.get('stuck');
    if (stuck === 'all' || (stuck === 'signal' && req.headers['sec-gpc']) || (stuck === 'once' && req.headers['sec-gpc'] && !stuckOnce++)) return; // never answers
    if (url.searchParams.has('wait')) await new Promise((go) => { setTimeout(go, Number(url.searchParams.get('wait'))); });
    const handler = allSites[host] || allVendors[host] || (() => ['image/gif', GIF]);
    let out = handler(url.pathname, url.searchParams);
    if (typeof out === 'string') out = ['text/html; charset=utf-8', out];
    if (allSites[host] && url.pathname === '/.well-known/gpc.json' && !/json/.test(out[0])) out = [404, 'text/html', '<title>404 not found</title>'];
    const [status, type, body, headers] = typeof out[0] === 'number' ? out : [200, ...out];
    res.writeHead(status, { 'content-type': type, 'access-control-allow-origin': '*', ...headers });
    res.end(body);
  };
  const secure = https({ key: file('key.pem'), cert: file('cert.pem') }, answer);
  const plain = http(answer);
  await Promise.all([secure, plain].map((s) => new Promise((done) => { s.listen(0, '127.0.0.1', done); })));
  return {
    hits,
    port: plain.address().port,
    ports: { 443: secure.address().port, 80: plain.address().port },
    args: [`--host-resolver-rules=MAP *:443 127.0.0.1:${secure.address().port},MAP *:80 127.0.0.1:${plain.address().port}`, '--ignore-certificate-errors'],
    close: () => Promise.all([secure, plain].map((s) => new Promise((done) => { s.closeAllConnections(); s.close(done); }))),
  };
}
