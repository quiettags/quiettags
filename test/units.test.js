// Fast checks that need no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VENDORS, KINDS, identify, identifyCookie, accountOf } from '../src/vendors.js';
import { restriction, gppSections, gppOptedOut, usPrivacyOptedOut } from '../src/signals.js';
import { outcomeOf, redact, summarize, verdictOf } from '../src/compare.js';
import { choosePages, normalizeUrl } from '../src/scan.js';
import { causeOf, siteOf, tagsInContainer } from '../src/trace.js';
import { guardFor } from '../src/guard.js';
import { fixFor } from '../src/fixes.js';
import { groupByCause } from '../src/compare.js';
import { raceText, survey, toCsvRow, toSurveyText } from '../src/format.js';
import { shuffled } from '../research/pick-sites.js';

test('every vendor has a known kind and a unique id', () => {
  assert.ok(VENDORS.length > 250);
  assert.equal(new Set(VENDORS.map((v) => v.id)).size, VENDORS.length);
  for (const v of VENDORS) assert.ok(KINDS[v.kind], `${v.id} has kind ${v.kind}`);
});

test('requests are matched to the right vendor and action', () => {
  const cases = [
    ['https://www.facebook.com/tr/?id=1234567890&ev=PageView', 'meta', 'send'],
    ['https://connect.facebook.net/en_US/fbevents.js', 'meta', 'load'],
    ['https://www.google.com/ccm/collect?tid=AW-1&en=page_view', 'google-ads', 'send'],
    ['https://www.google.com/ccm/collect?tid=DC-1&en=page_view', 'floodlight', 'send'],
    ['https://www.google.com.pk/ads/ga-audiences?v=1', 'google-ads', 'send'],
    ['https://www.google-analytics.com/g/collect?v=2&tid=G-ABC', 'ga4', 'send'],
    ['https://metrics.example.com/g/collect?v=2&tid=G-ABC', 'ga4', 'send'],
    ['https://www.googletagmanager.com/gtm.js?id=GTM-ABC', 'gtm', 'load'],
    ['https://bat.bing.com/action/0?ti=1&evt=pageLoad', 'microsoft-ads', 'send'],
    ['https://analytics.tiktok.com/api/v2/pixel', 'tiktok', 'send'],
  ];
  for (const [url, id, action] of cases) { const hit = identify(url); assert.equal(hit?.vendor.id, id, url); assert.equal(hit.action, action, url); }
  for (const url of ['https://example.com/', 'https://www.google.com/search?q=x', 'data:text/plain,x', 'nonsense']) assert.equal(identify(url)?.vendor.kind === 'ads', false, url);
  assert.equal(accountOf(identify(cases[0][0]).vendor, cases[0][0]), '1234567890');
});

test('cookies with common names are only pinned on a vendor by domain', () => {
  assert.equal(identifyCookie('_fbp', '.shop.com')?.id, 'meta');
  assert.equal(identifyCookie('fr', '.shop.com'), null);
  assert.equal(identifyCookie('fr', '.facebook.com')?.id, 'meta');
});

test('restricted mode is recognized, and ordinary requests are not', () => {
  assert.match(restriction('meta', 'https://www.facebook.com/tr/?id=1&dpo=LDU&dpoco=0&dpost=0').by, /Limited Data Use/);
  assert.equal(restriction('meta', 'https://www.facebook.com/tr/?id=1&dpo='), null);
  assert.match(restriction('google-ads', 'https://www.google.com/ccm/collect?gcs=G100').by, /ad storage denied/);
  assert.match(restriction('google-ads', 'https://www.google.com/ccm/collect?gcs=G101').by, /ad storage denied/);
  assert.equal(restriction('google-ads', 'https://www.google.com/ccm/collect?gcs=G111&npa=0'), null);
  assert.equal(restriction('google-ads', 'https://www.google.com/ccm/collect?gcs=G110'), null);
  assert.match(restriction('google-ads', 'https://pagead2.googlesyndication.com/ccm/collect?npa=1&gcs=G10-').by, /ad storage denied/, 'what the tag says when nobody told it about analytics');
  assert.ok(restriction('floodlight', 'https://ad.doubleclick.net/ddm/activity/src=1;npa=1;ord=2?'));
  assert.ok(restriction('microsoft-ads', 'https://bat.bing.com/action/0?asc=D'));
  assert.equal(restriction('microsoft-ads', 'https://bat.bing.com/action/0?asc=G'), null);
  assert.ok(restriction('comscore', 'https://sb.scorecardresearch.com/b?c1=2&c2=1&cs_ucfr=0'));
  assert.equal(restriction('comscore', 'https://sb.scorecardresearch.com/b?c1=2&c2=1&cs_ucfr=1'), null);
  assert.equal(restriction('comscore', 'https://sb.scorecardresearch.com/b?c1=2&c2=1&cs_ucfr='), null, 'no answer yet is not a no');
});

test('Google’s two side requests count like the tag they belong to', () => {
  // The addresses are Google's, from a page with restricted data processing switched on. The account is made up.
  const sent = (url, t) => ({ url, t, method: 'POST', status: 200, body: '', cookiesSent: [], cookiesSet: [] });
  const state = (...urls) => summarize({ lane: 'signal', finalUrl: 'https://shop.example/', requests: urls.map(sent), cookies: [] }).found.get('google-ads').state;
  const sale = (marks) => `https://www.googleadservices.com/pagead/conversion/100000001/?en=conversion${marks}`;
  const view = 'https://www.google.com/ccm/collect?en=page_view&auid=1.2&tid=AW-100000001&npa=0';
  const id = 'https://ad.doubleclick.net/ccm/s/collect?auid=1.2&fmt=8';
  assert.equal(state(sale('&rdp=1'), view, id), 'limited');
  assert.equal(state(id, view, sale('&rdp=1')), 'limited', 'in any order');
  assert.equal(state(view.replace('npa=0', 'npa=1'), id), 'limited', 'what Google’s tag does by itself in some states');
  assert.equal(state(sale(''), view, id), 'sent');
  assert.equal(state(sale('&rdp=1'), sale(''), view, id), 'sent', 'one sale went out without the mark');
  assert.equal(state(view, id), 'sent', 'nothing says that the tag was told');
  assert.equal(state(sale('&rdp=1'), view.replace('AW-100000001', 'AW-200000002'), id), 'sent', 'another account wasn’t told');
  assert.equal(state(sale('&rdp=1'), id.replace('1.2', '3.4')), 'sent', 'an ID that belongs to nothing else');
});

test('IAB privacy strings are decoded as the specifications say', () => {
  assert.deepEqual(gppSections('DBABMA'), [2]);
  assert.deepEqual(gppSections('DBACNYA'), [2, 6]);
  assert.equal(usPrivacyOptedOut('1YYN'), true);
  assert.equal(usPrivacyOptedOut('1YNN'), false);
  assert.equal(usPrivacyOptedOut('1---'), false);
  assert.equal(gppOptedOut('garbage'), false);
});

test('outcomes follow from what was sent before and after', () => {
  assert.equal(outcomeOf('stop', 'sent', 'sent'), 'loud');
  assert.equal(outcomeOf('stop', 'sent', 'limited'), 'limited');
  assert.equal(outcomeOf('stop', 'sent', 'loaded'), 'loaded');
  assert.equal(outcomeOf('stop', 'sent', null), 'quiet');
  assert.equal(outcomeOf('stop', null, 'sent'), 'loud');
  assert.equal(outcomeOf('review', 'sent', 'sent'), 'review');
  assert.equal(outcomeOf('fine', 'loaded', 'loaded'), 'fine');
});

test('a result with no completed visits is never called clean', () => {
  assert.equal(verdictOf([], { normal: 0, signal: 1 }).state, 'inconclusive');
  assert.equal(verdictOf([], { normal: 1, signal: 1 }).state, 'clean');
});

test('evidence keeps proof and drops personal values', () => {
  const out = redact('https://www.facebook.com/tr/?id=123&ev=PageView&ud[em]=secret&fbp=fb.1.2.3&dl=https%3A%2F%2Fx.com%2F%3Femail%3Da%40b.co');
  assert.match(out, /id=123/); assert.match(out, /ev=PageView/);
  assert.doesNotMatch(out, /secret|fb\.1\.2\.3|a%40b|a@b/);
});

test('addresses are read the way people type them', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl(' HTTP://Example.com/a#b '), 'http://example.com/a');
  assert.equal(normalizeUrl('localhost:3000'), 'http://localhost:3000/');
  for (const bad of ['', 'hello world', 'ftp://x.com', 'intranet', 'javascript:alert(1)']) assert.throws(() => normalizeUrl(bad), undefined, bad);
});

test('extra pages are picked for variety', () => {
  const base = 'https://shop.example';
  const picked = choosePages(['/products/a', '/products/b', '/collections/x', '/blog/news', '/privacy', '/cart', '/'].map((p) => base + p), `${base}/`, 4).map((u) => new URL(u).pathname);
  assert.deepEqual(picked, ['/cart', '/products/a', '/collections/x', '/blog/news']);
});

test('sites and containers are parsed', () => {
  assert.equal(siteOf('www.shop.co.uk'), 'shop.co.uk');
  assert.equal(siteOf('a.b.shop.com'), 'shop.com');
  const source = 'x={"resource":{"tags":[{"function":"__html","vtp_html":"\\u003Cscript\\u003Eanalytics.tiktok.com [\\"]","tag_id":7}],"rules":[]}}';
  assert.deepEqual(tagsInContainer(source, ['analytics.tiktok.com']), [{ id: 7, kind: 'Custom HTML tag' }]);
  assert.deepEqual(tagsInContainer(undefined, ['x']), []);
});

test('the stopgap script is valid JavaScript and names each service', () => {
  const code = guardFor([{ id: 'meta', name: 'Meta Pixel' }, { id: 'google-ads', name: 'Google Ads' }]);
  assert.doesNotThrow(() => new Function(code));
  assert.match(code, /connect\.facebook\.net/); assert.match(code, /\/\/ Meta Pixel/); assert.match(code, /googleads\.g\.doubleclick\.net/);
  assert.equal(guardFor([]), null);
  for (const v of VENDORS.filter((x) => KINDS[x.kind].rule === 'stop')) assert.doesNotThrow(() => new Function(guardFor([v])), v.id);
});

test('every kind of cause gets instructions', () => {
  const result = { tags: [{ id: 'meta', name: 'Meta Pixel', accounts: ['123'], cause: { container: [{ id: 4, kind: 'Custom HTML tag' }] } }] };
  for (const type of ['gtm', 'tagmanager', 'zaraz', 'shopify-pixel', 'shopify-app', 'wp-plugin', 'wp-theme', 'embed', 'vendor', 'file', 'frame', 'inline', 'unknown']) {
    const fix = fixFor({ type, key: 'k', label: 'Label', line: 3, tags: ['meta'] }, result);
    assert.ok(fix.title && fix.steps.length >= 2, type);
    assert.doesNotMatch(JSON.stringify(fix), /undefined|\[object/, type);
  }
});

test('a pixel that HubSpot adds is taken out in HubSpot', () => {
  const fix = fixFor({ type: 'vendor', key: 'hubspot', label: 'HubSpot, which loads other tags', tags: ['meta'] }, { tags: [{ id: 'meta', name: 'Meta Pixel', accounts: ['123'] }] });
  assert.equal(fix.title, 'Take the pixel out of HubSpot');
  assert.match(fix.steps.join(' '), /ads settings/);
  assert.match(fix.code, /globalPrivacyControl/);
});

test('a tag that held back later is described by its two times, without a guess at the reason', () => {
  const text = raceText({ sentAt: 1040, restrictedAt: 21300 });
  assert.equal(text, 'It sent without a restriction at 1.0 s. Its first restricted request came at 21.3 s.');
  assert.doesNotMatch(text, /just before|applied/);
});
test('spreadsheet output cannot start a formula', () => {
  const row = toCsvRow({ url: '=HYPERLINK("x")', verdict: { state: 'ignored', total: 1, loud: 1, limited: 0, quiet: 0 }, tags: [], causes: [], platform: null, seconds: 1 });
  assert.ok(row.startsWith(`"'=HYPERLINK`));
});

test('the sites for a survey are picked the same way every time', () => {
  const list = ['origin,rank', 'https://www.shop.example,1000', 'https://help.shop.example,1000', 'https://mail.two.example,10000', 'https://two.example,10000', 'https://three.example,1000', 'https://rare.example,100000', ''];
  const picked = shuffled(list.join('\n'));
  assert.deepEqual([...picked].sort(), ['https://three.example', 'https://two.example', 'https://www.shop.example'], 'one address for each site, and none beyond the rank');
  assert.deepEqual(shuffled([...list].reverse().join('\n')), picked, 'the order of the list doesn’t matter');
  assert.deepEqual(shuffled(list.join('\n'), 1000).length, 2);
});

test('a survey counts sites and names none of them', () => {
  const site = (state, tags) => ({ url: 'https://secret-shop.example/', verdict: { state, total: tags.length, loud: tags.filter(([, o]) => o === 'loud').length }, tags: tags.map(([name, outcome, type]) => ({ id: name, name, outcome, rule: 'stop', cause: type && { type } })) });
  const totals = survey([
    site('ignored', [['Meta Pixel', 'loud', 'inline'], ['TikTok Pixel', 'loud', 'gtm']]), site('partial', [['Meta Pixel', 'loud', 'file'], ['Google Ads', 'limited', 'gtm']]), site('honored', [['Meta Pixel', 'quiet']]), site('clean', []), site('inconclusive', []),
  ]);
  assert.deepEqual(totals, { sites: 5, tested: 4, withAdTags: 3, keptSending: 2, allKeptSending: 1, tags: [{ name: 'Meta Pixel', sites: 3, keptSending: 2, restricted: 0 }, { name: 'TikTok Pixel', sites: 1, keptSending: 1, restricted: 0 }, { name: 'Google Ads', sites: 1, keptSending: 0, restricted: 1 }],
    loadedBy: [{ place: 'the page’s own code', tags: 2, sites: 2 }, { place: 'a tag manager', tags: 1, sites: 1 }] });
  const text = toSurveyText(totals);
  assert.match(text, /4 of 5 sites could be tested, and 3 of those have ad tags/); assert.match(text, /On 2 of the 3 \(67%\)/); assert.match(text, /Meta Pixel \(2 of 3\), TikTok Pixel \(1 of 1\)\.\n/); assert.match(text, /What loaded these 3 tags: the page’s own code \(2\), a tag manager \(1\)\.$/);
  assert.doesNotMatch(text + JSON.stringify(totals), /secret/);
  assert.match(toSurveyText(survey([site('clean', [])])), /None of them has an ad tag/);
});

test('a tag brought in by another ad tag belongs to that tag\u2019s fix', () => {
  const tag = (id, name, cause, outcome = 'loud') => ({ id, name, cause, outcome, rule: 'stop', accounts: [] });
  const tags = [
    tag('criteo', 'Criteo', { type: 'inline', key: 'inline:4', label: 'Script in the page\u2019s HTML, line 4', line: 4 }),
    tag('trade-desk', 'The Trade Desk', { type: 'vendor', key: 'criteo', label: 'Criteo, which loads other tags' }),
    tag('liveramp', 'LiveRamp', { type: 'vendor', key: 'trade-desk', label: 'The Trade Desk, which loads other tags' }, 'limited'),
    tag('meta', 'Meta Pixel', { type: 'vendor', key: 'klaviyo', label: 'Klaviyo, which loads other tags' }),
  ];
  const [first, second, ...rest] = groupByCause(tags);
  assert.equal(rest.length, 0);
  assert.deepEqual(first.tags, ['criteo']);
  assert.deepEqual(first.also, [{ id: 'trade-desk', by: 'criteo' }, { id: 'liveramp', by: 'criteo' }]);
  assert.equal(second.type, 'vendor', 'a loader that is no problem itself still needs its own fix');
  const fix = fixFor(first, { tags });
  assert.equal(fix.title, 'Wrap the Criteo snippet in a check');
  assert.equal(fix.note, 'The Trade Desk and LiveRamp come in with Criteo, so they go quiet too.');
  const google = fixFor({ type: 'gtm', key: 'GTM-1', label: 'x', tags: ['google-ads'] }, { tags: [{ id: 'google-ads', name: 'Google Ads', accounts: [] }] });
  // Tried with a real container on December 28, 2026: where a security policy forbids eval, a “Custom JavaScript” variable is empty, and the exception does nothing.
  assert.equal(google.code, 'navigator.globalPrivacyControl'); assert.match(google.steps[0], /pick “JavaScript Variable”/); assert.match(google.note, /forbids eval/);
  assert.match(google.note, /^Google says it limits its own use/);
  // Two tags that claim to load each other must not send us round in circles.
  const loop = [tag('a', 'A', { type: 'vendor', key: 'b', label: 'B, which loads other tags' }), tag('b', 'B', { type: 'vendor', key: 'a', label: 'A, which loads other tags' })];
  assert.equal(groupByCause(loop).flatMap((g) => [...g.tags, ...g.also]).length, 2);
});

test('files that only pass a request on are not what loaded the tag', () => {
  const page = 'https://shop.example/'; const cdn = `${page}cdn/`; const listener = `${cdn}shopifycloud/storefront/assets/shop_events_listener-819172a8.js`; const pixels = `${cdn}wpm/b1m.js`;
  const at = (...files) => ({ stack: { callFrames: files.map((f) => ({ url: typeof f === 'number' ? page : f, lineNumber: (typeof f === 'number' ? f : 1) - 1, columnNumber: 0 })) } });
  // Every file is loaded by the page itself at line 9, unless it says something else.
  const cause = (tag, stack, loads = {}) => { const files = new Set([...stack, ...Object.keys(loads), ...Object.values(loads).flat()].filter((f) => typeof f === 'string'));
    const visit = { url: page, finalUrl: page, sources: new Map(), requests: [{ url: page, type: 'Document' }, ...[...files].map((url) => ({ url, type: 'Script', initiator: at(...(loads[url] || [9])) }))] };
    return causeOf({ url: 'https://tag.example/send', type: 'Fetch', initiator: at(...stack) }, visit, { id: tag }).label; };
  const desk = 'https://js.adsrvr.org/up_loader.1.1.0.js'; const gtag = 'https://www.googletagmanager.com/gtag/js?id=AW-1'; const gtm = 'https://www.googletagmanager.com/gtm.js?id=GTM-ABC123'; const app = 'https://cdn.shopify.com/extensions/01a2/smart-preorder-97/assets/preorder.js';
  assert.equal(cause('tradedesk', [listener, pixels, desk], { [desk]: [46] }), 'Script in the page\u2019s HTML, line 46', 'Shopify\u2019s own listeners');
  assert.equal(cause('tradedesk', [listener, pixels, app, desk], { [desk]: [gtm] }), 'Google Tag Manager, container GTM-ABC123', 'an app that watches the network');
  assert.equal(cause('impact', ['https://www.datadoghq-browser-agent.com/us5/v6/datadog-rum.js', listener, pixels, 'https://utt.impactcdn.com/A1.js'], { 'https://utt.impactcdn.com/A1.js': [12] }), 'Script in the page\u2019s HTML, line 12', 'an error monitor');
  assert.equal(cause('google-ads', ['https://edge.fullstory.com/s/fs.js', 7, gtag], { [gtag]: ['https://tags.shop.example/load'] }), 'Your file load', 'a session recorder');
  assert.equal(cause('google-ads', ['https://edge.fullstory.com/s/fs.js', gtm]), 'Google Tag Manager, container GTM-ABC123');
  assert.equal(cause('microsoft-ads', ['https://bat.bing.com/bat.js'], { 'https://bat.bing.com/bat.js': ['https://polaris.truevaultcdn.com/static/pc/T1/polaris.js', 'https://msapp.example/uet/tracking_script'] }), 'File tracking_script from msapp.example', 'a consent tool');
  // The tag's own code may come from the shop's own address. Then the listeners still don't count.
  assert.equal(cause('wunderkind', ['https://edge.fullstory.com/s/fs.js', listener, pixels, 'https://wd.shop.example/8862/i.js']), 'Your file i.js');
  // They are the right answer when they really loaded it.
  assert.equal(cause('meta', ['https://connect.facebook.net/en_US/fbevents.js'], { 'https://connect.facebook.net/en_US/fbevents.js': [pixels] }), 'Shopify customer events (web pixel)');
  assert.equal(cause('meta', [listener, pixels, 'https://connect.facebook.net/en_US/fbevents.js'], { 'https://connect.facebook.net/en_US/fbevents.js': [pixels] }), 'Shopify customer events (web pixel)');
  assert.equal(cause('meta', [pixels]), 'Shopify customer events (web pixel)');
  assert.equal(cause('google-ads', [listener, pixels, gtag], { [gtag]: [`${page}web-pixels@c5/app/web-pixel-438501463@a3/pixel.modern.js`, pixels] }), 'Shopify customer events, pixel 438501463');
  assert.equal(cause('tapad', ['https://sc-static.net/scevent.min.js']), 'Snap Pixel, which loads other tags');
  assert.equal(cause('microsoft-ads', ['https://www.clarity.ms/tag/abc']), 'Microsoft Clarity, which loads other tags', 'a recorder that sends to an ad company by itself');
  // Nothing is known about the library: only a tag manager in front of it is more than a guess.
  assert.equal(cause('tradedesk', [app, desk], { [desk]: [] }), 'Could not be traced'); assert.equal(cause('tradedesk', [gtm, desk], { [desk]: [] }), 'Google Tag Manager, container GTM-ABC123');
});
test('a helper is the answer only when it added the tag itself', () => {
  const page = 'https://shop.example/'; const at = (...files) => ({ stack: { callFrames: files.map((f) => ({ url: typeof f === 'number' ? page : f, lineNumber: (typeof f === 'number' ? f : 1) - 1, columnNumber: 0 })) } });
  const cause = (tag, loads, { html = null, finalUrl = page, stack = null } = {}) => { const [first] = Object.keys(loads);
    const visit = { url: page, finalUrl, sources: new Map(html ? [[page, html]] : []), requests: [{ url: page, type: 'Document' }, ...Object.entries(loads).map(([url, files]) => ({ url, type: 'Script', initiator: at(...files) }))] };
    return causeOf({ url: 'https://tag.example/send', type: 'Image', initiator: at(...(stack || [first])) }, visit, { id: tag }); };
  const pixel = 'https://connect.facebook.net/en_US/fbevents.js'; const bar = 'https://cdn-cookie.avada.io/scripttag/avada-cookies-bar-main.min.js'; const features = `${page}cdn/shopifycloud/storefront/assets/storefront/load_feature-ed94.js`;
  // The bar runs the pixel's code itself, and the traces behind it only show how the bar was loaded.
  const released = cause('meta', { [pixel]: ['', bar, features, 5762, 5765], [bar]: [features, 5762, 5765], [features]: [20] });
  assert.equal(released.type, 'consent'); assert.equal(released.label, 'Avada Cookie Bar, which releases other tags');
  assert.equal(cause('meta', { [pixel]: ['https://cdn.cookielaw.org/scripttemplates/202611.1.0/otBannerSdk.js'], 'https://cdn.cookielaw.org/scripttemplates/202611.1.0/otBannerSdk.js': [12] }).label, 'OneTrust, which releases other tags');
  // Here it only stands in front of the page's own code, or of the tag manager that also loads the bar.
  assert.equal(cause('meta', { [pixel]: [bar, 747], [bar]: [features, 5762], [features]: [20] }).label, 'Script in the page\u2019s HTML, line 747');
  const gtm = 'https://www.googletagmanager.com/gtm.js?id=GTM-ABC123'; assert.equal(cause('meta', { [pixel]: [bar, gtm, 12], [bar]: [gtm, 12], [gtm]: [12] }).label, 'Google Tag Manager, container GTM-ABC123');
  // Shop and website systems have pixels of their own. An error monitor has none, and an unnamed script behind a helper leaves the question open.
  assert.equal(cause('meta', { [pixel]: ['https://assets.squarespace.com/universal/scripts-compressed/common-1.js'], 'https://assets.squarespace.com/universal/scripts-compressed/common-1.js': [9] }).label, 'Squarespace, which loads other tags');
  assert.equal(cause('meta', { [pixel]: ['https://browser.sentry-cdn.com/8/bundle.js'], 'https://browser.sentry-cdn.com/8/bundle.js': [9] }).type, 'unknown');
  assert.equal(cause('meta', { [pixel]: [bar, ''], [bar]: [9] }).type, 'unknown');
  // Shopify's list of app scripts: the app has to change, not the line in the page.
  const html = `${'\n'.repeat(9)}(function() {\n  function asyncLoad() {\n    var urls = ["https:\\/\\/x.example"];\n    for (var i = 0; i < urls.length; i++) {\n      x.parentNode.insertBefore(s, x);\n`;
  const app = cause('sharethis', { 'https://platform-api.sharethis.com/js/sharethis.js': [14] }, { html }); assert.equal(app.type, 'shopify-app'); assert.equal(app.key, 'platform-api.sharethis.com/js/sharethis.js'); assert.equal(app.label, 'Script of a Shopify app: sharethis.js');
  assert.match(fixFor({ ...app, tags: ['sharethis'] }, { tags: [{ id: 'sharethis', name: 'ShareThis', accounts: [], cause: app }] }).steps[0], /^One of your apps adds ShareThis .* platform-api\.sharethis\.com\/js\/sharethis\.js\.$/);
  // Three scripts wrap the browser's fetch. Behind them stands Snap's own script for Shopify, so what counts is who loaded that one.
  const init = 'https://intg.snapchat.com/shopify/shopify-scevent-init.js?id=1'; const wrapped = ['https://assets.wrapper.example/v.js', 'https://cdn.shopify.com/extensions/0a1b/cart-analytics-48/assets/injector.js', 'https://sdk.wrapper.example/sdk.js', init];
  assert.equal(cause('snap', { [init]: [14] }, { html, stack: wrapped }).label, 'Script of a Shopify app: shopify-scevent-init.js');
  // Pandectes serves its file from the shop's own address. It's still a consent tool, and not a file of the shop.
  const rules = `${page}cdn/shop/files/pandectes-rules.js?v=1`; assert.equal(cause('meta', { [pixel]: [rules, 9], [rules]: [9] }).label, 'Pandectes, which releases other tags');
  assert.equal(cause('meta', { [pixel]: [rules, 1622], [rules]: [9] }).label, 'Script in the page\u2019s HTML, line 1622');
  // Shopify can pass an app's file on from its own address. What counts is where the file comes from.
  const passedOn = `https://cdn.shopify.com/proxy/${'3a'.repeat(32)}/s3-us-west-2.amazonaws.com/jsstore/a/ABC/reids.js?shop=x`;
  assert.equal(cause('liveintent', { 'https://b-code.liadm.com/lc2.js': [passedOn, 14], [passedOn]: [14] }, { html }).label, 'Retention.com, which loads other tags'); assert.equal(identify(passedOn).vendor.id, 'retention');
  // A tag's own frame is its own code. A web pixel's frame carries the pixel's number.
  const frame = 'https://tr.snapchat.com/cm/i'; const visit = { url: page, finalUrl: page, sources: new Map(), requests: [{ url: page, type: 'Document' }, { url: frame, type: 'Document', initiator: at('https://sc-static.net/scevent.min.js') }, { url: 'https://sc-static.net/scevent.min.js', type: 'Script', initiator: at(77) }] };
  assert.equal(causeOf({ url: 'https://tr.snapchat.com/p', type: 'Ping', initiator: at(frame) }, visit, { id: 'snap' }).label, 'Script in the page\u2019s HTML, line 77');
  const box = `${page}web-pixels@c5/custom/web-pixel-99887766@10/sandbox/modern/`; assert.equal(causeOf({ url: 'https://tag.example/send', type: 'Image', initiator: at(box) }, { ...visit, requests: [...visit.requests, { url: box, type: 'Document', initiator: at(5) }] }, { id: 'pinterest' }).label, 'Shopify customer events, pixel 99887766');
});
test('every loader that is a helper has its own instructions', () => {
  const plan = (cause) => fixFor({ ...cause, tags: ['meta'] }, { tags: [{ id: 'meta', name: 'Meta Pixel', accounts: [], cause }] });
  const consent = plan({ type: 'consent', key: 'onetrust', label: 'OneTrust, which releases other tags' }); assert.equal(consent.title, 'Turn on the opt-out signal in OneTrust'); assert.match(consent.steps.join(' '), /holds Meta Pixel back and releases it\..*Global Privacy Control/);
  const system = plan({ type: 'vendor', key: 'squarespace', label: 'Squarespace, which loads other tags' }); assert.equal(system.title, 'Change it inside Squarespace'); assert.doesNotMatch(system.steps.join(' '), /load Squarespace itself/);
});
test('a line in the page counts only if the page confirms it', () => {
  const page = 'https://shop.example/'; const lines = ['<html>', '<script src="/js/shop.js?4"></script>', '<script>pixel code</script>', '<script async src="https://t.contentsquare.net/uxa/a1.js"></script>', '<p>', '</html>'];
  const visit = (sources) => ({ url: page, finalUrl: page, sources: new Map(sources), requests: [{ url: page, type: 'Document' }] });
  const read = (url, line, copies = [[page, lines.join('\n')]], from = page) => causeOf({ url, type: 'Image', initiator: { type: 'parser', url: from, lineNumber: line - 1 } }, visit(copies), { id: 'meta' });
  // A tag sent this without leaving a trace, while Chrome stood at the end of the page.
  assert.equal(read('https://www.facebook.com/tr/?id=1&ev=PageView', 6).label, 'Could not be traced');
  // Chrome looks ahead for files, so it can name a line further up than the tag.
  const ahead = read('https://t.contentsquare.net/uxa/a1.js', 2); assert.equal(ahead.line, 4); assert.match(ahead.snippet, /^<script async/); assert.equal(read(`${page}js/shop.js?4`, 1).line, 2);
  // Without the HTML there is nothing to check against. With two different copies, no line of code is better than one from the wrong copy.
  assert.equal(read('https://www.facebook.com/tr/?id=1', 6, []).line, 6);
  const twice = read('https://www.facebook.com/tr/?id=1', 3, [[page, 'a\nb\nc'], [`${page}?currency=usd`, 'a\nb\nd']], `${page}?country=us`); assert.equal(twice.line, 3); assert.equal(twice.snippet, null);
});
test('a page that changes its own address is still the page', () => {
  const page = 'https://shop.example/'; const from = (url, line) => ({ stack: { callFrames: [{ url, lineNumber: line - 1, columnNumber: 0 }] } });
  const script = (url, initiator) => ({ url, type: 'Script', initiator });
  const visit = { url: page, finalUrl: page, sources: new Map([[page, 'one\ntwo\nfbq("init", "1")\nfour']]), requests: [{ url: page, type: 'Document' }, script(`${page}?load=widget.js`, from(page, 2))] };
  const pixel = (initiator) => causeOf(script('https://connect.facebook.net/en_US/fbevents.js', initiator), visit, { id: 'meta' });
  const moved = pixel(from(`${page}?currency=usd`, 3)); assert.equal(moved.type, 'inline'); assert.equal(moved.label, 'Script in the page\u2019s HTML, line 3'); assert.match(moved.snippet, /^fbq/);
  assert.equal(pixel(from(page, 3)).label, moved.label);
  assert.equal(pixel(from(`${page}?load=widget.js`, 1)).type, 'file', 'a script from the same address is a file of its own');
});
