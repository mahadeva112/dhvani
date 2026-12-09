import fs from 'node:fs';
import path from 'node:path';

/**
 * The listening report: a grid of every tag in every language (red = read
 * aloud, else how much longer or shorter than the plain read), and below it
 * each line with plain and tagged players and a verdict to click. Verdicts
 * stay in the browser (localStorage) and export to CSV with the numbers.
 */
export const writeReport = (outDir, rows, meta) => {
  const file = path.join(outDir, 'report.html');
  const data = JSON.stringify({ rows, meta: { ...meta, made: new Date().toISOString() } }).replace(/</g, '\\u003c');
  fs.writeFileSync(file, PAGE.replace('__DATA__', data));
  return file;
};

const PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>v4 tag bench</title>
<style>
  :root { --bg:#16181c; --panel:#1f2228; --line:#2c3038; --text:#e6e8ec; --dim:#8b919c; --red:#e5534b; --amber:#d9a441; --green:#4fb07a; --blue:#5b9cf0; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:13px/1.45 system-ui, "Segoe UI", sans-serif; }
  header { position:sticky; top:0; z-index:2; background:var(--bg); border-bottom:1px solid var(--line); padding:10px 16px; display:flex; gap:14px; align-items:center; flex-wrap:wrap; }
  h1 { font-size:15px; margin:0 8px 0 0; }
  .meta { color:var(--dim); }
  select, button { background:var(--panel); color:var(--text); border:1px solid var(--line); border-radius:6px; padding:4px 8px; font:inherit; cursor:pointer; }
  button:hover { border-color:#4a505c; }
  main { padding:12px 16px 40px; }
  .legend { color:var(--dim); margin:4px 0 10px; display:flex; gap:16px; flex-wrap:wrap; }
  .sw { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:5px; vertical-align:-1px; }
  table { border-collapse:collapse; }
  .grid th, .grid td { border:1px solid var(--line); padding:3px 6px; text-align:center; white-space:nowrap; }
  .grid th { color:var(--dim); font-weight:500; position:sticky; top:49px; background:var(--bg); }
  .grid td.name { text-align:left; color:var(--text); }
  .grid tr.group td { background:transparent; color:var(--dim); text-align:left; border:none; padding-top:10px; font-weight:600; }
  .grid td.cell { cursor:pointer; min-width:54px; font-variant-numeric:tabular-nums; }
  .grid td.cell:hover { outline:1px solid var(--blue); }
  .grid td.picked { outline:2px solid var(--blue); }
  .read { background:rgba(229,83,75,.35); }
  .none { color:#555; }
  .v-works { box-shadow: inset 0 -3px 0 var(--green); }
  .v-nochange { box-shadow: inset 0 -3px 0 var(--dim); }
  .v-bad, .v-aloud { box-shadow: inset 0 -3px 0 var(--red); }
  .detail { margin-top:22px; }
  .detail h2 { font-size:14px; margin:0 0 8px; }
  .lines td { border-top:1px solid var(--line); padding:6px 8px; vertical-align:top; }
  .lines td.txt { max-width:520px; white-space:normal; }
  .lines .stt { color:var(--dim); font-size:12px; margin-top:3px; }
  .lines tr.on { background:#232a35; }
  .num { font-variant-numeric:tabular-nums; white-space:nowrap; }
  .flag { color:var(--red); font-weight:600; }
  .verdict button { padding:2px 7px; margin:0 2px 2px 0; font-size:12px; }
  .verdict button.on.works { background:var(--green); border-color:var(--green); color:#000; }
  .verdict button.on.nochange { background:#555; border-color:#555; }
  .verdict button.on.bad, .verdict button.on.aloud { background:var(--red); border-color:var(--red); color:#000; }
  .play { width:30px; }
  .play.playing { background:var(--blue); border-color:var(--blue); color:#000; }
</style>
</head>
<body>
<header>
  <h1>v4 tag bench</h1>
  <span class="meta" id="meta"></span>
  <label>Voice <select id="voice"></select></label>
  <label><input type="checkbox" id="flagged"> Only read-aloud</label>
  <span style="flex:1"></span>
  <span class="meta" id="count"></span>
  <button id="export">Export CSV</button>
</header>
<main>
  <div class="legend">
    <span><span class="sw" style="background:rgba(229,83,75,.6)"></span>Tag read aloud (transcript has extra words)</span>
    <span>Number = length vs the plain read (%); for pauses, the longest silence change (s)</span>
    <span><span class="sw" style="background:var(--green)"></span>You: works</span>
    <span><span class="sw" style="background:var(--dim)"></span>You: no change</span>
    <span><span class="sw" style="background:var(--red)"></span>You: bad / read aloud</span>
  </div>
  <table class="grid" id="grid"></table>
  <div class="detail"><h2 id="dtitle"></h2><table class="lines" id="lines"></table></div>
</main>
<script>
const DATA = __DATA__;
const rows = DATA.rows;
const $ = (id) => document.getElementById(id);
const voices = [...new Set(rows.map(r => r.voice))];
const langs = [...new Set(rows.map(r => r.language))];
const tests = []; rows.forEach(r => { if (!tests.find(t => t.test === r.test)) tests.push(r); });
let voice = voices[0], lang = langs.find(l => l !== 'English') || langs[0], picked = null;
const KEY = 'dhvani.tagBench.verdicts';
// Verdicts are kept in the browser; where it keeps nothing (a preview), they last until the page closes.
const store = { get() { try { return localStorage.getItem(KEY); } catch { return null; } }, set(v) { try { localStorage.setItem(KEY, v); } catch {} } };
const verdicts = JSON.parse(store.get() || '{}');
const vkey = (r) => [r.voice, r.language, r.test].join('|');
const audio = new Audio(); let playingBtn = null;

$('meta').textContent = DATA.meta.model + ' · stability ' + DATA.meta.settings.stability + ' · seed ' + DATA.meta.seed + ' · ' + DATA.meta.made.slice(0, 16).replace('T', ' ');
voices.forEach(v => { const o = document.createElement('option'); o.value = o.textContent = v; $('voice').append(o); });
$('voice').onchange = (e) => { voice = e.target.value; draw(); };
$('flagged').onchange = draw;

const find = (l, t) => rows.find(r => r.voice === voice && r.language === l && r.test === t);
const isPlain = (r) => r.group === 'Plain';
const shown = (r) => r.group === 'Pause' ? (r.gapChange == null ? '' : (r.gapChange > 0 ? '+' : '') + r.gapChange.toFixed(2) + 's')
  : (r.lengthChange == null ? '' : (r.lengthChange > 0 ? '+' : '') + r.lengthChange + '%');

function draw() {
  const onlyFlagged = $('flagged').checked;
  const grid = $('grid'); grid.innerHTML = '';
  const head = grid.insertRow(); head.innerHTML = '<th style="text-align:left">Tag</th>' + langs.map(l => '<th>' + l + '</th>').join('');
  let group = null, voiced = 0, flaggedCount = 0;
  for (const t of tests) {
    if (isPlain(t)) continue;
    const cells = langs.map(l => find(l, t.test));
    if (onlyFlagged && !cells.some(c => c && c.readAloud && c.readAloud.flagged)) continue;
    if (t.group !== group) { group = t.group; const g = grid.insertRow(); g.className = 'group'; g.innerHTML = '<td colspan="' + (langs.length + 1) + '">' + group + '</td>'; }
    const tr = grid.insertRow();
    tr.innerHTML = '<td class="name">' + esc(t.label) + '</td>';
    cells.forEach((c, i) => {
      const td = tr.insertCell(); td.className = 'cell';
      if (!c || !c.audio) { td.classList.add('none'); td.textContent = '·'; return; }
      voiced++;
      if (c.readAloud && c.readAloud.flagged) { td.classList.add('read'); flaggedCount++; }
      const v = verdicts[vkey(c)]; if (v) td.classList.add('v-' + v);
      if (picked && picked.language === c.language && picked.test === c.test) td.classList.add('picked');
      td.textContent = shown(c) || '0';
      td.title = c.text + (c.transcript != null ? '\n\nHeard: ' + c.transcript : '');
      td.onclick = () => { lang = langs[i]; picked = c; draw(); play(c.audio, null); scrollToRow(c.test); };
    });
  }
  $('count').textContent = voiced + ' clips · ' + flaggedCount + ' read aloud';
  drawLines();
}

function drawLines() {
  $('dtitle').textContent = lang + ' — every line (' + voice + ')';
  const t = $('lines'); t.innerHTML = '';
  for (const r of rows.filter(r => r.voice === voice && r.language === lang)) {
    const tr = t.insertRow(); tr.id = 'row-' + r.test;
    if (picked && picked.test === r.test && picked.language === r.language) tr.className = 'on';
    const ra = r.readAloud;
    tr.innerHTML =
      '<td>' + esc(r.label) + '<div class="stt">' + r.group + '</div></td>' +
      '<td class="txt">' + esc(r.text) + (r.transcript != null ? '<div class="stt">Heard: ' + esc(r.transcript) + '</div>' : '') + '</td>' +
      '<td class="num">' + (r.seconds != null ? r.seconds.toFixed(2) + 's' : '—') + (shown(r) ? '<div class="stt">' + shown(r) + '</div>' : '') + '</td>' +
      '<td class="num">gap ' + (r.longestGap != null ? r.longestGap.toFixed(2) + 's' : '—') + '</td>' +
      '<td class="num">' + (ra && ra.flagged ? '<span class="flag">read aloud?</span><div class="stt">+' + ra.extraWords + ' words ' + esc(ra.newLatin.join(' ')) + '</div>' : '') + '</td>' +
      '<td></td><td class="verdict"></td>';
    const p = tr.cells[5];
    if (r.plainAudio) p.append(btn('▶ plain', r.plainAudio));
    if (r.audio) p.append(btn(isPlain(r) ? '▶' : '▶ tag', r.audio));
    if (!isPlain(r) && r.audio) {
      const v = tr.cells[6];
      for (const [k, label] of [['works', 'Works'], ['nochange', 'No change'], ['bad', 'Bad'], ['aloud', 'Read aloud']]) {
        const b = document.createElement('button'); b.textContent = label; b.className = k + (verdicts[vkey(r)] === k ? ' on' : '');
        b.onclick = () => { verdicts[vkey(r)] = verdicts[vkey(r)] === k ? undefined : k; store.set(JSON.stringify(verdicts)); draw(); };
        v.append(b);
      }
    }
  }
}

function btn(label, src) {
  const b = document.createElement('button'); b.textContent = label; b.className = 'play'; b.style.width = 'auto'; b.style.marginRight = '4px';
  b.onclick = () => play(src, b); return b;
}
function play(src, b) {
  if (playingBtn) playingBtn.classList.remove('playing');
  audio.src = src; audio.play(); playingBtn = b; if (b) b.classList.add('playing');
}
audio.onended = () => { if (playingBtn) playingBtn.classList.remove('playing'); playingBtn = null; };
function scrollToRow(id) { const el = document.getElementById('row-' + id); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

$('export').onclick = () => {
  const cols = ['voice', 'language', 'group', 'test', 'label', 'seconds', 'lengthChange', 'longestGap', 'gapChange', 'readAloud', 'verdict', 'text', 'transcript'];
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [cols.join(',')].concat(rows.map(r => cols.map(c =>
    c === 'readAloud' ? q(r.readAloud ? (r.readAloud.flagged ? 'yes' : 'no') : '') : c === 'verdict' ? q(verdicts[vkey(r)]) : q(r[c])).join(',')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
  a.download = 'v4-tag-bench.csv'; a.click();
};
draw();
</script>
</body>
</html>
`;
