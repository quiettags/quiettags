import { Browser } from '../../src/chrome.js';
import { startLab } from './server.js';

/** One browser and one pretend internet, closed when the test file ends. */
export async function openLab(t) {
  const lab = await startLab();
  const browser = await Browser.launch({ args: lab.args });
  t.after(async () => { await browser.close(); await lab.close(); });
  return { lab, browser };
}
export const outcomes = (r) => Object.fromEntries(r.tags.filter((t) => t.rule === 'stop').map((t) => [t.id, t.outcome]));
export const check = (r, id) => r.checks.find((c) => c.id === id)?.status;
