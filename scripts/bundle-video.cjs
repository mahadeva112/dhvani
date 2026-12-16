const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { Arch } = require('builder-util');

module.exports = async function bundleVideo({ appOutDir, electronPlatformName: platform, arch, packager }) {
  const cpu = Arch[arch];
  const resources = platform === 'darwin'
    ? path.join(packager.appInfo.productFilename + '.app', 'Contents', 'Resources') : 'resources';
  const app = path.resolve(appOutDir, resources, 'app');
  const runtime = path.join(app, 'mcp/runtime');
  const root = path.resolve(__dirname, '..');
  const options = { cwd: root, stdio: 'inherit', windowsHide: true };
  execFileSync(process.env.DHVANI_BUILD_PYTHON || (platform === 'win32' ? 'python' : 'python3'),
    ['scripts/build-video.py', platform, cpu, runtime], options);

  // npm ci installs the host FFmpeg. A Mac runner also builds the other CPU.
  if (platform === 'darwin' && cpu !== process.arch) {
    const binary = path.join(app, 'node_modules/ffmpeg-static/ffmpeg');
    const staging = path.join(runtime, 'ffmpeg');
    execFileSync(process.execPath, [path.join(root, 'node_modules/ffmpeg-static/install.js')],
      { ...options, env: { ...process.env, npm_config_arch: cpu, FFMPEG_BIN: staging } });
    fs.copyFileSync(staging, binary);
    fs.chmodSync(binary, 0o755);
    fs.unlinkSync(staging);
  }
  const { spawnVideo } = await import(pathToFileURL(path.join(app, 'mcp/videoRuntime.js')).href);
  const child = spawnVideo('selftest');
  let out = '';
  child.stdout.on('data', chunk => out += chunk);
  child.stderr.pipe(process.stderr, { end: false });
  child.stdin.on('error', () => {}); // child error/exit is authoritative
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Video runtime test failed: ' + code)));
    child.stdin.end(JSON.stringify({ file: path.join(app, 'dist/samples/dhvani-sample.mp4') }));
  });
  if (!JSON.parse(out).ready) throw new Error('Missing desktop video dependencies');
  console.log('Verified bundled video runtime', platform, cpu, out);
};
