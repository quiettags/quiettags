/**
 * Site owners can turn QuietTags away in robots.txt. When a person asks for a test, only a rule that names QuietTags counts.
 * For a test we start ourselves, the rule for everyone (*) counts too, unless there is one that names us.
 */
export function robotsRefuses(text, ourOwnIdea = false) {
  const refused = {}; let agents = []; let inAgents = false;
  for (const raw of String(text).split('\n')) {
    const [, field, value] = raw.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i) || [];
    if (!field) continue;
    if (/^user-agent$/i.test(field)) { if (!inAgents) agents = []; inAgents = true; agents.push(value.toLowerCase()); refused[agents.at(-1)] ??= false; } else { inAgents = false; if (/^disallow$/i.test(field) && /^\/\*?$/.test(value)) for (const agent of agents) refused[agent] = true; }
  }
  return refused.quiettags ?? (ourOwnIdea && refused['*'] === true);
}

/** Ask a site's own robots.txt whether we may come for a test that was our own idea. No answer means yes, as it does for search engines. */
export async function turnedAway(address) {
  try {
    const answer = await fetch(new URL('/robots.txt', address), { signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'QuietTags/1.0 (+https://quiettags.com/scanner)' } });
    return answer.status === 200 && robotsRefuses((await answer.text()).slice(0, 500_000), true);
  } catch { return false; }
}
