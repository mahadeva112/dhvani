const net = require('node:net');
const { randomInt } = require('node:crypto');

/**
 * Resolves true when the port can be listened on. False also covers a port
 * nobody holds but Windows has reserved (an "excluded port range").
 */
const portIsFree = (port) =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });

/**
 * A free port the window can reach. Not the one the system offers (listen(0)):
 * Windows may offer a port Chromium refuses to call (ERR_UNSAFE_PORT, 6000 for
 * one), and the window would never reach the engine. Every such port is below
 * 20,000.
 */
const anyFreePort = async ({ isFree = portIsFree, pick = () => randomInt(20_000, 60_000) } = {}) => {
  for (let attempt = 0; attempt < 50; attempt++) {
    const port = pick();
    if (await isFree(port)) return port;
  }
  throw new Error('No free port was found for the engine.');
};

module.exports = { portIsFree, anyFreePort };
