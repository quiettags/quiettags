// Many tags sit inside a frame. A frame that is slow or stuck must never make one look quiet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../src/scan.js';
import { openLab, outcomes } from './lab/run.js';

test('slow frames', { concurrency: true, timeout: 90000 }, async (t) => {
  const { browser } = await openLab(t);
  const run = (name) => scan(browser, { url: `https://${name}.test/`, decline: false, checks: false, scriptWait: 2500 });
  await Promise.all([
    t.test('waits for a pixel in a frame that arrives late', async () => {
      const r = await run('slow-frame');
      assert.deepEqual(outcomes(r), { meta: 'loud' });
      assert.deepEqual(r.unanswered, []);
    }),
    t.test('a frame that got stuck for the opted-out visitor is not a tag that went quiet', async () => {
      const r = await run('stuck-frame');
      assert.equal(r.verdict.state, 'inconclusive'); assert.equal(r.verdict.reason, 'slow');
      assert.deepEqual(r.unanswered, ['frames.partner.example/tag.html']);
    }),
    t.test('a frame that the page removes, or that answers with nothing, doesn’t hold up the test', async () => {
      const [removed, empty] = await Promise.all([run('removed-frame'), run('empty-frame')]);
      for (const r of [removed, empty]) { assert.equal(r.verdict.state, 'honored'); assert.deepEqual(r.unanswered, []); }
    }),
  ]);
});
