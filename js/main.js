// 互動狀態機：待機 → 逐句題詩（手勢、顯影、捏合詞彙）→ 自由遊玩與落款 → 收束回待機

import { POEM, GESTURES, DEFAULT_REGIONS, SIGNATURE, SEAL_TEXT, TIMING } from './config.js';
import { SoundScape } from './audio.js';
import { HandTracker } from './hands.js';
import { loadPainting } from './painting.js';
import { PaintingView } from './renderer.js';
import { RegionEditor } from './editor.js';

const $ = (id) => document.getElementById(id);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

const audio = new SoundScape();
const tracker = new HandTracker();
let view, editor;
let mode = 'start'; // start | live
const st = {
  phase: 'idle', // idle | poem | seal | end
  written: 0,
  busy: false,
  lastHandAt: 0,
  dwellStart: 0,
  wordLast: {},
  sealProgress: 0,
  sealLocked: false,
  fistTrack: null,
  fistStart: 0,
  sealHintShown: false,
};

// 滑鼠模擬手（測試用）
const mouse = { x: -999, y: -999, down: false, downEdge: false, fist: false, fistSince: 0, movedAt: -1e9 };
const pendingKeyGestures = [];

// ── 版面 ─────────────────────────────────────
function layout(W, H) {
  const ph = H * 0.9;
  const pw = (ph * view.W) / view.H;
  const px = Math.round(W * 0.47 - pw / 2);
  const py = Math.round((H - ph) / 2);
  view.layout({ x: px, y: py, w: pw, h: ph });

  const guide = $('guide');
  const gw = Math.min(300, px - 60);
  guide.style.width = `${gw}px`;
  guide.style.left = `${(px - gw) / 2}px`;
  guide.style.top = `${H * 0.16}px`;

  const poem = $('poem');
  const left = px + pw + 50;
  const width = W - left - 40;
  const fs = Math.max(22, Math.min((H * 0.72) / 7 / 1.25, width / 6.2));
  poem.style.left = `${left}px`;
  poem.style.width = `${width}px`;
  poem.style.top = `${H * 0.1}px`;
  poem.style.height = `${H * 0.8}px`;
  $('poem-cols').style.fontSize = `${fs}px`;
  placeSeal();
}

function placeSeal() {
  const sig = document.querySelector('.col.sig .ch:last-child');
  const seal = $('seal');
  if (!sig) return;
  const pr = $('poem').getBoundingClientRect();
  const sr = sig.getBoundingClientRect();
  const size = Math.max(56, sr.width * 2.4);
  seal.style.width = seal.style.height = `${size}px`;
  seal.style.left = `${sr.left - pr.left + sr.width / 2 - size / 2}px`;
  seal.style.top = `${sr.bottom - pr.top + 14}px`;
}

// ── 詩句 DOM ─────────────────────────────────
function buildPoem() {
  const cols = $('poem-cols');
  cols.innerHTML = '';
  POEM.forEach((line, li) => {
    const col = document.createElement('div');
    col.className = 'col';
    const chars = [...line.text];
    let i = 0;
    while (i < chars.length) {
      const w = line.words.find((w) => w.start === i);
      if (w) {
        const span = document.createElement('span');
        span.className = 'word';
        span.dataset.key = w.key;
        span.dataset.line = li;
        for (let k = 0; k < w.len; k++) span.append(charSpan(chars[i + k], li));
        col.append(span);
        i += w.len;
      } else {
        col.append(charSpan(chars[i], li));
        i++;
      }
    }
    cols.append(col);
  });
  const sig = document.createElement('div');
  sig.className = 'col sig';
  for (const c of SIGNATURE) sig.append(charSpan(c, 'sig'));
  cols.append(sig);
  SEAL_TEXT.forEach((t, i) => ($(`seal-${i + 1}`).textContent = t));
  $('poem').style.opacity = 1;
  const seal = $('seal');
  seal.className = '';
  seal.style.opacity = 0;
  requestAnimationFrame(placeSeal);
}

function charSpan(c, line) {
  const s = document.createElement('span');
  s.className = 'ch';
  s.dataset.line = line;
  s.textContent = c;
  return s;
}

function writeChars(selector, interval, done) {
  const chars = [...document.querySelectorAll(selector)];
  chars.forEach((ch, k) => {
    setTimeout(() => {
      ch.classList.add('shown', 'wet');
      setTimeout(() => ch.classList.remove('wet'), 900);
      audio.brush();
    }, k * interval);
  });
  setTimeout(done, chars.length * interval + 700);
}

// ── 引導 ─────────────────────────────────────
let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function setGuide({ step = '', icon = '', name = '', how = '', why = '', dwell = false, words = '', pulse = true }) {
  $('guide-step').textContent = step;
  $('guide-icon').textContent = icon;
  $('guide-name').textContent = name;
  $('guide-how').textContent = how;
  $('guide-why').textContent = why;
  $('guide-words').innerHTML = words;
  $('dwell').classList.toggle('hidden', !dwell);
  $('guide').classList.toggle('pulse', pulse);
}

const NUM = ['一', '二', '三', '四'];

function activeWordsHint() {
  const keys = [...document.querySelectorAll('.word.active')].map((w) => w.textContent);
  return keys.length ? `捏合發亮的詞彙：<b>${keys.join('・')}</b>` : '';
}

function guideForNextLine() {
  if (st.written >= POEM.length) return;
  const g = GESTURES[POEM[st.written].gesture];
  setGuide({
    step: `題　第${NUM[st.written]}句`,
    icon: g.icon,
    name: g.name,
    how: g.how,
    why: g.why,
    dwell: true,
    words: activeWordsHint(),
  });
}

function guideIdle() {
  setGuide({ step: '待　機', icon: '✋', name: '舉手題詩', how: '將手伸入感應範圍', why: '雲低松暗，畫中人正待題詠', pulse: true });
}

function guideSeal() {
  setGuide({
    step: '落　款',
    icon: '✊ 🤏',
    name: '握拳鈐印',
    how: '一手握拳喚出印章，另一手捏合蓋印',
    why: '（只用一手亦可：持續握拳，印章自會落定）',
    words: activeWordsHint() ? '詞彙皆可再次捏合把玩' : '',
  });
}

// ── 流程 ─────────────────────────────────────
function startPoem() {
  st.phase = 'poem';
  audio.setAmbient(0.55, 2);
  guideForNextLine();
  toast('以手勢題下第一句');
}

function writeLine(i) {
  if (st.busy || st.phase !== 'poem' || i !== st.written) return;
  st.busy = true;
  st.dwellStart = 0;
  setGuide({ step: `題　第${NUM[i]}句`, icon: '🖌', name: POEM[i].text, how: '', why: '', pulse: false });
  audio.inkDrop();
  view.reveal(POEM[i].reveal);
  writeChars(`.ch[data-line="${i}"]`, 380, () => {
    st.busy = false;
    st.written = i + 1;
    document.querySelectorAll(`.word[data-line="${i}"]`).forEach((w) => w.classList.add('active'));
    if (st.written < POEM.length) {
      guideForNextLine();
      $('guide-icon').textContent = '🤏';
      $('guide-name').textContent = '捏合詞彙';
      $('guide-how').textContent = '以拇指與食指捏住詩中發亮的詞彙';
      $('guide-why').textContent = '';
      setTimeout(() => {
        if (st.phase === 'poem' && !st.busy && st.written === i + 1) guideForNextLine();
      }, 3500);
    } else {
      // 四句完成：落款文字、自由遊玩
      writeChars('.ch[data-line="sig"]', 160, () => {
        placeSeal();
        st.phase = 'seal';
        guideSeal();
        toast('四句已成・詞彙皆可把玩・握拳以落款', 4500);
      });
    }
  });
}

function triggerWord(el, now) {
  const key = el.dataset.key;
  if (now - (st.wordLast[key] || -1e9) < TIMING.wordCooldown) return;
  st.wordLast[key] = now;
  el.classList.remove('fired');
  void el.offsetWidth;
  el.classList.add('fired', 'cooling');
  setTimeout(() => el.classList.remove('cooling'), TIMING.wordCooldown);
  view.play(key);
  ({
    cloud: () => audio.wind(),
    pine: () => audio.pines(),
    scholars: () => audio.murmur(),
    pavilion: () => audio.nightAir(),
    boy: () => audio.breath(2),
    doze: () => audio.breath(2, true),
    dream: () => audio.dream(),
  })[key]?.();
}

function stamp() {
  if (st.phase !== 'seal') return;
  st.phase = 'end';
  const seal = $('seal');
  seal.className = 'stamped';
  seal.style.opacity = 1;
  audio.stamp();
  view.frozen = true;
  setGuide({ step: '', icon: '', name: '', how: '', why: '', pulse: false });
  toast('鈐印・題畢', 2500);
  setTimeout(() => {
    view.frozen = false;
    audio.setAmbient(0.12, 3);
    $('poem').style.opacity = 0;
    const t0 = performance.now();
    const fade = () => {
      view.fade = clamp01((performance.now() - t0) / TIMING.fadeOut);
      if (view.fade < 1) requestAnimationFrame(fade);
      else setTimeout(resetToIdle, 400);
    };
    fade();
  }, TIMING.freezeAfterStamp);
}

function resetToIdle() {
  Object.assign(st, {
    phase: 'idle', written: 0, busy: false, dwellStart: 0, wordLast: {},
    sealProgress: 0, sealLocked: false, fistTrack: null, fistStart: 0,
  });
  view.reset();
  buildPoem();
  guideIdle();
  audio.setAmbient(0.25, 2);
}

// ── 每幀 ─────────────────────────────────────
function handsNow(now) {
  const list = tracker.tracks.map((t) => ({
    id: t.id, cursor: t.cursor, pinching: t.pinching, pinchStarted: t.pinchStarted,
    pose: t.pose, poseSince: t.poseSince,
  }));
  if (now - mouse.movedAt < 15000) {
    list.push({
      id: 'mouse', cursor: { x: mouse.x, y: mouse.y }, pinching: mouse.down, pinchStarted: mouse.downEdge,
      pose: mouse.fist ? 'fist' : 'none', poseSince: mouse.fistSince,
    });
  }
  mouse.downEdge = false;
  return list.filter((h) => h.cursor);
}

function dwellCenter() {
  const r = $('dwell').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
}

let cursorsToDraw = [];
let dwellProgress = 0;

function tick(now, W, H) {
  tracker.update(now, (nx, ny) => ({
    x: clamp01((nx - 0.1) / 0.8) * W,
    y: clamp01((ny - 0.08) / 0.75) * H,
  }));
  const hands = editor.active ? [] : handsNow(now);
  const events = [...tracker.events.map((e) => e.type), ...pendingKeyGestures.splice(0)];
  if (hands.length || events.length) st.lastHandAt = now;

  // 待機 → 偵測到手
  if (st.phase === 'idle' && (hands.length || events.length)) startPoem();

  // 中途閒置過久 → 回到待機
  if (st.phase !== 'idle' && st.phase !== 'end' && now - st.lastHandAt > TIMING.idleTimeout) {
    st.phase = 'end';
    $('poem').style.opacity = 0;
    const t0 = performance.now();
    const fade = () => {
      view.fade = clamp01((performance.now() - t0) / TIMING.fadeOut);
      if (view.fade < 1) requestAnimationFrame(fade);
      else resetToIdle();
    };
    fade();
  }

  // 題詩手勢與停留備案
  dwellProgress = 0;
  if (st.phase === 'poem' && !st.busy && st.written < POEM.length) {
    const expected = POEM[st.written].gesture;
    if (events.includes(expected)) writeLine(st.written);
    else {
      const d = dwellCenter();
      const inside = hands.some((h) => Math.hypot(h.cursor.x - d.x, h.cursor.y - d.y) < d.r + 20);
      if (inside) {
        if (!st.dwellStart) st.dwellStart = now;
        dwellProgress = (now - st.dwellStart) / TIMING.dwell;
        if (dwellProgress >= 1) writeLine(st.written);
      } else st.dwellStart = 0;
    }
  }

  // 落款：握拳鎖定 → 另一手捏合
  let fistHand = null;
  if (st.phase === 'seal') {
    fistHand = hands.find((h) => h.pose === 'fist');
    const seal = $('seal');
    if (fistHand) {
      const held = now - fistHand.poseSince;
      st.sealProgress = Math.max(st.sealProgress, clamp01(held / TIMING.fistLock));
      st.fistTrack = fistHand.id;
      if (st.sealProgress >= 1 && !st.sealLocked) {
        st.sealLocked = true;
        toast('印已就位・另一手捏合蓋印');
      }
      if (held > TIMING.fistAutoStamp) stamp();
    } else {
      st.sealProgress = Math.max(0, st.sealProgress - 0.02);
      if (st.sealProgress < 0.6) st.sealLocked = false;
    }
    if (st.phase === 'seal') {
      seal.className = st.sealProgress > 0 ? 'shadow' : '';
      seal.style.opacity = (0.12 + 0.6 * st.sealProgress) * (st.sealProgress > 0 ? 1 : 0);
    }
  }

  // 捏合
  const words = [...document.querySelectorAll('.word.active')];
  const pad = 30;
  const rects = words.map((w) => w.getBoundingClientRect());
  words.forEach((w) => w.classList.remove('hover'));
  for (const h of hands) {
    if (st.phase === 'seal' && st.sealLocked && h.id !== st.fistTrack && h.pinchStarted) {
      stamp();
      break;
    }
    if (st.phase !== 'poem' && st.phase !== 'seal') continue;
    words.forEach((w, i) => {
      const r = rects[i];
      if (h.cursor.x > r.left - pad && h.cursor.x < r.right + pad && h.cursor.y > r.top - pad && h.cursor.y < r.bottom + pad) {
        w.classList.add('hover');
        if (h.pinchStarted) triggerWord(w, now);
      }
    });
  }

  cursorsToDraw = hands.map((h) => ({ ...h, fist: fistHand && h.id === fistHand.id ? st.sealProgress : 0 }));
}

function drawCursors(ctx) {
  // 停留進度
  if (dwellProgress > 0) {
    const d = dwellCenter();
    ctx.strokeStyle = 'rgba(178,42,30,0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * dwellProgress);
    ctx.stroke();
  }
  for (const c of cursorsToDraw) {
    const { x, y } = c.cursor;
    const r = c.pinching ? 9 : 15;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.8);
    g.addColorStop(0, c.pinching ? 'rgba(120,20,12,0.85)' : 'rgba(30,25,20,0.5)');
    g.addColorStop(0.6, c.pinching ? 'rgba(120,20,12,0.4)' : 'rgba(30,25,20,0.2)');
    g.addColorStop(1, 'rgba(30,25,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.8, 0, Math.PI * 2);
    ctx.fill();
    if (c.fist > 0) {
      ctx.strokeStyle = 'rgba(178,42,30,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c.fist);
      ctx.stroke();
    }
  }
}

// ── 啟動 ─────────────────────────────────────
async function setup() {
  const { canvas, isPlaceholder } = await loadPainting();
  $('label-src').textContent = isPlaceholder
    ? '（目前為示意底圖；請將原作圖檔放入 assets/painting.jpg）'
    : '圖檔來源：國立故宮博物院 CC0／CC BY 4.0';

  const storageKey = `tihua.regions.${isPlaceholder ? 'placeholder' : 'original'}`;
  let regions = structuredClone(DEFAULT_REGIONS);
  if (!isPlaceholder) {
    try {
      const r = await fetch('assets/regions.json');
      if (r.ok) regions = { ...regions, ...(await r.json()) };
    } catch (e) { /* 沒有 regions.json */ }
  }
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) regions = { ...regions, ...JSON.parse(saved) };
  } catch (e) { /* 無法使用 localStorage */ }

  view = new PaintingView(canvas, regions);
  editor = new RegionEditor(view, storageKey, toast);
  buildPoem();
  guideIdle();

  new window.p5((p) => {
    p.setup = () => {
      p.createCanvas(window.innerWidth, window.innerHeight).parent('stage');
      layout(p.width, p.height);
    };
    p.windowResized = () => {
      p.resizeCanvas(window.innerWidth, window.innerHeight);
      layout(p.width, p.height);
    };
    p.draw = () => {
      const ctx = p.drawingContext;
      const now = performance.now();
      p.clear();
      if (mode === 'live') tick(now, p.width, p.height);
      view.draw(ctx, Math.min(0.05, p.deltaTime / 1000));
      editor.draw(ctx);
      if (mode === 'live') drawCursors(ctx);
      if (!$('preview').classList.contains('hidden') && tracker.ready) tracker.drawDebug($('preview'));
    };
    p.mousePressed = () => {
      if (editor.active) return editor.pressed(p.mouseX, p.mouseY);
      mouse.down = true;
      mouse.downEdge = true;
    };
    p.mouseDragged = () => {
      if (editor.active) editor.dragged(p.mouseX, p.mouseY);
      mouse.x = p.mouseX;
      mouse.y = p.mouseY;
      mouse.movedAt = performance.now();
    };
    p.mouseReleased = () => {
      if (editor.active) return editor.released();
      mouse.down = false;
    };
    p.mouseMoved = () => {
      mouse.x = p.mouseX;
      mouse.y = p.mouseY;
      mouse.movedAt = performance.now();
    };
  });
}

window.addEventListener('keydown', (e) => {
  if (mode !== 'live' || e.repeat) return;
  const k = e.key.toLowerCase();
  if (['1', '2', '3', '4'].includes(k)) {
    pendingKeyGestures.push(['pressDown', 'victory', 'point', 'sweep'][+k - 1]);
    mouse.movedAt = performance.now();
  }
  if (k === 'f' && !mouse.fist) {
    mouse.fist = true;
    mouse.fistSince = performance.now();
    mouse.movedAt = performance.now();
  }
  if (k === 'd') $('preview').classList.toggle('hidden');
  if (k === 'e') editor.toggle();
  if (k === 'r') resetToIdle();
  if (editor.active && k === 's') editor.save();
  if (editor.active && k === 'x') {
    try { localStorage.removeItem(editor.storageKey); } catch (err) { /* ignore */ }
    Object.assign(view.regions, structuredClone(DEFAULT_REGIONS));
    toast('已還原預設區域');
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key.toLowerCase() === 'f') mouse.fist = false;
});

async function begin(useCamera) {
  $('status').textContent = '';
  try {
    await audio.init();
    audio.setAmbient(0.25, 3);
    if (useCamera) await tracker.init(document.createElement('video'), (s) => ($('status').textContent = s));
    else $('preview').classList.add('hidden');
  } catch (err) {
    console.error(err);
    $('status').textContent = `相機或手勢模型啟動失敗：${err.message || err}。可改用滑鼠測試模式。`;
    return;
  }
  mode = 'live';
  $('start').classList.add('gone');
}

$('btn-camera').addEventListener('click', () => begin(true));
$('btn-mouse').addEventListener('click', () => begin(false));
setup().then(() => {
  // ?demo=N：不用相機，自動依序題前 N 句（測試／展前檢查用）
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo === null) return;
  begin(false).then(() => {
    const n = demo === '' ? 4 : Math.min(4, +demo);
    mouse.movedAt = performance.now();
    ['pressDown', 'victory', 'point', 'sweep'].slice(0, n).forEach((g, i) =>
      setTimeout(() => pendingKeyGestures.push(g), 500 + i * 4200));
  });
});
