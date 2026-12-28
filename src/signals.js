// Some tags still send a request after an opt-out, but mark it as restricted.
// This module reads those marks, so a restricted request is not reported as a plain failure.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const toBits = (text) => [...text].map((c) => ALPHABET.indexOf(c).toString(2).padStart(6, '0')).join('');
const int = (bits, at, size) => parseInt(bits.slice(at, at + size) || '0', 2);

/** IAB US Privacy string, for example 1YYN. The third character is the opt-out. */
export const usPrivacyOptedOut = (value) => /^1[YN-]Y[YN-]$/i.test(value || '');

/** Section numbers listed in a Global Privacy Platform string header. */
export function gppSections(header) {
  const bits = toBits(header);
  if (int(bits, 0, 6) !== 3) return [];
  const count = int(bits, 12, 12);
  let at = 24;
  let last = 0;
  const sections = [];
  const fibonacci = () => {
    let [a, b, sum] = [1, 2, 0];
    let previous = '0';
    while (at < bits.length) {
      const bit = bits[at++];
      if (bit === '1' && previous === '1') return sum;
      if (bit === '1') sum += a;
      previous = bit;
      [a, b] = [b, a + b];
    }
    return 0;
  };
  for (let i = 0; i < count; i++) {
    const isRange = bits[at++] === '1';
    const start = last + fibonacci();
    const end = isRange ? start + fibonacci() : start;
    if (!end || end > 200) break;
    for (let n = start; n <= end; n++) sections.push(n);
    last = end;
  }
  return sections;
}

// Where the two opt-out fields start in each section's core segment, from the IAB specifications.
// In every section the value 1 means "opted out" and 2 means "did not opt out".
function optOutOffsets(section, bits) {
  if (int(bits, 0, 6) === section) return section === 7 ? [20] : [28, 30]; // newer layout starts with its own section number
  if (section === 7) return [18, 20, 22];
  if (section === 11 || section === 18) return [14, 16]; // Utah and Iowa carry one more notice field
  return [12, 14];
}

/** True when a Global Privacy Platform string says this visitor opted out of sale, sharing or targeted ads. */
export function gppOptedOut(value) {
  if (!/^D[A-Za-z0-9_-]+(~[A-Za-z0-9_.-]+)*$/.test(value || '')) return false;
  const [header, ...parts] = value.split('~');
  return gppSections(header).some((section, i) => {
    if (section === 6) return usPrivacyOptedOut(parts[i]);
    if (section < 7 || !parts[i]) return false;
    const [core, sub] = parts[i].split('.');
    const bits = toBits(core);
    if (optOutOffsets(section, bits).some((at) => int(bits, at, 2) === 1)) return true;
    return Boolean(sub) && int(toBits(sub), 0, 2) === 1 && toBits(sub)[2] === '1';
  });
}

function parameters(url, body) {
  const all = new URLSearchParams();
  try { for (const [k, v] of new URL(url).searchParams) all.append(k, v); } catch { /* not a URL */ }
  // Floodlight separates its parameters with semicolons.
  for (const [, k, v] of (url.split('?')[0].matchAll(/;([a-z_~]+)=([^;]*)/gi))) all.append(k, v);
  if (body && body.length < 20000 && /^[\w.%-]+=/.test(body)) for (const [k, v] of new URLSearchParams(body)) all.append(k, v);
  return all;
}

/**
 * Did this request tell the vendor to restrict its use of the data?
 * @returns {{ by: string, evidence: string } | null}
 */
export function restriction(vendorId, url, body = '') {
  const q = parameters(url, body);
  if (vendorId === 'meta') {
    const option = q.get('dpo') || q.get('vdpo') || '';
    if (/LDU/i.test(option)) return { by: 'Meta Limited Data Use', evidence: `dpo=LDU&dpoco=${q.get('dpoco') ?? ''}&dpost=${q.get('dpost') ?? ''}` };
  }
  if (['google-ads', 'ga4', 'floodlight', 'google-ad-manager'].includes(vendorId)) {
    const gcs = q.get('gcs') || '';
    if (/^G1[01-]{2}$/.test(gcs) && gcs[2] === '0') return { by: 'Google Consent Mode, ad storage denied', evidence: `gcs=${gcs}` };
    if (q.get('rdp') === '1') return { by: 'Google restricted data processing', evidence: 'rdp=1' };
    if (q.get('npa') === '1') return { by: 'Google non-personalized ads', evidence: 'npa=1' };
  }
  if (vendorId === 'microsoft-ads' && q.get('asc') === 'D') return { by: 'Microsoft consent mode, ad storage denied', evidence: 'asc=D' };
  if (vendorId === 'reddit' && /LDU/i.test(q.get('dpm') || '')) return { by: 'Reddit Limited Data Use', evidence: 'dpm=LDU' };
  if (vendorId === 'tiktok' && /"limited_data_use":\s*(true|1)\b/.test(body)) return { by: 'TikTok Limited Data Use', evidence: 'limited_data_use: true' };
  if (vendorId === 'comscore' && q.get('cs_ucfr') === '0') return { by: 'Comscore, no consent or opted out', evidence: 'cs_ucfr=0' };
  for (const key of ['us_privacy', 'usp', 'usprivacy', 'ccpa']) {
    if (usPrivacyOptedOut(q.get(key))) return { by: 'IAB US Privacy string, opted out', evidence: `${key}=${q.get(key)}` };
  }
  const gpp = q.get('gpp') || q.get('gpp_string') || '';
  if (gppOptedOut(gpp)) return { by: 'IAB Global Privacy Platform string, opted out', evidence: `gpp=${gpp.slice(0, 24)}${gpp.length > 24 ? '…' : ''}` };
  return null;
}
