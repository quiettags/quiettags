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
import { survey, toCsvRow, toSurveyText } from '../src/format.js';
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

test('a page that changes its own address is still the page', () => {
  const page = 'https://shop.example/'; const from = (url, line) => ({ stack: { callFrames: [{ url, lineNumber: line - 1, columnNumber: 0 }] } });
  const script = (url, initiator) => ({ url, type: 'Script', initiator });
  const visit = { url: page, finalUrl: page, sources: new Map([[page, 'one\ntwo\nfbq("init", "1")\nfour']]), requests: [{ url: page, type: 'Document' }, script(`${page}?load=widget.js`, from(page, 2))] };
  const pixel = (initiator) => causeOf(script('https://connect.facebook.net/en_US/fbevents.js', initiator), visit, { id: 'meta' });
  const moved = pixel(from(`${page}?currency=usd`, 3)); assert.equal(moved.type, 'inline'); assert.equal(moved.label, 'Script in the page\u2019s HTML, line 3'); assert.match(moved.snippet, /^fbq/);
  assert.equal(pixel(from(page, 3)).label, moved.label);
  assert.equal(pixel(from(`${page}?load=widget.js`, 1)).type, 'file', 'a script from the same address is a file of its own');
});
