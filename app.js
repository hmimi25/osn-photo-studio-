(() => {
'use strict';

const APP_VERSION = '8';
window.OSN_VERSION = APP_VERSION;
const banner = (msg, level) => {
  if (window.osnBanner) { window.osnBanner(msg, level); return; }
  const make = () => {
    let b = document.getElementById('osnBanner');
    if (!b) { b = document.createElement('div'); b.id = 'osnBanner'; b.style.cssText = 'position:sticky;top:0;z-index:99'; document.body.insertBefore(b, document.body.firstChild); }
    if ([...b.children].some(p => p.firstChild && p.firstChild.nodeValue === msg)) return;
    const p = document.createElement('p');
    p.style.cssText = 'margin:0;padding:10px 14px;font:13px/1.7 sans-serif;color:#fff;background:' + (level === 'warn' ? '#8a6d00' : '#b3261e');
    p.appendChild(document.createTextNode(msg)); b.appendChild(p);
  };
  if (document.body) make(); else document.addEventListener('DOMContentLoaded', make);
};
window.addEventListener('error', e => { if (e.message && !/ResizeObserver/.test(e.message)) banner('حدث خطأ في التطبيق: ' + e.message, 'error'); });
window.addEventListener('unhandledrejection', e => { const m = e.reason && (e.reason.message || String(e.reason)); if (m && !/Abort/.test(m)) banner('حدث خطأ في التطبيق: ' + m, 'error'); });

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const pad = (n, l = 2) => String(n).padStart(l, '0');
const runSync = g => { let r; while (!(r = g.next()).done); return r.value; };
/* runs a generator in slices so the page stays responsive while photos are rendered; returns null if aborted */
async function runAsync(g, abort) {
  let t = performance.now(), r;
  while (!(r = g.next()).done) {
    if (abort && abort()) return null;
    if (performance.now() - t > 14) { await sleep(0); t = performance.now(); }
  }
  return r.value;
}
const toBlob = (cv, q) => new Promise(r => cv.toBlob(r, 'image/jpeg', q));

const OUT_W = 1080;
const PREVIEW_SCALE = 0.45;
const ZIP_PART = 40;
const SHARE_BATCH = 10;
const PREP_DELAY = 1200;
const DEFAULT_SRC = { cover: 'cover.png', minimal: 'minimal.png' };
const LS_KEY = { cover: 'osn-cover', minimal: 'osn-page2' };

/* ---------- sports + cinematic filters (48) ---------- */
const N = { bright: 1, contrast: 1, sat: 1, shadow: [0, 0, 0], hi: [0, 0, 0], fade: 0, grain: 0, vig: 0, warm: 0, grass: 0, sky: 0, duo: 0, dk: [0, 0, 0], lt: [1, 1, 1], sharp: 0, glow: 0, clarity: 0 };
const P = (cat, name, o) => ({ ...N, cat, name, ...o });
const CATS = { all: 'الكل', pro: 'احترافي', sport: 'رياضي', cine: 'سينمائي', color: 'ألوان', bw: 'أبيض وأسود', fx: 'تأثيرات' };
const PRESETS = {
  none:       P('all',   'بدون فلتر', {}),
  // رياضي
  pro:        P('sport', 'ستاد برو', { contrast: 1.2, sat: 1.2, grass: .3, sharp: .5, vig: .3, grain: .1 }),
  broadcast:  P('sport', 'بث تلفزيوني HD', { bright: 1.03, contrast: 1.12, sat: 1.15, shadow: [-.01, 0, .03], hi: [.02, .02, .03], sharp: .6, vig: .15 }),
  night:      P('sport', 'ليلة الأبطال', { bright: .95, contrast: 1.25, sat: 1.15, shadow: [-.02, 0, .08], hi: [.02, .04, .1], sharp: .3, vig: .55, grain: .15 }),
  floodlight: P('sport', 'أضواء الملعب', { bright: 1.05, contrast: 1.18, sat: 1.12, hi: [.05, .05, .08], glow: .35, clarity: .4, vig: .35 }),
  hdr:        P('sport', 'HDR أكشن', { contrast: 1.18, sat: 1.2, clarity: .9, sharp: .3, vig: .2 }),
  speed:      P('sport', 'سرعة', { contrast: 1.25, sat: .8, sharp: .8, clarity: .6, vig: .3, grain: .15 }),
  derby:      P('sport', 'يوم الديربي', { contrast: 1.25, sat: 1.2, warm: .2, clarity: .5, vig: .4, grain: .15 }),
  redzone:    P('sport', 'أحمر الحماس', { contrast: 1.25, sat: 1.2, shadow: [.05, -.02, -.02], hi: [.1, 0, -.02], vig: .45, sharp: .3 }),
  grass:      P('sport', 'عشب أخضر', { contrast: 1.15, sat: 1.1, grass: .9, hi: [.03, .04, -.02], sharp: .4, vig: .25 }),
  victory:    P('sport', 'مجد الفوز', { bright: 1.04, contrast: 1.2, sat: 1.25, hi: [.1, .07, -.02], sharp: .45, vig: .3 }),
  clean:      P('sport', 'نهار ساطع', { bright: 1.08, contrast: 1.05, sat: 1.15, hi: [.04, .03, 0], sharp: .3, vig: .1 }),
  training:   P('sport', 'تدريب نقي', { bright: 1.02, contrast: 1.08, sat: 1.08, sharp: .35, vig: .15 }),
  sharp:      P('sport', 'حدة عالية', { contrast: 1.12, sat: 1.1, sharp: 1, vig: .15 }),
  skyblue:    P('sport', 'سماء زرقاء', { contrast: 1.15, sat: 1.1, sky: .8, sharp: .3, vig: .2 }),
  osn:        P('sport', 'OSN أزرق', { contrast: 1.15, sat: 1.05, shadow: [-.03, .03, .09], hi: [0, .05, .08], sky: .5, grain: .2, vig: .35 }),
  stadium:    P('sport', 'ليل الملعب', { bright: .92, contrast: 1.25, sat: 1.15, shadow: [-.01, 0, .06], hi: [.03, .04, .08], grain: .2, vig: .5 }),
  sunset:     P('sport', 'غروب الملعب', { bright: 1.02, contrast: 1.12, sat: 1.2, shadow: [.04, 0, -.03], hi: [.12, .05, -.08], warm: .4, grain: .15, vig: .35 }),
  // سينمائي
  magazine:   P('pro',   'مجلة رياضية', { contrast: 1.22, sat: 1.35, shadow: [-.01, 0, .04], hi: [.05, .03, -.03], clarity: .7, sharp: .5, vig: .2 }),
  vivid:      P('pro',   'ألوان نابضة', { contrast: 1.18, sat: 1.55, clarity: .5, grass: .5, sky: .6, sharp: .4, vig: .15 }),
  portraitPro:P('pro',   'بورتريه رياضي', { bright: 1.04, contrast: 1.15, sat: 1.25, hi: [.04, .02, 0], glow: .25, clarity: .4, vig: .35 }),
  sunburst:   P('pro',   'شمس قوية', { bright: 1.03, contrast: 1.2, sat: 1.35, hi: [.1, .06, -.04], warm: .35, glow: .2, clarity: .4, vig: .25 }),
  violet:     P('pro',   'بنفسجي وأزرق', { contrast: 1.2, sat: 1.3, shadow: [.04, -.02, .09], hi: [.02, .02, .07], clarity: .5, vig: .3 }),
  crisp:      P('pro',   'نقاء HD', { contrast: 1.15, sat: 1.25, clarity: 1, sharp: 1, vig: .1 }),
  actionPunch:P('pro',   'لقطة أكشن', { contrast: 1.3, sat: 1.3, clarity: 1.1, sharp: .7, vig: .3 }),
  freshday:   P('pro',   'نهار منعش', { bright: 1.06, contrast: 1.12, sat: 1.3, sky: .7, grass: .6, clarity: .35, vig: .12 }),
  goldPop:    P('pro',   'ذهبي حيوي', { contrast: 1.2, sat: 1.3, shadow: [.03, 0, -.02], hi: [.11, .06, -.07], warm: .45, clarity: .4, vig: .3 }),
  tealPunch:  P('pro',   'تيل قوي', { contrast: 1.25, sat: 1.3, shadow: [-.03, .05, .09], hi: [.07, .04, -.06], clarity: .6, vig: .3 }),
  coolPro:    P('pro',   'أزرق بارد احترافي', { contrast: 1.2, sat: 1.15, shadow: [-.02, .01, .07], hi: [-.01, .03, .08], warm: -.3, clarity: .6, sharp: .5, vig: .25 }),
  poster:     P('pro',   'بوستر نابض', { bright: 1.02, contrast: 1.35, sat: 1.45, clarity: .8, sharp: .6, vig: .35 }),
  cinema:     P('cine',  'Teal & Orange', { contrast: 1.15, sat: 1.12, shadow: [-.03, .05, .08], hi: [.08, .03, -.07], fade: .02, grain: .25, vig: .35 }),
  blockbuster:P('cine',  'بلوك باستر', { contrast: 1.2, sat: 1.15, shadow: [-.03, .04, .08], hi: [.08, .03, -.06], clarity: .45, vig: .4, grain: .15 }),
  golden:     P('cine',  'الساعة الذهبية', { bright: 1.03, contrast: 1.1, sat: 1.08, shadow: [.03, .01, -.02], hi: [.09, .04, -.05], fade: .02, grain: .15, vig: .3 }),
  moody:      P('cine',  'كئيب سينمائي', { contrast: 1.2, sat: .8, shadow: [-.03, .04, .04], hi: [.02, .03, 0], fade: .06, grain: .3, vig: .5 }),
  dramatic:   P('cine',  'درامي داكن', { bright: .88, contrast: 1.4, sat: .85, shadow: [-.02, -.01, .02], sharp: .3, grain: .3, vig: .6 }),
  street:     P('cine',  'شارع قاسي', { contrast: 1.35, sat: .6, fade: .04, sharp: .6, grain: .5, vig: .45 }),
  fire:       P('cine',  'ناري', { contrast: 1.25, sat: 1.25, shadow: [.04, -.01, -.03], hi: [.12, .03, -.1], warm: .8, vig: .5, sharp: .3 }),
  ice:        P('cine',  'جليدي', { contrast: 1.15, sat: .8, shadow: [-.03, 0, .07], hi: [-.03, .03, .1], warm: -.8, vig: .3, sharp: .3 }),
  neon:       P('cine',  'نيون الليل', { contrast: 1.3, sat: 1.3, shadow: [.05, -.02, .08], hi: [-.03, .08, .06], vig: .5, grain: .2 }),
  retro:      P('cine',  'كرة التسعينات', { contrast: 1.05, sat: .9, shadow: [.04, 0, .05], hi: [.1, .06, -.04], fade: .08, warm: .3, grain: .45, vig: .35 }),
  kodak:      P('cine',  'كوداك قديم', { sat: 1.05, shadow: [.02, .03, -.01], hi: [.08, .05, -.02], fade: .06, grain: .4, vig: .3 }),
  matte:      P('cine',  'مات فيلم', { contrast: 1.05, sat: .9, shadow: [.01, .02, .03], hi: [.04, .02, 0], fade: .09, grain: .25, vig: .2 }),
  cold:       P('cine',  'فولاذ بارد', { contrast: 1.15, sat: .85, shadow: [-.02, 0, .06], hi: [-.02, .02, .05], grain: .2, vig: .3 }),
  bleach:     P('cine',  'Bleach Bypass', { contrast: 1.35, sat: .55, grain: .3, vig: .35, sharp: .4 }),
  // ألوان
  electric:   P('color', 'أصفر كهربائي', { contrast: 1.2, sat: 1.1, shadow: [0, 0, .03], hi: [.09, .08, -.06], grain: .15, vig: .3 }),
  duoOsn:     P('color', 'ثنائي OSN', { contrast: 1.15, duo: 1, dk: [.02, .05, .14], lt: [.65, .88, 1], vig: .3, grain: .15 }),
  duoVolt:    P('color', 'أسود وأصفر', { contrast: 1.3, duo: 1, dk: [0, 0, 0], lt: [.91, 1, 0], grain: .2, vig: .3 }),
  blackgold:  P('color', 'أسود وذهبي', { contrast: 1.2, duo: 1, dk: [.03, .02, 0], lt: [1, .85, .45], grain: .25, vig: .4 }),
  duoRed:     P('color', 'أسود وأحمر', { contrast: 1.25, duo: 1, dk: [.06, 0, .02], lt: [1, .42, .3], grain: .2, vig: .4 }),
  sepia:      P('color', 'سيبيا كلاسيك', { contrast: 1.05, duo: 1, dk: [.12, .07, .03], lt: [.98, .9, .72], grain: .3, vig: .4 }),
  cross:      P('color', 'كروس بروسس', { contrast: 1.2, sat: 1.2, shadow: [0, .04, .08], hi: [.08, .04, -.1], fade: .03, grain: .2, vig: .3 }),
  // أبيض وأسود
  noir:       P('bw',    'أبيض وأسود نوار', { bright: .98, contrast: 1.3, sat: 0, fade: .03, grain: .35, vig: .5 }),
  bwsport:    P('bw',    'أبيض وأسود رياضي', { contrast: 1.4, sat: 0, sharp: .6, grain: .3, vig: .4 }),
  bwsoft:     P('bw',    'أبيض وأسود ناعم', { contrast: 1.08, sat: 0, fade: .08, glow: .3, grain: .3, vig: .3 }),
  bwhard:     P('bw',    'أبيض وأسود قاسٍ', { contrast: 1.6, sat: 0, clarity: .8, grain: .4, vig: .6 }),
  // تأثيرات
  glow:       P('fx',    'وهج ناعم', { contrast: 1.05, sat: 1.1, glow: .7, vig: .2 }),
  dream:      P('fx',    'حلم', { bright: 1.03, sat: 1.1, fade: .05, glow: 1, vig: .15 }),
  detail:     P('fx',    'تفاصيل HDR', { contrast: 1.1, sat: 1.1, clarity: 1.3, sharp: .3 }),
  darkframe:  P('fx',    'إطار داكن', { contrast: 1.1, vig: .9 }),
  heavygrain: P('fx',    'حبيبات ثقيلة', { contrast: 1.1, fade: .04, grain: .85, vig: .25 })
};

/* ---------- state ---------- */
const state = { items: [], cur: -1, cover: 0, coverManual: false, preset: 'pro', cat: 'all', hover: null, compare: false, busy: false, prepCount: 0, scoring: 0, applied: null, prog: '' };
const ov = { cover: null, minimal: null };
const defaults = { cover: null, minimal: null };
let ver = 0, prepared = null, prepPromise = null, prepVer = -1, prepTimer = 0, placeholderCv = null, deferredInstall = null;

/* ---------- options: the filter being previewed (draft) vs the one applied to every photo ---------- */
const FILTER_IDS = ['intensity', 'bri', 'con', 'sat', 'warm', 'grain', 'vig', 'sharp'];
const ISO_IDS = ['isoBlur', 'isoPop', 'isoDim'];
const draftSnap = () => {
  const o = { preset: state.preset };
  FILTER_IDS.forEach(id => { o[id] = +$('#' + id).value; });
  ISO_IDS.forEach(id => { o[id] = +$('#' + id).value; });
  o.isoOn = $('#isoOn').checked ? 1 : 0; o.isoStyle = $('#isoStyle').value;
  return o;
};
const sameSnap = (a, b) => !!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);
function filterFrom(sn) {
  const p = PRESETS[sn.preset] || PRESETS.none;
  return {
    ...p,
    intensity: sn.intensity / 100,
    bright: p.bright * (1 + sn.bri / 100),
    contrast: p.contrast * (1 + sn.con / 100),
    sat: p.sat * (1 + sn.sat / 100),
    warm: p.warm + sn.warm / 100,
    grain: sn.grain / 100,
    vig: sn.vig / 100,
    sharp: sn.sharp / 100,
    iso: { on: sn.isoOn === 1, blur: sn.isoBlur, pop: sn.isoPop, dim: sn.isoDim, style: sn.isoStyle }
  };
}
function getFilter() {
  if (state.compare) return { ...N, intensity: 0 };
  if (state.hover) return { ...PRESETS[state.hover], intensity: 1, iso: filterFrom(draftSnap()).iso };
  return filterFrom(draftSnap());
}
/* preview uses the draft; the final images always use what was applied to all */
const getOpts = final => ({ fit: $('#fit').value, filter: final && state.applied ? filterFrom(state.applied) : getFilter() });
const orderedIdx = () => {
  const n = state.items.length; if (!n) return [];
  const c = Math.min(state.cover, n - 1);
  return [c, ...state.items.map((_, i) => i).filter(i => i !== c)];
};

/* ---------- image loading ---------- */
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('load ' + src.slice(0, 40))); i.src = src; });
async function loadBitmap(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* fallback */ }
  const url = URL.createObjectURL(file);
  try { return await loadImg(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 8000); }
}
async function ensureWork(it) {
  if (it.work) return it.work;
  const bmp = await loadBitmap(it.file);
  const s = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  it.work = c; return c;
}
function placeholder() {
  if (placeholderCv) return placeholderCv;
  const c = document.createElement('canvas'); c.width = 1400; c.height = 1000;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1400, 1000);
  g.addColorStop(0, '#1c3b52'); g.addColorStop(.55, '#6b8a9c'); g.addColorStop(1, '#d9a35b');
  x.fillStyle = g; x.fillRect(0, 0, 1400, 1000);
  x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.arc(700, 470, 150, 0, 7); x.fill(); x.fillRect(560, 600, 280, 400);
  return (placeholderCv = c);
}

/* ---------- picking the cover photo (sharpness, exposure, contrast, colour, framing) ---------- */
async function scorePhoto(it) {
  const bmp = await loadBitmap(it.file);
  const iw = bmp.width, ih = bmp.height, s = 160 / Math.max(iw, ih);
  const w = Math.max(8, Math.round(iw * s)), h = Math.max(8, Math.round(ih * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const d = x.getImageData(0, 0, w, h).data, n = w * h, L = new Float32Array(n);
  let sum = 0, clip = 0, chroma = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], l = .2126 * r + .7152 * g + .0722 * b;
    L[p] = l; sum += l; if (l < 12 || l > 243) clip++;
    chroma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  const mean = sum / n; let vr = 0;
  for (let p = 0; p < n; p++) vr += (L[p] - mean) * (L[p] - mean);
  const std = Math.sqrt(vr / n);
  let lap = 0, wt = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let xx = 1; xx < w - 1; xx++) {
      const p = y * w + xx, v = 4 * L[p] - L[p - 1] - L[p + 1] - L[p - w] - L[p + w];
      const dx = (xx / w - .5) * 2, dy = (y / h - .5) * 2, cw = 1.6 - .9 * Math.min(1, Math.hypot(dx, dy));
      lap += v * v * cw; wt += cw;
    }
  }
  const sharpN = clamp(Math.log10(1 + lap / wt) / 3.2);
  const expN = (1 - clamp(Math.abs(mean - 118) / 118)) * (1 - clamp((clip / n) * 2.5));
  const conN = clamp(std / 70), colN = clamp((chroma / n) / 70);
  const aspectN = 1 - clamp(Math.abs(Math.log((iw / ih) / .75)) / Math.log(2.2));
  const resN = clamp((iw * ih) / 1.2e6);
  return .38 * sharpN + .22 * expN + .14 * conN + .08 * colN + .10 * aspectN + .08 * resN;
}
function pickCover() {
  let best = -1, bi = state.cover;
  state.items.forEach((it, i) => { if (it.score != null && it.score > best) { best = it.score; bi = i; } });
  if (best < 0) return;
  state.cover = bi; renderStrip(); changed();
}
async function scoreNew(list) {
  state.scoring++; setStatus('جاري اختيار أفضل صورة للغلاف…');
  try {
    for (const it of list) {
      try { it.score = await scorePhoto(it); } catch (e) { it.score = 0; }
      await sleep(0);
    }
  } finally { state.scoring--; }
  if (!state.scoring) { if (!state.coverManual) pickCover(); else changed(); setStatus(''); }
}

/* ---------- grading ---------- */
function* boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), inv = 1 / (2 * r + 1);
  const pass = (a, b, horiz) => {
    const len = horiz ? w : h, cnt = horiz ? h : w, stride = horiz ? 1 : w, step = horiz ? w : 1;
    for (let k = 0; k < cnt; k++) {
      const base = k * step; let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[base + Math.min(len - 1, Math.max(0, i)) * stride];
      for (let i = 0; i < len; i++) {
        b[base + i * stride] = sum * inv;
        sum += a[base + Math.min(len - 1, i + r + 1) * stride] - a[base + Math.max(0, i - r) * stride];
      }
    }
  };
  pass(src, tmp, true); yield; pass(tmp, out, false); yield; pass(out, tmp, true); yield; pass(tmp, out, false);
  return out;
}

function* gradeSteps(ctx, w, h, f) {
  if (!(f.intensity > 0) && !f.grain && !f.vig && !f.sharp && !f.clarity && !f.glow) return;
  const id = ctx.getImageData(0, 0, w, h), d = id.data;
  const k = f.intensity, [sr, sg, sb] = f.shadow, [hr, hg, hb] = f.hi, fade = f.fade, warm = f.warm * 0.06, vg = f.vig;
  const grass = f.grass, sky = f.sky, duo = f.duo, dk = f.dk, lt = f.lt;
  const cx = w / 2, cy = h / 2, inv = 1 / Math.hypot(cx, cy);
  for (let y = 0; y < h; y++) {
    const dy2 = (y - cy) * (y - cy);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const or = d[i] / 255, og = d[i + 1] / 255, ob = d[i + 2] / 255;
      let r = or * f.bright, g = og * f.bright, b = ob * f.bright;
      r = (r - .5) * f.contrast + .5; g = (g - .5) * f.contrast + .5; b = (b - .5) * f.contrast + .5;
      let l = .2126 * r + .7152 * g + .0722 * b;
      if (grass) { const gd = g - (r > b ? r : b); if (gd > 0) { const m = 1 + grass * Math.min(1, gd * 5); r = l + (r - l) * m; g = l + (g - l) * m; b = l + (b - l) * m; } }
      if (sky) { const bd = b - (r > g ? r : g); if (bd > 0) { const m = 1 + sky * Math.min(1, bd * 5); r = l + (r - l) * m; g = l + (g - l) * m; b = l + (b - l) * m; } }
      r = l + (r - l) * f.sat; g = l + (g - l) * f.sat; b = l + (b - l) * f.sat;
      if (duo) {
        const lc = Math.min(1, Math.max(0, .2126 * r + .7152 * g + .0722 * b));
        r += (dk[0] + (lt[0] - dk[0]) * lc - r) * duo; g += (dk[1] + (lt[1] - dk[1]) * lc - g) * duo; b += (dk[2] + (lt[2] - dk[2]) * lc - b) * duo;
      }
      l = .2126 * r + .7152 * g + .0722 * b;
      const sh = 1 - smooth(0, .6, l), hi = smooth(.4, 1, l);
      r += sr * sh + hr * hi + warm; g += sg * sh + hg * hi; b += sb * sh + hb * hi - warm;
      if (fade) { r = fade + r * (1 - fade); g = fade + g * (1 - fade); b = fade + b * (1 - fade); }
      r = or + (r - or) * k; g = og + (g - og) * k; b = ob + (b - ob) * k;
      if (vg) { const dx = x - cx, v = 1 - vg * smooth(.35, 1, Math.sqrt(dx * dx + dy2) * inv) * .85; r *= v; g *= v; b *= v; }
      d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255;
    }
    if ((y & 63) === 63) yield;
  }
  if (f.clarity || f.glow) {
    const n = w * h, Lf = new Float32Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) Lf[p] = (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) / 255;
    yield;
    const Lb = yield* boxBlur(Lf, w, h, Math.max(2, Math.round(w * .02)));
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const diff = Lf[p] - Lb[p], mid = Math.max(.2, 1 - Math.abs(Lf[p] - .5) * 1.2);
      const add = f.clarity * diff * 255 * mid * 1.1, gl = f.glow * Math.max(0, Lb[p] - .45) * 255;
      d[i] += add + gl; d[i + 1] += add + gl * .95; d[i + 2] += add + gl * .85;
    }
    yield;
  }
  if (f.sharp) {
    const src = new Uint8ClampedArray(d), kk = f.sharp * 0.6, w4 = w * 4;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) { const j = i + c, v = src[j]; d[j] = v + kk * (4 * v - src[j - 4] - src[j + 4] - src[j - w4] - src[j + w4]); }
      }
      if ((y & 63) === 63) yield;
    }
  }
  if (f.grain) {
    const amp = f.grain * 255 * 0.16;
    for (let s0 = 0; s0 < d.length; s0 += 262144) {
      const e0 = Math.min(d.length, s0 + 262144);
      for (let i = s0; i < e0; i += 4) {
        const l = (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) / 255;
        const n = (Math.random() - .5) * 2 * amp * (1 - Math.abs(l - .5) * 1.1);
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      }
      yield;
    }
  }
  ctx.putImageData(id, 0, 0);
}

const grade = (ctx, w, h, f) => runSync(gradeSteps(ctx, w, h, f));

function drawFit(ctx, img, w, h, mode) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = mode === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  if (mode === 'contain') { ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

/* photo (filtered) underneath, template overlay on top: exactly one design per photo */
/* ---------- portrait mode: sharp person, blurred / dimmed / mono background ---------- */
const CAN_FILTER = (() => { try { return typeof document.createElement('canvas').getContext('2d').filter === 'string'; } catch (e) { return false; } })();
function blurInto(dst, srcCv, px) {                 // gaussian-like blur; falls back to scale pyramid where ctx.filter is missing (older iOS)
  const w = srcCv.width, h = srcCv.height;
  if (CAN_FILTER) { dst.filter = px > 0.3 ? `blur(${px.toFixed(1)}px)` : 'none'; dst.drawImage(srcCv, 0, 0); dst.filter = 'none'; return; }
  let cur = srcCv; const f = Math.max(1, Math.round(px / 2));
  for (let k = 0; k < 2; k++) { const t = document.createElement('canvas'); t.width = Math.max(8, Math.round(w / (f * (k ? 1.5 : 2)))); t.height = Math.max(8, Math.round(h / (f * (k ? 1.5 : 2)))); const x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, t.width, t.height); cur = t; }
  dst.imageSmoothingQuality = 'high'; dst.drawImage(cur, 0, 0, w, h);
}
function applyIsolation(ctx, cv, iso, fit) {
  const w = cv.width, h = cv.height, mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const sharp = mk(); sharp.getContext('2d').drawImage(cv, 0, 0);                    // the untouched photo
  const m = mk(), mc = m.getContext('2d'); drawFit(mc, iso.mask, w, h, fit);          // person mask aligned with the photo
  // background
  let bg = sharp;
  if (iso.style === 'bw' || iso.style === 'dark') { bg = mk(); const bx = bg.getContext('2d'); if (CAN_FILTER) bx.filter = iso.style === 'bw' ? 'grayscale(1) contrast(1.1)' : 'brightness(.5) saturate(.75)'; bx.drawImage(sharp, 0, 0); bx.filter = 'none'; }
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, w, h);
  blurInto(ctx, bg, iso.blur / 100 * w * 0.016);
  if (iso.dim > 0) { ctx.globalAlpha = iso.dim / 100 * 0.6; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
  // person: sharp, slightly punchier
  const s = mk(), sc = s.getContext('2d'), p = iso.pop / 100;
  if (CAN_FILTER && p > 0) sc.filter = `contrast(${(1 + .14 * p).toFixed(3)}) saturate(${(1 + .28 * p).toFixed(3)}) brightness(${(1 + .05 * p).toFixed(3)})`;
  sc.drawImage(sharp, 0, 0); sc.filter = 'none';
  sc.globalCompositeOperation = 'destination-in'; if (CAN_FILTER) sc.filter = `blur(${(w * 0.003).toFixed(1)}px)`; sc.drawImage(m, 0, 0); sc.filter = 'none';
  ctx.drawImage(s, 0, 0); ctx.restore();
}
/* person mask: MediaPipe selfie-multiclass (lazy, from CDN) -> alpha canvas; fallback = soft centre ellipse */
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
let segP = null;
function loadSegmenter() {
  if (segP) return segP;
  segP = (async () => {
    const mod = await import(MP + '/vision_bundle.mjs');
    const fs = await mod.FilesetResolver.forVisionTasks(MP + '/wasm');
    return mod.ImageSegmenter.createFromOptions(fs, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite' },
      runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true
    });
  })();
  segP.catch(() => { segP = null; });
  return segP;
}
async function mediapipeMask(cv) {
  const seg = await Promise.race([loadSegmenter(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 30000))]);
  const res = seg.segment(cv), bgm = res.confidenceMasks[0];
  const w = bgm.width, h = bgm.height, f = bgm.getAsFloat32Array();
  const m = document.createElement('canvas'); m.width = w; m.height = h;
  const x = m.getContext('2d'), id = x.createImageData(w, h);
  for (let i = 0; i < f.length; i++) { let p = 1 - f[i]; p = Math.min(1, Math.max(0, (p - .35) / .3)); id.data[i * 4 + 3] = Math.round(p * p * (3 - 2 * p) * 255); }
  x.putImageData(id, 0, 0);
  if (res.close) res.close();
  return m;
}
function ellipseMask(cv) {
  const w = 256, h = Math.max(32, Math.round(256 * cv.height / cv.width)), m = document.createElement('canvas'); m.width = w; m.height = h;
  const x = m.getContext('2d'); x.translate(w / 2, h * .52); x.scale(.30, .48);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.72, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(-w * 2, -h * 2, w * 4, h * 4); return m;
}
let isoWarned = false;
async function makeMask(cv) {
  try {
    if (typeof window.OSN_SEGMENT === 'function') return await window.OSN_SEGMENT(cv);
    return await mediapipeMask(cv);
  } catch (e) {
    if (!isoWarned) { isoWarned = true; banner('تعذّر تحميل نموذج العزل الذكي (يحتاج إنترنت أول مرة). استُعمل عزل تقريبي بالمنتصف.', 'warn'); }
    return ellipseMask(cv);
  }
}
async function ensureMask(it, cv) {
  if (it.mask) return it.mask;
  if (it.maskP) return it.maskP;
  it.maskP = makeMask(cv).then(m => { it.mask = m; it.maskP = null; return m; });
  return it.maskP;
}
function* renderSteps(src, role, o, scale) {
  const t = role === 'cover' ? ov.cover : ov.minimal;
  const W = OUT_W, H = Math.round(W * t.naturalHeight / t.naturalWidth);
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
  const ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high';
  drawFit(ctx, src, cv.width, cv.height, o.fit);
  yield;
  const iso = o.filter && o.filter.iso;
  if (iso && iso.on && iso.mask) { applyIsolation(ctx, cv, iso, o.fit); yield; }
  yield* gradeSteps(ctx, cv.width, cv.height, o.filter);
  ctx.drawImage(t, 0, 0, cv.width, cv.height);
  return cv;
}
const renderPhoto = (src, role, o, scale) => runSync(renderSteps(src, role, o, scale));

/* ---------- templates (default + custom) ---------- */
const overlaysReady = (async () => {
  for (const key of ['cover', 'minimal']) {
    try { defaults[key] = await loadImg(DEFAULT_SRC[key]); } catch (e) { defaults[key] = null; }
    let custom = null, data = null;
    try { data = localStorage.getItem(LS_KEY[key]); if (data) custom = await loadImg(data); } catch (e) { custom = null; }
    ov[key] = custom || defaults[key];
    if (custom) $(key === 'cover' ? '#tpCover' : '#tpMin').src = data;
  }
})();

function setCustomOverlay(key, file) {
  const r = new FileReader();
  r.onload = async () => {
    try {
      const img = await loadImg(r.result); ov[key] = img;
      $(key === 'cover' ? '#tpCover' : '#tpMin').src = r.result;
      try { localStorage.setItem(LS_KEY[key], r.result); } catch (e) { setStatus('القالب يعمل الآن، لكن حجمه كبير فلن يُحفظ للمرة القادمة.'); }
      changed();
    } catch (e) { setStatus('تعذّر قراءة صورة القالب.'); }
  };
  r.readAsDataURL(file);
}
function resetOverlay(key) {
  try { localStorage.removeItem(LS_KEY[key]); } catch (e) { /* ignore */ }
  ov[key] = defaults[key];
  $(key === 'cover' ? '#tpCover' : '#tpMin').src = DEFAULT_SRC[key];
  changed();
}

/* ---------- preview ---------- */
let timer = 0, token = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 40); }
function changed() { if (state.items.length < 2) state.applied = draftSnap(); ver++; updateShareBtn(); schedule(); schedulePrep(); }

async function refresh() {
  const my = ++token;
  await overlaysReady;
  const it = state.items[state.cur];
  const src = it ? await ensureWork(it) : placeholder();
  if (my !== token) return;
  if (!ov.cover || !ov.minimal) { banner('⚠️ تعذّر تحميل القالب: الملفان cover.png و minimal.png غير موجودين في مستودع GitHub. ارفعهما ثم أعد فتح الصفحة.', 'error'); return; }
  const role = !it || state.cur === state.cover ? 'cover' : 'minimal';
  const opts = getOpts();
  const iso = opts.filter && opts.filter.iso;
  if (it && iso && iso.on && !state.compare) {
    if (!it.mask) setStatus('جاري عزل الشخص…');
    const m = await ensureMask(it, src);
    if (my !== token) return;
    iso.mask = m; setStatus('');
  }
  $('#holder').replaceChildren(renderPhoto(src, role, opts, PREVIEW_SCALE));
  let cap;
  if (state.compare) cap = 'قبل الفلتر (الصورة الأصلية داخل القالب)';
  else if (state.hover) cap = 'معاينة الفلتر: ' + PRESETS[state.hover].name;
  else if (!it) cap = 'معاينة تجريبية';
  else if (role === 'cover') cap = state.coverManual ? 'الغلاف (اخترتَه أنت): يحمل TRAINING الكبير' : 'الغلاف (اختيار تلقائي: الأوضح والأفضل إضاءة): يحمل TRAINING الكبير';
  else cap = 'القالب المينيماليست';
  if (isDirty() && !state.compare && !state.hover) cap += ' · معاينة على هذه الصورة فقط';
  $('#cap').textContent = cap;
  $('#empty').style.display = it ? 'none' : '';
  $('#setCover').hidden = !(it && state.cur !== state.cover);
  $('#autoCover').hidden = !(it && state.coverManual && state.items.length > 1);
  $('#cmp').hidden = !it;
}

/* ---------- filters UI: categories + live thumbnails ---------- */
function renderCats() {
  const holder = $('#cats');
  for (const [key, label] of Object.entries(CATS)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (key === state.cat ? ' on' : ''); b.dataset.c = key; b.textContent = label;
    b.addEventListener('click', () => { state.cat = key; $$('.chip').forEach(c => c.classList.toggle('on', c.dataset.c === key)); applyCat(); $('#presets').scrollTo({ left: 0 }); });
    holder.append(b);
  }
}
function applyCat() { $$('.pr').forEach(b => { const c = PRESETS[b.dataset.k].cat; b.hidden = !(state.cat === 'all' || c === 'all' || c === state.cat); }); }
function renderPresetThumbs() {
  const holder = $('#presets');
  const src = state.items[state.cur]?.work || placeholder();
  if (!holder.children.length) {
    for (const [key, p] of Object.entries(PRESETS)) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pr'; b.dataset.k = key;
      const c = document.createElement('canvas'); c.width = 96; c.height = 120;
      const s = document.createElement('span'); s.textContent = p.name;
      b.append(c, s); holder.append(b);
      b.addEventListener('click', () => { state.hover = null; choosePreset(key); });
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { state.hover = key; schedule(); } });
      b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && state.hover) { state.hover = null; schedule(); } });
    }
    applyCat();
  }
  for (const b of $$('.pr', holder)) {
    const key = b.dataset.k, c = $('canvas', b), x = c.getContext('2d');
    drawFit(x, src, 96, 120, 'cover');
    grade(x, 96, 120, { ...PRESETS[key], intensity: 1 });
    b.classList.toggle('on', key === state.preset);
  }
}
function choosePreset(key) {
  state.preset = key;
  const p = PRESETS[key];
  ['bri', 'con', 'sat', 'warm'].forEach(id => { $('#' + id).value = 0; });
  $('#intensity').value = 100;
  $('#grain').value = Math.round(p.grain * 100); $('#vig').value = Math.round(p.vig * 100); $('#sharp').value = Math.round(p.sharp * 100);
  syncOutputs(); $$('.pr').forEach(b => b.classList.toggle('on', b.dataset.k === key));
  save(); onDraftChange();
}

/* ---------- photos list ---------- */
function renderStrip() {
  const strip = $('#strip'); strip.replaceChildren();
  state.items.forEach((it, i) => {
    const d = document.createElement('div'); d.className = 'th' + (i === state.cur ? ' on' : '');
    const img = document.createElement('img'); img.src = it.url; img.alt = '';
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.title = 'حذف';
    x.addEventListener('click', e => { e.stopPropagation(); removeItem(i); });
    d.append(img, x);
    if (i === state.cover) { const bg = document.createElement('div'); bg.className = 'bg'; bg.textContent = '⭐ غلاف'; d.append(bg); }
    d.addEventListener('click', () => select(i));
    strip.append(d);
  });
  $('#count').textContent = `${state.items.length} صورة`;
  $('#drop').classList.toggle('compact', state.items.length > 0);
  $('.pics').classList.toggle('has', state.items.length > 0);
}
async function select(i) {
  state.cur = i;
  state.items.forEach((it, k) => { if (k !== i) it.work = null; });
  if (state.items[i]) await ensureWork(state.items[i]);
  renderStrip(); renderPresetThumbs(); schedule();
}
function removeItem(i) {
  const [it] = state.items.splice(i, 1); URL.revokeObjectURL(it.url);
  if (!state.items.length) { state.cover = 0; state.coverManual = false; clearResults(); }
  else if (i === state.cover) { state.coverManual = false; state.cover = Math.min(i, state.items.length - 1); pickCover(); }
  else if (i < state.cover) state.cover--;
  select(state.items.length ? Math.min(i, state.items.length - 1) : -1); changed();
}
function addFiles(list) {
  const files = [...list].filter(f => f.type.startsWith('image/'));
  if (!files.length) { setStatus('لم يتم العثور على صور صالحة (صيغة HEIC غير مدعومة في بعض المتصفحات).'); return; }
  const fresh = files.map(f => ({ file: f, url: URL.createObjectURL(f), work: null, score: null }));
  if (!state.items.length) { state.cover = 0; state.coverManual = false; }
  state.items.push(...fresh);
  select(state.cur >= 0 ? state.cur : 0); changed();
  scoreNew(fresh);
}
function clearAll() {
  state.items.forEach(i => URL.revokeObjectURL(i.url)); state.items = []; state.cover = 0; state.coverManual = false;
  clearResults(); select(-1); changed(); setStatus('');
}

/* ---------- status / lock ---------- */
function setStatus(t) { $('#status').textContent = t; }
function lock(on) { state.busy = on; $('#export').disabled = on; updateShareBtn(); }
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/* ---------- full-screen viewer: browse the finished photos before saving / sharing ---------- */
let viewerOpen = false, vIdx = 0, origUrl = null, origFor = -1;
function openViewer(i) {
  if (!resultFiles.length) { setStatus('الصور لم تجهز بعد، انتظر قليلًا.'); return; }
  vIdx = Math.max(0, Math.min(i < 0 ? 0 : i, resultFiles.length - 1)); viewerOpen = true;
  $('#viewer').hidden = false; document.body.classList.add('noscroll');
  try { history.pushState({ osnViewer: 1 }, ''); } catch (e) { /* ignore */ }
  renderViewer();
}
function closeViewer(fromPop) {
  if (!viewerOpen) return; viewerOpen = false; $('#viewer').hidden = true; document.body.classList.remove('noscroll');
  showOrig(false);
  if (!fromPop) { try { if (history.state && history.state.osnViewer) history.back(); } catch (e) { /* ignore */ } }
}
function renderViewer() {
  const n = resultFiles.length; if (!n) { closeViewer(); return; }
  vIdx = Math.min(vIdx, n - 1); const f = resultFiles[vIdx];
  $('#vImg').src = f.url; showOrig(false);
  $('#vCount').textContent = `${vIdx + 1} / ${n}`;
  const building = state.prepCount > 0 ? ' · جاري تجهيز الباقي…' : '';
  $('#vLabel').textContent = f.label + building;
  const th = $('#vThumbs');
  if (th.children.length !== n) {
    th.replaceChildren(); resultFiles.forEach((g, k) => { const im = new Image(); im.src = g.url; im.alt = ''; im.addEventListener('click', () => { vIdx = k; renderViewer(); }); th.append(im); });
  }
  [...th.children].forEach((c, k) => c.classList.toggle('on', k === vIdx));
  const cur = th.children[vIdx]; if (cur && cur.scrollIntoView) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
  $('#vPrev').disabled = vIdx === 0; $('#vNext').disabled = vIdx === n - 1;
}
function vGo(d) { const k = vIdx + d; if (k < 0 || k >= resultFiles.length) return; vIdx = k; renderViewer(); }
function showOrig(on) {
  const f = resultFiles[vIdx], o = $('#vOrig');
  if (on && f && state.items[f.srcIdx]) {
    if (origFor !== f.srcIdx) { if (origUrl) URL.revokeObjectURL(origUrl); origUrl = URL.createObjectURL(state.items[f.srcIdx].file); origFor = f.srcIdx; }
    o.src = origUrl; o.hidden = false; $('#vTag').hidden = false; $('#vImg').style.opacity = 0;
  } else { o.hidden = true; $('#vTag').hidden = true; $('#vImg').style.opacity = ''; }
}
function wireViewer() {
  $('#openViewer').addEventListener('click', () => openViewer(0));
  $('#dockView').addEventListener('click', () => openViewer(0));
  $('#vClose').addEventListener('click', () => closeViewer());
  $('#vPrev').addEventListener('click', () => vGo(-1)); $('#vNext').addEventListener('click', () => vGo(1));
  const c = $('#vCmp'), on = e => { e.preventDefault(); showOrig(true); }, off = () => showOrig(false);
  c.addEventListener('pointerdown', on); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => c.addEventListener(ev, off));
  c.addEventListener('contextmenu', e => e.preventDefault());
  $('#vShare').addEventListener('click', () => { const f = resultFiles[vIdx]; if (f) shareOne(f); });
  $('#vSave').addEventListener('click', () => { const f = resultFiles[vIdx]; if (f) { download(f.blob, f.name); setStatus('تم حفظ ' + f.name); } });
  $('#vAll').addEventListener('click', () => { closeViewer(); onDockClick(); });
  let x0 = null, y0 = 0; const st = $('#vStage');
  st.addEventListener('touchstart', e => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } else x0 = null; }, { passive: true });
  st.addEventListener('touchend', e => { if (x0 === null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) vGo(dx < 0 ? 1 : -1); });
  document.addEventListener('keydown', e => { if (!viewerOpen) return; if (e.key === 'Escape') closeViewer(); else if (e.key === 'ArrowLeft') vGo(1); else if (e.key === 'ArrowRight') vGo(-1); });
  window.addEventListener('popstate', () => closeViewer(true));
}

/* ---------- build final images in the background (cover first, then the rest) ---------- */
const resultFiles = [];
function clearResults() {
  closeViewer(); resultFiles.length = 0; $('#rcount').textContent = ''; $('#dockView').hidden = true;
  if (prepared) prepared.files.forEach(f => URL.revokeObjectURL(f.url));
  prepared = null; $('#rgrid').replaceChildren(); $('#results').hidden = true; $('#barFill').style.width = '0'; updateShareBtn();
}
function addCard(f) {
  $('#results').hidden = false;
  const d = document.createElement('div'); d.className = 'rc';
  const im = new Image(); im.src = f.url; im.alt = f.name; im.addEventListener('click', () => openViewer(resultFiles.indexOf(f)));
  resultFiles.push(f); $('#rcount').textContent = resultFiles.length + ' صورة'; $('#dockView').hidden = false;
  if (viewerOpen) renderViewer();
  const lb = document.createElement('div'); lb.className = 'lb'; lb.textContent = f.label;
  const row = document.createElement('div'); row.className = 'rb';
  const sh = document.createElement('button'); sh.type = 'button'; sh.textContent = 'مشاركة'; sh.className = 'sh';
  sh.addEventListener('click', () => shareOne(f));
  const sv = document.createElement('button'); sv.type = 'button'; sv.textContent = 'حفظ';
  sv.addEventListener('click', () => download(f.blob, f.name));
  row.append(sh, sv); d.append(im, lb, row); $('#rgrid').append(d);
}
let prepTimerSet = false;
const onPrepError = e => { console.error(e); banner('تعذّر تجهيز الصور: ' + ((e && e.message) || e), 'error'); updateShareBtn(); };
function schedulePrep() {
  clearTimeout(prepTimer); prepTimerSet = false;
  if (state.items.length && !state.scoring) { prepTimerSet = true; prepTimer = setTimeout(() => { prepTimerSet = false; ensurePrepared().catch(onPrepError); }, PREP_DELAY); }
  updateShareBtn();
}
/* "apply to all": only now are the other photos re-rendered with the previewed filter */
function applyDraft() {
  state.applied = draftSnap();
  ver++; clearTimeout(prepTimer); prepTimerSet = false;
  setStatus('جاري تطبيق الفلتر على كل الصور…');
  if (state.items.length && !state.scoring) ensurePrepared().catch(onPrepError);
  updateShareBtn(); schedule();
}
function onDraftChange() {
  schedule();
  if (state.items.length < 2) { state.applied = draftSnap(); if (state.items.length) changed(); }
  updateShareBtn();
}
async function buildPrepared(v0) {
  state.prepCount++; state.prog = ''; updateShareBtn();
  try {
    if (prepared) clearResults();
    $('#rgrid').replaceChildren(); resultFiles.length = 0; $('#rcount').textContent = '';
    await overlaysReady;
    if (!ov.cover || !ov.minimal) throw new Error('ملفات القالب غير محمّلة');
    const o = getOpts(true), q = +$('#quality').value / 100, order = orderedIdx(), files = [];
    for (let k = 0; k < order.length; k++) {
      if (v0 !== ver) return null;
      const i = order[k], role = i === state.cover ? 'cover' : 'minimal';
      const bmp = await loadBitmap(state.items[i].file);
      let oi = o;
      if (o.filter.iso && o.filter.iso.on) {
        const wk = await ensureWork(state.items[i]);
        oi = { ...o, filter: { ...o.filter, iso: { ...o.filter.iso, mask: await ensureMask(state.items[i], wk) } } };
        if (v0 !== ver) { if (bmp.close) bmp.close(); return null; }
      }
      const cv = await runAsync(renderSteps(bmp, role, oi, 1), () => v0 !== ver);
      if (bmp.close) bmp.close();
      if (!cv || v0 !== ver) return null;
      const blob = await toBlob(cv, q);
      if (v0 !== ver) return null;
      const name = `OSN_${pad(k + 1)}${role === 'cover' ? '_cover' : ''}.jpg`;
      const f = { srcIdx: i, name, blob, url: URL.createObjectURL(blob), label: role === 'cover' ? '⭐ الغلاف' : `صورة ${k + 1}`, file: new File([blob], name, { type: 'image/jpeg' }) };
      files.push(f); addCard(f);
      $('#barFill').style.width = ((k + 1) / order.length * 100) + '%';
      state.prog = `${k + 1}/${order.length}`; setStatus(`جاري التجهيز ${state.prog}`); updateShareBtn();
      await sleep(0);
    }
    prepared = { v: v0, files, batches: null, batch: 0, size: null };
    setStatus('✓ كل الصور جاهزة، اضغط مشاركة.');
    return prepared;
  } finally { state.prepCount--; state.prog = ''; updateShareBtn(); }
}
function ensurePrepared() {
  if (prepared && prepared.v === ver) return Promise.resolve(prepared);
  if (prepPromise && prepVer === ver) return prepPromise;
  prepVer = ver;
  const pr = buildPrepared(ver).finally(() => { if (prepPromise === pr) prepPromise = null; });
  prepPromise = pr; return pr;
}
async function getPrepared() {
  for (let n = 0; n < 4; n++) { const p = await ensurePrepared(); if (p && p.v === ver) return p; }
  return null;
}

/* ---------- share (Facebook via the phone's share sheet, no account link) ---------- */
const canShareFiles = files => { try { return !!(navigator.canShare && navigator.canShare({ files })); } catch (e) { return false; } };
function makeBatches(files, size) {
  if (!navigator.share) return null;
  let n = Math.max(1, Math.min(size || files.length, files.length));
  /* Chrome on Android refuses more than 10 files per share ("Permission denied"), so respect canShare */
  if (navigator.canShare) while (n > 1 && !canShareFiles(files.slice(0, n).map(f => f.file))) n = n > 10 ? 10 : n - 1;
  const out = []; for (let s0 = 0; s0 < files.length; s0 += n) out.push(files.slice(s0, s0 + n));
  return out;
}
const isDirty = () => state.items.length > 1 && !sameSnap(draftSnap(), state.applied);
/* one big button: "apply to all" while the preview filter is not applied yet, otherwise "share all";
   it stays disabled while photos are still being prepared, so a tap always finds them ready */
function updateShareBtn() {
  const b = $('#shareAll'), n = state.items.length, ok = !!(prepared && prepared.v === ver), dirty = isDirty();
  const working = state.prepCount > 0 || prepTimerSet || state.scoring > 0;
  let t, dis = false;
  if (!n) t = 'مشاركة الكل';
  else if (dirty) t = `✔ طبّق «${PRESETS[state.preset].name}» على الكل (${n})`;
  else if (ok) t = prepared.batches && prepared.batches.length > 1 ? `مشاركة الدفعة ${prepared.batch + 1} من ${prepared.batches.length} ✓` : `مشاركة الكل (${n}) ✓`;
  else if (working) { t = `⏳ جاري تجهيز الصور… ${state.prog}`; dis = true; }
  else t = `مشاركة الكل (${n})`;
  b.textContent = t; b.disabled = dis || state.busy;
  b.classList.toggle('ready', ok && !dirty); b.classList.toggle('apply', dirty);
  $$('.pr').forEach(x => x.classList.toggle('ap', n > 0 && !!state.applied && x.dataset.k === state.applied.preset));
}
function onDockClick() { if (isDirty()) applyDraft(); else shareAll(); }
/* the share sheet must open inside the tap, so when the photos are ready nothing is awaited before navigator.share */
function shareAll() {
  if (state.busy) return;
  if (!state.items.length) { setStatus('اختر صورك أولاً.'); return; }
  if (prepared && prepared.v === ver) { doShare(prepared, true); return; }
  slowShare();
}
async function slowShare() {
  setStatus('جاري تجهيز الصور…');
  let p;
  try { p = await getPrepared(); } catch (e) { onPrepError(e); return; }
  if (!p) { setStatus('تغيّرت الإعدادات أثناء التجهيز. اضغط الزر مرة أخرى.'); return; }
  doShare(p, false);
}
function shareFailed(e, p, direct) {
  const nm = (e && e.name) || 'Error', msg = (e && e.message) || String(e);
  if (nm === 'AbortError') { setStatus('أُلغيت المشاركة.'); return; }
  if (!direct && nm === 'NotAllowedError') { setStatus('الصور جاهزة. اضغط الزر مرة أخرى للمشاركة.'); return; }
  if (!p) { banner(`تعذّرت مشاركة الصورة (${nm}): ${msg}`, 'warn'); return; }
  p.size = Math.max(1, Math.floor((p.size || SHARE_BATCH) / 2)); p.batches = null; p.batch = 0;
  const mb = (p.files.reduce((t, f) => t + f.blob.size, 0) / 1048576).toFixed(1);
  banner(`تعذّرت المشاركة [${nm}] ${msg} (${p.files.length} صورة، ${mb} MB). اضغط الزر مرة أخرى: سيجرّب التطبيق نصف العدد. إن استمر الفشل استخدم «💾 حفظ الكل في المعرض».`, 'warn');
  setStatus('تعذّرت المشاركة. اضغط الزر لمحاولة جديدة بعدد أقل من الصور.');
}
async function doShare(p, direct) {
  if (!p.batches) {
    p.batches = makeBatches(p.files, p.size || Math.min(+$('#batch').value || SHARE_BATCH, p.files.length));
    if (p.batches) p.size = p.batches[0].length;
  }
  if (p.batches && p.batches.length > 1 && p.batch === 0 && !p.noted) {
    p.noted = true;
    banner(`المتصفح يسمح بـ${p.batches[0].length} صور فقط في المشاركة الواحدة، فستُرسل ${p.files.length} صورة على ${p.batches.length} دفعات: بعد كل دفعة اضغط الزر مرة أخرى. أو اضغط «💾 حفظ الكل في المعرض» وانشرها كلها معًا من فيسبوك.`, 'warn');
  }
  if (!p.batches) { banner('المشاركة المباشرة غير مدعومة في هذا المتصفح. افتح التطبيق من الهاتف (Chrome أو Safari) أو استخدم زر ZIP.', 'warn'); updateShareBtn(); return; }
  updateShareBtn();
  try {
    await navigator.share({ files: p.batches[p.batch].map(f => f.file) });
    p.batch++;
    if (p.batch >= p.batches.length) { p.batch = 0; setStatus('تمت مشاركة كل الصور.'); }
    else setStatus(`تمت الدفعة ${p.batch} من ${p.batches.length}. اضغط الزر لمشاركة الدفعة التالية.`);
  } catch (e) { shareFailed(e, p, direct); }
  updateShareBtn();
}
async function shareOne(f) {
  if (!canShareFiles([f.file])) { setStatus('المشاركة المباشرة غير مدعومة هنا. استخدم «حفظ».'); return; }
  try { await navigator.share({ files: [f.file] }); setStatus('تمت مشاركة الصورة.'); } catch (e) { shareFailed(e, null, true); }
}

/* ---------- ZIP ---------- */
async function exportZip() {
  if (state.busy) return;
  if (!state.items.length) { setStatus('اختر صورك أولاً.'); return; }
  if (isDirty()) { setStatus('اضغط «طبّق على الكل» أولًا حتى تشمل الصور المحفوظة الفلتر المعروض.'); return; }
  lock(true);
  try {
    setStatus('جاري تجهيز الصور…');
    const p = await getPrepared();
    if (!p) { setStatus('تغيّرت الإعدادات أثناء التجهيز. اضغط الزر مرة أخرى.'); return; }
    if (typeof JSZip === 'undefined') { for (const f of p.files) { download(f.blob, f.name); await sleep(400); } }
    else {
      let part = 1;
      for (let s = 0; s < p.files.length; s += ZIP_PART) {
        const zip = new JSZip(); p.files.slice(s, s + ZIP_PART).forEach(f => zip.file(f.name, f.blob));
        setStatus('جاري إنشاء ملف ZIP…');
        download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `OSN_photos_${pad(part++)}.zip`);
        await sleep(500);
      }
    }
    setStatus(`تم! ${p.files.length} صورة.`);
  } catch (e) { console.error(e); setStatus('حدث خطأ: ' + e.message); }
  finally { lock(false); }
}

/* ---------- persistence ---------- */
const SAVE = ['fit', 'intensity', 'bri', 'con', 'sat', 'warm', 'grain', 'vig', 'sharp', 'quality', 'batch'];
function save() {
  const d = {}; SAVE.forEach(id => { d[id] = $('#' + id).value; }); d.preset = state.preset;
  try { localStorage.setItem('osn-studio-v2', JSON.stringify(d)); } catch (e) { /* ignore */ }
}
function restore() {
  try {
    const d = JSON.parse(localStorage.getItem('osn-studio-v2') || 'null');
    if (!d) return;
    SAVE.forEach(id => { if (id in d) $('#' + id).value = d[id]; });
    if (d.preset && PRESETS[d.preset]) state.preset = d.preset;
  } catch (e) { /* ignore */ }
}
function syncOutputs() { $$('.rng').forEach(l => { const r = $('input', l), o = $('output', l); if (o) o.textContent = r.value; }); }

/* ---------- install as an app (PWA: Android + iOS) ---------- */
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function initInstall() {
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) setStatus('تم تحديث التطبيق. أغلقه وافتحه من جديد لتفعيل التحديث.'); });
  }
  const btn = $('#installBtn'), hint = $('#iosHint');
  if (isStandalone()) { btn.hidden = true; return; }
  btn.hidden = false;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
  window.addEventListener('appinstalled', () => { btn.hidden = true; deferredInstall = null; setStatus('تم تثبيت التطبيق.'); });
  btn.addEventListener('click', async () => {
    if (deferredInstall) { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) { /* ignore */ } deferredInstall = null; return; }
    hint.textContent = isIOS()
      ? 'في آيفون (Safari): اضغط زر المشاركة ⬆︎ في أسفل الشاشة ثم اختر «إضافة إلى الشاشة الرئيسية».'
      : 'من قائمة المتصفح ⋮ اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».';
    hint.hidden = !hint.hidden;
  });
}

/* ---------- self-check: tells you which GitHub file is missing or old ---------- */
const REQUIRED_IDS = ['files', 'drop', 'clear', 'count', 'strip', 'holder', 'cap', 'empty', 'presets', 'cats', 'cmp', 'setCover', 'autoCover',
  'shareAll', 'export', 'status', 'barFill', 'rgrid', 'results', 'resClear', 'saveAll', 'installBtn', 'iosHint', 'fit', 'quality', 'intensity', 'bri', 'con',
  'sat', 'warm', 'grain', 'sharp', 'vig', 'batch', 'isoOn', 'isoStyle', 'openViewer', 'dockView', 'viewer', 'vImg', 'vOrig', 'vThumbs', 'rcount', 'isoBlur', 'isoPop', 'isoDim', 'isoPanel', 'isoBtn', 'tpCover', 'tpMin', 'coverFile', 'minFile', 'coverClear', 'minClear'];
async function checkFiles() {
  if (!/^https?:$/.test(location.protocol) || navigator.onLine === false) return;
  const missingOf = async list => {
    const out = [];
    await Promise.all(list.map(async f => { try { const r = await fetch(f, { method: 'HEAD', cache: 'no-store' }); if (!r.ok) out.push(f); } catch (e) { /* offline */ } }));
    return out;
  };
  const [need, opt] = await Promise.all([
    missingOf(['cover.png', 'minimal.png', 'crest.png', 'style.css']),
    missingOf(['jszip.min.js', 'manifest.json', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'])
  ]);
  if (need.length) banner('⚠️ ملفات ناقصة في مستودع GitHub: ' + need.join('، ') + '. ارفعها من ملف ZIP ثم أعد فتح الصفحة.', 'error');
  else if (opt.length) banner('ملفات ناقصة في GitHub: ' + opt.join('، ') + ' (التطبيق يعمل، لكن التثبيت أو ZIP قد لا يعملان).', 'warn');
}

/* ---------- wiring ---------- */
function init() {
  const lost = REQUIRED_IDS.filter(id => !document.getElementById(id));
  if (lost.length) { banner('⚠️ ملف index.html في GitHub قديم أو غير مكتمل. ارفع index.html الجديد من ملف ZIP ثم أعد فتح الصفحة.', 'error'); return; }
  const v = $('#ver'); if (v) v.textContent = 'الإصدار ' + APP_VERSION;
  restore(); syncOutputs(); state.applied = draftSnap();
  $('#files').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
  $('#clear').addEventListener('click', clearAll);
  $('#resClear').addEventListener('click', clearResults);
  $('#saveAll').addEventListener('click', async () => {
    const p = prepared && prepared.v === ver ? prepared : null;
    if (!p) { setStatus('الصور لم تجهز بعد، انتظر قليلًا.'); return; }
    for (let i = 0; i < p.files.length; i++) { download(p.files[i].blob, p.files[i].name); setStatus(`حفظ ${i + 1}/${p.files.length}`); await sleep(500); }
    setStatus('تم حفظ كل الصور في المعرض. افتح فيسبوك ← منشور ← صورة، واختر كل الصور دفعة واحدة.');
  });

  [...ISO_IDS, 'isoOn', 'isoStyle'].forEach(id => $('#' + id).addEventListener(id === 'isoOn' || id === 'isoStyle' ? 'change' : 'input', () => {
    if (id === 'isoOn') $('#isoPanel').hidden = !$('#isoOn').checked, $('#isoBtn').classList.toggle('on', $('#isoOn').checked);
    syncOutputs(); onDraftChange();
  }));
  wireViewer();
  SAVE.forEach(id => $('#' + id).addEventListener('input', () => {
    syncOutputs(); save();
    if (FILTER_IDS.includes(id)) onDraftChange();
    else if (id === 'quality') { ver++; updateShareBtn(); schedulePrep(); }
    else if (id === 'batch') { if (prepared) { prepared.batches = null; prepared.batch = 0; prepared.size = null; } updateShareBtn(); }
    else changed();
  }));

  const pick = (inp, key) => $(inp).addEventListener('change', e => { const f = e.target.files[0]; if (f) setCustomOverlay(key, f); });
  pick('#coverFile', 'cover'); pick('#minFile', 'minimal');
  $('#coverClear').addEventListener('click', () => { $('#coverFile').value = ''; resetOverlay('cover'); });
  $('#minClear').addEventListener('click', () => { $('#minFile').value = ''; resetOverlay('minimal'); });

  $('#setCover').addEventListener('click', () => { state.cover = state.cur; state.coverManual = true; renderStrip(); changed(); });
  $('#autoCover').addEventListener('click', () => { state.coverManual = false; pickCover(); });
  const cmp = $('#cmp'), setCmp = on => { if (state.compare !== on) { state.compare = on; schedule(); } };
  cmp.addEventListener('pointerdown', e => { e.preventDefault(); setCmp(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, () => setCmp(false)));
  cmp.addEventListener('contextmenu', e => e.preventDefault());
  $('#shareAll').addEventListener('click', onDockClick);
  $('#export').addEventListener('click', exportZip);

  initInstall();
  renderCats(); renderPresetThumbs(); updateShareBtn(); schedule();
  checkFiles();
}
init();
})();
