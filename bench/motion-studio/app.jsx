import React, { useState as state, useRef as ref, useEffect as effect, useLayoutEffect as layout, useMemo as memo } from 'react';
import { createRoot } from 'react-dom/client';
import {
  RefreshCw,
  AudioWaveform,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  PanelLeft,
  PanelRight,
  Undo2,
  Redo2,
  Upload,
  Download,
  Save,
  FolderOpen,
  Folder,
  Check,
  Film,
  Layers,
  Box,
  Orbit,
  Sparkles,
  Workflow,
  Palette,
  Monitor,
  SlidersHorizontal,
  History,
  Search,
  Grid2X2,
  List,
  Type,
  Sun,
  Music2,
  Image,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Repeat2,
  Volume2,
  VolumeX,
  Maximize,
  ScanLine,
  MousePointer2,
  Move,
  Magnet,
  Scissors,
  Trash2,
  Copy,
  Plus,
  Minus,
  Lock,
  LockOpen,
  Eye,
  EyeOff,
  Diamond,
  RotateCcw,
  Link2,
  Unlink,
  ChartSpline,
  Settings2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Camera,
  X,
  Keyboard,
  FileUp,
  Flame,
  ZoomIn,
  ZoomOut,
  SquareDashed,
  GitFork,
  PenTool,
  Lightbulb,
  Clock3,
  GripVertical,
  MousePointerClick,
  PanelBottom,
  Grid3X3,
  MoreHorizontal,
  Star,
} from 'lucide-react';
import {
  layer,
  initial,
  plate,
  looks,
  menu,
  preset,
  preview,
  srcOf,
  tint,
  clamp,
  tc,
  rand,
  bez,
  at,
  values,
  draw,
  duration as D,
  fps,
} from './scene.js';
const types = { title: Type, particles: Sparkles, light: Sun, image: Image, audio: AudioWaveform },
  cats = [Box, Type, Sparkles, Sun, Music2];
const tcFrame = (t) => Math.round(t * 30) / 30;
const round = (n) => Math.round(n * 100) / 100;
const stop = (e) => e.stopPropagation();
function drag(e, move, up = () => {}) {
  e.stopPropagation();
  e.preventDefault();
  let x = e.clientX,
    y = e.clientY;
  const run = (ev) => move(ev.clientX - x, ev.clientY - y, ev);
  const end = (ev) => {
    window.removeEventListener('pointermove', run);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    up(ev);
  };
  window.addEventListener('pointermove', run);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
const B = ({ i: I, label, children, on, cls = '', ...p }) => (
  <button title={label} aria-label={label} className={cls + (on ? ' on' : '')} {...p}>
    {I && <I />}
    {children}
  </button>
);
const pick = (items, choice, update) => (
  <select value={choice} onChange={(e) => update(e.target.value)}>
    {items.map((a) => (
      <option key={a}>{a}</option>
    ))}
  </select>
);
function Section({ title, children, reset, closed = false }) {
  const [show, set] = state(!closed);
  return (
    <section>
      <div className="section">
        <B onClick={() => set(!show)} i={show ? ChevronDown : ChevronRight} label={title}>
          {title}
        </B>
        <span />
        {reset && <B label={'Reset ' + title} i={RotateCcw} onClick={reset} />}
      </div>
      {show && <div className="fields">{children}</div>}
    </section>
  );
}
function Tile({ cat, name, active, choose, list }) {
  const r = ref();
  const [hover, h] = state(false);
  effect(() => {
    let id;
    let start = performance.now();
    function paint(t) {
      preview(r.current, cat, name, hover ? (t - start) / 1000 + 0.3 : 1.3);
      if (hover) id = requestAnimationFrame(paint);
    }
    paint(start);
    return () => cancelAnimationFrame(id);
  }, [cat, name, hover]);
  return (
    <button
      className={'tile ' + (active ? 'active' : '')}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ cat, name }))}
      onMouseEnter={() => h(true)}
      onMouseLeave={() => h(false)}
      onClick={choose}
      title={name + ' · Click to apply or drag to the viewer'}
    >
      <canvas width="304" height="171" ref={r} />
      <span>{name}</span>
      {hover && <Plus className="add" />}
    </button>
  );
}
function Num({ value, change, min = -2000, max = 2000, step = 1, unit = '', prefix, record, disabled }) {
  const [s, set] = state(null);
  return (
    <div
      className="num"
      title="Drag horizontally or type a number"
      onPointerDown={(e) => {
        if (disabled || (e.target.tagName === 'INPUT' && document.activeElement === e.target)) return;
        let moved = false;
        drag(
          e,
          (dx) => {
            if (!dx) return;
            if (!moved) record();
            moved = true;
            change(round(clamp(value + dx * step, min, max)), true);
          },
          () => {
            if (!moved) e.target.closest('.num')?.querySelector('input')?.select();
          },
        );
      }}
    >
      {prefix && <em>{prefix}</em>}
      <input
        disabled={disabled}
        value={s ?? round(value)}
        onFocus={(e) => {
          set(String(round(value)));
          e.target.select();
        }}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur();
        }}
        onBlur={() => {
          if (s !== null && s !== '' && Number.isFinite(+s) && +s !== round(value)) change(clamp(+s, min, max));
          set(null);
        }}
      />
      {unit && <small>{unit}</small>}
    </div>
  );
}
function Wave({ color, offset = 0 }) {
  const bars = memo(
    () =>
      Array.from({ length: 640 }, (_, i) => {
        const j = i + offset;
        const a = 0.1 + 0.9 * Math.pow(Math.abs(Math.sin(j * 0.042) * 0.66 + Math.cos(j * 0.11) * 0.32), 0.6);
        const v = (0.12 + 0.88 * rand(j * 2.12)) * a;
        return 'M' + i + ' ' + (20 - v * 20) + 'v' + v * 40;
      }).join(''),
    [offset],
  );
  return (
    <svg className="wave" viewBox="0 0 640 40" preserveAspectRatio="none">
      <path strokeWidth=".8" stroke={color} d={bars} />
    </svg>
  );
}
const defaults = { x: 0, y: 0, scale: 100, rot: 0, ry: 0, rx: 0, opacity: 100 };
function App() {
  const [doc, setDoc] = state(initial),
    [sel, select] = state(1),
    [t, T] = state(3.4),
    [play, P] = state(false),
    [loop, Loop] = state(true),
    [mute, Mute] = state(false),
    [mode, Mode] = state('Motion'),
    [lib, Lib] = state('Effects'),
    [cat, Cat] = state('3D Text'),
    [right, Right] = state('Inspector'),
    [prop, Prop] = state('scale'),
    [sub, Sub] = state('Text'),
    [zoom, Z] = state('Fit'),
    [guide, G] = state(false),
    [snap, Snap] = state(true),
    [query, Q] = state(''),
    [list, ListView] = state(false),
    [full, Full] = state(false),
    [split, Split] = state(false),
    [panelH, H] = state(Math.max(240, Math.min(340, innerHeight * 0.356))),
    [leftW, LW] = state(302),
    [rightW, RW] = state(304),
    [tlZoom, TZ] = state(1),
    [modal, Modal] = state(''),
    [note, Note] = state(''),
    [quality, Quality] = state('Full'),
    [format, F] = state('WebM video'),
    [res, R] = state(1280),
    [rendering, Render] = state(false),
    [move, MoveTool] = state(true),
    [markers, M] = state([2, 7.5]),
    [stack, Stack] = state({ past: [], future: [] }),
    [nodes, Nodes] = state({}),
    [linked, Link] = state(true);
  const canvas = ref(),
    viewer = ref(),
    ruler = ref(),
    input = ref(),
    load = ref(),
    next = ref(10),
    present = ref(doc),
    time = ref(t),
    timer = ref(),
    sound = ref(),
    recorder = ref(),
    pending = ref(false),
    stage = ref(),
    scroll = ref();
  present.current = doc;
  time.current = t;
  const item = doc.layers.find((a) => a.id === sel) || doc.layers[0],
    v = values(item, t),
    keys = item.keys[prop] || [],
    title = item.type === 'title';
  const buttons = doc.layers.filter((a) => a.type === 'audio' && a.enabled);
  const say = (s) => {
    Note(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => Note(''), 2400);
  };
  function choose(a) {
    select(a.id);
    Prop(a.type === 'audio' ? 'opacity' : 'scale');
    Sub(a.type === 'title' ? 'Text' : 'Settings');
    if (!right || right === 'History') Right('Inspector');
  }
  const remember = (label = 'Edit property') => {
    const d = present.current;
    Stack((s) => ({ past: [...s.past.slice(-48), { d, label }], future: [] }));
  };
  function set(d) {
    present.current = d;
    setDoc(d);
  }
  function update(o, label, live = false) {
    if (!live) remember(label);
    set({ ...present.current, ...o });
  }
  function undo(redo = false) {
    const from = redo ? 'future' : 'past',
      to = redo ? 'past' : 'future',
      last = stack[from].at(-1);
    if (!last) return;
    Stack({ ...stack, [from]: stack[from].slice(0, -1), [to]: [...stack[to], { d: doc, label: last.label }] });
    set(last.d);
    P(false);
  }
  function patch(id, o, live = false, label = 'Adjust layer') {
    const current = present.current;
    update({ layers: current.layers.map((l) => (l.id === id ? { ...l, ...o } : l)) }, label, live);
  }
  function change(k, val, live = false) {
    if (item.locked) return say('Unlock this layer to edit');
    const l = present.current.layers.find((a) => a.id === item.id),
      ks = l.keys[k];
    if (typeof val === 'number') Prop(k);
    if (ks?.length) {
      const arr = ks.filter((a) => Math.abs(a[0] - time.current) > 0.0167);
      arr.push([time.current, val]);
      patch(item.id, { keys: { ...l.keys, [k]: arr.sort((a, b) => a[0] - b[0]) } }, live, 'Keyframe · ' + k);
    } else patch(item.id, { [k]: val }, live, 'Change ' + k);
  }
  function toggleKey(k) {
    if (item.locked) return;
    Prop(k);
    P(false);
    const ks = item.keys[k] || [],
      current = ks.find((a) => Math.abs(a[0] - t) < 0.0167),
      arr = current ? ks.filter((a) => a !== current) : [...ks, [t, v[k]]].sort((a, b) => a[0] - b[0]);
    patch(item.id, { keys: { ...item.keys, [k]: arr }, [k]: v[k] }, false, current ? 'Remove keyframe' : 'Add keyframe');
  }
  function add(l) {
    update({ layers: l.type === 'image' || l.type === 'audio' ? [...doc.layers, l] : [l, ...doc.layers] }, 'Add ' + l.name);
    choose(l);
  }
  function remove() {
    if (item.locked || doc.layers.length < 2) return say('Keep one unlocked layer');
    const layers = doc.layers.filter((a) => a !== item);
    update({ layers }, 'Remove layer');
    choose(layers[0]);
  }
  function duplicate() {
    add({ ...structuredClone(item), id: next.current++, locked: false, name: item.name + ' copy', x: item.x + 30, y: item.y + 40 });
  }
  function cut() {
    if (item.locked || t <= item.start + 0.05 || t >= item.end - 0.05) return say('Move the playhead inside the selected clip');
    const other = { ...structuredClone(item), id: next.current++, name: item.name + ' B', start: t };
    update({ layers: doc.layers.flatMap((a) => (a !== item ? [a] : [{ ...item, end: t }, other])) }, 'Split clip');
    choose(other);
  }
  function apply(c, n) {
    const l = preset(c, n, next.current++);
    if (l.type === item.type && l.type !== 'audio' && !item.locked) {
      const { type, id, name, text, x, y, start, end, keys, enabled, locked, nodes, scale, opacity, rot, rx, ry, ease, ...style } = l;
      patch(item.id, { ...style, ...(type === 'title' ? { size: v.size } : { name: n }) }, false, 'Apply ' + n);
    } else add(l);
    say(n + ' applied');
  }
  function drop(e) {
    e.preventDefault();
    try {
      const { cat, name } = JSON.parse(e.dataTransfer.getData('text/plain'));
      if (menu[cat]?.includes(name)) apply(cat, name);
    } catch {}
  }
  function seek(x) {
    P(false);
    T(clamp(tcFrame(x), 0, D - 1 / 30));
  }
  function setupAudio() {
    if (!window.AudioContext) return;
    if (!sound.current) {
      const a = new AudioContext(),
        gain = a.createGain(),
        out = a.createMediaStreamDestination();
      gain.gain.value = 0;
      gain.connect(a.destination);
      gain.connect(out);
      const os = [110, 164.81, 220.3, 277.18].map((f, i) => {
        const o = a.createOscillator(),
          g = a.createGain();
        o.frequency.value = f;
        g.gain.value = 0.14 / (1 + i);
        o.connect(g);
        g.connect(gain);
        o.start();
        return o;
      });
      sound.current = { a, gain, out, os };
    }
    sound.current.a.resume();
  }
  function toggle() {
    setupAudio();
    if (t >= D - 0.04) T(0);
    P(!play);
  }
  effect(() => {
    if (!sound.current) return;
    const { a, gain, os } = sound.current;
    const l = buttons.find((l) => t >= l.start && t < l.end);
    const weight = l ? at(l, 'opacity', t) / 100 : 0;
    const f = { 'Low Pulse': 65.41, 'Deep Space': 82.41, Shimmer: 196 }[l?.name] || 110;
    os.forEach((o, i) => o.frequency.setTargetAtTime(f * [1, 1.498, 2.002, 2.52][i], a.currentTime, 0.07));
    gain.gain.setTargetAtTime(
      play && !mute ? weight * (0.65 + 0.28 * Math.sin(t * (l?.name === 'Low Pulse' ? 12 : 2))) : 0,
      a.currentTime,
      0.04,
    );
  }, [play, t, mute, doc]);
  effect(() => {
    if (!play) return;
    let id,
      origin = performance.now() - time.current * 1000,
      prev = -1;
    function frame(now) {
      let n = (now - origin) / 1000;
      if (n >= D) {
        if (rendering) {
          recorder.current?.stop();
          P(false);
          T(D - 1 / 30);
          return;
        }
        if (!loop) {
          T(D - 1 / 30);
          P(false);
          return;
        }
        origin = now;
        n = 0;
      }
      if (Math.floor(n * fps) !== prev) {
        prev = Math.floor(n * fps);
        T(prev / fps);
      }
      id = requestAnimationFrame(frame);
    }
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [play, loop, rendering]);
  layout(() => {
    const el = canvas.current;
    const paint = () => draw(el, doc, t, !rendering && guide);
    paint();
    if (!plate.complete) plate.onload = paint;
    const list = doc.layers.filter((a) => a.src && a.src !== 'summit');
    if (list.length) {
      let id = setTimeout(paint, 180);
      return () => clearTimeout(id);
    }
  }, [doc, t, quality, guide, rendering, res, mode, full]);
  function save(url, name) {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function project() {
    save(URL.createObjectURL(new Blob([JSON.stringify({ dhvaniPrototype: 1, doc })], { type: 'application/json' })), doc.name + '.json');
    say('Project downloaded');
  }
  function exportNow() {
    P(false);
    Modal('');
    if (format === 'Project JSON') return project();
    if (format === 'PNG frame') {
      const c = document.createElement('canvas');
      c.width = res;
      c.height = (res * 9) / 16;
      draw(c, doc, t);
      return save(c.toDataURL(), doc.name + '.png');
    }
    if (!window.MediaRecorder || !canvas.current.captureStream) return say('Video recording requires Chrome or Edge');
    setupAudio();
    T(0);
    Render(true);
    pending.current = false;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          const stream = canvas.current.captureStream(fps);
          if (sound.current && !mute) stream.addTrack(sound.current.out.stream.getAudioTracks()[0]);
          let chunks = [];
          const r = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 8000000 });
          recorder.current = r;
          r.ondataavailable = (e) => chunks.push(e.data);
          r.onstop = () => {
            stream.getVideoTracks().forEach((a) => a.stop());
            if (!pending.current) save(URL.createObjectURL(new Blob(chunks, { type: 'video/webm' })), doc.name + '.webm');
            Render(false);
            P(false);
          };
          r.start();
          P(true);
        } catch {
          Render(false);
          say('WebM unavailable in this browser');
        }
      }),
    );
  }
  effect(() => {
    function press(e) {
      if (e.target.closest('input,textarea,select,[contenteditable]') || rendering) return;
      if (e.key === 'Escape') {
        Modal('');
        Full(false);
        return;
      }
      if (modal) return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggle();
      }
      if (e.key === 'ArrowRight') seek(t + 1 / 30);
      if (e.key === 'ArrowLeft') seek(t - 1 / 30);
      if (e.key === 'Delete') remove();
      if (e.key === 'Home') seek(0);
      if (e.key === 'End') seek(D);
      if (e.ctrlKey || e.metaKey) {
        if (['s', 'd', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
        if (e.key === 's') project();
        if (e.key === 'd') duplicate();
        if (e.key.toLowerCase() === 'z') undo(e.shiftKey);
        if (e.key === 'y') undo(true);
        return;
      }
      if (e.key === 'm') M([...markers, t]);
      if (e.key === 'b') cut();
      if (e.key === 'f') Full(!full);
      if (e.key === 'k') toggleKey(prop);
      if (e.key === '?') Modal('Shortcuts');
    }
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  });
  const keyBtn = (k) => (
    <B
      i={Diamond}
      label={'Toggle ' + k + ' keyframe'}
      cls={'diamond ' + (item.keys[k]?.length ? 'keyed' : '')}
      on={item.keys[k]?.some((p) => Math.abs(p[0] - t) < 0.0167)}
      onClick={() => toggleKey(k)}
    />
  );
  function numeric(k, label, min, max, unit = '', step = 1) {
    return (
      <div className={'field ' + (prop === k ? 'focus' : '')} key={k}>
        <label onClick={() => Prop(k)}>{label}</label>
        <input
          aria-label={label}
          disabled={item.locked}
          type="range"
          min={min}
          max={max}
          step={step}
          value={v[k]}
          style={{ '--p': ((v[k] - min) / (max - min)) * 100 + '%' }}
          onPointerDown={() => remember('Adjust ' + label)}
          onChange={(e) => change(k, +e.target.value, true)}
        />
        <Num
          {...{ min, max, unit, step }}
          disabled={item.locked}
          value={v[k]}
          change={(n, live) => change(k, n, live)}
          record={() => remember(label)}
        />
        {keyBtn(k)}
      </div>
    );
  }
  function color() {
    return (
      <div className="field">
        <label>Color</label>
        <div className="swatch">
          <input
            type="color"
            value={v.color}
            onPointerDown={() => remember('Color')}
            onChange={(e) => change('color', e.target.value, true)}
          />
          {v.color.toUpperCase()}
        </div>
      </div>
    );
  }
  function setting(k, label, a, b) {
    return (
      <div className="field" key={k}>
        <label>{label}</label>
        <input
          type="range"
          min={a}
          max={b}
          style={{ '--p': ((doc[k] - a) / (b - a)) * 100 + '%' }}
          value={doc[k]}
          onPointerDown={() => remember(label)}
          onChange={(e) => update({ [k]: +e.target.value }, label, true)}
        />
        <Num min={a} max={b} value={doc[k]} change={(n, live) => update({ [k]: n }, label, live)} record={() => remember(label)} />
      </div>
    );
  }
  const transform = (
    <Section title="Transform" reset={() => patch(item.id, { ...defaults, keys: {} })}>
      <div className="field">
        <label>Position</label>
        {['x', 'y'].map((k) => (
          <Num key={k} prefix={k.toUpperCase()} value={v[k]} change={(n, b) => change(k, n, b)} record={() => remember('Move')} />
        ))}
        {keyBtn('x')}
      </div>
      {numeric('scale', 'Scale', 1, 250, '%')}
      {numeric('rot', 'Rotation', -180, 180, '°')}
      {numeric('opacity', 'Opacity', 0, 100, '%')}
    </Section>
  );
  const inspector = (
    <>
      <div className="insTitle">
        {React.createElement(types[item.type])}
        <input value={item.name} onFocus={() => remember('Rename')} onChange={(e) => patch(item.id, { name: e.target.value }, true)} />
        <B
          label={item.locked ? 'Unlock' : 'Lock'}
          i={item.locked ? Lock : LockOpen}
          onClick={() => patch(item.id, { locked: !item.locked })}
        />
      </div>
      {title && (
        <div className="insTabs">
          {['Text', '3D', 'Lighting', 'Settings'].map((a) => (
            <B key={a} on={sub === a} onClick={() => Sub(a)}>
              {a}
            </B>
          ))}
        </div>
      )}
      <div className={'scroll ' + (item.locked ? 'frozen' : '')}>
        {title && sub === 'Text' && (
          <Section title="Text" reset={() => patch(item.id, { font: 'Arial', tracking: 18, size: 186, weight: 'Bold', color: '#ffd588' })}>
            <textarea
              aria-label="Title text"
              rows="2"
              value={item.text}
              onFocus={() => remember('Edit text')}
              onChange={(e) => patch(item.id, { text: e.target.value, name: e.target.value.slice(0, 28) || 'Title' }, true)}
            />
            <div className="field">
              <label>Font</label>
              {pick(['Arial', 'Georgia', 'Impact', 'Verdana', 'Consolas', 'Segoe UI', 'Trebuchet MS'], v.font, (n) => change('font', n))}
            </div>
            <div className="field">
              <label>Style</label>
              {pick(['Light', 'Regular', 'Bold', 'Black'], v.weight, (n) => change('weight', n))}
              <div className="group">
                {[AlignLeft, AlignCenter, AlignRight].map((I, i) => (
                  <B
                    key={i}
                    i={I}
                    label={['left', 'center', 'right'][i]}
                    on={v.align === ['left', 'center', 'right'][i]}
                    onClick={() => change('align', ['left', 'center', 'right'][i])}
                  />
                ))}
              </div>
            </div>
            {numeric('size', 'Size', 12, 340)}
            {numeric('tracking', 'Tracking', -20, 100)}
            {color()}
          </Section>
        )}
        {title && sub === '3D' && (
          <Section title="Geometry" reset={() => patch(item.id, { depth: 13, bevel: 3, rx: 0, ry: 0 })}>
            {numeric('depth', 'Extrusion', 0, 70, 'px')}
            {numeric('bevel', 'Bevel', 0, 14, 'px', 0.5)}
            {numeric('rx', 'Rotate X', -85, 85, '°')}
            {numeric('ry', 'Rotate Y', -85, 85, '°')}
            {color()}
          </Section>
        )}
        {title && sub === 'Lighting' && (
          <Section title="Surface">
            {numeric('shine', 'Reflection', 0, 100, '%')}
            {numeric('glow', 'Glow', 0, 100, '%')}
            {color()}
          </Section>
        )}
        {v.type === 'particles' && (
          <Section title="Emitter">
            {numeric('count', 'Amount', 1, 450)}
            {numeric('speed', 'Speed', 0, 200)}
            {numeric('radius', 'Size', 1, 24)}
            {color()}
          </Section>
        )}
        {v.type === 'light' && <Section title="Light">{color()}</Section>}
        {v.type === 'audio' ? (
          <Section title="Mixer">
            {numeric('opacity', 'Volume', 0, 100, '%')}
            <B i={mute ? VolumeX : Volume2} onClick={() => Mute(!mute)}>
              {mute ? 'Unmute' : 'Mute'} soundtrack
            </B>
          </Section>
        ) : (
          transform
        )}
        {title && sub === 'Text' && (
          <Section title="Material">
            <div className="field">
              <label>Finish</label>
              {pick(looks.map((a) => a[0]).concat(menu.Titles), v.style, (n) =>
                apply(looks.some((a) => a[0] === n) ? '3D Text' : 'Titles', n),
              )}
            </div>
            {numeric('depth', 'Extrusion', 0, 70)}
            {numeric('bevel', 'Bevel', 0, 14, '', 0.5)}
          </Section>
        )}
        {item.type === 'image' && (
          <Section title="Image controls" reset={() => update({ exposure: 0, saturation: 100, warmth: 0, contrast: 100 }, 'Reset grade')}>
            {setting('exposure', 'Exposure', -80, 80)}
            {setting('contrast', 'Contrast', 20, 180)}
            {setting('saturation', 'Saturation', 0, 200)}
            {setting('warmth', 'Tint', -100, 100)}
          </Section>
        )}
        <Section title="Animation" closed>
          <div className="field">
            <label>Ease</label>
            {pick(['Custom', 'Linear', 'Smooth', 'Fast out'], 'Custom', (n) => {
              if (n !== 'Custom')
                patch(item.id, { ease: { Linear: [0, 0, 1, 1], Smooth: [0.42, 0, 0.58, 1], 'Fast out': [0.1, 0.85, 0.2, 1] }[n] });
            })}
          </div>
          <B i={ChartSpline} onClick={() => Mode('Curves')}>
            Edit curves
          </B>
        </Section>
      </div>
    </>
  );
  function slide(e, l, edge) {
    if (l.locked) return;
    choose(l);
    P(false);
    const width = ruler.current.offsetWidth;
    let edited = false;
    drag(e, (dx) => {
      if (!dx) return;
      if (!edited) remember('Trim / move clip');
      edited = true;
      let delta = tcFrame((dx / width) * D),
        start = l.start,
        end = l.end;
      const snapTo = (x) => {
        const target = [0, D, t, ...markers, ...doc.layers.filter((z) => z !== l).flatMap((z) => [z.start, z.end])].find(
          (y) => Math.abs(x - y) < (D * 7) / width,
        );
        return snap && target != null ? target : x;
      };
      if (edge === 'left') start = clamp(snapTo(start + delta), 0, end - 0.15);
      else if (edge === 'right') end = clamp(snapTo(end + delta), start + 0.15, D);
      else {
        start = clamp(snapTo(start + delta), 0, D - (l.end - l.start));
        end = start + l.end - l.start;
      }
      const keys = edge
        ? l.keys
        : Object.fromEntries(Object.entries(l.keys).map(([k, arr]) => [k, arr.map(([u, a]) => [u + start - l.start, a])]));
      patch(l.id, { start, end, keys }, true);
    });
  }
  const pct = (n) => (n / D) * 100 + '%';
  function scrub(e) {
    const b = ruler.current.getBoundingClientRect();
    const go = (x) => seek(((x - b.left) / b.width) * D);
    go(e.clientX);
    drag(e, (_, y, ev) => go(ev.clientX));
  }
  function moveKey(e, l, u, k) {
    const w = ruler.current.offsetWidth,
      arr = l.keys[k];
    let changed = false;
    P(false);
    const index = arr.findIndex((a) => a[0] === u);
    drag(
      e,
      (dx) => {
        if (Math.abs(dx) < 1) return;
        if (!changed) remember('Move keyframe');
        changed = true;
        const nextTime = clamp(
          tcFrame(u + (dx / w) * D),
          Math.max(l.start, (arr[index - 1]?.[0] ?? -1) + 1 / 30),
          Math.min(l.end, (arr[index + 1]?.[0] ?? D + 1) - 1 / 30),
        );
        patch(l.id, { keys: { ...l.keys, [k]: arr.map(([x, v]) => [x === u ? nextTime : x, v]) } }, true);
        T(nextTime);
      },
      () => {
        if (!changed) {
          choose(l);
          Prop(k);
          seek(u);
        }
      },
    );
  }
  const tracks = (
    <div className="tracks">
      <div className="headers" style={{ width: leftW }}>
        <div className="readout">
          {tc(t)}
          <small>30 fps</small>
        </div>
        {doc.layers.map((l, i) => (
          <div
            key={l.id}
            className={'trackName ' + (item === l ? 'hot' : '')}
            style={{ '--col': tint[l.type] }}
            onClick={() => choose(l)}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('idx', i + '')}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const idx = e.dataTransfer.getData('idx');
              if (!idx) return;
              const a = doc.layers.slice();
              a.splice(i, 0, a.splice(+idx, 1)[0]);
              update({ layers: a }, 'Reorder layers');
            }}
          >
            <span className="badge">{l.type === 'audio' ? 'A1' : 'V' + doc.layers.slice(i).filter((a) => a.type !== 'audio').length}</span>
            {React.createElement(types[l.type])}
            <strong>{l.name}</strong>
            <B
              i={l.locked ? Lock : LockOpen}
              on={l.locked}
              label="Lock track"
              onClick={(e) => {
                stop(e);
                patch(l.id, { locked: !l.locked }, false, 'Lock track');
              }}
            />
            <B
              i={l.type === 'audio' ? (l.enabled ? Volume2 : VolumeX) : l.enabled ? Eye : EyeOff}
              label="Toggle track"
              onClick={(e) => {
                stop(e);
                patch(l.id, { enabled: !l.enabled }, false, 'Toggle track');
              }}
            />
          </div>
        ))}
      </div>
      <div className="roll" ref={scroll}>
        <div className="lanes" style={{ width: tlZoom * 100 + '%' }}>
          <div ref={ruler} className="ruler" onPointerDown={scrub}>
            {Array.from({ length: 12 * tlZoom }, (_, i) => (
              <small key={i} style={{ left: pct(i / tlZoom) }}>
                {tc(i / tlZoom).slice(3, tlZoom === 1 ? 8 : 11)}
              </small>
            ))}
            {markers.map((m, i) => (
              <i
                title="Go to marker · Right-click to remove"
                key={i}
                onPointerDown={(e) => {
                  stop(e);
                  seek(m);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  M(markers.filter((a) => a !== m));
                }}
                style={{ left: pct(m) }}
              />
            ))}
          </div>
          <div className="needle" style={{ left: pct(t) }}>
            <i onPointerDown={scrub} />
          </div>
          {doc.layers.map((l, i) => {
            const k = item.id === l.id ? prop : 'scale';
            return (
              <div className="lane" key={l.id} onPointerDown={scrub}>
                <div
                  title={l.name + ' · Drag clip to move, drag edges to trim'}
                  onDoubleClick={(e) => {
                    stop(e);
                    seek(l.start);
                  }}
                  className={'clip ' + l.type + (l === item ? ' chosen' : '')}
                  style={{ '--col': tint[l.type], opacity: l.enabled ? 1 : 0.32, left: pct(l.start), width: pct(l.end - l.start) }}
                  onPointerDown={(e) => slide(e, l)}
                >
                  {l.type === 'audio' && <Wave color="#6de4be" offset={l.name.length} />}
                  {l.type === 'image' && <div className="strip" style={{ backgroundImage: 'url(' + srcOf(l) + ')' }} />}
                  {l.type === 'particles' && <div className="dots" />}
                  <span>
                    {React.createElement(types[l.type])}
                    {l.name}
                  </span>
                  <div className="trim left" onPointerDown={(e) => slide(e, l, 'left')} />
                  <div className="trim right" onPointerDown={(e) => slide(e, l, 'right')} />
                  {(l.keys[k] || [])
                    .filter(([x]) => x >= l.start && x <= l.end)
                    .map(([x], j) => (
                      <b
                        key={j}
                        title={'Move ' + k + ' key'}
                        onPointerDown={(e) => moveKey(e, l, x, k)}
                        className={Math.abs(x - t) < 0.01 ? 'active' : ''}
                        style={{ left: ((x - l.start) / (l.end - l.start)) * 100 + '%' }}
                      />
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
  const curve = (
    <div className="curves">
      <div style={{ width: leftW }}>
        <h4>{item.name}</h4>
        {['scale', 'opacity', 'x', 'y', 'rot'].map((k) => (
          <B key={k} i={Diamond} on={prop === k} onClick={() => Prop(k)}>
            {k} · {item.keys[k]?.length || 0} keys
          </B>
        ))}
      </div>
      <svg className="graph" viewBox="0 0 600 210" preserveAspectRatio="none">
        <path d="M40 180L560 30" stroke="#707078" strokeDasharray="5 5" />
        <polyline
          fill="none"
          stroke="#ff795d"
          strokeWidth="3"
          points={Array.from({ length: 101 }, (_, i) => [40 + i * 5.2, 180 - bez(i / 100, v.ease) * 150].join(',')).join(' ')}
        />
        {[0, 2].map((i) => {
          const cx = 40 + v.ease[i] * 520,
            cy = 180 - v.ease[i + 1] * 150;
          return (
            <g key={i}>
              <line stroke="#aaa" x1={i ? 560 : 40} y1={i ? 30 : 180} x2={cx} y2={cy} />
              <circle
                r="7"
                cx={cx}
                cy={cy}
                fill="#ff9b73"
                cursor="move"
                onPointerDown={(e) => {
                  const b = e.currentTarget.ownerSVGElement.getBoundingClientRect();
                  remember('Edit curve');
                  drag(e, (dx, dy) => {
                    const a = v.ease.slice();
                    a[i] = clamp(a[i] + ((dx / b.width) * 600) / 520, 0, 1);
                    a[i + 1] = clamp(a[i + 1] - ((dy / b.height) * 210) / 150, -0.15, 1.15);
                    patch(item.id, { ease: a }, true);
                  });
                }}
              />
            </g>
          );
        })}
      </svg>
      <div>
        <h4>Layer easing</h4>
        {Object.entries({
          Linear: [0, 0, 1, 1],
          Smooth: [0.42, 0, 0.58, 1],
          'Ease in': [0.6, 0, 1, 1],
          'Ease out': [0.1, 0.8, 0.2, 1],
        }).map(([n, x]) => (
          <B key={n} i={ChartSpline} onClick={() => change('ease', x)}>
            {n}
          </B>
        ))}
      </div>
    </div>
  );
  const stages = ['Source', 'Transform', 'Material', 'Output'],
    pos = (i) => nodes[i] || [15 + i * 23, i % 2 ? 60 : 37];
  const graph = (
    <div className="nodegrid">
      <svg viewBox="0 0 1000 200" preserveAspectRatio="none">
        {stages.slice(1).map((_, i) => {
          const a = pos(i),
            b = pos(i + 1);
          return (
            <path
              key={i}
              stroke={item.nodes[stages[i]] ? '#555' : '#e3ab7f'}
              strokeWidth="2"
              fill="none"
              d={
                'M' +
                a[0] * 10 +
                ' ' +
                a[1] * 2 +
                ' C' +
                (a[0] * 10 + 135) +
                ' ' +
                a[1] * 2 +
                ' ' +
                (b[0] * 10 - 135) +
                ' ' +
                b[1] * 2 +
                ' ' +
                b[0] * 10 +
                ' ' +
                b[1] * 2
              }
            />
          );
        })}
      </svg>
      {stages.map((n, i) => (
        <div
          key={n}
          className={'node ' + (item.nodes[n] ? 'bypass' : '')}
          style={{ left: pos(i)[0] + '%', top: pos(i)[1] + '%', borderTopColor: ['#5eb6fb', '#ae89ed', '#fc9d51', '#60d3b3'][i] }}
          onPointerDown={(e) => {
            const b = e.currentTarget.parentElement.getBoundingClientRect(),
              a = pos(i);
            drag(e, (dx, dy) =>
              Nodes({ ...nodes, [i]: [clamp(a[0] + (100 * dx) / b.width, 8, 92), clamp(a[1] + (100 * dy) / b.height, 22, 78)] }),
            );
          }}
        >
          <strong>
            {React.createElement([Layers, Move, Palette, Monitor][i])}
            {n}
          </strong>
          <B
            i={item.nodes[n] ? EyeOff : Eye}
            label="Bypass node"
            onPointerDown={stop}
            onClick={() => change('nodes', { ...item.nodes, [n]: !item.nodes[n] })}
          >
            {item.nodes[n] ? 'Bypassed' : 'Enabled'}
          </B>
        </div>
      ))}
      <small>Drag nodes to arrange · Click the eye to bypass</small>
    </div>
  );
  const colorGrade = (
    <div className="grading">
      {[
        ['exposure', 'Exposure', -80, 80],
        ['contrast', 'Contrast', 20, 180],
        ['saturation', 'Saturation', 0, 200],
        ['warmth', 'Tint', -100, 100],
      ].map(([k, label, a, b]) => (
        <div key={k}>
          <h4>{label}</h4>
          <div
            className="wheel"
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              remember(label);
              const go = (ev) => update({ [k]: round(a + clamp((ev.clientX - r.left) / r.width, 0, 1) * (b - a)) }, label, true);
              go(e);
              drag(e, (dx, dy, ev) => go(ev));
            }}
          >
            <i style={{ left: 4 + (92 * (doc[k] - a)) / (b - a) + '%' }} />
          </div>
          {setting(k, '', a, b)}
        </div>
      ))}
    </div>
  );
  const W = rendering ? res : quality === 'Full' ? 1280 : 640;
  const z = zoom === 'Fit' ? 1 : parseInt(zoom) / 100;
  const switchMode = (m) => {
    Mode(m);
    if (m === 'Edit') Lib('Media');
    if (m === 'Motion') Lib('Effects');
  };
  return (
    <div
      className={'app ' + (full ? 'cinema' : '')}
      style={{ '--left': leftW + 'px', '--right': rightW + 'px', '--bottom': panelH + 'px' }}
    >
      <header>
        <div className="brand">
          <AudioWaveform />
          DHVANI
        </div>
        <i className="divider" />
        <B i={FolderOpen} label="Open saved project" onClick={() => load.current.click()} />
        <input
          className="project"
          aria-label="Project name"
          value={doc.name}
          onFocus={() => remember('Rename project')}
          onChange={(e) => update({ name: e.target.value }, 'Rename', true)}
        />
        <input
          type="file"
          accept=".json"
          hidden
          ref={load}
          onChange={async (e) => {
            let file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            try {
              const a = JSON.parse(await file.text());
              if (
                a.dhvaniPrototype !== 1 ||
                !a.doc?.layers?.length ||
                a.doc.layers.some(
                  (l) =>
                    !Object.hasOwn(types, l.type) ||
                    !l.keys ||
                    !l.nodes ||
                    !Array.isArray(l.ease) ||
                    (l.src && l.src !== 'summit' && !/^data:image\/(png|jpeg|webp);base64,/.test(l.src)),
                )
              )
                throw Error();
              remember('Open project');
              set(a.doc);
              choose(a.doc.layers[0]);
              next.current = Math.max(...a.doc.layers.map((l) => l.id)) + 1;
              seek(0);
            } catch {
              say('Choose a project saved by this mockup');
            }
          }}
        />
        <nav>
          {[
            ['Edit', Film],
            ['Motion', Orbit],
            ['Fusion', Workflow],
            ['Color', Palette],
          ].map(([m, I]) => (
            <B key={m} i={I} on={mode === m || (mode === 'Curves' && m === 'Motion')} onClick={() => switchMode(m)}>
              {m}
            </B>
          ))}
        </nav>
        <div className="tools">
          <B i={Undo2} disabled={!stack.past.length} onClick={() => undo()} label="Undo · Ctrl Z" />
          <B i={Redo2} disabled={!stack.future.length} onClick={() => undo(true)} label="Redo · Ctrl Y" />
          <i className="divider" />
          <B i={Save} label="Download project" onClick={project} />
          <B i={Keyboard} label="Shortcuts" onClick={() => Modal('Shortcuts')} />
          <B
            cls="primary"
            i={Download}
            onClick={() => {
              P(false);
              Modal('Export');
            }}
          >
            Export
          </B>
        </div>
      </header>
      <main>
        <div className="leftcol">
          <div className="top">
            {lib && (
              <aside className="library">
                <div className="panelbar">
                  {['Media', 'Effects'].map((m, i) => (
                    <B key={m} i={i ? Sparkles : Folder} on={lib === m} onClick={() => Lib(m)}>
                      {m}
                    </B>
                  ))}
                  <span />
                  <B i={PanelLeft} label="Collapse library" onClick={() => Lib('')} />
                </div>
                {lib === 'Media' ? (
                  <div className="media">
                    <B i={Image} onClick={() => input.current.click()}>
                      Import image
                    </B>
                    <input
                      hidden
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      ref={input}
                      onChange={(e) => {
                        const f = e.target.files[0];
                        e.target.value = '';
                        if (!f) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          const im = new window.Image();
                          im.onload = () => add(layer('image', f.name, next.current++, { src: reader.result }));
                          im.src = reader.result;
                        };
                        reader.readAsDataURL(f);
                      }}
                    />
                    {doc.layers.map((l) => (
                      <B key={l.id} on={l === item} i={types[l.type]} onClick={() => choose(l)}>
                        {l.name}
                      </B>
                    ))}
                    <B i={Plus} onClick={() => add(preset('Titles', 'Headline', next.current++))}>
                      New text layer
                    </B>
                  </div>
                ) : (
                  <>
                    <div className="search">
                      <div>
                        <Search />
                        <input placeholder="Search effects" value={query} onChange={(e) => Q(e.target.value)} />
                        {query && <B i={X} onClick={() => Q('')} />}
                      </div>
                      <B i={list ? Grid2X2 : List} label="Switch layout" onClick={() => ListView(!list)} />
                    </div>
                    <div className="browser">
                      <div className="rail">
                        {Object.keys(menu).map((c, i) => (
                          <B
                            key={c}
                            i={cats[i]}
                            on={cat === c}
                            onClick={() => {
                              Cat(c);
                              Q('');
                            }}
                          >
                            {c}
                          </B>
                        ))}
                      </div>
                      <div className="scroll tilesWrap">
                        <div className="cap">
                          {query ? 'Results' : cat}
                          <span />
                          <small>{query ? null : menu[cat].length}</small>
                        </div>
                        <div className={'tiles ' + (list ? 'asList' : '')}>
                          {Object.entries(menu).flatMap(([c, names]) =>
                            names
                              .filter((n) => (query ? n.toLowerCase().includes(query.toLowerCase()) : c === cat))
                              .map((n) => (
                                <Tile key={n} cat={c} name={n} active={n === item.style || n === item.name} choose={() => apply(c, n)} />
                              )),
                          )}
                          {query &&
                            !Object.values(menu)
                              .flat()
                              .some((a) => a.toLowerCase().includes(query.toLowerCase())) && <small>No matches</small>}
                        </div>
                      </div>
                    </div>
                  </>
                )}
                <div
                  className="resize vertical"
                  onPointerDown={(e) => drag(e, (dx) => LW(clamp(leftW + dx, 246, Math.min(innerWidth * 0.37, 510))))}
                />
              </aside>
            )}
            <div className="viewer" ref={viewer}>
              <div className="panelbar">
                {!lib && <B i={PanelLeft} onClick={() => Lib('Effects')} label="Show library" />}
                {pick(['Fit', '50%', '75%', '100%', '125%', '150%'], zoom, Z)}
                <span />
                <b className="compName">Main Composition</b>
                <span />
                {pick(['Full', 'Half'], quality, Quality)}
                <i className="divider" />
                <B i={ScanLine} label="Safe guides" on={guide} onClick={() => G(!guide)} />
                <B i={Maximize} label="Cinema view · F" onClick={() => Full(!full)} />
                {!right && <B i={PanelRight} onClick={() => Right('Inspector')} />}
              </div>
              <div className="screen" ref={stage} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
                <canvas
                  ref={canvas}
                  style={{ transform: 'scale(' + z + ')', cursor: move ? 'move' : 'default' }}
                  width={W}
                  height={(W * 9) / 16}
                  onDoubleClick={() => Full(!full)}
                  onPointerDown={(e) => {
                    if (!move || item.type === 'audio' || item.locked) return;
                    P(false);
                    const r = e.currentTarget.getBoundingClientRect();
                    let moved = false;
                    drag(e, (dx, dy) => {
                      if (!moved) remember('Move in viewer');
                      moved = true;
                      change('x', Math.round(v.x + (1920 * dx) / r.width), true);
                      change('y', Math.round(v.y + (1080 * dy) / r.height), true);
                    });
                  }}
                />
              </div>
              <div className="transport">
                <div>
                  <span className="mono">{tc(t)}</span>
                </div>
                <div>
                  <B label="Loop" i={Repeat2} on={loop} onClick={() => Loop(!loop)} />
                  <B label="Start" i={SkipBack} onClick={() => seek(0)} />
                  <B label="Previous frame" i={StepBack} onClick={() => seek(t - 1 / 30)} />
                  <B cls="play" label="Play or pause · Space" i={play ? Pause : Play} onClick={toggle} />
                  <B i={StepForward} label="Next frame" onClick={() => seek(t + 1 / 30)} />
                  <B i={SkipForward} label="End" onClick={() => seek(D)} />
                  <B i={mute ? VolumeX : Volume2} label="Sound" onClick={() => Mute(!mute)} />
                </div>
                <div>
                  <small className="mono">00:00:12:00</small>
                </div>
              </div>
            </div>
          </div>
          <div className="bottom">
            <div className="resize horizontal" onPointerDown={(e) => drag(e, (dx, dy) => H(clamp(panelH - dy, 215, innerHeight * 0.65)))} />
            <div className="toolbar">
              <B i={Layers} on={mode === 'Motion' || mode === 'Edit'} onClick={() => Mode('Motion')}>
                Timeline
              </B>
              <B i={ChartSpline} on={mode === 'Curves'} onClick={() => Mode('Curves')}>
                Curves
              </B>
              <B i={Workflow} on={mode === 'Fusion'} onClick={() => Mode('Fusion')}>
                Nodes
              </B>
              <i className="divider" />
              <B i={MousePointer2} label="Select" on={!move} onClick={() => MoveTool(false)} />
              <B i={Move} label="Move in viewer" on={move} onClick={() => MoveTool(true)} />
              <B i={Scissors} label="Split · B" onClick={cut} />
              <B i={Copy} label="Duplicate · Ctrl D" onClick={duplicate} />
              <B i={Trash2} label="Remove layer" onClick={remove} />
              <i className="divider" />
              <B i={Magnet} label="Snap" on={snap} onClick={() => Snap(!snap)} />
              <B i={Diamond} label={'Keyframe ' + prop + ' · K'} onClick={() => toggleKey(prop)} />
              <span />
              {mode === 'Fusion' ? (
                <B
                  i={RotateCcw}
                  onClick={() => {
                    Nodes({});
                    change('nodes', {});
                  }}
                >
                  Reset nodes
                </B>
              ) : mode === 'Color' ? (
                <B i={RotateCcw} onClick={() => update({ exposure: 0, contrast: 100, warmth: 0, saturation: 100 }, 'Reset grade')}>
                  Reset grade
                </B>
              ) : mode === 'Curves' ? (
                <small>Drag the curve handles</small>
              ) : (
                <>
                  <B i={ZoomOut} label="Zoom out" onClick={() => TZ(Math.max(1, tlZoom - 1))} />
                  <input
                    aria-label="Timeline zoom"
                    type="range"
                    min="1"
                    max="5"
                    value={tlZoom}
                    style={{ '--p': (tlZoom - 1) * 25 + '%' }}
                    onChange={(e) => TZ(+e.target.value)}
                  />
                  <B i={ZoomIn} label="Zoom in" onClick={() => TZ(Math.min(5, tlZoom + 1))} />
                </>
              )}
            </div>
            {mode === 'Fusion' ? graph : mode === 'Color' ? colorGrade : mode === 'Curves' ? curve : tracks}
          </div>
        </div>
        {right && (
          <aside className="inspector">
            <div
              className="resize vertical"
              onPointerDown={(e) => drag(e, (dx) => RW(clamp(rightW - dx, 277, Math.min(innerWidth * 0.4, 490))))}
            />
            <div className="panelbar">
              {['Inspector', 'History'].map((m, i) => (
                <B key={m} i={i ? History : SlidersHorizontal} on={right === m} onClick={() => Right(m)}>
                  {m}
                </B>
              ))}
              <span />
              <B i={PanelRight} label="Collapse inspector" onClick={() => Right('')} />
            </div>
            {right === 'Inspector' ? (
              inspector
            ) : (
              <div className="media scroll">
                <h4>Session history</h4>
                {stack.past
                  .slice()
                  .reverse()
                  .map(({ d, label }, i) => (
                    <B
                      key={i}
                      i={Undo2}
                      onClick={() => {
                        remember('Restore history');
                        set(d);
                        choose(d.layers[0]);
                      }}
                    >
                      Before {label}
                    </B>
                  ))}
                <B
                  i={RefreshCw}
                  onClick={() => {
                    remember('Restore demo');
                    set(initial);
                    choose(initial.layers[0]);
                    seek(3.4);
                  }}
                >
                  Restore demo
                </B>
              </div>
            )}
          </aside>
        )}
      </main>
      <footer>
        <span className="status" />
        Local preview
        <i className="divider" />
        1920 × 1080 <small>•</small> 30 fps <span />
        <B i={Keyboard} onClick={() => Modal('Shortcuts')}>
          Shortcuts
        </B>
        <i className="divider" />
        Dhvani Motion <small>UI prototype</small>
      </footer>
      {note && <div className="toast">{note}</div>}
      {(modal || rendering) && (
        <div
          className="backdrop"
          onPointerDown={(e) => {
            if (!rendering && e.target === e.currentTarget) Modal('');
          }}
        >
          <div className="dialog">
            <div className="bar">
              <h3>{rendering ? 'Rendering video' : modal}</h3>
              <span />
              {!rendering && <B i={X} onClick={() => Modal('')} />}
            </div>
            {rendering ? (
              <>
                <progress value={t / D} />
                <p>Recording in real time · {tc(t)}</p>
                <B
                  onClick={() => {
                    pending.current = true;
                    recorder.current?.stop();
                    P(false);
                    Render(false);
                  }}
                >
                  Cancel
                </B>
              </>
            ) : modal === 'Shortcuts' ? (
              Object.entries({
                Space: 'Play / pause',
                '←  →': 'Previous / next frame',
                K: 'Keyframe active property',
                M: 'Add marker',
                B: 'Split selected clip',
                F: 'Cinema view',
                'Ctrl + D': 'Duplicate layer',
                'Ctrl + Z / Y': 'Undo / redo',
                'Ctrl + S': 'Save mockup project',
                Esc: 'Close',
              }).map(([k, n]) => (
                <div key={k} className="field">
                  <span>{n}</span>
                  <kbd>{k}</kbd>
                </div>
              ))
            ) : (
              <>
                <div className="field">
                  <label>Format</label>
                  {pick(['WebM video', 'PNG frame', 'Project JSON'], format, F)}
                </div>
                {format !== 'Project JSON' && (
                  <div className="field">
                    <label>Resolution</label>
                    {pick(['1920 × 1080', '1280 × 720', '640 × 360'], res + ' × ' + (res * 9) / 16, (s) => R(parseInt(s)))}
                  </div>
                )}
                <p>
                  {format === 'WebM video'
                    ? '12 seconds · up to 30 fps · Keep this tab active while recording.'
                    : format === 'PNG frame'
                      ? 'Current frame · ' + tc(t)
                      : 'Reopen in this prototype using the folder icon.'}
                </p>
                <B i={Download} cls="primary" onClick={exportNow}>
                  Export {format.split(' ')[0]}
                </B>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
