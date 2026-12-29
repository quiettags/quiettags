// Turn a result into text for a terminal, a pull request, or a spreadsheet.
const GROUPS = [
  ['loud', 'Kept sending after the opt-out', '✗', 'red'],
  ['limited', 'Still sent, in restricted mode', '~', 'yellow'],
  ['loaded', 'Library still loaded, nothing sent', '~', 'yellow'],
  ['quiet', 'Went quiet', '✓', 'green'],
  ['review', 'Check these: fine only if they work for you alone', '?', 'dim'],
];
const CODES = { red: 31, green: 32, yellow: 33, dim: 2, bold: 1 };

/** "Custom HTML tag" reads as "custom HTML tag" mid-sentence, while brand names keep their capitals. */
export const kindText = (kind) => kind.replace(/^(Custom|Tag)\b/, (w) => w.toLowerCase());

export const causeText = (cause) => {
  if (!cause || cause.type === 'unknown') return '';
  const tags = cause.container?.length ? ` (${cause.container.slice(0, 3).map((t) => `${kindText(t.kind)}, ID ${t.id}`).join('; ')})` : '';
  return cause.label + tags;
};
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
/** A tag that sent first and held back later. Only the two times are known, not why, so the sentence says no more than that. */
export const raceText = (race) => `It sent without a restriction at ${seconds(race.sentAt)}. Its first restricted request came at ${seconds(race.restrictedAt)}.`;
/** Which Tag Manager containers ran, and which version of each. */
export function containerText(r) {
  const all = (r.containers || []).map((c) => `${c.id} ${/^\d+$/.test(c.version) ? `version ${c.version}` : 'draft'}`);
  return r.draft && !all.length ? `${r.draft.container} draft` : all.join(', ');
}
const environment = (r) => [r.device, r.draft ? `draft ${/^\d/.test(r.draft.preview) ? 'version ' : ''}${r.draft.preview} of ${r.draft.container}` : r.environment, r.location && `from ${r.location}`].filter(Boolean).join(', ');

export function toTerminal(r, { color = true } = {}) {
  const paint = (name, text) => (color ? `\x1b[${CODES[name]}m${text}\x1b[0m` : text);
  const lines = ['', `  ${paint('bold', r.url)}  ${paint('dim', environment(r))}`, '', `  ${paint({ ignored: 'red', partial: 'red', honored: 'green', clean: 'green' }[r.verdict.state] || 'yellow', r.verdict.headline)}`];
  if (r.verdict.error) lines.push(`  ${paint('dim', r.verdict.error)}`);
  if (r.verdict.reason === 'slow') lines.push(paint('dim', '  Tags it would have loaded can’t be told apart from tags that went quiet. Run the test again.'));
  for (const [outcome, title, mark, tone] of GROUPS) {
    const tags = r.tags.filter((t) => t.outcome === outcome);
    if (!tags.length) continue;
    lines.push('', `  ${paint('bold', title)}`);
    for (const t of tags) {
      lines.push(`  ${paint(tone, mark)} ${t.name}${t.accounts.length ? paint('dim', `  ${t.accounts.slice(0, 3).join(', ')}`) : ''}`);
      const why = t.outcome === 'limited' ? t.restrictedBy.join(', ') : outcome === 'loud' || outcome === 'loaded' ? causeText(t.cause) && `Loaded by: ${causeText(t.cause)}` : '';
      if (why) lines.push(paint('dim', `    ${why}`));
      if (t.race) lines.push(paint('dim', `    ${raceText(t.race)}`));
    }
  }
  if (r.decline.tested) {
    const names = (ids) => ids.map((id) => r.tags.find((t) => t.id === id)?.name).join(', ');
    lines.push('', `  ${paint('bold', `After pressing “${r.decline.button}”`)}`);
    if (r.decline.firedOnClick.length) lines.push(`  ${paint('red', '✗')} The click itself set off ${names(r.decline.firedOnClick)}`);
    if (r.decline.loud.length) lines.push(`  ${paint('red', '✗')} Still sending on the next page: ${names(r.decline.loud)}`);
    if (!r.decline.loud.length && !r.decline.firedOnClick.length) lines.push(`  ${paint('green', '✓')} No ad tag kept sending`);
  }
  if (r.unanswered?.length) {
    lines.push('', `  ${paint('bold', 'Never answered, so anything they load is missing from this report')}`);
    for (const file of r.unanswered) lines.push(`  ${paint('yellow', '?')} ${file}`);
  }
  const problems = r.checks.filter((c) => c.status === 'fail');
  if (problems.length) {
    lines.push('', `  ${paint('bold', 'On the page')}`);
    for (const c of problems) lines.push(`  ${paint('red', '✗')} ${c.title}`, paint('dim', `    ${c.detail}`));
  }
  lines.push('', paint('dim', `  ${r.tool}, ${r.browser}, ${r.seconds} seconds. A technical test, not legal advice.`), '');
  return lines.join('\n');
}

const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function toMarkdown(r) {
  const out = [`### ${r.verdict.headline}`, '', `Tested ${r.url} (${environment(r)}) with Global Privacy Control off, then on.`, ''];
  const shown = r.tags.filter((t) => ['loud', 'limited', 'loaded', 'quiet'].includes(t.outcome));
  const label = { loud: '🔴 Kept sending', limited: '🟡 Restricted mode', loaded: '🟡 Library loaded', quiet: '🟢 Went quiet' };
  if (shown.length) {
    out.push('| Ad tag | After the opt-out | Loaded by |', '| --- | --- | --- |');
    for (const t of shown) out.push(`| ${cell(t.name)}${t.accounts.length ? ` \`${cell(t.accounts[0])}\`` : ''} | ${label[t.outcome]} | ${cell(causeText(t.cause))} |`);
    out.push('');
  }
  for (const c of r.checks.filter((x) => x.status === 'fail')) out.push(`- **${cell(c.title)}.** ${cell(c.detail)}`);
  if (r.unanswered?.length) out.push(`- **Some files never answered.** Anything they load is missing here: ${r.unanswered.map((f) => `\`${cell(f)}\``).join(', ')}`);
  out.push('', `<sub>${r.tool}. A technical test, not legal advice.</sub>`, '');
  return out.join('\n');
}

export const CSV_HEADER = 'url,verdict,ad_tags,kept_sending,restricted,went_quiet,tags_that_kept_sending,first_cause,platform,seconds,error';
export function toCsvRow(r) {
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  const loud = r.tags.filter((t) => t.outcome === 'loud');
  return [r.url, r.verdict.state, r.verdict.total, r.verdict.loud, r.verdict.limited, r.verdict.quiet, loud.map((t) => t.name).join('; '), r.causes[0]?.label, r.platform, r.seconds, r.verdict.error || r.verdict.reason].map(q).join(',');
}

/** Where a loud tag came from, sorted by who can change it. */
const PLACES = {
  'a tag manager': ['gtm', 'tagmanager', 'zaraz'], 'the page’s own code': ['inline', 'file', 'wp-theme'], 'an app or plugin': ['shopify-pixel', 'shopify-app', 'wp-plugin'], 'another service on the page': ['vendor', 'consent', 'embed', 'frame'],
};
const placeOf = (cause) => Object.keys(PLACES).find((place) => PLACES[place].includes(cause?.type)) || 'not traced';

/** Totals for a list of sites. No site is named, so the numbers can be shared. */
export function survey(results) {
  const tested = results.filter((r) => r.verdict.state !== 'inconclusive');
  const tagged = tested.filter((r) => r.verdict.total);
  const tags = new Map();
  for (const r of tested) for (const t of r.tags) if (t.rule === 'stop' && t.outcome !== 'absent') { const entry = tags.get(t.id) || { name: t.name, sites: 0, keptSending: 0, restricted: 0 }; entry.sites++; if (t.outcome === 'loud') entry.keptSending++; if (t.outcome === 'limited') entry.restricted++; tags.set(t.id, entry); }
  const places = new Map();
  for (const r of tested) for (const t of r.tags) if (t.rule === 'stop' && t.outcome === 'loud') { const place = placeOf(t.cause); const entry = places.get(place) || { place, tags: 0, on: new Set() }; entry.tags++; entry.on.add(r); places.set(place, entry); }
  return {
    sites: results.length, tested: tested.length, withAdTags: tagged.length, keptSending: tagged.filter((r) => r.verdict.loud).length, allKeptSending: tagged.filter((r) => r.verdict.state === 'ignored').length,
    tags: [...tags.values()].sort((a, b) => b.keptSending - a.keptSending || b.sites - a.sites || a.name.localeCompare(b.name)),
    loadedBy: [...places.values()].map(({ on, ...p }) => ({ ...p, sites: on.size })).sort((a, b) => b.tags - a.tags),
  };
}
export function toSurveyText(s) {
  if (!s.withAdTags) return `  ${s.tested} of ${s.sites} sites could be tested. None of them has an ad tag.`;
  const loudest = s.tags.filter((t) => t.keptSending).slice(0, 5).map((t) => `${t.name} (${t.keptSending} of ${t.sites})`);
  const loud = s.loadedBy.reduce((n, p) => n + p.tags, 0);
  return [
    `  ${s.tested} of ${s.sites} sites could be tested, and ${s.withAdTags} of those have ad tags.`,
    `  On ${s.keptSending} of the ${s.withAdTags} (${Math.round((s.keptSending / s.withAdTags) * 100)}%), at least one ad tag kept sending after the opt-out. On ${s.allKeptSending}, all of them did.`,
    ...(loudest.length ? [`  Kept sending most often: ${loudest.join(', ')}.`, `  What loaded these ${loud} tags: ${s.loadedBy.map((p) => `${p.place} (${p.tags})`).join(', ')}.`] : []),
  ].join('\n');
}
