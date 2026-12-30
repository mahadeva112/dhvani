import { listenForRoom } from '../server/lib/soundRoom.js';

/* The sums of Match the room, beside the page (services/roomListen.ts). */
self.onmessage = ({ data }: MessageEvent) => {
  const heard = (() => {
    try {
      return listenForRoom(data.original, data.dub);
    } catch {
      return null;
    }
  })();
  (self as unknown as Worker).postMessage({ id: data.id, heard });
};
