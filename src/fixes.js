// Turns "what loads it" into "what to change", in the words of the tool where the change is made.
import { kindText } from './format.js';
import { byId } from './vendors.js';

export const SIGNAL_CHECK = 'navigator.globalPrivacyControl === true';
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** The name to enter in a “JavaScript Variable”. A “Custom JavaScript” variable stays undefined where a security policy forbids eval: https://developers.google.com/tag-platform/security/guides/csp */
export const GTM_VARIABLE = 'navigator.globalPrivacyControl';

// In some states Google's tag marks its requests by itself, but not in California (research/google-by-state.js). https://support.google.com/google-ads/answer/9614122
const GOOGLE_ADS = ['google-ads', 'floodlight', 'google-ad-manager'];
const GOOGLE_NOTE = 'Google says it limits its own use of the data in some states when it receives the signal. Nothing in these requests shows it, so it can’t be proved from outside. With consent mode, it can.';

const wrap = (names) => `if (navigator.globalPrivacyControl !== true) {
  // ${names} code goes here, unchanged
}`;

/**
 * @param {{ type: string, key: string, label: string, line?: number, tags: string[] }} cause one entry of result.causes
 * @param {{ tags: any[], platform?: string|null, decline?: any }} result
 * @returns {{ title: string, steps: string[], code: string|null, codeLabel: string|null, note: string|null }}
 */
export function fixFor(cause, result) {
  const tags = cause.tags.map((id) => result.tags.find((t) => t.id === id)).filter(Boolean);
  const names = listed(tags.map((t) => t.name));
  const it = tags.length === 1 ? 'it' : 'them';
  const name = (id) => result.tags.find((t) => t.id === id)?.name || id;
  const along = cause.also?.length ? `${listed(cause.also.map((a) => name(a.id)))} ${cause.also.length === 1 ? 'comes' : 'come'} in with ${listed([...new Set(cause.also.map((a) => name(a.by)))])}, so ${cause.also.length === 1 ? 'it goes' : 'they go'} quiet too.` : null;
  const google = tags.some((t) => GOOGLE_ADS.includes(t.id));
  const notes = [along, google ? GOOGLE_NOTE : null, google && cause.type === 'gtm' ? 'If you use consent mode for Google’s tags, leave the exception off those tags. The two don’t work well together.' : null, cause.type === 'gtm' ? 'Is there an exception like this already? If its variable is of the type “Custom JavaScript”, it stays empty on sites whose security policy forbids eval.' : null].filter(Boolean);
  const plan = (title, steps, extra = {}) => ({ title, steps, code: null, codeLabel: null, note: notes.join(' ') || null, ...extra });

  switch (cause.type) {
    case 'gtm': {
      const inside = tags.flatMap((t) => (t.cause?.container || []).map((c) => ({ ...c, name: t.name })));
      const unique = [...new Map(inside.map((c) => [c.id, c])).values()].filter((c) => c.id != null);
      return plan(`Add one exception in container ${cause.key}`, [
        'Open Variables, choose New under “User-Defined Variables”, and pick “JavaScript Variable”. Name it “Visitor opted out”, and enter the line below as the “Global Variable Name”.',
        'Open Triggers and add a Custom Event trigger named “Block when opted out”. Use the event name .* and tick “Use regex matching”. Under “Some Custom Events”, set “Visitor opted out” equals true.',
        unique.length
          ? `Open these tags and, under Triggering, add “Block when opted out” as an exception: ${unique.map((c) => `${c.name} (${kindText(c.kind)}, ID ${c.id})`).join('; ')}. The ID is the number at the end of the address while a tag is open.`
          : `Open the tags for ${names} and, under Triggering, add “Block when opted out” as an exception.`,
        'Save it as a version, and test its preview link before you publish. Then publish, and run this test again.',
      ], { code: GTM_VARIABLE, codeLabel: 'Global Variable Name' });
    }
    case 'tagmanager':
      return plan(`Add a condition in ${cause.label}`, [
        `Find the rules that load ${names}.`,
        `Add a condition that stops ${it} when ${SIGNAL_CHECK}.`,
        'Publish, then run this test again.',
      ], { code: `return navigator.globalPrivacyControl !== true;`, codeLabel: 'Custom code condition: load only if this is true' });
    case 'zaraz':
      return plan('Add a blocking trigger in Cloudflare Zaraz', [
        `In Zaraz, open the tools for ${names}.`,
        'Add a blocking trigger for visitors who send the signal. Zaraz runs on Cloudflare’s servers, so the check is the Sec-GPC request header with the value 1.',
        'Publish, then run this test again.',
      ]);
    case 'shopify-pixel': {
      const id = cause.key.replace('pixel-', '');
      return plan('Turn on Shopify’s data sharing opt-out', [
        'In Shopify admin, open Settings, then Customer privacy. Publish a privacy policy if you haven’t yet, because the next step needs one.',
        'Turn on the data sharing opt-out page for every US state you sell to. Shopify then applies the signal for visitors from those places, and only those places.',
        `${/^\d+$/.test(id) ? `Open Settings, then Customer events, and check pixel ${id}, which loads ${names}.` : `Open Settings, then Customer events, and check the pixel that loads ${names}.`} If it still sends after an opt-out, its data sale setting is wrong or the app ignores it. Ask the app’s support, or remove the pixel.`,
        'Run this test again.',
      ]);
    }
    case 'shopify-app':
      if (cause.key.includes('/')) return plan(`Find the app that adds ${names}`, [
        `One of your apps adds ${names} straight to your pages, outside Shopify’s own privacy controls. Its file is ${cause.key}.`,
        'Look in the app’s settings for “consent”, “GPC” or “customer privacy”, and turn it on.',
        'If there is no such setting, move the pixel to Settings, Customer events, where Shopify can apply the opt-out, or remove the app.',
      ]);
      return plan(`Check the app “${cause.key}”`, [
        `This app adds ${names} straight to your pages, outside Shopify’s own privacy controls.`,
        'Look in the app’s settings for “consent”, “GPC” or “customer privacy”, and turn it on.',
        'If there is no such setting, move the pixel to Settings, Customer events, where Shopify can apply the opt-out, or remove the app.',
      ]);
    case 'wp-plugin':
      return plan(`Change the plugin “${cause.label.replace('WordPress plugin: ', '')}”`, [
        `Look in the plugin’s settings for “consent”, “GPC” or “Global Privacy Control”, and turn it on.`,
        `If it has no such setting, use a consent plugin that supports the signal and let it control ${names}. In Complianz, the option is in the Wizard under General, Security & Consent.`,
        'Clear your page cache, then run this test again.',
      ]);
    case 'embed':
      return plan(`Load ${cause.label} only when it’s needed`, [
        'Show a still image first, and load the player when a visitor presses play.',
        'For YouTube, use youtube-nocookie.com addresses for the player.',
      ]);
    case 'consent': {
      const tool = cause.label.replace(/,.*/, '');
      return plan(`Turn on the opt-out signal in ${tool}`, [
        `${tool} holds ${names} back and releases ${it}. So the setting is there, not in your page’s code.`,
        'In its settings, look for “Global Privacy Control” or “GPC”, and turn it on for every US state you sell to.',
        `Check the category of ${names} there. A tag in a category such as “necessary” runs even after an opt-out.`,
        'Publish the change, then run this test again.',
      ]);
    }
    case 'vendor':
      if (byId.get(cause.key)?.kind === 'platform') return plan(`Change it inside ${byId.get(cause.key).name}`, [
        `${byId.get(cause.key).name} loads ${names} for you, through one of its own settings.`,
        'Look there for tracking, marketing or pixels, and turn on the consent or privacy setting if it has one.',
        `If it has none, take the pixel out there and load ${it} from your own code or tag manager, with a check for the opt-out signal.`,
        'Run this test again.',
      ], { code: wrap(names), codeLabel: 'JavaScript' });
      if (/^HubSpot/.test(cause.label)) return plan('Take the pixel out of HubSpot', [
        `HubSpot’s ads tool adds ${names} to every page that has HubSpot’s tracking code. That’s why you won’t find the pixel in your own code.`,
        'In HubSpot’s ads settings, remove the pixel.',
        `If you still need it, load ${it} from your own code or tag manager, with a check for the opt-out signal.`,
        'Run this test again.',
      ], { code: wrap(names), codeLabel: 'JavaScript' });
      return plan(`Change it inside ${cause.label.replace(', which loads other tags', '')}`, [
        `${cause.label.replace(', which loads other tags', '')} loads ${names} for you.`,
        'Remove the ad pixel or audience connection there, or turn on that product’s consent setting.',
        `If neither exists, load ${cause.label.replace(', which loads other tags', '')} itself only when the visitor has not opted out.`,
      ]);
    case 'frame':
      return plan('Load the frame only for visitors who haven’t opted out', [
        `${names} runs inside a frame: ${cause.label.replace('Frame from ', '')}. Your page can’t control what happens in there.`,
        'Add the frame with a script that checks the signal first.',
      ], { code: wrap('The frame’s'), codeLabel: 'JavaScript' });
    case 'inline':
      return plan(`Wrap the ${names} snippet in a check`, [
        `Open your page’s HTML at line ${cause.line} and find the ${names} snippet.`,
        'Put the check below around it.',
        ...(tags.some((t) => t.id === 'meta') ? ['Remove the <noscript> image that comes with the Meta Pixel. It has no way to check the signal.'] : []),
        'Clear any page cache, then run this test again.',
      ], { code: wrap(names), codeLabel: 'JavaScript' });
    case 'wp-theme':
    case 'file':
      return plan(`Add a check in ${cause.type === 'wp-theme' ? 'your theme' : cause.label.replace(/^Your file /, '')}`, [
        `Find where ${names} ${tags.length === 1 ? 'is' : 'are'} loaded in ${cause.label.replace(/^Your file /, 'your file ')}${cause.line ? `, near line ${cause.line}` : ''}.`,
        'Put the check below around that code.',
        'Deploy, then run this test again.',
      ], { code: wrap(names), codeLabel: 'JavaScript' });
    default: {
      const accounts = [...new Set(tags.flatMap((t) => t.accounts))].slice(0, 3);
      return plan(`Find where ${names} ${tags.length === 1 ? 'is' : 'are'} loaded`, [
        accounts.length ? `Search your site’s code, plugins and tag manager for ${listed(accounts)}.` : `Search your site’s code, plugins and tag manager for ${names}.`,
        'Load it only when the visitor has not opted out.',
      ], { code: wrap(names), codeLabel: 'JavaScript' });
    }
  }
}

/** One sentence for the whole site, when the banner's decline button doesn't silence the tags either. */
export function declineNote(result) {
  const on = result.tags.some((t) => t.rule === 'stop' && (t.firedOnDecline || t.declineOutcome === 'loud'));
  return on ? 'Your banner’s decline button needs the same treatment. Have it set the same condition, so one choice silences the same tags.' : null;
}

/** When a consent tool is present but tags are still loud, the setting is usually the cheapest thing to check first. */
export const CONSENT_TOOLS = {
  OneTrust: 'In OneTrust, open Cookie Consent, Geolocation Rules, and tick Global Privacy Control for every category that contains ad tags. Then republish the script.',
  CookieYes: 'In CookieYes, open Cookie Banner, choose the US State Laws template, and turn on “Respect Global Privacy Control” under Opt-out Center. It needs a Pro or Ultimate plan.',
  Complianz: 'In Complianz, open the Wizard, General, Security & Consent, and turn on the option to respect Global Privacy Control.',
  Cookiebot: 'Cookiebot says it applies the signal without setup. Check that your US configuration is active and that each ad tag is blocked until consent.',
  Shopify: 'In Shopify admin, open Settings, Customer privacy, and turn on the data sharing opt-out page for the US states you sell to.',
};
