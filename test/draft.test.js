// Testing a Tag Manager version that nobody has published yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftAddress, readDraft } from '../src/draft.js';
import { previewFix, scan } from '../src/scan.js';
import { DRAFT } from './lab/server.js';
import { openLab, outcomes } from './lab/run.js';

// The form of the link that Tag Manager gave out under Versions, Share Preview, on December 28, 2026.
const linkTo = (container, auth = DRAFT.auth) => `https://tagassistant.google.com/#source=TAG_MANAGER&id=${container}&canonical_id=100000001&gtm_auth=${auth}&gtm_preview=${DRAFT.preview}&url=https%3A%2F%2Floud.test%2F`;

test('a preview link is read in every form people paste', () => {
  const want = { container: 'GTM-ABC1234', auth: 'aB3_-xYz901', preview: 'env-12' };
  for (const text of [
    'https://www.googletagmanager.com/start_preview/gtm?uiv2&id=GTM-ABC1234&gtm_auth=aB3_-xYz901&gtm_preview=env-12&gtm_debug=x&url=https://shop.example/',
    `https://tagassistant.google.com/?u=${encodeURIComponent('x?id=GTM-ABC1234&gtm_auth=aB3_-xYz901&gtm_preview=env-12')}`,
    "<script>…'https://www.googletagmanager.com/gtm.js?id='+i+dl+ '&gtm_auth=aB3_-xYz901&gtm_preview=env-12&gtm_cookies_win=x';})(window,document,'script','dataLayer','GTM-ABC1234');</script>",
    '<iframe src="https://www.googletagmanager.com/ns.html?id=GTM-ABC1234&amp;gtm_auth=aB3_-xYz901&amp;gtm_preview=env-12&amp;gtm_cookies_win=x">',
    // What “Share” in Tag Assistant gives out, and the address of its tab after a click on Preview, both on December 28, 2026.
    'https://tagassistant.google.com/#/?id=GTM-ABC1234&url=https%3A%2F%2Fshop.example%2F%3Fgtm_debug%3D1798472716526&source=TAG_MANAGER&canonical_id=100000001&gtm_auth=aB3_-xYz901&gtm_preview=env-12',
    'https://tagassistant.google.com/?hl=en-GB&utm_source=gtm#/?source=TAG_MANAGER&id=GTM-ABC1234&canonical_id=100000001&gtm_auth=aB3_-xYz901&gtm_preview=env-12&cb=6571575211838124',
  ]) assert.deepEqual(readDraft(text), want, text);
  // A version has a plain number, and only an environment has “env-” in front of it. Google answers 404 to the wrong one.
  const version = 'https://tagassistant.google.com/#source=TAG_MANAGER&id=GTM-ABC1234&canonical_id=100000001&gtm_auth=aB3_-xYz901&gtm_preview=3';
  for (const text of [version, `${version}&url=https%3A%2F%2Fshop.example%2F`, encodeURIComponent(version)]) assert.deepEqual(readDraft(text), { ...want, preview: '3' }, text);
  for (const text of ['', undefined, 'https://tagmanager.google.com/#/container/accounts/1/containers/2/versions/3', 'GTM-ABC1234', '%E0%A4%A']) assert.throws(() => readDraft(text), /isn’t a Tag Manager preview link/);
});

test('the key of a draft is only ever sent to Google', () => {
  const draft = readDraft(linkTo('GTM-ABC1234'));
  const moved = new URL(draftAddress('https://tags.shop.example/gtm.js?id=GTM-ABC1234&l=layer', draft));
  assert.equal(moved.origin, 'https://www.googletagmanager.com'); assert.equal(moved.searchParams.get('l'), 'layer'); assert.equal(moved.searchParams.get('gtm_auth'), DRAFT.auth);
  for (const other of ['https://www.googletagmanager.com/gtm.js?id=GTM-OTHER01', 'https://www.googletagmanager.com/gtag/js?id=G-1', 'https://shop.example/?id=GTM-ABC1234']) assert.equal(draftAddress(other, draft), null);
  assert.equal(draftAddress('https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234', undefined), null);
});

test('drafts', { concurrency: true, timeout: 60000 }, async (t) => {
  const { lab, browser } = await openLab(t);
  const run = (host, container, more = {}) => scan(browser, { url: `https://${host}/`, checks: false, draft: readDraft(linkTo(container)), ...more });
  await Promise.all([
    t.test('a draft that fixes the container goes quiet, and the rest of the page does not', async () => {
      const r = await run('loud.test', 'GTM-LOUD001', { headers: { 'X-Staging-Key': 'k9' } });
      const was = await scan(browser, { url: 'https://loud.test/', checks: false, decline: false });
      assert.deepEqual(outcomes(was), { meta: 'loud', tiktok: 'loud', 'google-ads': 'loud', pinterest: 'loud' });
      assert.deepEqual(outcomes(r), { meta: 'loud', tiktok: 'quiet', 'google-ads': 'quiet', pinterest: 'loud' });
      assert.equal(r.environment, 'draft'); assert.equal(r.signalSent, true);
      assert.deepEqual(r.draft, { container: 'GTM-LOUD001', preview: '8' });
      assert.deepEqual([was.containers, r.containers], [[{ id: 'GTM-LOUD001', version: '7' }], [{ id: 'GTM-LOUD001', version: '8' }]]);
      assert.equal(was.draft, null); assert.equal(was.environment, 'production');
      assert.ok(!JSON.stringify(r).includes(DRAFT.auth), 'the key stays out of the result');
      assert.deepEqual([...new Set(lab.hits.filter((h) => h.secret === 'k9').map((h) => h.host))], ['loud.test'], 'private headers stay with the site');
    }),
    t.test('a draft that would break a quiet site is caught before it goes live, and so is its fix', async () => {
      const r = await run('quiet.test', 'GTM-GOOD001');
      assert.equal(r.verdict.state, 'partial'); assert.equal(outcomes(r).tiktok, 'loud'); assert.equal(outcomes(r).meta, 'quiet');
      assert.equal(r.tags.find((x) => x.id === 'tiktok').cause.key, 'GTM-GOOD001');
      const fix = await previewFix(browser, r, { draft: readDraft(linkTo('GTM-GOOD001')) });
      assert.equal(fix.tested, true); assert.deepEqual(fix.remaining, []);
    }),
    t.test('a container served from the site’s own address', async () => {
      const r = await run('own-host.test', 'GTM-LOUD001', { decline: false });
      assert.deepEqual(outcomes(r), { tiktok: 'quiet', 'google-ads': 'quiet' });
      assert.ok(!lab.hits.some((h) => h.host !== 'www.googletagmanager.com' && h.query.includes(DRAFT.auth)), 'the key goes to nobody but Google');
    }),
    t.test('no verdict when the draft never ran', async () => {
      const wrong = await run('loud.test', 'GTM-LOUD001', { decline: false, draft: readDraft(linkTo('GTM-LOUD001', 'expired-key-1')) });
      assert.equal(wrong.verdict.state, 'inconclusive'); assert.equal(wrong.verdict.reason, 'draft'); assert.match(wrong.verdict.headline, /Google didn’t accept the preview link for GTM-LOUD001/);
      const other = await run('loud.test', 'GTM-GOOD001', { decline: false });
      assert.match(other.verdict.headline, /This site didn’t load GTM-GOOD001, so its draft wasn’t tested/);
      const guarded = await run('guarded.test', 'GTM-GOOD001', { decline: false });
      assert.equal(guarded.verdict.reason, 'bot-protection', 'the page itself not opening comes first');
    }),
    t.test('from the command line', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'quiettags-test-'));
      const bin = new URL('../bin/quiettags.js', import.meta.url).pathname.replace(/%20/g, ' ');
      const cli = (args) => new Promise((done) => {
        const child = spawn(process.execPath, [bin, ...args], { env: { ...process.env, NO_COLOR: '1', GITHUB_STEP_SUMMARY: '', QUIETTAGS_CHROME_ARGS: JSON.stringify(lab.args) } });
        let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
        child.on('close', (code) => done({ code, out }));
      });
      try {
        const [good, bad, list] = await Promise.all([
          cli(['https://quiet.test/', '--no-decline', '--gtm-draft', linkTo('GTM-GOOD001'), '--json', join(dir, 'r.json')]),
          cli(['https://quiet.test/', '--gtm-draft', 'https://tagmanager.google.com/']),
          cli(['batch', 'sites.txt', '--gtm-draft', linkTo('GTM-GOOD001')]),
        ]);
        assert.equal(good.code, 1, good.out); assert.match(good.out, /draft version 8 of GTM-GOOD001/);
        assert.ok(!(good.out + readFileSync(join(dir, 'r.json'), 'utf8')).includes(DRAFT.auth));
        assert.equal(bad.code, 2); assert.match(bad.out, /isn’t a Tag Manager preview link/);
        assert.equal(list.code, 2); assert.match(list.out, /one site at a time/);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }),
  ]);
});
