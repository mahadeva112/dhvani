import mountain from './summit.png';
export const plate = new Image();
plate.src = mountain;
export const duration = 12,
  fps = 30;
export const tc = (t) =>
  [0, Math.floor(t / 60), Math.floor(t) % 60, Math.floor(t * fps + 0.001) % fps].map((x) => String(x).padStart(2, '0')).join(':');
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const looks = [
  ['Solar Gold', 'GOLD', '#ffd588', 'metal'],
  ['Liquid Chrome', 'Chrome', '#cdecff', 'metal'],
  ['Neon Pulse', 'Neon', '#fa7adf', 'neon'],
  ['Glacial Ice', 'ICE', '#77eaff', 'ice'],
  ['Carbon', 'CARBON', '#c6cbdc', 'carbon'],
  ['Rose Alloy', 'Rose', '#ffaf95', 'metal'],
  ['Violet Aura', 'AURA', '#bb98ff', 'neon'],
  ['Ruby Red', 'RUBY', '#ff613d', 'red'],
  ['Porcelain', 'Aa', '#fffaf0', 'flat'],
  ['Deep Ocean', 'ABYSS', '#4297ff', 'ice'],
  ['Copper', 'Cu', '#fd9451', 'metal'],
  ['Emerald', 'GEM', '#69ffcc', 'ice'],
];
export const menu = {
  '3D Text': looks.map((a) => a[0]),
  Titles: ['Headline', 'Serif', 'Outline', 'Subtitle', 'Mono', 'Stacked'],
  Particles: ['Embers', 'Stardust', 'Fireflies', 'Sparks', 'Snow', 'Bokeh'],
  Lighting: ['Sun Flare', 'Light Leak', 'Blue Hour', 'Spotlight', 'Vignette', 'Gold Haze'],
  Audio: ['Atmosphere', 'Low Pulse', 'Shimmer', 'Deep Space'],
};
export const tint = { title: '#ae87ff', particles: '#61c4ed', light: '#f6ab57', image: '#799aff', audio: '#57cdac' };
export function layer(type, name, id, extra = {}) {
  return {
    type,
    name,
    id,
    start: 0,
    end: 12,
    enabled: true,
    locked: false,
    x: 0,
    y: 0,
    scale: 100,
    opacity: 100,
    rot: 0,
    ry: 0,
    rx: 0,
    keys: {},
    ease: [0.26, 0.05, 0.27, 1],
    nodes: {},
    ...extra,
  };
}
export const initial = {
  name: 'Horizon',
  exposure: 0,
  saturation: 100,
  warmth: 0,
  contrast: 100,
  layers: [
    layer('title', 'Horizon', 1, {
      text: 'HORIZON',
      style: 'Solar Gold',
      font: 'Arial',
      weight: 'Bold',
      size: 186,
      tracking: 18,
      depth: 13,
      bevel: 3,
      glow: 14,
      shine: 76,
      color: '#ffd588',
      align: 'center',
      y: -48,
      start: 1,
      end: 10.8,
      keys: {
        scale: [
          [1, 65],
          [3.4, 100],
          [9.4, 107],
          [10.8, 120],
        ],
        opacity: [
          [1, 0],
          [2, 100],
          [9.9, 100],
          [10.8, 0],
        ],
        ry: [
          [1, -58],
          [3.4, 0],
          [10.8, 12],
        ],
      },
    }),
    layer('particles', 'Embers', 2, { start: 0.45, end: 11.55, count: 142, speed: 55, radius: 3, color: '#ff9c45', opacity: 85 }),
    layer('light', 'Sun Flare', 3, { start: 1.8, end: 9.8, x: 0, y: 182, scale: 72, color: '#ffac49', opacity: 74 }),
    layer('image', 'Summit.jpg', 4, {
      src: 'summit',
      keys: {
        scale: [
          [0, 100],
          [12, 112],
        ],
      },
    }),
    layer('audio', 'Atmosphere', 5, { opacity: 45 }),
  ],
};
export const rand = (i) => {
  let a = Math.sin(i * 239.234 + 46.1) * 43123.134;
  return a - Math.floor(a);
};
export function bez(x, [a, b, c, d]) {
  const B = (t, p, q) => 3 * (1 - t) * (1 - t) * t * p + 3 * t * t * (1 - t) * q + t * t * t;
  let l = 0,
    h = 1;
  for (let i = 0; i < 14; i++) {
    let t = (l + h) / 2;
    if (B(t, a, c) < x) l = t;
    else h = t;
  }
  return B((l + h) / 2, b, d);
}
export function at(L, key, t) {
  const k = L.keys[key];
  if (!k?.length) return L[key];
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    const [b, y] = k[i],
      [a, x] = k[i - 1];
    if (t < b) return x + (y - x) * bez((t - a) / (b - a), L.ease);
  }
  return k[k.length - 1][1];
}
export function values(l, t) {
  const v = { ...l };
  for (let k in l.keys) v[k] = at(l, k, t);
  return v;
}
const images = new Map();
export function srcOf(l) {
  return l.src === 'summit' ? plate.src : l.src;
}
function picture(l) {
  if (l.src === 'summit') return plate;
  if (!images.has(l.src)) {
    const a = new Image();
    a.src = l.src;
    images.set(l.src, a);
  }
  return images.get(l.src);
}
function textArt(c, l, t, thumb = false) {
  const style = looks.find((v) => v[0] === l.style)?.[3],
    neon = style === 'neon',
    flat = l.nodes.Material;
  const fs = l.size,
    depth = flat ? 0 : Math.round(l.depth),
    col = flat ? '#f5f5f5' : l.color;
  const font = l.font === 'Arial' ? 'Arial, sans-serif' : l.font;
  c.font = (l.weight === 'Light' ? '300' : l.weight === 'Regular' ? '400' : l.weight === 'Black' ? '900' : '700') + ' ' + fs + 'px ' + font;
  c.textAlign = l.align || 'center';
  c.textBaseline = 'alphabetic';
  c.letterSpacing = l.tracking + 'px';
  const label = l.text || ' ',
    base = fs * 0.355;
  const width = c.measureText(label).width;
  const x = l.align === 'left' ? -730 : l.align === 'right' ? 730 : l.tracking * 0.5;
  const ry = (l.ry * Math.PI) / 180,
    rx = (l.rx * Math.PI) / 180;
  c.transform(Math.cos(ry), Math.sin(ry) * 0.075, -Math.sin(rx) * 0.13, Math.cos(rx), 0, 0);
  c.lineJoin = 'round';
  if (!flat && l.glow) {
    c.shadowBlur = ((neon ? fs * 0.25 : l.glow) * c.canvas.width) / 1920;
    c.shadowColor = col;
    c.fillStyle = col;
    c.fillText(label, x, base);
    c.shadowBlur = 0;
  }
  if (l.style === 'Outline') {
    c.strokeStyle = col;
    c.lineWidth = 3;
    c.strokeText(label, x, base);
    return;
  }
  if (depth) {
    c.shadowColor = '#000b';
    c.shadowBlur = (fs * 0.09 * c.canvas.width) / 1920;
    c.shadowOffsetY = (depth * c.canvas.width) / 1920;
    const sides = c.createLinearGradient(0, -base, 0, base + depth);
    sides.addColorStop(0, '#251811');
    sides.addColorStop(0.42, col);
    sides.addColorStop(0.58, '#372016');
    sides.addColorStop(0.88, '#654635');
    sides.addColorStop(1, '#1e1413');
    c.fillStyle = sides;
    for (let j = depth; j >= 1; j -= Math.max(1, depth / 24)) {
      c.fillText(label, x + j * (Math.sin(ry) * 2 + 0.09), base + j * (0.61 - Math.sin(rx) * 1.65));
      c.shadowBlur = 0;
      c.shadowOffsetY = 0;
    }
  }
  const rgb = [1, 3, 5].map((i) => parseInt(col.slice(i, i + 2), 16));
  const shade = (s, w = 0) => 'rgb(' + rgb.map((v) => clamp(Math.round(v * s + w), 0, 255)).join(',') + ')';
  const grad = c.createLinearGradient(0, -base, 0, base);
  const strength = l.shine / 100;
  for (let [n, s, w] of [
    [0, 1, 90],
    [0.22, 1, 47],
    [0.48, 0.98, 4],
    [0.53, 0.79, -7],
    [0.75, 1, 9],
    [0.96, 0.75, -20],
    [1, 0.55, 6],
  ])
    grad.addColorStop(n, shade(1 + (s - 1) * strength, w * strength));
  if (l.bevel && !flat) {
    c.lineWidth = l.bevel * 1.5;
    c.strokeStyle = shade(0.85, -48);
    c.strokeText(label, x, base + 1.7);
    c.lineWidth = l.bevel * 0.69;
    c.strokeStyle = shade(1, 105);
    c.strokeText(label, x, base - 0.5);
  }
  c.fillStyle = neon ? '#fff2fe' : flat || !style || style === 'flat' ? col : grad;
  if (neon) {
    c.strokeStyle = col;
    c.lineWidth = fs * 0.035;
    c.strokeText(label, x, base);
  }
  c.fillText(label, x, base);
  if (!flat && style && l.shine) {
    let xx = ((t % 5) / 5 - 0.5) * width * 1.75;
    const sweep = c.createLinearGradient(xx - 200, -base, xx + 112, base);
    sweep.addColorStop(0, '#ffffff00');
    sweep.addColorStop(0.5, 'rgba(255,255,255,' + strength * 0.38 + ')');
    sweep.addColorStop(1, '#ffffff00');
    c.fillStyle = sweep;
    c.fillText(label, x, base);
  }
}
function particles(c, l, t) {
  c.globalCompositeOperation = 'screen';
  for (let i = 0; i < l.count; i++) {
    const age = (rand(i + 235) + ((t * l.speed) / 1300) * (0.4 + rand(i + 24))) % 1;
    let x = (rand(i + 10) - 0.5) * 2150 + Math.sin(i + age * 4) * 98;
    const y = l.name === 'Snow' ? -590 + age * 1180 : 610 - age * 1210;
    const r = (0.4 + 3 * rand(i + 148) ** 4) * l.radius;
    c.save();
    c.translate(x, y);
    c.rotate(0.3 + rand(i) * 0.65);
    c.globalAlpha *= Math.sin(Math.PI * age) ** 2 * (0.4 + rand(i + 50) * 0.6);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r * 4);
    g.addColorStop(0, l.color);
    g.addColorStop(0.24, l.color + '75');
    g.addColorStop(1, l.color + '00');
    c.fillStyle = g;
    c.fillRect(-r * 4, -r * 4, r * 8, r * 8);
    c.fillStyle = l.name === 'Bokeh' ? l.color + '44' : '#fff3cb';
    c.beginPath();
    c.ellipse(0, 0, r * (l.name === 'Bokeh' ? 2 : 0.34), r * (l.name === 'Sparks' ? 4 : 1), 0, 0, 7);
    c.fill();
    c.restore();
  }
}
function light(c, l, t) {
  const vignette = l.name === 'Vignette';
  c.globalCompositeOperation = vignette ? 'multiply' : 'screen';
  c.scale(1, 0.87 + 0.05 * Math.sin(t * 3));
  let g = c.createRadialGradient(0, 0, 0, 0, 0, 760);
  for (let [stop, alpha] of [
    [0, 'ff'],
    [0.1, '9a'],
    [0.36, '40'],
    [1, '00'],
  ])
    g.addColorStop(vignette ? 1 - stop : stop, l.color + alpha);
  c.fillStyle = g;
  c.fillRect(-1700, -1200, 3400, 2400);
  if (l.name === 'Sun Flare') {
    c.scale(2, 0.02);
    c.fillRect(-1000, -800, 2000, 1600);
  }
}
export function draw(canvas, doc, t, guides = false, transparent = false) {
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0);
  c.clearRect(0, 0, 1920, 1080);
  if (!transparent) {
    c.fillStyle = '#0c1019';
    c.fillRect(0, 0, 1920, 1080);
  }
  for (const item of doc.layers.slice().reverse()) {
    if (!item.enabled || item.type === 'audio' || t < item.start || t >= item.end || item.nodes.Output || item.nodes.Source) continue;
    const l = values(item, t);
    c.save();
    c.globalAlpha = clamp(l.opacity / 100, 0, 1);
    if (!l.nodes.Transform) {
      c.translate(960 + l.x, 540 + l.y);
      c.rotate((l.rot * Math.PI) / 180);
      c.scale(l.scale / 100, l.scale / 100);
    } else c.translate(960, 540);
    if (l.type === 'title') textArt(c, l, t);
    if (l.type === 'light') light(c, l, t);
    if (l.type === 'particles') particles(c, l, t);
    if (l.type === 'image') {
      const img = picture(l);
      if (img.naturalWidth) {
        const f = Math.max(1920 / img.naturalWidth, 1080 / img.naturalHeight);
        if (doc.exposure || doc.saturation !== 100 || doc.contrast !== 100 || doc.warmth)
          c.filter =
            'brightness(' +
            (100 + doc.exposure) +
            '%) saturate(' +
            doc.saturation +
            '%) contrast(' +
            doc.contrast +
            '%) hue-rotate(' +
            -doc.warmth * 0.35 +
            'deg)';
        c.drawImage(img, (-img.naturalWidth * f) / 2, (-img.naturalHeight * f) / 2, img.naturalWidth * f, img.naturalHeight * f);
      }
    }
    c.restore();
  }
  if (guides) {
    c.save();
    c.lineWidth = 2;
    c.setLineDash([10, 10]);
    c.strokeStyle = '#ffffff88';
    c.strokeRect(96, 54, 1728, 972);
    c.strokeRect(192, 108, 1536, 864);
    c.beginPath();
    c.moveTo(920, 540);
    c.lineTo(1000, 540);
    c.moveTo(960, 500);
    c.lineTo(960, 580);
    c.stroke();
    c.restore();
  }
}
export function preset(cat, name, id) {
  const style = looks.find((a) => a[0] === name);
  if (cat === '3D Text' || cat === 'Titles')
    return layer('title', name, id, {
      ...initial.layers[0],
      id,
      keys: {},
      start: 0,
      end: 12,
      ry: 0,
      scale: 100,
      name,
      text: name === 'Subtitle' ? 'A NEW CHAPTER' : name.toUpperCase(),
      style: name,
      font: name === 'Serif' ? 'Georgia' : name === 'Mono' ? 'Consolas' : 'Arial',
      size: name === 'Subtitle' ? 74 : 185,
      weight: name === 'Serif' ? 'Regular' : 'Bold',
      color: style?.[2] || '#ffffff',
      depth: style ? 13 : 0,
      bevel: style ? 3 : 0,
      glow: style?.[3] === 'neon' ? 85 : 8,
      tracking: name === 'Stacked' ? 1 : 15,
      y: name === 'Subtitle' ? 308 : 0,
    });
  if (cat === 'Particles')
    return layer('particles', name, id, {
      count: 135,
      speed: 62,
      radius: name === 'Bokeh' ? 16 : name === 'Fireflies' ? 9 : 4,
      color: { Snow: '#e4f3ff', Fireflies: '#d6f54b', Stardust: '#85baff', Bokeh: '#ff85c7' }[name] || '#ff8c37',
    });
  if (cat === 'Lighting')
    return layer('light', name, id, {
      color:
        { 'Blue Hour': '#517bff', Spotlight: '#fff8d9', Vignette: '#030310', 'Gold Haze': '#ffc990', 'Light Leak': '#ff4649' }[name] ||
        '#ffab46',
      x: name === 'Light Leak' ? -685 : 0,
      opacity: 80,
      scale: 102,
    });
  return layer('audio', name, id, { opacity: 44 });
}
export function preview(canvas, cat, name, t) {
  let l = preset(cat, name, 0);
  const text =
    looks.find((a) => a[0] === name)?.[1] ||
    { Headline: 'TITLE', Subtitle: 'Subtitle', Stacked: 'TYPE', Mono: 'Mono', Outline: 'ABC', Serif: 'Serif' }[name];
  const c = canvas.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  const W = canvas.width,
    H = canvas.height;
  const g = c.createRadialGradient(W * 0.58, H * 0.5, 0, W * 0.58, H * 0.5, W * 0.7);
  g.addColorStop(0, (l.color || '#5089ff') + '49');
  g.addColorStop(1, '#07090f');
  c.fillStyle = '#07090f';
  c.fillRect(0, 0, W, H);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.save();
  c.scale(W / 1920, H / 1080);
  c.translate(960, 540);
  if (text) {
    l.text = text;
    l.size = Math.min(645, 2460 / text.length);
    l.tracking = 13;
    l.depth = 58;
    l.bevel = 8;
    l.ry = 16 * Math.sin(t * 2);
    l.rx = -9;
    l.glow = name === 'Neon Pulse' ? 55 : 0;
    if (['Chrome', 'Rose', 'Serif'].includes(text)) l.font = 'Georgia';
    if (name === 'Neon Pulse') {
      l.font = 'Georgia';
      l.weight = 'Regular';
      c.rotate(-0.12);
    }
    textArt(c, l, t, true);
  } else if (l.type === 'particles') particles(c, { ...l, radius: l.radius * 2.5 }, t);
  else if (l.type === 'light') light(c, l, t);
  else {
    for (let i = 0; i < 60; i++) {
      let h = rand(i + name.length) * 500 * (0.5 + 0.5 * Math.sin(t + i * 0.2));
      c.fillStyle = '#58d2ba';
      c.fillRect(i * 30 - 900, -h, 15, h * 2);
    }
  }
  c.restore();
}
