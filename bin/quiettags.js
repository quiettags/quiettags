#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { Browser } from '../src/chrome.js';
import { normalizeUrl, scan, previewFix, VERSION } from '../src/scan.js';
import { needsQuiet } from '../src/guard.js';
import { turnedAway } from '../src/robots.js';
import { readDraft } from '../src/draft.js';
import { CSV_HEADER, survey, toCsvRow, toMarkdown, toSurveyText, toTerminal } from '../src/format.js';

const HELP = `
  quiettags ${VERSION}
  Check that ad tags stop when a visitor opts out.

  Usage
    quiettags <address>             test one site
    quiettags batch <file>          test a list of addresses, one per line
      --polite                      skip sites whose robots.txt turns robots away
                                    (use it for sites that aren't yours)
      --at-once <n>                 test this many sites at the same time (default: 2)

  What to test
    --pages <n>                     also test this many pages in total, picked for variety
    --path </checkout>              also test this page (repeat for more)
    --mobile                        use a phone-sized screen and mobile Chrome
    --samples <n>                   repeat each visit to catch tags that fire at random
    --no-decline                    skip pressing the banner's decline button
    --gtm-draft <preview link>      use a Tag Manager version that isn't published yet
                                    (Versions > More Actions > Share Preview; put the
                                    link in quotes)

  Sites that aren't public
    --header "Name: value"          send a header to your own site only (repeatable)
    --cookie name=value             set a cookie on your own site (repeatable)
    --auth user:password            answer a browser password prompt
    --env staging                   label the result

  Results
    --json <file>                   save everything as JSON (for a list: the totals)
    --markdown <file>               save a summary as Markdown
    --fail-on <loud|limited|never>  when to exit with an error (default: loud)
    --upload                        add the result to your QuietTags evidence log
                                    (set QUIETTAGS_TOKEN first)

  Fixing it
    --fix <file.js>                 write a script that silences the loud tags, and test it
    --inject <file.js>              test your own script by running it before anything else

  More
    --out <file.csv>                where batch results go (default: quiettags.csv)
    --headed                        watch it happen
    --quiet, --help, --version

  Exit codes: 0 the opt-out held, 1 a tag kept sending, 2 the test could not run.
`;

const list = { type: 'string', multiple: true };
let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      pages: { type: 'string' }, path: list, mobile: { type: 'boolean' }, samples: { type: 'string' }, 'no-decline': { type: 'boolean' },
      header: list, cookie: list, auth: { type: 'string' }, env: { type: 'string' }, json: { type: 'string' }, markdown: { type: 'string' }, 'fail-on': { type: 'string' },
      upload: { type: 'boolean' }, server: { type: 'string' }, inject: { type: 'string' }, fix: { type: 'string' }, out: { type: 'string' }, 'gtm-draft': { type: 'string' }, polite: { type: 'boolean' }, 'at-once': { type: 'string' }, headed: { type: 'boolean' }, quiet: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    },
  });
} catch (error) {
  console.error(`${error.message}\nRun quiettags --help to see the options.`);
  process.exit(2);
}
const { values: o, positionals } = args;
const fail = (message) => { console.error(message); process.exit(2); };
if (o.version) { console.log(VERSION); process.exit(0); }
if (o.help || !positionals.length) { console.log(HELP); process.exit(o.help ? 0 : 2); }

const failOn = o['fail-on'] || 'loud';
if (!['loud', 'limited', 'never'].includes(failOn)) fail('--fail-on must be loud, limited or never.');
const whole = (name, max) => { if (o[name] === undefined) return undefined; const n = Number(o[name]); if (!Number.isInteger(n) || n < 1 || n > max) fail(`--${name} must be a whole number from 1 to ${max}.`); return n; };
const split = (text, mark, what) => { const i = text.indexOf(mark); if (i < 1) fail(`${what} should look like ${what === '--header' ? '"Name: value"' : what === '--cookie' ? 'name=value' : 'user:password'}.`); return [text.slice(0, i).trim(), text.slice(i + 1).trim()]; };

let draft;
if (o['gtm-draft'] !== undefined) {
  if (positionals[0] === 'batch') fail('--gtm-draft tests one site at a time.');
  try { draft = readDraft(o['gtm-draft']); } catch (error) { fail(error.message); }
}
const options = {
  draft,
  pages: whole('pages', 50), samples: whole('samples', 10), paths: o.path, device: o.mobile ? 'mobile' : 'desktop', decline: !o['no-decline'], environment: o.env,
  headers: o.header ? Object.fromEntries(o.header.map((h) => split(h, ':', '--header'))) : undefined,
  cookies: o.cookie?.map((c) => { const [name, value] = split(c, '=', '--cookie'); return { name, value }; }),
  auth: o.auth ? (([username, password]) => ({ username, password }))(split(o.auth, ':', '--auth')) : undefined,
  inject: o.inject ? readFileSync(o.inject, 'utf8') : undefined,
};
for (const key of Object.keys(options)) if (options[key] === undefined) delete options[key];
const interactive = process.stderr.isTTY && !o.quiet;
const progress = (message) => { if (interactive) process.stderr.write(`\r\x1b[2K  ${message.slice(0, (process.stderr.columns || 80) - 4)}`); };
const clear = () => { if (interactive) process.stderr.write('\r\x1b[2K'); };

let browser;
const chromeArgs = process.env.QUIETTAGS_CHROME_ARGS ? JSON.parse(process.env.QUIETTAGS_CHROME_ARGS) : [];
try { browser = await Browser.launch({ headless: !o.headed, args: chromeArgs }); } catch (error) { fail(error.message); }
let code = 0;
try {
  if (positionals[0] === 'batch') {
    if (!positionals[1]) fail('Name a file with one address per line: quiettags batch sites.txt');
    const urls = readFileSync(positionals[1], 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    const out = o.out || 'quiettags.csv';
    writeFileSync(out, `${CSV_HEADER}\n`);
    let done = 0; let next = 0; const kept = [];
    const worker = async () => {
      while (next < urls.length) {
        const url = urls[next++];
        const test = async () => { if (o.polite && await turnedAway(normalizeUrl(url))) throw new Error('robots.txt turns robots away'); return scan(browser, { ...options, url, checks: false, screenshot: false }); };
        const r = await test().catch((error) => ({ url, tags: [], causes: [], verdict: { state: 'inconclusive', total: 0, loud: 0, limited: 0, quiet: 0, error: error.message } }));
        appendFileSync(out, `${toCsvRow(r)}\n`);
        done++;
        kept.push({ verdict: r.verdict, tags: r.tags.map(({ id, name, rule, outcome, cause }) => ({ id, name, rule, outcome, cause: cause && { type: cause.type } })) }); // the rest can be large
        console.log(`${String(done).padStart(String(urls.length).length)}/${urls.length}  ${r.verdict.state.padEnd(12)} ${r.url}`);
      }
    };
    await Promise.all(Array.from({ length: whole('at-once', 8) || 2 }, worker));
    const totals = survey(kept);
    if (o.json) writeFileSync(o.json, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), ...totals }, null, 2)}\n`);
    console.log(`\n${toSurveyText(totals)}\n  Saved ${done} results to ${out}${o.json ? ` and the totals to ${o.json}` : ''}.`);
  } else {
    const r = await scan(browser, { ...options, url: positionals[0], onProgress: (p) => progress(p.message) });
    clear();
    if (!o.quiet) console.log(toTerminal(r, { color: process.stdout.isTTY && !process.env.NO_COLOR }));
    const { screenshots, ...data } = r;
    if (o.json) writeFileSync(o.json, `${JSON.stringify(data, null, 2)}\n`);
    if (o.markdown) writeFileSync(o.markdown, toMarkdown(r));
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, toMarkdown(r));
    if (o.fix) {
      if (!r.tags.some(needsQuiet)) console.log('  Nothing to fix: no ad tag needs silencing.\n');
      else {
        progress('Testing the fix on your pages');
        const fix = await previewFix(browser, r, options);
        clear();
        if (!fix) console.log('  No script can silence these tags from the page. See “Loaded by” above for where to change them.\n');
        else {
          writeFileSync(o.fix, fix.code);
          console.log(`  Wrote ${o.fix}. Paste it inside a <script> tag, first thing in <head>.`);
          if (fix.tested) {
            console.log(`  Tested on ${fix.pages === 1 ? 'this page' : `${fix.pages} pages`}: ${fix.quiet} of ${fix.tags.length} tags went quiet, ${fix.newErrors ? `${fix.newErrors} new script errors` : 'no new script errors'}.`);
            if (fix.remaining.length) console.log(`  Still heard: ${fix.tags.filter((t) => t.after).map((t) => t.name).join(', ')}. Change ${fix.remaining.length === 1 ? 'this one' : 'these'} where ${fix.remaining.length === 1 ? 'it is' : 'they are'} loaded.`);
          }
          console.log('');
        }
      }
    }
    if (o.upload) {
      const token = process.env.QUIETTAGS_TOKEN;
      if (!token) fail('Set QUIETTAGS_TOKEN to the token from your QuietTags dashboard, then try again.');
      const server = (o.server || process.env.QUIETTAGS_SERVER || 'https://quiettags.com').replace(/\/$/, '');
      const answer = await fetch(`${server}/api/evidence`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...data, screenshots }) }).catch((error) => ({ ok: false, status: error.message }));
      const body = answer.json ? await answer.json().catch(() => ({})) : {};
      if (answer.ok) console.log(`  Added to your evidence log: ${body.url}`); else { console.error(`  The result was not uploaded (${body.error || answer.status}).`); code = 2; }
    }
    if (r.verdict.state === 'inconclusive') code = 2;
    else if (failOn !== 'never' && (r.verdict.loud || (failOn === 'limited' && (r.verdict.limited || r.verdict.loaded)))) code = Math.max(code, 1);
  }
} catch (error) {
  clear();
  console.error(error.message);
  code = 2;
} finally {
  await browser.close();
}
process.exit(code);
