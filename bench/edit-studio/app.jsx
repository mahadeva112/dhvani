import React, { useState as state, useRef as ref, useEffect as effect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioWaveform,
  Folder,
  FolderOpen,
  Undo2,
  Redo2,
  Download,
  Save,
  Settings2,
  PanelsTopLeft,
  PanelRight,
  SlidersHorizontal,
  Film,
  Sparkles,
  Type,
  Music2,
  Subtitles,
  Search,
  LayoutGrid,
  List,
  Plus,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Maximize,
  Columns2,
  Square,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Repeat2,
  MousePointer2,
  Scissors,
  Magnet,
  Flag,
  Trash2,
  Copy,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Volume2,
  VolumeX,
  Mic2,
  Workflow,
  Palette,
  Orbit,
  Clapperboard,
  Rocket,
  AudioLines,
  Diamond,
  RotateCcw,
  Move,
  Languages,
  Video,
  Image,
  Check,
  X,
  Keyboard,
  Monitor,
  GripVertical,
  PanelLeft,
  Layers,
  FileVideo,
  ArrowDownToLine,
  AlignLeft,
  Sun,
  ArrowRight,
  Link2,
  Unlink,
  Minus,
} from 'lucide-react';
import alpine from './alpine.png';
import summit from '../motion-studio/summit.png';
const B = ({ i: I, on, tip, children, ...p }) => (
  <button className={on ? 'on' : ''} title={tip} aria-label={tip} {...p}>
    {I && <I />}
    {children}
  </button>
);
const select = (opts, val, fn) => (
  <select value={val} onChange={(e) => fn(e.target.value)}>
    {opts.map((n) => (
      <option key={n}>{n}</option>
    ))}
  </select>
);
const cap = (n, a, b) => Math.max(a, Math.min(n, b)),
  tc = (t) =>
    [0, Math.floor(t / 60), Math.floor(t) % 60, Math.floor(t * 24 + 0.001) % 24].map((x) => String(x).padStart(2, '0')).join(':');
const drag = (e, f) => {
  e.preventDefault();
  e.stopPropagation();
  const move = (v) => f(v.clientX - e.clientX, v.clientY - e.clientY),
    end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
};
const bins = ['All media', 'Footage', 'Music', 'Voice'],
  pages = ['Media', 'Edit', 'Fusion', 'Color', 'Audio', 'AI Dub', 'Deliver'];
const orig = [
  'Valley drone',
  'Summit walk',
  'Forest road',
  'Alpine lake',
  'Last light',
  'Nightfall',
  'Mountain air',
  'Narration BN',
].map((name, id) => ({
  id,
  name,
  bin: id < 6 ? 'Footage' : id === 6 ? 'Music' : 'Voice',
  dur: [16, 14, 10, 9, 15, 8, 32, 29][id],
}));
const rows = [
  ['ST', 'Subtitles', '#dfaa4e', Subtitles],
  ['V2', 'Overlays', '#b488f9', Layers],
  ['V1', 'Main video', '#559bea', Film],
  ['A1', 'Bengali dub', '#46d2ac', Mic2],
  ['A2', 'Music', '#6baaf7', Music2],
];
const words = [
  'ভোরের আলোয় শুরু হলো যাত্রা।',
  'পাহাড়ের পথে, মেঘের ওপারে।',
  'এখান থেকে সবকিছু অন্যরকম লাগে।',
  'নীরব জলের বুকে ভাসি।',
  'ফিরে আসব আবার।',
];
const english = [
  'We set out at dawn.',
  'Into the mountains, beyond the clouds.',
  'Everything looks different from here.',
  'We float on quiet water.',
  'We will return.',
];
let uid = 100;
const clip = (row, id, a, b, name, extra = {}) => ({
  row,
  id,
  a,
  b,
  name: name || orig[id]?.name,
  key: uid++,
  x: 0,
  y: 0,
  scale: 100,
  rotate: 0,
  opacity: 100,
  saturation: 100,
  contrast: 100,
  exposure: 0,
  hue: 0,
  volume: 80,
  speed: 1,
  ...extra,
});
const seed = [
  clip(2, 2, 0, 5),
  clip(2, 0, 5, 9),
  clip(2, 1, 9, 16),
  clip(2, 3, 16, 22),
  clip(2, 4, 22, 27),
  clip(2, 5, 27, 32),
  clip(1, -1, 1, 6.5, 'BEYOND THE RIDGE'),
  clip(1, 0, 14, 16, 'Valley cutaway'),
  clip(1, -1, 27.5, 31, 'THE END'),
  clip(4, 6, 0, 32),
  ...[1, 9.2, 12.6, 17.3, 24].flatMap((a, i) => [
    clip(0, -2, a, a + 3, words[i], { en: english[i] }),
    clip(3, 7, a - 0.25, a + 3.3, 'Voice 0' + (i + 1)),
  ]),
];
const wave = Array.from({ length: 420 }, (_, i) => {
  const h = (0.3 + 0.7 * Math.abs(Math.sin(i * 0.047) * Math.cos(i * 0.12))) * (4 + 16 * Math.abs(Math.sin(i * 132.567)));
  return 'M' + i + ' ' + (21 - h) + 'v' + h * 2;
}).join(' ');
function Wave() {
  return (
    <svg className="wave" viewBox="0 0 420 42" preserveAspectRatio="none">
      <path stroke="currentColor" strokeWidth=".76" d={wave} />
    </svg>
  );
}
function Shot({ m, at = 0 }) {
  const r = ref();
  effect(() => {
    if (r.current && Number.isFinite(r.current.duration) && Math.abs(r.current.currentTime - at) > 0.08)
      r.current.currentTime = at % r.current.duration;
  }, [at]);
  if (!m) return null;
  if (m.file) return m.video ? <video ref={r} src={m.file} muted playsInline /> : <img src={m.file} />;
  if (m.bin !== 'Footage') return <Wave />;
  const id = m.id;
  return (
    <div
      className="shot"
      style={{
        backgroundImage: 'url(' + (id >= 4 ? summit : alpine) + ')',
        backgroundSize: id >= 4 ? 'cover' : '201% 201%',
        backgroundPosition: id >= 4 ? 'center' : (id % 2 ? 'right' : 'left') + ' ' + (id > 1 ? 'bottom' : 'top'),
        filter: id === 5 ? 'hue-rotate(178deg) brightness(.77)' : '',
      }}
    />
  );
}
function Group({ name, children, reset }) {
  const [open, O] = state(true);
  return (
    <section>
      <div className="line">
        <B i={open ? ChevronDown : ChevronRight} onClick={() => O(!open)}>
          {name}
        </B>
        <i />
        {reset && <B i={RotateCcw} tip={'Reset ' + name} onClick={reset} />}
      </div>
      {open && <div className="fields">{children}</div>}
    </section>
  );
}
function App() {
  const [clips, C] = state(seed),
    [id, Sel] = state(102),
    [media, M] = state(orig),
    [src, S] = state(0),
    [time, T] = state(10.5),
    [st, ST] = state(3.1),
    [playing, P] = state(''),
    [loop, L] = state(true),
    [page, Page] = state('Edit'),
    [lib, Lib] = state('Media Pool'),
    [bin, Bin] = state('All media'),
    [list, ListView] = state(false),
    [query, Q] = state(''),
    [right, R] = state(true),
    [dual, D] = state(true),
    [mix, Mix] = state(true),
    [muted, Mute] = state([]),
    [locked, LockRow] = state([]),
    [zoom, Z] = state(1),
    [fit, Fit] = state('Fit'),
    [snap, Snap] = state(true),
    [marks, Mark] = state([5, 9, 18.5, 26]),
    [blade, Blade] = state(false),
    [modal, Modal] = state(''),
    [past, Past] = state([]),
    [future, Future] = state([]),
    [tab, Tab] = state('Video'),
    [h, H] = state(Math.min(425, innerHeight * 0.425)),
    [lw, LW] = state(268),
    [rw, RW] = state(284),
    [language, Lang] = state('Bengali'),
    [name, Name] = state('Beyond the Ridge'),
    [preset, Format] = state('YouTube · 1080p'),
    [queue, Queue] = state([]),
    [note, Note] = state(''),
    [cinema, Full] = state(false),
    [res, Res] = state('1920 × 1080'),
    [levels, Levels] = state([78, 57, 90]),
    [bypass, Bypass] = state({}),
    [solo, Solo] = state(-1);
  const file = ref(),
    timer = ref(),
    timeline = ref();
  const source = media.find((m) => m.id === src),
    asset = (n) => media.find((m) => m.id === n),
    item = clips.find((c) => c.key === id),
    total = Math.max(32, ...clips.map((x) => x.b));
  const active = (r) => !muted.includes(r) && clips.filter((x) => x.row === r && x.a <= time && x.b > time).at(-1),
    overlay = active(1),
    main = active(2),
    subtitle = active(0);
  const notify = (n) => {
    Note(n);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => Note(''), 2300);
  };
  const remember = () => {
    Past((a) => [...a.slice(-49), clips]);
    Future([]);
  };
  const save = (next) => {
    remember();
    C(next);
  };
  const undo = (redo = false) => {
    let stack = redo ? future : past;
    if (!stack.length) return;
    (redo ? Past : Future)([...(redo ? past : future), clips]);
    (redo ? Future : Past)(stack.slice(0, -1));
    C(stack.at(-1));
  };
  const change = (patch, live = false, who = item) => {
    if (!who || locked.includes(who.row)) return notify('Choose an unlocked clip');
    if (!live) remember();
    C((prev) => prev.map((c) => (c.key === who.key ? { ...c, ...patch } : c)));
  };
  const choose = (c) => {
    if (!c) return;
    Sel(c.key);
    Tab(c.row > 2 ? 'Audio' : c.id < 0 ? 'Text' : 'Video');
  };
  const jump = (t) => {
    P('');
    T(cap(t, 0, total - 0.001));
  };
  const go = (m) => {
    P('');
    Page(m);
    Full(false);
    if (m === 'Edit') {
      D(true);
      Lib('Media Pool');
    } else if (m === 'Media') {
      D(false);
      Lib('Media Pool');
    } else if (m === 'AI Dub') {
      D(false);
      Lib('Captions');
    } else {
      D(false);
      Lib('');
      if (m === 'Color' || m === 'Fusion') choose(main || item || clips[0]);
    }
  };
  const add = (m, at = time, row = m.bin === 'Music' ? 4 : m.bin === 'Voice' ? 3 : 1) => {
    if (locked.includes(row)) return notify('Track locked');
    const c = clip(row, m.id, at, at + Math.min(5, m.dur), m.name, { offset: src === m.id ? st : 0 });
    save([...clips, c]);
    choose(c);
    jump(at);
  };
  const split = (c = item, t = time) => {
    if (!c || locked.includes(c.row) || t <= c.a + 0.08 || t >= c.b - 0.08)
      return notify('Place the playhead inside an unlocked clip');
    const b = { ...c, a: t, key: uid++, offset: (c.offset || 0) + t - c.a };
    save([...clips.map((x) => (x === c ? { ...c, b: t } : x)), b]);
    choose(b);
  };
  const del = () => {
    if (item && !locked.includes(item.row)) {
      save(clips.filter((x) => x !== item));
      Sel(null);
    }
  };
  const mark = () =>
    Mark(marks.some((x) => Math.abs(x - time) < 0.1) ? marks.filter((x) => Math.abs(x - time) >= 0.1) : [...marks, time]);
  const toggle = (arr, F, v) => F(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const play = (p) => P(playing === p ? '' : p);
  effect(() => {
    if (!playing) return;
    const src = playing === 'Source',
      d = src ? source.dur : total,
      set = src ? ST : T;
    let raf,
      origin = performance.now() - 1000 * (src ? st : time);
    function tick(now) {
      let t = (now - origin) / 1000;
      if (t >= d && !loop) {
        P('');
        set(d - 0.001);
        return;
      }
      set(t % d);
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, loop, total, src]);
  effect(() => {
    const key = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        Modal('');
        Full(false);
      }
      if (modal) return;
      if (e.ctrlKey) {
        if (k === 'z' || k === 'y') {
          e.preventDefault();
          undo(k === 'y');
        }
        return;
      }
      if (k === ' ') {
        e.preventDefault();
        play('Timeline');
      }
      if (k === 'b') split();
      if (k === 'm') mark();
      if (k === 'f') Full(!cinema);
      if (k === 'delete') del();
      if (k === 'arrowright' || k === 'arrowleft') jump(time + (k === 'arrowleft' ? -1 : 1) / 24);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const rowChange = (e, c, edge) => {
    e.stopPropagation();
    choose(c);
    if (locked.includes(c.row)) return;
    const w = timeline.current.clientWidth,
      at = (total * (e.clientX - e.currentTarget.getBoundingClientRect().left)) / w + c.a;
    if (blade && !edge) return split(c, at);
    let moved = false;
    drag(e, (dx) => {
      if (Math.abs(dx) < 2 && !moved) return;
      if (!moved) remember();
      moved = true;
      let v = (edge === 'b' ? c.b : c.a) + (dx * total) / w;
      const near = [time, ...marks, ...clips.filter((x) => x !== c).flatMap((x) => [x.a, x.b])].find(
        (x) => Math.abs(x - v) < (total * 7) / w,
      );
      if (snap && near !== undefined) v = near;
      const a = cap(v, 0, edge ? c.b - 0.1 : total - c.b + c.a);
      change(
        edge === 'a'
          ? { a, offset: (c.offset || 0) + a - c.a }
          : edge === 'b'
            ? { b: cap(v, c.a + 0.1, total) }
            : { a, b: c.b + a - c.a },
        true,
        c,
      );
    });
  };
  const project = () => {
    const a = document.createElement('a');
    a.download = name + '.mock.json';
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ name, clips, marks, levels, language, res }, null, 2)]));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    notify('Mock timeline saved · local media excluded');
  };
  const draw = (c) => {
    if (!c || bypass.Source) return null;
    const v = bypass.Transform ? {} : c,
      at = (time - c.a) * (c.speed || 1) + (c.offset || 0);
    return (
      <div
        className="picture"
        style={{
          opacity: (v.opacity ?? 100) / 100,
          filter: bypass.Color
            ? ''
            : 'brightness(' +
              (100 + c.exposure) +
              '%) contrast(' +
              c.contrast +
              '%) saturate(' +
              c.saturation +
              '%) hue-rotate(' +
              c.hue +
              'deg)',
          transform:
            'translate(' +
            v.x +
            '%,' +
            v.y +
            '%) scale(' +
            ((v.scale || 100) / 100) * (1 + (c.id >= 0 ? at * 0.004 : 0)) +
            ') rotate(' +
            (v.rotate || 0) +
            'deg)',
        }}
      >
        {c.id < 0 ? <strong style={{ color: c.color }}>{c.name}</strong> : <Shot m={asset(c.id)} at={at} />}
      </div>
    );
  };
  const viewer = (isSrc) => {
    const label = isSrc ? 'Source' : 'Timeline',
      t = isSrc ? st : time,
      d = isSrc ? source.dur : total,
      seek = (v) => {
        P('');
        (isSrc ? ST : T)(cap(v, 0, d - 0.001));
      };
    return (
      <div className="viewer">
        <div className="line">
          <span className="tag">{label}</span>
          <b>{isSrc ? source.name : 'Timeline 01'}</b>
          <i />
          {isSrc ? (
            <B i={ArrowDownToLine} tip="Insert on V2" onClick={() => add(source)} />
          ) : (
            <>
              {select(['Fit', '75%', '125%', '150%'], fit, Fit)}
              <B i={dual ? Square : Columns2} tip="Switch viewers" onClick={() => D(!dual)} />
              <B i={Maximize} tip="Cinema · F" onClick={() => Full(!cinema)} />
            </>
          )}
        </div>
        <div className="screen" onDoubleClick={() => Full(!cinema)}>
          <div className="frame" style={{ transform: 'scale(' + (isSrc || fit === 'Fit' ? 1 : parseInt(fit) / 100) + ')' }}>
            {isSrc ? (
              <div className="picture" style={{ transform: 'scale(' + (1 + st * 0.004) + ')' }}>
                <Shot m={source} at={st} />
              </div>
            ) : (
              !bypass.Output && (
                <>
                  {draw(main)}
                  {draw(overlay)}
                  {subtitle && (
                    <span
                      className="subtitle"
                      style={{
                        color: subtitle.color,
                        transform: 'translate(' + subtitle.x + '%,' + subtitle.y + '%) scale(' + subtitle.scale / 100 + ')',
                      }}
                    >
                      {language === 'English' && subtitle.en ? subtitle.en : subtitle.name}
                    </span>
                  )}
                </>
              )
            )}
          </div>
        </div>
        <input
          aria-label={label + ' seek'}
          className="seek"
          type="range"
          min="0"
          max={d}
          step=".01"
          value={t}
          onChange={(e) => seek(+e.target.value)}
          style={{ '--p': (t * 100) / d + '%' }}
        />
        <div className="line transport">
          <code>{tc(t)}</code>
          <i />
          <B i={SkipBack} tip="Start" onClick={() => seek(0)} />
          <B i={StepBack} tip="Previous frame" onClick={() => seek(t - 1 / 24)} />
          <B i={playing === label ? Pause : Play} tip={'Play ' + label} onClick={() => play(label)} />
          <B i={StepForward} tip="Next frame" onClick={() => seek(t + 1 / 24)} />
          <B i={SkipForward} tip="End" onClick={() => seek(d - 1 / 24)} />
          <i />
          <B i={Repeat2} on={loop} tip="Loop" onClick={() => L(!loop)} />
        </div>
      </div>
    );
  };
  const field = (label, k, a, b, unit = '') =>
    item && (
      <div className="field" key={k}>
        <label>{label}</label>
        <input
          aria-label={label}
          type="range"
          min={a}
          max={b}
          step={k === 'speed' ? 0.25 : 1}
          value={item[k]}
          onPointerDown={remember}
          onChange={(e) => change({ [k]: +e.target.value }, true)}
          style={{ '--p': (100 * (item[k] - a)) / (b - a) + '%' }}
        />
        <output>
          {item[k]}
          {unit}
        </output>
        <B
          i={Diamond}
          on={item.keys?.[k] != null}
          tip="Toggle key marker"
          onClick={() => change({ keys: { ...item.keys, [k]: item.keys?.[k] == null ? time : null } })}
        />
      </div>
    );
  const grade = [
    ['Exposure', 'exposure', -80, 80],
    ['Contrast', 'contrast', 0, 200],
    ['Saturation', 'saturation', 0, 200],
    ['Hue', 'hue', -180, 180],
  ];
  const inspector = (
    <aside className="ins" style={{ width: rw }}>
      <div className="handle" onPointerDown={(e) => drag(e, (x) => RW(cap(rw - x, 250, 480)))} />
      <div className="line">
        <SlidersHorizontal />
        <b>Inspector</b>
        <i />
        <B tip="Hide inspector" i={PanelRight} onClick={() => R(false)} />
      </div>
      {item ? (
        <div className="scroll">
          <div className="clipname">
            {React.createElement(rows[item.row][3])}
            <input
              aria-label="Clip name"
              value={item.name}
              onFocus={remember}
              onChange={(e) => change({ name: e.target.value }, true)}
            />
            <small>{(item.b - item.a).toFixed(1)} s</small>
          </div>
          <div className="tabs">
            {['Video', 'Audio', 'Text', 'Color'].map((n) => (
              <B key={n} on={n === tab} onClick={() => Tab(n)}>
                {n}
              </B>
            ))}
          </div>
          {tab === 'Text' && (
            <Group name="Text">
              <textarea rows="2" value={item.name} onFocus={remember} onChange={(e) => change({ name: e.target.value }, true)} />
              <input type="color" value={item.color || '#ffffff'} onChange={(e) => change({ color: e.target.value })} />
              {select(['Bengali', 'English'], language, Lang)}
            </Group>
          )}
          {tab === 'Video' || tab === 'Text' ? (
            <>
              <Group name="Transform" reset={() => change({ x: 0, y: 0, rotate: 0, scale: 100 })}>
                {field('Zoom', 'scale', 20, 220, '%')}
                {field('Position X', 'x', -100, 100)}
                {field('Position Y', 'y', -100, 100)}
                {field('Rotation', 'rotate', -180, 180, '°')}
              </Group>
              <Group name="Composite" reset={() => change({ opacity: 100 })}>
                {field('Opacity', 'opacity', 0, 100, '%')}
              </Group>
              <Group name="Retime">{field('Speed', 'speed', 0.25, 4, '×')}</Group>
            </>
          ) : tab === 'Audio' ? (
            <Group name="Audio levels">
              {field('Volume', 'volume', 0, 100, '%')}
              <Wave />
              <B i={Mic2} onClick={() => go('AI Dub')}>
                Open AI Dub
              </B>
            </Group>
          ) : (
            <Group name="Color correction">
              {grade.map((a) => field(...a))}
              <B i={Palette} onClick={() => go('Color')}>
                Color wheels
              </B>
            </Group>
          )}
        </div>
      ) : (
        <p>Select a timeline clip</p>
      )}
    </aside>
  );
  const library = (
    <aside className="library" style={{ width: page === 'Media' ? Math.max(lw, innerWidth * 0.38) : lw }}>
      <div className="handle" onPointerDown={(e) => drag(e, (x) => LW(cap(lw + x, 215, 465)))} />
      <div className="line">
        <FolderOpen />
        <b>{lib}</b>
        <i />
        <B tip="Change layout" i={list ? LayoutGrid : List} onClick={() => ListView(!list)} />
        <B tip="Import local footage" i={Plus} onClick={() => file.current.click()} />
      </div>
      {lib === 'Media Pool' ? (
        <>
          <div className="search">
            <Search />
            <input placeholder="Search clips" value={query} onChange={(e) => Q(e.target.value)} />
            {select(bins, bin, Bin)}
          </div>
          <div className={'pool scroll ' + (list ? 'list' : '')}>
            {media
              .filter((m) => (m.bin === bin || bin === 'All media') && m.name.toLowerCase().includes(query.toLowerCase()))
              .map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    S(m.id);
                    ST(0);
                    D(true);
                    P('');
                  }}
                  onDoubleClick={() => add(m)}
                  className={m === source ? 'selected' : ''}
                  title="Click to preview · Double-click to insert"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('media', m.id)}
                >
                  <div className="thumb">
                    <Shot m={m} />
                    <small>{tc(m.dur).slice(3, 8)}</small>
                  </div>
                  <span>{m.name}</span>
                </button>
              ))}
          </div>
        </>
      ) : lib === 'Captions' ? (
        <div className="scroll stack">
          {select(['Bengali', 'English'], language, Lang)}
          {clips
            .filter((c) => !c.row)
            .sort((a, b) => a.a - b.a)
            .map((c) => (
              <B
                key={c.key}
                on={subtitle === c}
                onClick={() => {
                  choose(c);
                  jump(c.a + 0.2);
                  R(true);
                }}
              >
                <code>{tc(c.a).slice(3, 8)}</code>
                {language === 'English' ? c.en || c.name : c.name}
              </B>
            ))}
          <B i={Plus} onClick={() => add({ id: -2, name: 'New subtitle', dur: 3 }, time, 0)}>
            Add subtitle
          </B>
        </div>
      ) : lib === 'Titles' ? (
        <div className="stack scroll">
          {['Main Title', 'Chapter 01', 'Lower third', 'Credits'].map((n) => (
            <B key={n} onClick={() => add({ id: -1, name: n, dur: 4 }, time, 1)}>
              <Type />
              {n}
            </B>
          ))}
        </div>
      ) : (
        <div className="stack scroll">
          {Object.entries({
            'Warm film': { hue: -12, contrast: 120 },
            'Black & white': { saturation: 0 },
            'Cool shadows': { hue: 24, saturation: 82 },
            'High contrast': { contrast: 140 },
            Dreamy: { opacity: 85, exposure: 15 },
            'Reset look': { saturation: 100, hue: 0, contrast: 100, exposure: 0, opacity: 100 },
          }).map(([n, p]) => (
            <B key={n} i={Sparkles} onClick={() => change(p)}>
              {n}
            </B>
          ))}
        </div>
      )}
    </aside>
  );
  const mixer = (
    <div className="mixer">
      {['Voice', 'Music', 'Main'].map((n, i) => (
        <div key={n}>
          <b>{n}</b>
          <div className="meter">
            <input
              type="range"
              min={0}
              max={100}
              value={levels[i]}
              aria-label={n + ' level'}
              onChange={(e) => Levels(levels.map((x, j) => (i === j ? +e.target.value : x)))}
            />
            {[0, 1].map((k) => (
              <div key={k}>
                <span
                  style={{
                    height:
                      100 -
                      (muted.includes(i + 3) || (solo !== -1 && solo !== i && i !== 2)
                        ? 0
                        : levels[i] * (0.87 + 0.1 * Math.sin(time * 16 + k + i))) +
                      '%',
                  }}
                />
              </div>
            ))}
          </div>
          <code>{levels[i] === 0 ? '−∞' : (levels[i] * 0.36 - 30).toFixed(1)}</code>
          <div>
            <B on={muted.includes(i + 3)} onClick={() => toggle(muted, Mute, i + 3)}>
              M
            </B>
            {i < 2 && (
              <B on={solo === i} onClick={() => Solo(solo === i ? -1 : i)}>
                S
              </B>
            )}
          </div>
        </div>
      ))}
    </div>
  );
  const scrub = (e) => {
    let b = timeline.current.getBoundingClientRect(),
      x = e.clientX - b.left;
    const set = (d) => jump(((x + d) * total) / b.width);
    set(0);
    drag(e, set);
  };
  const timelineView = (
    <div className="tracks">
      <div className="headers">
        <div className="readout">
          <code>{tc(time)}</code>
          <i />
          24 fps
        </div>
        {rows.map(([no, n, color, I], r) => (
          <div key={no} className={'row ' + (item?.row === r ? 'hot' : '')} style={{ '--c': color }}>
            <strong>{no}</strong>
            <I />
            <b>{n}</b>
            <i />
            <B
              tip={locked.includes(r) ? 'Unlock' : 'Lock'}
              i={locked.includes(r) ? Lock : LockOpen}
              on={locked.includes(r)}
              onClick={() => toggle(locked, LockRow, r)}
            />
            <B
              tip="Toggle track"
              i={r > 2 ? (muted.includes(r) ? VolumeX : Volume2) : muted.includes(r) ? EyeOff : Eye}
              onClick={() => toggle(muted, Mute, r)}
            />
          </div>
        ))}
      </div>
      <div className="roll">
        <div ref={timeline} className="lanes" style={{ width: zoom * 100 + '%' }}>
          <div className="ruler" onPointerDown={scrub}>
            {Array.from({ length: 8 * zoom }, (_, i) => (
              <small key={i} style={{ left: (i * 100) / (8 * zoom) + '%' }}>
                {tc((total * i) / (8 * zoom)).slice(3, 8)}
              </small>
            ))}
            {marks.map((t) => (
              <b key={t} style={{ left: (t / total) * 100 + '%' }} />
            ))}
          </div>
          {rows.map(([no, n, color], r) => (
            <div
              key={no}
              style={{ '--c': color }}
              className="lane"
              onPointerDown={scrub}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const m = asset(+e.dataTransfer.getData('media'));
                if (m)
                  add(
                    m,
                    ((e.clientX - e.currentTarget.getBoundingClientRect().left) * total) / e.currentTarget.clientWidth,
                    m.bin === 'Footage' && [1, 2].includes(r) ? r : undefined,
                  );
              }}
            >
              {clips
                .filter((c) => c.row === r)
                .map((c) => (
                  <div
                    className={'clip ' + (c === item ? 'chosen' : '') + (blade ? ' blade' : '')}
                    key={c.key}
                    onPointerDown={(e) => rowChange(e, c)}
                    onDoubleClick={() => jump(c.a + 0.01)}
                    style={{
                      left: (c.a * 100) / total + '%',
                      width: ((c.b - c.a) * 100) / total + '%',
                      opacity: muted.includes(r) ? 0.3 : 1,
                    }}
                  >
                    {r > 2 ? (
                      <Wave />
                    ) : c.id >= 0 ? (
                      <div className="filmstrip">
                        {Array.from({ length: Math.ceil((c.b - c.a) * zoom * 0.68) }, (_, i) => (
                          <div key={i}>
                            <Shot m={asset(c.id)} />
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <span>
                      {c.id < 0 && r === 1 && <Type />}
                      {!r && language === 'English' ? c.en || c.name : c.name}
                    </span>
                    {Object.values(c.keys || {})
                      .filter((t) => t != null)
                      .map((t, i) => (
                        <b key={i} style={{ left: ((t - c.a) * 100) / (c.b - c.a) + '%' }} />
                      ))}
                    <i onPointerDown={(e) => rowChange(e, c, 'a')} />
                    <i onPointerDown={(e) => rowChange(e, c, 'b')} />
                  </div>
                ))}
            </div>
          ))}
          <div className="needle" style={{ left: (time * 100) / total + '%' }}>
            <i onPointerDown={scrub} />
          </div>
        </div>
      </div>
    </div>
  );
  const tools = (
    <div className="line tools">
      <Clapperboard />
      <b>Timeline 01</b>
      <em />
      <B i={MousePointer2} tip="Select" on={!blade} onClick={() => Blade(false)} />
      <B i={Scissors} tip="Blade · B to cut at playhead" on={blade} onClick={() => Blade(!blade)} />
      <B
        i={Copy}
        tip="Duplicate"
        onClick={() => {
          if (item && !locked.includes(item.row)) {
            const c = { ...item, key: uid++, a: item.b, b: item.b * 2 - item.a };
            save([...clips, c]);
            choose(c);
          }
        }}
      />
      <B tip="Remove" i={Trash2} onClick={del} />
      <em />
      <B tip="Snap" i={Magnet} on={snap} onClick={() => Snap(!snap)} />
      <B tip="Add marker · M" i={Flag} onClick={mark} />
      <i />
      <B i={ZoomOut} tip="Zoom out" onClick={() => Z(Math.max(1, zoom - 1))} />
      <input aria-label="Timeline zoom" type="range" min="1" max="5" value={zoom} onChange={(e) => Z(+e.target.value)} />
      <B i={ZoomIn} tip="Zoom in" onClick={() => Z(Math.min(5, zoom + 1))} />
    </div>
  );
  const modes = {
    Audio: (
      <div className="audio-panel">
        {[3, 4].map((r) => (
          <div key={r}>
            <div className="line">
              <b>{rows[r][1]}</b>
              <i />
              <B i={muted.includes(r) ? VolumeX : Volume2} onClick={() => toggle(muted, Mute, r)} />
            </div>
            <div
              className="audio-lane"
              onPointerDown={(e) =>
                jump(((e.clientX - e.currentTarget.getBoundingClientRect().left) * total) / e.currentTarget.clientWidth)
              }
            >
              {clips
                .filter((c) => c.row === r)
                .map((c) => (
                  <button
                    key={c.key}
                    onClick={() => choose(c)}
                    style={{
                      left: (c.a * 100) / total + '%',
                      width: ((c.b - c.a) * 100) / total + '%',
                      color: rows[r][2],
                      opacity: muted.includes(r) ? 0.3 : 1,
                    }}
                  >
                    <Wave />
                  </button>
                ))}
              <i style={{ left: (time * 100) / total + '%' }} />
            </div>
          </div>
        ))}
      </div>
    ),
    Fusion: (
      <div className="nodes">
        {['Source', 'Transform', 'Color', 'Output'].map((n, i) => (
          <article key={n} style={{ borderColor: ['#62b9ee', '#b48eff', '#ec965c', '#61d8ab'][i] }}>
            <strong>{n}</strong>
            <B i={bypass[n] ? EyeOff : Eye} onClick={() => Bypass({ ...bypass, [n]: !bypass[n] })}>
              {bypass[n] ? 'Bypassed' : 'Enabled'}
            </B>
          </article>
        ))}
      </div>
    ),
    Color: (
      <div className="grade">
        {item &&
          grade.map(([n, k, a, b]) => (
            <div key={k}>
              <b>{n}</b>
              <div
                className="wheel"
                onPointerDown={(e) => {
                  let rect = e.currentTarget.getBoundingClientRect(),
                    x = e.clientX - rect.left;
                  remember();
                  const set = (d) => change({ [k]: Math.round(cap((x + d) / rect.width, 0, 1) * (b - a) + a) }, true);
                  set(0);
                  drag(e, set);
                }}
              >
                <i style={{ left: 5 + (90 * (item[k] - a)) / (b - a) + '%' }} />
              </div>
              {field('', k, a, b)}
            </div>
          ))}
      </div>
    ),
    'AI Dub': (
      <div className="dub">
        <div className="line">
          <Languages />
          English
          <ArrowRight />
          Bengali
          <i />
          <B i={Mic2} onClick={() => notify('Mockup only · no AI audio generated')}>
            Preview voice
          </B>
        </div>
        {clips
          .filter((c) => !c.row)
          .map((c) => (
            <button
              key={c.key}
              onClick={() => {
                jump(c.a + 0.05);
                choose(c);
              }}
              className={subtitle === c ? 'on' : ''}
            >
              <code>{tc(c.a)}</code>
              <span>{c.en}</span>
              <span>{c.name}</span>
            </button>
          ))}
      </div>
    ),
    Deliver: (
      <div className="deliver">
        <section>
          <h3>Render settings</h3>
          {select(['YouTube · 1080p', 'Master · ProRes', 'Vertical · Reels', 'Audio · WAV'], preset, Format)}
          <p>
            {name} · {tc(total)}
          </p>
          <button className="primary" onClick={() => Queue([...queue, preset])}>
            Add to queue
          </button>
        </section>
        <section>
          <h3>Render queue · {queue.length}</h3>
          {!queue.length && <p>No jobs yet</p>}
          {queue.map((n, i) => (
            <div key={i} className="line">
              <FileVideo />
              {n}
              <i />
              Mock job
              <B i={X} onClick={() => Queue(queue.filter((_, j) => i !== j))} />
            </div>
          ))}
        </section>
      </div>
    ),
  };
  return (
    <div className={'app ' + page + ' ' + (cinema ? 'cinema' : '')} style={{ '--h': h + 'px' }}>
      <input
        ref={file}
        hidden
        type="file"
        accept="image/*,video/*"
        multiple
        onChange={(e) => {
          let imported = Array.from(e.target.files).map((f) => ({
            id: uid++,
            name: f.name,
            bin: 'Footage',
            dur: 12,
            file: URL.createObjectURL(f),
            video: f.type.startsWith('video'),
          }));
          M([...media, ...imported]);
          Bin('All media');
          Q('');
          Lib('Media Pool');
          e.target.value = '';
        }}
      />
      <header className="line">
        <strong>
          <AudioWaveform />
          DHVANI
        </strong>
        <em />
        <B i={FolderOpen} tip="Import media" onClick={() => file.current.click()} />
        <B i={Save} tip="Save mock timeline" onClick={project} />
        <em />
        <B i={Undo2} tip="Undo" disabled={!past.length} onClick={() => undo()} />
        <B i={Redo2} tip="Redo" disabled={!future.length} onClick={() => undo(true)} />
        <input className="project" aria-label="Project" value={name} onChange={(e) => Name(e.target.value)} />
        <i />
        <B i={Keyboard} tip="Shortcuts" onClick={() => Modal('Keyboard shortcuts')} />
        <B i={Settings2} tip="Project settings" onClick={() => Modal('Project settings')} />
        <button className="primary" onClick={() => go('Deliver')}>
          <Download />
          Export
        </button>
      </header>
      <nav className="line">
        {['Media Pool', 'Effects', 'Titles', 'Captions'].map((n, i) => (
          <B
            key={n}
            on={lib === n}
            i={[PanelsTopLeft, Sparkles, Type, Subtitles][i]}
            onClick={() => {
              Lib(lib === n ? '' : n);
              Q('');
            }}
          >
            {n}
          </B>
        ))}
        <i />
        <B i={Languages} on={page === 'AI Dub'} onClick={() => go('AI Dub')}>
          AI Dub
        </B>
        <em />
        <B i={AudioLines} on={mix} onClick={() => Mix(!mix)}>
          Mixer
        </B>
        <B i={SlidersHorizontal} on={right} onClick={() => R(!right)}>
          Inspector
        </B>
      </nav>
      <main>
        {lib && !cinema && library}
        {dual && !cinema && viewer(true)}
        {viewer(false)}
        {right && !cinema && inspector}
      </main>
      <div className="bottom">
        <div className="handle" onPointerDown={(e) => drag(e, (x, y) => H(cap(h - y, 225, innerHeight * 0.63)))} />
        <div className="editor">
          {modes[page] || (
            <>
              {tools}
              {timelineView}
            </>
          )}
        </div>
        {(mix || page === 'Audio') && (
          <aside className="mix">
            <div className="line">
              <AudioLines />
              <b>Mixer</b>
              <i />
              <B
                i={X}
                onClick={() => {
                  Mix(false);
                  if (page === 'Audio') go('Edit');
                }}
              />
            </div>
            {mixer}
          </aside>
        )}
      </div>
      <footer className="line">
        <span className="status" />
        UI preview <em />
        {res} · 24 fps
        <i />
        <div>
          {pages.map((n, i) => (
            <B
              key={n}
              i={[Film, Clapperboard, Workflow, Palette, AudioLines, Mic2, Rocket][i]}
              on={page === n}
              onClick={() => go(n)}
            >
              {n}
            </B>
          ))}
        </div>
        <i />
        Timeline 01 · {tc(total)}
      </footer>
      {note && <div className="toast">{note}</div>}
      {modal && (
        <div className="shade" onClick={() => Modal('')}>
          <section onClick={(e) => e.stopPropagation()}>
            <div className="line">
              <b>{modal}</b>
              <i />
              <B i={X} onClick={() => Modal('')} />
            </div>
            {modal === 'Project settings' ? (
              <div className="fields">
                <input value={name} onChange={(e) => Name(e.target.value)} />
                {select(['1920 × 1080', '3840 × 2160', '1280 × 720'], res, Res)}
                <B i={Check} onClick={() => Modal('')}>
                  Done
                </B>
              </div>
            ) : (
              <p>
                Space · Play / pause
                <br />B · Split selected clip
                <br />F · Cinema viewer
                <br />M · Marker
                <br />← → · Step frame
                <br />
                Ctrl Z / Y · Undo / redo
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
