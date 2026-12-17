'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

test('self-hosted mode answers 503 instead of serving template worlds when no LLM world is ready', async () => {
  delete process.env.CARTCHA_LLM_ENDPOINT;
  delete process.env.CARTCHA_LLM_KEY;
  const origWarn = console.warn;
  console.warn = () => {};
  const { createCartchaRouter } = require('../cartcha/router');
  const router = createCartchaRouter({ mode: 'self-hosted', secret: 'router-test' });
  await router.ready;
  const app = express().use('/api', router);
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://localhost:${port}/api/challenge`, { method: 'POST' });
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.error, 'no_world_available');
    assert.ok(res.headers.get('retry-after'));
    assert.equal(body.passage, undefined);
  } finally {
    server.close();
    console.warn = origWarn;
  }
});
