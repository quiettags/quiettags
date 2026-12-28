// An unpublished version of a Google Tag Manager container, tried on the real site before anyone publishes it.

const GOOGLE = 'https://www.googletagmanager.com/gtm.js';
const containerOf = (address) => { const url = new URL(address); return /\/gtm\.js$/.test(url.pathname) ? url.searchParams.get('id') : null; };

/**
 * Read a preview link, or the snippet of an environment. Its key opens the draft, so the key never goes into a result.
 * The link of a version says gtm_preview=3, and the snippet of an environment says gtm_preview=env-3. They aren’t the same draft.
 * @returns {{ container: string, auth: string, preview: string }}
 */
export function readDraft(text) {
  let link = String(text || '').slice(0, 8000).replaceAll('&amp;', '&');
  for (let i = 0; i < 3 && /%[0-9a-f]{2}/i.test(link); i++) { try { link = decodeURIComponent(link); } catch { break; } }
  const container = link.match(/\bGTM-[A-Z0-9]{4,12}\b/)?.[0];
  const auth = link.match(/\bgtm_auth=([\w-]{8,100})/)?.[1];
  const preview = link.match(/\bgtm_preview=((?:env-)?\d{1,9})\b/)?.[1];
  if (!container || !auth || !preview) throw new Error('That isn’t a Tag Manager preview link. It should contain a container ID (GTM-…), gtm_auth and gtm_preview.');
  return { container, auth, preview };
}

/** Where to find the draft, if this request asks for its container. The key is only ever sent to Google. */
export function draftAddress(address, draft) {
  if (!draft || containerOf(address) !== draft.container) return null;
  const url = new URL(GOOGLE);
  for (const [name, value] of new URL(address).searchParams) url.searchParams.set(name, value);
  url.searchParams.set('gtm_auth', draft.auth);
  url.searchParams.set('gtm_preview', draft.preview);
  url.searchParams.set('gtm_cookies_win', 'x');
  return url.href;
}

/** Why a test says nothing about the draft, or null when the draft really ran. */
export function draftProblem(visits, draft) {
  const asked = visits.flatMap((v) => v.requests.filter((r) => containerOf(r.url) === draft.container).map((r) => ({ lane: v.lane, status: r.status })));
  if (asked.some((r) => r.status >= 400)) return `Google didn’t accept the preview link for ${draft.container}, so its draft wasn’t tested.`;
  if (!asked.some((r) => r.lane === 'normal' && r.status === 200)) return `This site didn’t load ${draft.container}, so its draft wasn’t tested.`;
  return null;
}

/** Which containers ran, and which version of each. A new version is the usual reason for a changed result. */
export function containersIn(visits) {
  const found = new Map();
  for (const v of visits) {
    for (const [address, text] of v.sources) {
      const id = containerOf(address);
      const version = id && text.slice(0, 3000).match(/"version":\s*"(\w{1,30})"/)?.[1];
      if (version && !found.has(id)) found.set(id, version);
    }
  }
  return [...found].map(([id, version]) => ({ id, version }));
}
