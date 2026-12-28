// Does Google's ad tag act on Global Privacy Control by itself? It depends on the state the visitor is in. Google writes that
// state into the script it serves, so this loads the script, changes only the state, and looks at what the tag then sends.
//   node research/google-by-state.js [google-states.json]      (run it in California, and California is the untouched script)
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Browser } from '../src/index.js';
import { visit } from '../src/visit.js';
import { identify } from '../src/vendors.js';

const ACCOUNT = 'AW-100000001'; // made up
const HOST = 'plain-pixels.example'; // made up too, and it never leaves this computer
const AT_ONCE = 2;
// Every state where the signal counts as an opt-out, now or by a law that is already passed, and two where it doesn't.
const STATES = {
  CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', LA: 'Louisiana', MD: 'Maryland', MN: 'Minnesota', MT: 'Montana', NE: 'Nebraska',
  NH: 'New Hampshire', NJ: 'New Jersey', OR: 'Oregon', TX: 'Texas', VT: 'Vermont', FL: 'Florida', NY: 'New York',
};

const answer = await fetch(`https://www.googletagmanager.com/gtag/js?id=${ACCOUNT}`, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36' } });
const script = await answer.text();
const [, coded] = script.match(/"(eyIwIjoi[\w+/-]+)"/) || []; // {"0":"US","1":"US-CA", …}
if (!coded) { console.error('Google’s script looks different now: the visitor’s place isn’t where it was.'); process.exit(1); }
const place = JSON.parse(Buffer.from(coded, 'base64').toString());
const servedTo = (state) => script.replace(coded, Buffer.from(JSON.stringify({ ...place, 0: 'US', 1: `US-${state}`, 3: '' })).toString('base64').replace(/=+$/, ''));

const page = `<!doctype html><title>One tag</title><script async src="/gtag.js"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ACCOUNT}');</script>`;
const server = createServer((request, response) => {
  const isScript = request.url === '/gtag.js';
  response.writeHead(isScript || request.url === '/' ? 200 : 404, { 'content-type': isScript ? 'text/javascript' : 'text/html' });
  response.end(isScript ? servedTo(request.headers.host.slice(0, 2).toUpperCase()) : page);
}).listen(0);
await new Promise((done) => server.once('listening', done));
const browser = await Browser.launch({ args: [`--host-resolver-rules=${Object.keys(STATES).map((s) => `MAP ${s.toLowerCase()}.${HOST}:80 127.0.0.1:${server.address().port}`).join(',')}`] });

/** Two things show what the tag may do: npa=1 stands for "no personalized ads", and some addresses exist only for remarketing. */
const REMARKETING = /\/(rmkt\/collect|pagead\/(1p-user-list|viewthroughconversion))\//;
async function look(state, lane) {
  const { requests, error } = await visit(browser, { url: `http://${state.toLowerCase()}.${HOST}/`, lane, screenshot: false });
  if (error) throw new Error(`${STATES[state]}: ${error}`);
  const sent = requests.filter((r) => { const found = identify(r.url); return found?.vendor.id === 'google-ads' && found.action === 'send'; }).map((r) => r.url);
  const npa = [...new Set(sent.map((url) => new URL(url).searchParams.get('npa')).filter(Boolean))];
  if (npa.length !== 1) throw new Error(`${STATES[state]}, ${lane}: the tag didn’t give one clear answer (npa ${npa.join(' and ') || 'missing'}).`);
  return { npa: npa[0], remarketing: sent.some((url) => REMARKETING.test(url)) };
}

const states = [];
const waiting = Object.keys(STATES);
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let state = waiting.shift(); state; state = waiting.shift()) {
    const [ordinary, signal] = await Promise.all(['normal', 'signal'].map((lane) => look(state, lane)));
    states.push({ name: STATES[state], ordinary, signal, untouched: servedTo(state) === script });
  }
}));
await browser.close();
server.close();

states.sort((a, b) => a.name.localeCompare(b.name));
const say = ({ npa, remarketing }) => `npa=${npa}, ${remarketing ? 'remarketing' : 'no remarketing'}`;
console.table(states.map((s) => ({ ...s, ordinary: say(s.ordinary), signal: say(s.signal) })));
const [, , out] = process.argv;
if (out) writeFileSync(out, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), browser: browser.version || null, states }, null, 2)}\n`);
