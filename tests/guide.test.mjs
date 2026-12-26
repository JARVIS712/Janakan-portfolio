import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localRoute, readGuide, travelRequest } from '../src/components/experience/guide.ts';

test('directions keep the requested order and prefer the project over its company', () => {
  assert.deepEqual(localRoute('Show me AAMA News and then Vettri').keys, ['news', 'vettri']);
  assert.deepEqual(localRoute('Take me to Paperly languages').keys, ['languages']);
  assert.deepEqual(localRoute('Can you show me your AI products?').keys, ['paperly', 'news', 'aads']);
  assert.ok(travelRequest.test('Can you show me your AI products?'));
  assert.ok(!travelRequest.test('Which projects use AI?'));
  assert.equal(localRoute('Where did he study?'), null);
});

test('streaming keeps guide metadata hidden and only opens allowed stops', () => {
  const body = 'Here are two examples.';
  const tail = '[[route:news,news,classroom,constructor,vettri]]';
  for (let i = 0; i < tail.length; i++) {
    const partial = readGuide(body + tail.slice(0, i));
    assert.equal(partial.text, body);
    assert.equal(partial.route, null);
  }
  assert.deepEqual(readGuide(body + tail).route.keys, ['news', 'vettri']);
  assert.equal(readGuide(body + '[[route:https://example.com]]').route, null);
  assert.equal(readGuide(body + '[[route:unknown]]').route, null);
  assert.equal(readGuide(body + '[[route:news]] extra').route, null);
});
