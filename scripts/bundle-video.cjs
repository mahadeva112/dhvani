const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { Arch } = require('builder-util');
const runtime = require('./video-runtime.cjs');

/*
 * The video tools are not packed into the installer. This checks the archive the app
 * will download on first use (scripts/video-runtime.cjs) against this exact build and
 * records its size and SHA-256 in mcp/runtime.json; the app accepts no other file.
 */
module.exports = async function bundleVideo({ appOutDir, electronPlatformName: platform, arch, packager }) {
  const cpu = Arch[arch];
  const resources = platform === 'darwin'
    ? path.join(packager.appInfo.productFilename + '.app', 'Contents', 'Resources') : 'resources';
  const app = path.resolve(appOutDir, resources, 'app');
  const root = path.resolve(__dirname, '..');
  const options = { cwd: root, stdio: 'inherit', windowsHide: true };

  // npm ci installs the host FFmpeg. A Mac runner also builds the other CPU.
  if (platform === 'darwin' && cpu !== process.arch) {
    const binary = path.join(app, 'node_modules/ffmpeg-static/ffmpeg');
    const staging = path.join(os.tmpdir(), `dhvani-ffmpeg-${cpu}`);
    execFileSync(process.execPath, [path.join(root, 'node_modules/ffmpeg-static/install.js')],
      { ...options, env: { ...process.env, npm_config_arch: cpu, FFMPEG_BIN: staging } });
    fs.copyFileSync(staging, binary);
    fs.chmodSync(binary, 0o755);
    fs.unlinkSync(staging);
  }

  const archive = await runtime.fetchArchive(platform, cpu);
  const manifest = {
    key: `${runtime.key()}-${platform}-${cpu}`,
    url: runtime.url(platform, cpu),
    size: fs.statSync(archive).size,
    sha256: runtime.sha256(archive),
  };

  // Unpacked and tested exactly as the app will do it, with the app's own FFmpeg.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-video-check-'));
  try {
    execFileSync(platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar',
      ['-xzf', archive, '-C', temp], options);
    const { videoSelftest } = await import(pathToFileURL(path.join(app, 'mcp/videoRuntime.js')).href);
    const report = await videoSelftest(path.join(app, 'dist/samples/dhvani-sample.mp4'),
      { managed: true, ready: true, dir: temp });
    console.log('Verified downloadable video tools', platform, cpu, JSON.stringify(report));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(app, 'mcp/runtime.json'), JSON.stringify(manifest, null, 2) + '\n');
};
