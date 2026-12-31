const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { portIsFree, anyFreePort } = require('./freePort.cjs');

test('the engine never gets a port the window refuses to call', async () => {
  const asked = [];
  await anyFreePort({ isFree: async (port) => (asked.push(port), asked.length === 50) });
  assert.equal(asked.length, 50);
  assert.ok(asked.every((port) => port >= 20_000 && port < 60_000), `${asked}`);
});

test('a port that is taken or reserved is passed over', async () => {
  const offers = [30_001, 30_002, 30_003];
  assert.equal(await anyFreePort({ pick: () => offers.shift(), isFree: async (port) => port === 30_003 }), 30_003);
});

test('with no free port it says so instead of looking for ever', async () => {
  await assert.rejects(anyFreePort({ isFree: async () => false }), /No free port/);
});

test('the port it gives can be listened on, and is not free while it is', async () => {
  const port = await anyFreePort();
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  assert.equal(await portIsFree(port), false);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(await portIsFree(port), true);
});
