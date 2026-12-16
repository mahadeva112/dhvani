import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const worker = fileURLToPath(new URL('../../mcp/video.py', import.meta.url));

// The worker only sees media in this export job. Music stays on its own tracks.
export async function fitExportDialogue(video, dub, { signal, pauseOnly = false } = {}) {
  const adjusted = path.join(path.dirname(dub), 'auto-dialogue.wav');
  try {
    signal?.throwIfAborted();
    const result = await new Promise((resolve, reject) => {
      const proc = spawn(process.env.DHVANI_PYTHON || 'python', ['-X', 'utf8', worker, 'auto'], {
        windowsHide: true, signal,
      });
      let output = '', errors = '';
      proc.stdout.setEncoding('utf8').on('data', chunk => output += chunk);
      proc.stderr.setEncoding('utf8').on('data', chunk => errors = (errors + chunk).slice(-800));
      proc.stdin.on('error', reject);
      proc.on('error', reject);
      proc.on('close', code => {
        if (code !== 0) return reject(new Error(errors || 'Dialogue analysis failed'));
        try { resolve(JSON.parse(output)); } catch (error) { reject(error); }
      });
      proc.stdin.end(JSON.stringify({ file: video, voiceFile: dub, maxSpeedPercent: pauseOnly ? 100 : 110 }));
    });
    signal?.throwIfAborted();
    if (result.state === 'adjusted' && !fs.existsSync(adjusted)) throw new Error('Missing aligned stem');
    return { dub: result.state === 'adjusted' ? adjusted : dub, report: result };
  } catch (error) {
    signal?.throwIfAborted();
    console.warn('[auto-dialogue]', error.message);
    return { dub, report: { state: 'skipped', reason: 'Dialogue analysis unavailable. Kept the original timing.' } };
  }
}
