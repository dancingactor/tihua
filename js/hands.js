// 手部追蹤與手勢辨識：MediaPipe GestureRecognizer + 自訂特徵（捏合、動態手勢、持續時間）

import { TIMING } from './config.js';

const MP_VERSION = '0.10.14';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

const MODEL_LABEL = {
  Open_Palm: 'open',
  Closed_Fist: 'fist',
  Victory: 'victory',
  Pointing_Up: 'point',
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// 以關節距離判斷手指伸直與否，作為模型辨識的補強
function analyzePose(lm) {
  const wrist = lm[0];
  const size = dist(wrist, lm[9]) || 1e-3;
  const ext = [8, 12, 16, 20].map((tip, i) => {
    const pip = [6, 10, 14, 18][i];
    return dist(wrist, lm[tip]) > dist(wrist, lm[pip]) * 1.12;
  });
  const [index, middle, ring, pinky] = ext;
  const count = ext.filter(Boolean).length;
  let pose = 'none';
  if (count === 0) pose = 'fist';
  else if (count === 4) pose = 'open';
  else if (index && middle && !ring && !pinky) pose = 'victory';
  else if (index && !middle && !ring && !pinky) pose = 'point';

  const pinchDist = dist(lm[4], lm[8]) / size;
  const indexReach = dist(wrist, lm[8]) / size;
  return { pose, size, pinchDist, indexReach };
}

class Track {
  constructor(id) {
    this.id = id;
    this.history = []; // {t, x, y, pose}
    this.poseBuf = [];
    this.pose = 'none';
    this.poseSince = performance.now();
    this.pinching = false;
    this.pinchStarted = false;
    this.cursor = null; // 螢幕座標（已鏡像）
    this.palm = null; // 0..1 正規化（已鏡像）
    this.lastSeen = 0;
    this.landmarks = null;
    this.firedHold = false;
  }
}

export class HandTracker {
  constructor() {
    this.recognizer = null;
    this.video = null;
    this.tracks = [];
    this.events = [];
    this.lastVideoTime = -1;
    this.nextId = 1;
    this.ready = false;
    this.raw = null;
  }

  async init(video, onStatus = () => {}) {
    this.video = video;
    onStatus('載入手勢模型…');
    const vision = await import(MP_URL);
    const { FilesetResolver, GestureRecognizer } = vision.GestureRecognizer ? vision : vision.default;
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this.recognizer = await GestureRecognizer.createFromOptions(fileset, opts('GPU'));
    } catch (e) {
      console.warn('GPU delegate 失敗，改用 CPU', e);
      this.recognizer = await GestureRecognizer.createFromOptions(fileset, opts('CPU'));
    }

    onStatus('開啟相機…');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' },
      audio: false,
    });
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    this.ready = true;
  }

  // mapToScreen(nx, ny) → {x, y}；nx 已鏡像
  update(now, mapToScreen) {
    this.events = [];
    if (!this.ready || this.video.readyState < 2) return;
    if (this.video.currentTime === this.lastVideoTime) {
      this.expire(now);
      return;
    }
    this.lastVideoTime = this.video.currentTime;
    const res = this.recognizer.recognizeForVideo(this.video, now);
    this.raw = res;

    const dets = (res.landmarks || []).map((lm, i) => {
      const g = res.gestures?.[i]?.[0];
      const a = analyzePose(lm);
      let pose = a.pose;
      if (g && g.score > 0.6 && MODEL_LABEL[g.categoryName]) pose = MODEL_LABEL[g.categoryName];
      const palmRaw = { x: (lm[0].x + lm[5].x + lm[17].x) / 3, y: (lm[0].y + lm[5].y + lm[17].y) / 3 };
      return {
        lm,
        pose,
        a,
        palm: { x: 1 - palmRaw.x, y: palmRaw.y },
        tip: { x: 1 - (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 },
        index: { x: 1 - lm[8].x, y: lm[8].y },
      };
    });

    // 以最近距離配對到既有追蹤
    const used = new Set();
    for (const d of dets) {
      let best = null;
      let bestD = 0.3;
      for (const t of this.tracks) {
        if (used.has(t) || !t.palm) continue;
        const dd = dist(t.palm, d.palm);
        if (dd < bestD) {
          bestD = dd;
          best = t;
        }
      }
      if (!best) {
        best = new Track(this.nextId++);
        this.tracks.push(best);
      }
      used.add(best);
      this.updateTrack(best, d, now, mapToScreen);
    }
    this.expire(now);
  }

  expire(now) {
    this.tracks = this.tracks.filter((t) => now - t.lastSeen < 350);
  }

  updateTrack(t, d, now, mapToScreen) {
    t.lastSeen = now;
    t.landmarks = d.lm;
    t.palm = d.palm;

    // 姿勢多數決平滑
    t.poseBuf.push(d.pose);
    if (t.poseBuf.length > 6) t.poseBuf.shift();
    const counts = {};
    for (const p of t.poseBuf) counts[p] = (counts[p] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    if (top !== t.pose) {
      t.pose = top;
      t.poseSince = now;
      t.firedHold = false;
    }

    // 捏合（遲滯門檻；排除握拳）
    const wasPinching = t.pinching;
    if (t.pinching) t.pinching = d.a.pinchDist < 0.5 && t.pose !== 'fist';
    else t.pinching = d.a.pinchDist < 0.3 && d.a.indexReach > 0.95 && t.pose !== 'fist';
    t.pinchStarted = t.pinching && !wasPinching;

    // 游標：捏合時用拇指與食指中點，否則用食指尖；平滑
    const target = mapToScreen(t.pinching ? d.tip.x : d.index.x, t.pinching ? d.tip.y : d.index.y);
    if (!t.cursor) t.cursor = target;
    else {
      const k = 0.45;
      t.cursor = { x: t.cursor.x + (target.x - t.cursor.x) * k, y: t.cursor.y + (target.y - t.cursor.y) * k };
    }

    // 動態手勢
    t.history.push({ t: now, x: d.palm.x, y: d.palm.y, pose: t.pose });
    while (t.history.length && now - t.history[0].t > 1600) t.history.shift();
    this.detectMotion(t, now);

    // 靜態手勢維持
    const held = now - t.poseSince;
    if (!t.firedHold && (t.pose === 'victory' || t.pose === 'point') && held > TIMING.holdGesture) {
      t.firedHold = true;
      this.events.push({ type: t.pose, track: t });
    }
  }

  detectMotion(t, now) {
    const h = t.history;
    if (h.length < 6) return;
    const openRatio = (arr) => arr.filter((p) => p.pose === 'open').length / arr.length;

    // 下壓：1.1 秒內張掌往下移動
    const recent = h.filter((p) => now - p.t < 1100);
    if (recent.length >= 5 && openRatio(recent) > 0.7) {
      const minY = Math.min(...recent.map((p) => p.y));
      const last = recent[recent.length - 1];
      const firstIdx = recent.findIndex((p) => p.y === minY);
      const dy = last.y - minY;
      const dx = Math.abs(last.x - recent[firstIdx].x);
      if (dy > 0.16 && dx < dy * 0.6) {
        this.events.push({ type: 'pressDown', track: t });
        t.history = [];
        return;
      }
    }

    // 橫掃：1.6 秒內張掌水平移動
    if (openRatio(h) > 0.7) {
      const xs = h.map((p) => p.x);
      const ys = h.map((p) => p.y);
      const dx = Math.max(...xs) - Math.min(...xs);
      const dy = Math.max(...ys) - Math.min(...ys);
      const net = Math.abs(h[h.length - 1].x - h[0].x);
      if (net > 0.28 && dy < dx * 0.5) {
        this.events.push({ type: 'sweep', track: t });
        t.history = [];
      }
    }
  }

  // 在預覽畫布上畫出骨架（除錯用）
  drawDebug(canvas) {
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    if (this.video && this.video.readyState >= 2) ctx.drawImage(this.video, 0, 0, w, h);
    ctx.restore();
    const conns = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11],
      [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
    for (const t of this.tracks) {
      if (!t.landmarks) continue;
      const P = (i) => [(1 - t.landmarks[i].x) * w, t.landmarks[i].y * h];
      ctx.strokeStyle = t.pinching ? '#c0392b' : '#f5e9c8';
      ctx.lineWidth = 2;
      for (const [a, b] of conns) {
        ctx.beginPath();
        ctx.moveTo(...P(a));
        ctx.lineTo(...P(b));
        ctx.stroke();
      }
      const [px, py] = P(0);
      ctx.fillStyle = '#000a';
      ctx.fillRect(px - 4, py + 6, 90, 20);
      ctx.fillStyle = '#fff';
      ctx.font = '13px sans-serif';
      ctx.fillText(`#${t.id} ${t.pose}${t.pinching ? ' ·pinch' : ''}`, px, py + 21);
    }
  }
}
