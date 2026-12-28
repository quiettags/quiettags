// Picks sites for a survey from a public list of popular ones. The same list gives the same choice every time.
//   node pick-sites.js 202612.csv.gz 500 > sites.txt         500 sites from the 10,000 most visited
//   node pick-sites.js 202612.csv.gz 500 1000 > sites.txt    from the 1,000 most visited
// The list has an address and a rank on each line, such as the monthly ones that are made from Chrome's own figures:
// https://github.com/InternetHealthReport/crux-top-lists-country (data/country/us).
// Then:  quiettags batch sites.txt --polite --no-decline --out survey.csv --json totals.json
import { createHash } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { siteOf } from '../src/trace.js';

/** One address for each site, in an order that depends only on the names. */
export function shuffled(text, upTo = 10000) {
  const sites = new Map();
  for (const line of text.split('\n')) {
    const [address, rank] = line.trim().split(',');
    if (!/^https?:\/\//.test(address) || Number(rank) > upTo) continue;
    const host = new URL(address).hostname; const site = siteOf(host);
    // The plain or www address stands for a site, rather than its mail or help pages.
    const entry = [host === site ? 0 : host === `www.${site}` ? 1 : 2, address];
    const known = sites.get(site);
    if (!known || entry[0] < known[0] || (entry[0] === known[0] && address < known[1])) sites.set(site, entry);
  }
  const order = (site) => createHash('sha256').update(`quiettags ${site}`).digest('hex');
  return [...sites].sort(([a], [b]) => (order(a) < order(b) ? -1 : 1)).map(([, [, address]]) => address);
}

const family = new Resolver({ timeout: 4000, tries: 2 });
family.setServers(['1.1.1.3', '1.0.0.3']);
/** Cloudflare's family DNS answers 0.0.0.0 for adult sites and malware. Those are left out, and so are names that don't exist. */
export async function fitsEveryone(address) {
  try { return !(await family.resolve4(new URL(address).hostname)).includes('0.0.0.0'); } catch { return false; }
}

if (process.argv[1]?.endsWith('pick-sites.js')) {
  const [file, many = '500', upTo = '10000'] = process.argv.slice(2);
  if (!file) { console.error('Name the list: node pick-sites.js 202612.csv.gz 500'); process.exit(2); }
  const bytes = readFileSync(file);
  const candidates = shuffled((bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).toString('utf8'), Number(upTo));
  const chosen = [];
  while (chosen.length < Number(many) && candidates.length) {
    const next = candidates.splice(0, 20);
    const fine = await Promise.all(next.map(fitsEveryone));
    chosen.push(...next.filter((_, i) => fine[i]));
  }
  console.log(chosen.slice(0, Number(many)).join('\n'));
}
