import assert from 'node:assert/strict';
import test from 'node:test';
import { readStage } from './oss-retry.mjs';

test('activity retries pending, invalid and throttled responses before accepting an array', async () => {
  const replies = [new Response(null,{status:202}),Response.json({}),
    new Response(null,{status:429,headers:{'Retry-After':'11'}}),Response.json([{total:5}])];
  const delays = [];
  const result = await readStage('/stats/commit_activity', () => replies.shift(), ms => delays.push(ms));
  assert.deepEqual(result, {status:200,data:[{total:5}]});
  assert.deepEqual(delays,[3000,6000,11000]);
});

test('cold activity can complete after the short retry window', async () => {
  let count = 0;
  const result = await readStage('/stats/commit_activity', () =>
    ++count === 5 ? Response.json([{total:1}]) : new Response(null,{status:202}), () => {});
  assert.equal(result.status,200);
  assert.equal(count,5);
});

test('permanent errors and long server backoffs stop immediately, transport retries terminate', async () => {
  for (const status of [401,403,404,429]) {
    const result = await readStage('/repo', () => new Response(null,{status,headers:{'Retry-After':'120'}}),
      () => assert.fail('unexpected retry'));
    assert.equal(result.status,status);
  }
  let count = 0;
  const result = await readStage('/repo', () => { count++; throw new Error('network'); }, () => {});
  assert.equal(result.status,502);
  assert.equal(count,4);
});
