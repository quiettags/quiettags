// Private headers, fix preview, several pages, phones, and the command line itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { whyClosed } from '../src/chrome.js';
import { turnedAway } from '../src/robots.js';
import { scan, previewFix } from '../src/scan.js';
import { openLab } from './lab/run.js';

const bin = new URL('../bin/quiettags.js', import.meta.url).pathname.replace(/%20/g, ' ');
const run = (args, env = {}) => new Promise((done) => {
  const child = spawn(process.execPath, [bin, ...args], { env: { ...process.env, NO_COLOR: '1', ...env } });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => done({ code, out }));
});

test('a browser that can’t start its sandbox is explained in plain words', () => {
  const chrome = '[1:1:FATAL:zygote_host_impl_linux.cc(128)] No usable sandbox! If you are running on Ubuntu 23.10+ ...\n#0 0x55 <unknown>';
  assert.match(whyClosed(133, chrome), /set QUIETTAGS_NO_SANDBOX=1/);
  assert.match(whyClosed(1, 'Running as root without --no-sandbox is not supported.'), /set QUIETTAGS_NO_SANDBOX=1/);
  assert.equal(whyClosed(1, 'first\nlast words\n'), 'The browser closed (exit 1). last words');
});

test('options', { concurrency: true, timeout: 60000 }, async (t) => {
  const { lab, browser } = await openLab(t);
  await Promise.all([
    t.test('a private header reaches the tested site and nobody else', async () => {
      await scan(browser, { url: 'https://loud.test/', headers: { 'X-Staging-Key': 'k1' }, decline: false, checks: false });
      const withKey = lab.hits.filter((h) => h.secret === 'k1').map((h) => h.host);
      assert.ok(withKey.length > 0); assert.deepEqual([...new Set(withKey)], ['loud.test']);
      const signalled = lab.hits.filter((h) => h.signal === '1').map((h) => h.host);
      assert.ok(signalled.includes('www.facebook.com') && signalled.includes('analytics.tiktok.com'));
    }),
    t.test('the stopgap script silences every loud tag without new errors', async () => {
      const r = await scan(browser, { url: 'https://loud.test/', checks: false, decline: false });
      const fix = await previewFix(browser, r);
      assert.equal(fix.tested, true); assert.equal(fix.quiet, 4); assert.deepEqual(fix.remaining, []); assert.equal(fix.newErrors, 0); assert.equal(fix.statusShown, true);
    }),
    t.test('several pages on a phone', async () => {
      const r = await scan(browser, { url: 'https://partial.test/', pages: 3, device: 'mobile', decline: false, checks: false });
      assert.equal(r.pages.length, 3); assert.equal(r.device, 'mobile');
      assert.equal(r.tags.find((x) => x.id === 'meta').loudOn.length, 3);
    }),
    t.test('a polite list skips sites that turn robots away', async () => {
      const asked = [];
      const site = createServer((req, res) => { asked.push(req.url); res.end(req.url === '/robots.txt' ? 'User-agent: *\nDisallow: /' : '<title>Hello</title>'); });
      await new Promise((done) => { site.listen(0, '127.0.0.1', done); });
      const dir = mkdtempSync(join(tmpdir(), 'quiettags-test-'));
      try {
        const address = `http://localhost:${site.address().port}`;
        assert.equal(await turnedAway(`${address}/some/page`), true); assert.equal(await turnedAway('http://localhost:1/'), false, 'no answer means yes');
        asked.length = 0; writeFileSync(join(dir, 'sites.txt'), `${address}/\n`);
        const polite = await run(['batch', join(dir, 'sites.txt'), '--polite', '--at-once', '1', '--out', join(dir, 'out.csv')]);
        assert.equal(polite.code, 0, polite.out); assert.deepEqual(asked, ['/robots.txt'], 'nothing else is opened'); assert.match(readFileSync(join(dir, 'out.csv'), 'utf8'), /robots\.txt turns robots away/);
      } finally { site.close(); rmSync(dir, { recursive: true, force: true }); }
    }),
    t.test('the command line exits with 1 when a tag stays loud, and writes its files', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'quiettags-test-'));
      try {
        const env = { QUIETTAGS_CHROME_ARGS: JSON.stringify(lab.args) };
        const [loud, quiet, help, bad] = await Promise.all([
          run(['https://loud.test/', '--no-decline', '--json', join(dir, 'a.json'), '--markdown', join(dir, 'a.md')], { ...env, GITHUB_STEP_SUMMARY: join(dir, 'summary.md') }),
          run(['https://quiet.test/', '--no-decline'], env), run(['--help']), run(['https://x.test/', '--nonsense']),
        ]);
        assert.equal(loud.code, 1, loud.out); assert.match(loud.out, /Meta Pixel/);
        assert.equal(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8')).verdict.loud, 4);
        assert.match(readFileSync(join(dir, 'a.md'), 'utf8'), /\| Meta Pixel/); assert.match(readFileSync(join(dir, 'summary.md'), 'utf8'), /Kept sending/);
        assert.equal(quiet.code, 0, quiet.out); assert.equal(help.code, 0); assert.equal(bad.code, 2);
        writeFileSync(join(dir, 'sites.txt'), 'https://clean.test/\n# a comment\nhttps://partial.test/\n');
        const batch = await run(['batch', join(dir, 'sites.txt'), '--no-decline', '--out', join(dir, 'out.csv'), '--json', join(dir, 'totals.json')], env);
        assert.equal(batch.code, 0, batch.out);
        assert.match(batch.out, /2 of 2 sites could be tested, and 1 of those have ad tags/); assert.equal(JSON.parse(readFileSync(join(dir, 'totals.json'), 'utf8')).keptSending, 1);
        const rows = readFileSync(join(dir, 'out.csv'), 'utf8').trim().split('\n'); assert.equal(rows.length, 3); assert.match(rows.join('\n'), /partial\.test\/,partial,3,1,1,1,Meta Pixel/);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }),
  ]);
});
