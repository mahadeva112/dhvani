import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';

/**
 * Starts a test's own server (an http server, an Express app or a handler) on
 * 127.0.0.1 and returns it, listening.
 *
 * Not listen(0): Windows can answer that with a port fetch refuses to call
 * ("bad port", 6000 for one), and the test then fails now and then. Every such
 * port is below 20,000.
 */
export const listenLocal = async (app) => {
  const server = typeof app === 'function' ? createServer(app) : app;
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(randomInt(20_000, 60_000), '127.0.0.1', () => {
          server.off('error', reject);
          resolve();
        });
      });
      return server;
    } catch (error) {
      // Taken, or in a range Windows keeps for itself: another one.
      if (!['EADDRINUSE', 'EACCES'].includes(error.code) || attempt === 9) throw error;
    }
  }
};
