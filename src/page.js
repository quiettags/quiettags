// Code that runs inside the page being tested. Each function is sent to the browser as text,
// so it must not use anything from outside its own body.

/** Report what a visitor can see: consent banner, opt-out links, and any "opt-out honored" status. */
export function readPage() {
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05;
  };
  const text = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector('img')?.alt || '').replace(/\s+/g, ' ').trim();
  const roots = [document];
  for (const el of document.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const all = (selector) => roots.flatMap((root) => [...root.querySelectorAll(selector)]);

  const links = [];
  for (const el of all('a, button, [role="button"], [role="link"]')) {
    const label = text(el);
    if (!label || label.length > 120) continue;
    const kind = /do not (sell|share)|don['’]t sell|opt[- ]?out of (the )?(sale|sharing|targeted)/i.test(label) ? 'opt-out'
      : /privacy choices/i.test(label) ? 'choices'
        : /(privacy|cookies?|consent) (settings|preferences|choices|options)|your (california )?privacy rights|manage (my |your )?(cookies|consent)/i.test(label) ? 'settings'
          : /privacy/i.test(label) && el.tagName === 'A' ? 'policy' : null;
    if (kind) links.push({ kind, text: label.slice(0, 90), href: el.href || null, visible: visible(el) });
  }

  const honored = /opt[- ]?out (request|preference signal|signal)[^.\n]{0,30}(honou?red|processed|applied|recogni[sz]ed|received)|(global privacy control|gpc|opt[- ]?out preference signal)[^.\n]{0,40}(honou?red|detected|recogni[sz]ed|applied|enabled|active|processed)/i;
  let status = null;
  for (const root of roots) {
    const walker = document.createTreeWalker(root === document ? document.body || document : root, NodeFilter.SHOW_TEXT);
    let node;
    while (!status && (node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName)) continue;
      const match = node.data.length < 4000 && node.data.replace(/\s+/g, ' ').match(honored);
      if (match && visible(parent)) status = match[0].trim().slice(0, 120);
    }
  }

  const meta = document.querySelector('meta[name="generator"]')?.content || '';
  const html = document.documentElement.innerHTML.slice(0, 400000);
  const platform = window.Shopify?.shop || /cdn\.shopify\.com/.test(html) ? 'shopify'
    : /wordpress/i.test(meta) || /\/wp-content\/|\/wp-includes\//.test(html) ? (/woocommerce/i.test(html) ? 'woocommerce' : 'wordpress')
      : /webflow/i.test(meta) || document.documentElement.hasAttribute('data-wf-site') ? 'webflow'
        : /squarespace/i.test(meta) || /static1?\.squarespace\.com/.test(html) ? 'squarespace'
          : /wix\.com/i.test(meta) || /static\.wixstatic\.com/.test(html) ? 'wix'
            : /bigcommerce/i.test(html) ? 'bigcommerce'
              : window.__NEXT_DATA__ || window.next || /\/_next\/static\//.test(html) ? 'nextjs' : null;

  const internal = [...new Set([...document.querySelectorAll('a[href]')].map((a) => { try { const u = new URL(a.href); return u.origin === location.origin && !/\.(pdf|jpe?g|png|zip|xml|docx?)$/i.test(u.pathname) ? u.origin + u.pathname : null; } catch { return null; } }).filter(Boolean))].slice(0, 300);
  const storage = (area) => { try { return Object.keys(window[area]).slice(0, 80); } catch { return []; } };
  const seen = new Set();
  return {
    title: document.title.slice(0, 160),
    lang: document.documentElement.lang || null,
    platform,
    links: links.filter((l) => { const key = l.kind + l.text + l.href; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 40),
    internal,
    status,
    signal: navigator.globalPrivacyControl === true,
    storage: { local: storage('localStorage'), session: storage('sessionStorage') },
    height: document.documentElement.scrollHeight,
    textLength: (document.body?.innerText || '').length,
    challenge: /just a moment|attention required|access denied|verify you are human|are you a robot|pardon our interruption|request unsuccessful|security check/i.test(document.title)
      || (/verify(ing)? you are (a )?human|enable javascript and cookies to continue|unusual traffic/i.test((document.body?.innerText || '').slice(0, 1500)) && (document.body?.innerText || '').length < 2500),
  };
}

/** Find the consent banner and its "decline" button, and return where to click. */
export function findDecline() {
  // Tool, buttons that always decline, buttons that decline only if their label says so, the banner itself.
  const known = [
    ['OneTrust', '#onetrust-reject-all-handler, .ot-pc-refuse-all-handler', '#onetrust-banner-sdk .banner-close-button', '#onetrust-banner-sdk'],
    ['Cookiebot', '#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll', '', '#CybotCookiebotDialog'],
    ['CookieYes', '.cky-btn-reject, [data-cky-tag="reject-button"]', '', '.cky-consent-container'],
    ['Usercentrics', '[data-testid="uc-deny-all-button"]', '#deny', '#usercentrics-root, #usercentrics-cmp-ui'],
    ['Termly', '[data-tid="banner-decline"]', '', '#termly-code-snippet-support, .termly-styles-banner'],
    ['Osano', '.osano-cm-denyAll, .osano-cm-deny', '', '.osano-cm-dialog'],
    ['TrustArc', '#truste-consent-required, .trustarc-declineall-btn', '', '#truste-consent-track, #consent_blackbar'],
    ['Didomi', '#didomi-notice-disagree-button', '', '#didomi-notice, #didomi-popup'],
    ['iubenda', '.iubenda-cs-reject-btn', '', '#iubenda-cs-banner'],
    ['Complianz', '.cmplz-deny', '', '.cmplz-cookiebanner'],
    ['Cookie-Script', '#cookiescript_reject', '', '#cookiescript_injected'],
    ['Shopify', '#shopify-pc__banner__btn-decline', '', '#shopify-pc__banner'],
    ['Pandectes', '.cc-deny', '.cc-dismiss', '#pandectes-banner'],
    ['Klaro', '.cn-decline', '.cm-btn-danger', '.klaro .cookie-notice, .klaro .cookie-modal'],
    ['CookieHub', '.ch2-deny-all-btn', '.ch2-btn-secondary', '.ch2-container'],
    ['Ketch', '', '#ketch-banner-button-secondary, #ketch-banner-button-tertiary', '#ketch-consent-banner'],
    ['Enzuzo', '.ez-consent-reject, #ez-cookie-notification__decline', '', '#ez-cookie-notification, .ez-consent'],
    ['Quantcast', '', '.qc-cmp2-summary-buttons button[mode="secondary"]', '.qc-cmp2-container'],
  ];
  // "Do not sell" is left out on purpose: in a banner it usually opens a form instead of opting the visitor out.
  const declines = /^(reject|decline|deny|refuse|disagree|no,? thanks|i (do not|don['’]t) (accept|agree|consent)|do not (accept|allow)|don['’]t (accept|allow)|(use |accept |allow )?(only )?(strictly )?(necessary|essential|required)( cookies)?( only)?$|continue without)/i;
  const accepts = /accept all|allow all|^(accept|allow|agree|ok|okay|got it)\b(?!.*\b(necessary|essential|required)\b)|settings|preferences|customi[sz]e|manage|options|more info|learn/i;
  const shown = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 2 && b.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const label = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim();
  const roots = [document];
  for (const el of document.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const find = (selector, test = () => true) => { if (selector) for (const root of roots) for (const el of root.querySelectorAll(selector)) if (shown(el) && test(el)) return el; return null; };
  const leavesPage = (el) => { if (el.tagName !== 'A' || !el.getAttribute('href')) return false; try { const u = new URL(el.href); return /^https?:/.test(u.protocol) && u.origin + u.pathname !== location.origin + location.pathname; } catch { return false; } };
  const spot = (el, tool) => {
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const b = el.getBoundingClientRect();
    return { banner: true, tool, decline: { x: b.x + b.width / 2, y: b.y + b.height / 2, text: label(el).slice(0, 60) || 'Decline' } };
  };
  for (const [tool, sure, maybe, banner] of known) {
    const el = find(sure, (e) => !accepts.test(label(e)) || declines.test(label(e))) || find(maybe, (e) => declines.test(label(e)));
    if (el) return spot(el, tool);
    if (find(banner)) return { banner: true, tool, decline: null };
  }
  const consent = /cookie|consent|privacy|tracking|gdpr|ccpa/i;
  const boxes = roots.flatMap((root) => [...root.querySelectorAll('div, section, aside, dialog, form')]).filter((el) => {
    if (!shown(el)) return false;
    const s = getComputedStyle(el);
    const floats = s.position === 'fixed' || s.position === 'sticky' || el.tagName === 'DIALOG' || el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal') === 'true';
    return floats && consent.test((el.innerText || '').slice(0, 1500));
  });
  for (const box of boxes) for (const el of box.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]')) if (shown(el) && declines.test(label(el)) && !leavesPage(el)) return spot(el, null);
  return { banner: boxes.length > 0, tool: null, decline: null };
}

/** Read a privacy policy page. */
export function readPolicy() {
  const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
  const month = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const date = body.match(new RegExp(`(?:last (?:updated|revised|modified)|updated(?: on)?|effective(?: date)?(?: as of)?|revised)[^A-Za-z0-9]{0,6}(?:on |as of |date[: ]*)?(${month} \\d{1,2},? \\d{4}|\\d{1,2} ${month} \\d{4}|\\d{1,2}/\\d{1,2}/\\d{4}|\\d{4}-\\d{2}-\\d{2}|${month} \\d{4})`, 'i'));
  const signal = body.match(/global privacy control|opt[- ]?out preference signals?|\bGPC\b/i);
  return {
    title: document.title.slice(0, 160),
    length: body.length,
    mentionsSignal: signal ? signal[0] : null,
    mentionsOptOut: /do not sell|opt[- ]?out of (the )?(sale|sharing|sale or sharing|targeted advertising)|right to opt[- ]?out/i.test(body),
    updated: date ? date[1] : null,
    missing: /page (was )?not found|404 (error|not found)|can['’]t find (that|the) page/i.test(`${document.title} ${body.slice(0, 600)}`),
  };
}
