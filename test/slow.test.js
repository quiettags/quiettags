// A script that is slow or stuck must never make a tag look quiet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../src/scan.js';
import { openLab, outcomes } from './lab/run.js';

test('slow scripts', { concurrency: true, timeout: 90000 }, async (t) => {
  const { browser } = await openLab(t);
  const run = (name) => scan(browser, { url: `https://${name}.test/`, decline: false, checks: false, scriptWait: 2500 });
  await Promise.all([
    t.test('waits for a pixel that arrives late', async () => {
      const r = await run('slow');
      assert.deepEqual(outcomes(r), { meta: 'loud' });
      assert.deepEqual(r.unanswered, []);
    }),
    t.test('a script that got stuck for the opted-out visitor is not a tag that went quiet', async () => {
      const r = await run('stuck');
      assert.equal(r.verdict.state, 'inconclusive'); assert.equal(r.verdict.reason, 'slow');
      assert.deepEqual(r.unanswered, ['connect.facebook.net/en_US/fbevents.js']);
    }),
    t.test('tries again when a script got stuck', async () => {
      const r = await run('flaky');
      assert.deepEqual(outcomes(r), { meta: 'loud' });
      assert.equal(r.verdict.state, 'ignored');
    }),
    t.test('a script that answers nobody doesn’t spoil the result, but is mentioned', async () => {
      const r = await run('dead');
      assert.equal(r.verdict.state, 'honored');
      assert.deepEqual(r.unanswered, ['cdn.oldwidget.example/widget.js']);
    }),
  ]);
});
