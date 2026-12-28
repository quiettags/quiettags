// Do ad pixels act on Global Privacy Control by themselves? This visits pages that hold nothing but ad pixels, exactly as
// their makers give them out, with and without the signal, and writes the answer to a file. The account numbers are made up.
//   node research/plain-pixels.js "California" [pixels.json]      (say where you are: some pixels may behave differently by place)
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Browser, scan } from '../src/index.js';
import { visit } from '../src/visit.js';
import { identifyCookie } from '../src/vendors.js';

const [from, out = 'pixels.json'] = process.argv.slice(2);
if (!from) { console.error('Say where this computer is, for example: node research/plain-pixels.js "California"'); process.exit(2); }
const RUNS = 4;
const PAGES = [
  { path: '/', file: 'plain-pixels.html', pixels: ['meta', 'google-ads', 'tiktok', 'microsoft-ads', 'pinterest', 'linkedin', 'snap', 'reddit'] },
  { path: '/axon', file: 'axon.html', pixels: ['applovin'] },
];

const files = new Map(PAGES.map((p) => [p.path, readFileSync(new URL(`./${p.file}`, import.meta.url))]));
const server = createServer((request, response) => { const page = files.get(request.url); response.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); response.end(page); }).listen(0);
await new Promise((done) => server.once('listening', done));
// Pixels skip some cookies on localhost, so the pages get a made-up name that never leaves this computer.
const HOST = 'plain-pixels.example';
const browser = await Browser.launch({ args: [`--host-resolver-rules=MAP ${HOST}:80 127.0.0.1:${server.address().port}`] });

const sent = (result, id, lane) => (result.tags.find((t) => t.id === id)?.evidence || []).some((e) => e.lane === lane && e.action === 'send');

async function measure({ path, pixels }) {
  const url = `http://${HOST}${path}`;
  const results = [];
  for (let i = 0; i < RUNS; i += 2) results.push(...await Promise.all([0, 1].map(() => scan(browser, { url, pages: 1, decline: false, checks: false }))));
  // Two more ordinary visits, to see which cookies each pixel leaves behind and for how long.
  const [plain, second] = await Promise.all([0, 1].map(() => visit(browser, { url, lane: 'normal', screenshot: false })));
  for (const c of second.cookies) if (!plain.cookies.some((x) => x.name === c.name && x.domain === c.domain)) plain.cookies.push(c);

  const flag = (id) => results.flatMap((r) => r.tags.find((t) => t.id === id)?.evidence || []).find((e) => e.lane === 'signal' && e.restricted)?.restricted || null;
  const cookiesOf = (id) => {
    const after = new Set(results.flatMap((r) => r.tags.find((t) => t.id === id)?.cookies.signal || []));
    return plain.cookies.filter((c) => identifyCookie(c.name, c.domain)?.id === id)
      .map((c) => ({ name: c.name, on: c.domain.endsWith(HOST) ? null : c.domain.replace(/^\./, ''), days: c.days, after: after.has(c.name) }))
      .sort((a, b) => Boolean(a.on) - Boolean(b.on) || a.name.localeCompare(b.name));
  };
  const guests = new Map();
  for (const r of results) for (const t of r.tags) if (t.rule === 'stop' && !pixels.includes(t.id) && t.outcome === 'loud') guests.set(t.id, { id: t.id, name: t.name, by: t.cause?.label?.replace(', which loads other tags', '') || null });
  return {
    browser: results[0].browser,
    unknown: [...new Set(results.flatMap((r) => r.unknown.map((u) => u.host)))],
    pixels: pixels.map((id) => ({ id, name: results.map((r) => r.tags.find((t) => t.id === id)?.name).find(Boolean) || id, ordinary: results.filter((r) => sent(r, id, 'normal')).length, signal: results.filter((r) => sent(r, id, 'signal')).length, restricted: flag(id), cookies: cookiesOf(id) })),
    guests: [...guests.values()],
  };
}

const measured = [];
for (const page of PAGES) measured.push(await measure(page));
await browser.close();
server.close();

const data = { date: new Date().toISOString().slice(0, 10), from, browser: measured[0].browser, runs: RUNS, pixels: measured.flatMap((m) => m.pixels), guests: measured.flatMap((m) => m.guests) };
writeFileSync(out, `${JSON.stringify(data, null, 2)}\n`);
console.table(data.pixels.map(({ cookies, ...p }) => ({ ...p, cookies: cookies.map((c) => c.name).join(' ') })));
console.log(data.from, data.browser, data.guests, 'not recognized:', measured.flatMap((m) => m.unknown));
