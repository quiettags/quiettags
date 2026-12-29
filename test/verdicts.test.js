// Pretend sites with known answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../src/scan.js';
import { openLab, outcomes, check } from './lab/run.js';

test('verdicts', { concurrency: true, timeout: 60000 }, async (t) => {
  const { browser, lab } = await openLab(t);
  const run = (name) => scan(browser, { url: `https://${name}.test/` });
  await Promise.all([
    t.test('a site that ignores the opt-out', async () => {
      const r = await run('loud');
      assert.equal(r.verdict.state, 'ignored');
      assert.deepEqual(outcomes(r), { 'google-ads': 'loud', meta: 'loud', pinterest: 'loud', tiktok: 'loud' });
      assert.equal(r.signalSent, true);
      const cause = Object.fromEntries(r.tags.map((x) => [x.id, x.cause?.type]));
      assert.equal(cause.tiktok, 'gtm'); assert.equal(cause['google-ads'], 'gtm'); assert.equal(cause.meta, 'inline'); assert.equal(cause.pinterest, 'wp-plugin');
      assert.equal(r.tags.find((x) => x.id === 'tiktok').cause.container[0].id, 12);
      assert.deepEqual(r.decline.loud.sort(), ['google-ads', 'meta', 'pinterest', 'tiktok']);
      for (const id of ['status', 'link', 'policy-signal', 'policy-date', 'cookies']) assert.equal(check(r, id), 'fail', id);
      assert.match(r.checks.find((c) => c.id === 'link').detail, /“Cookie settings”.*aren’t enough/, 'California doesn’t accept cookie controls alone');
    }),
    t.test('a site that does everything right', async () => {
      const r = await run('quiet');
      assert.equal(r.verdict.state, 'honored');
      assert.deepEqual(outcomes(r), { 'google-ads': 'quiet', meta: 'quiet', tiktok: 'quiet' });
      assert.equal(r.tags.find((x) => x.id === 'ga4').outcome, 'review');
      assert.equal(r.decline.tested, true); assert.deepEqual(r.decline.loud, []); assert.deepEqual(r.decline.firedOnClick, []);
      assert.ok(r.checks.length >= 6); for (const c of r.checks) assert.equal(c.status, 'pass', c.id);
      // The page scrolls smoothly, and the picture must wait for its top. An empty picture has 1,348 bytes.
      for (const lane of ['normal', 'signal', 'decline']) assert.ok(Buffer.from(r.screenshots[lane], 'base64').length > 3000, `the ${lane} picture is empty`);
    }),
    t.test('a site that is half right', async () => {
      const r = await run('partial');
      assert.equal(r.verdict.state, 'partial');
      assert.deepEqual(outcomes(r), { meta: 'loud', 'google-ads': 'limited', tiktok: 'quiet' });
      assert.equal(check(r, 'link'), 'fail');
      assert.equal(r.decline.banner, false);
    }),
    t.test('a site that turns the test away from its policy is not blamed for it', async () => {
      const r = await run('refusing');
      assert.equal(r.verdict.state, 'honored');
      assert.equal(check(r, 'policy'), 'review'); assert.equal(check(r, 'link'), 'review');
      // Whoever runs a site must be able to recognize us, so every request carries our name.
      const asked = lab.hits.filter((h) => h.host === 'refusing.test');
      for (const path of ['/', '/privacy', '/your-privacy-choices', '/.well-known/gpc.json']) assert.ok(asked.some((h) => h.path === path), path);
      for (const h of asked) assert.match(h.agent, /Chrome\/\d.* QuietTags\/1\.0 \(\+https:\/\/quiettags\.com\/scanner\)$/, h.path);
    }),
    t.test('a decline button that fires a tag', async () => {
      const r = await run('decline');
      assert.equal(r.verdict.state, 'honored');
      assert.deepEqual(r.decline.firedOnClick, ['meta']);
    }),
    t.test('an error page or a picture is not a clean site', async () => {
      const [gone, loud, picture] = await Promise.all(['gone', 'gone-loud', 'picture'].map((name) => scan(browser, { url: `https://${name}.test/`, decline: false, checks: false })));
      assert.equal(gone.verdict.state, 'inconclusive'); assert.equal(gone.verdict.reason, 'error-page'); assert.match(gone.verdict.headline, /\(404\)/);
      assert.equal(loud.verdict.state, 'ignored', 'a tag on an error page is still a tag'); assert.equal(loud.pages[0].status, 404);
      assert.equal(picture.verdict.reason, 'not-a-page');
    }),
    t.test('a page that does not open is not a clean site', async () => {
      const [refused, down] = await Promise.all(['http://127.0.0.1:47811/', 'https://down.invalid:8443/'].map((url) => scan(browser, { url })));
      for (const r of [refused, down]) { assert.equal(r.verdict.state, 'inconclusive', r.url); assert.equal(r.verdict.reason, 'unreachable'); assert.match(r.verdict.error, /^ERR_/); assert.equal(r.verdict.headline, 'The page didn\u2019t open.'); }
    }),
    t.test('a page that loads itself again is quoted from the copy that ran', async () => {
      const r = await run('currency'); const { cause } = r.tags.find((x) => x.id === 'meta');
      assert.equal(r.verdict.state, 'ignored'); assert.equal(cause.type, 'inline'); assert.match(cause.snippet, /window\.fbq|f\.fbq/, `line ${cause.line}: ${cause.snippet}`);
    }),
    t.test('a site with no ad tags', async () => { const r = await run('clean'); assert.equal(r.verdict.state, 'clean'); }),
    t.test('a site that blocks the test is reported as blocked, not as clean', async () => {
      const r = await run('guarded');
      assert.equal(r.verdict.state, 'inconclusive'); assert.equal(r.verdict.reason, 'bot-protection');
    }),
  ]);
});
