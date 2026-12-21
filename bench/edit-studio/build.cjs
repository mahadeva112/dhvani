const fs = require('fs'),
  path = require('path');
process.chdir(__dirname);
const code = require('esbuild').buildSync({
  entryPoints: ['app.jsx'],
  bundle: true,
  write: false,
  platform: 'browser',
  loader: { '.png': 'dataurl' },
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
}).outputFiles[0].text;
fs.writeFileSync(
  'Dhvani-Edit.html',
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Dhvani Edit • Beyond the Ridge</title><style>' +
    fs.readFileSync('ui.css', 'utf8') +
    '</style><body><div id="root"></div><script>' +
    code.replaceAll('</script', '<\\/script') +
    '</script></body></html>',
);
