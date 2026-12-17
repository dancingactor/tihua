// 畫作載入：優先使用 assets/painting.jpg（原作），否則以程式繪製水墨示意底圖
// 同時產生待機用的「極淡水墨輪廓」版本

export const PAPER = [226, 212, 182];

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function loadPainting() {
  for (const src of ['assets/painting.jpg', 'assets/painting.png']) {
    try {
      const img = await loadImage(src);
      const maxH = 1600;
      const s = Math.min(1, maxH / img.height);
      const c = makeCanvas(Math.round(img.width * s), Math.round(img.height * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { canvas: c, isPlaceholder: false };
    } catch (e) {
      /* 沒有原作圖檔，改用示意底圖 */
    }
  }
  return { canvas: drawPlaceholder(), isPlaceholder: true };
}

// 待機版：去色、提亮、降低對比，留下淡淡墨痕
export function makeFaint(src) {
  const c = makeCanvas(src.width, src.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  // 以亮度第 85 百分位當作紙／絹的底色，讓深色絹本也能淡成留白
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) hist[Math.round(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2])]++;
  let acc = 0;
  let paper = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= (d.length / 4) * 0.85) {
      paper = Math.max(80, v);
      break;
    }
  }
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    const ink = Math.max(0, 1 - lum / paper); // 0 = 紙, 1 = 濃墨
    const k = Math.pow(ink, 0.9) * 0.32;
    d[i] = 238 - 200 * k;
    d[i + 1] = 231 - 200 * k;
    d[i + 2] = 216 - 195 * k;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ── 示意底圖 ──────────────────────────────────

export function drawPlaceholder(W = 640, H = 1272) {
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(1770);
  const R = (a, b) => a + (b - a) * rnd();
  const X = (v) => v * W;
  const Y = (v) => v * H;
  const ink = (a) => `rgba(34,30,24,${a})`;

  // 紙底與紙紋
  ctx.fillStyle = `rgb(${PAPER.join(',')})`;
  ctx.fillRect(0, 0, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 10;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n * 0.8;
  }
  ctx.putImageData(img, 0, 0);
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75);
  vg.addColorStop(0, 'rgba(120,90,50,0)');
  vg.addColorStop(1, 'rgba(120,90,50,0.22)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  // 皴擦筆觸（在 clip 範圍內）
  const texture = (n, x0, x1, y0, y1, alpha, len = 18) => {
    for (let i = 0; i < n; i++) {
      const x = R(x0, x1);
      const y = R(y0, y1);
      ctx.strokeStyle = ink(alpha * R(0.4, 1));
      ctx.lineWidth = R(0.6, 1.8);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + R(-3, 3), y + len * 0.5, x + R(-6, 6), y + R(len * 0.6, len * 1.4));
      ctx.stroke();
    }
  };

  const ridge = (y0, amp, freq, phase) => (x) =>
    y0 - amp * (0.55 * Math.sin(x * freq + phase) + 0.3 * Math.sin(x * freq * 2.3 + phase * 1.7) + 0.15 * Math.sin(x * freq * 5.1));

  // 遠山（三層淡墨）
  [[0.2, 0.07, 9, 1.2, 0.1], [0.25, 0.06, 7, 2.6, 0.14], [0.31, 0.05, 11, 0.4, 0.18]].forEach(([y0, amp, f, ph, a]) => {
    const r = ridge(Y(y0), Y(amp), f / W, ph);
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) ctx.lineTo(x, r(x));
    ctx.lineTo(W, H);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, Y(y0 - amp), 0, Y(y0 + 0.12));
    g.addColorStop(0, `rgba(70,80,82,${a * 1.6})`);
    g.addColorStop(0.5, `rgba(80,95,95,${a})`);
    g.addColorStop(1, 'rgba(80,95,95,0)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    texture(160, 0, W, Y(y0 - amp), Y(y0 + 0.05), a * 1.4, 14);
    ctx.restore();
  });

  // 主峰：左側高崖
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-10, Y(0.62));
  ctx.bezierCurveTo(X(0.02), Y(0.4), X(0.08), Y(0.22), X(0.2), Y(0.16));
  ctx.bezierCurveTo(X(0.28), Y(0.12), X(0.34), Y(0.2), X(0.38), Y(0.28));
  ctx.bezierCurveTo(X(0.46), Y(0.33), X(0.5), Y(0.4), X(0.62), Y(0.5));
  ctx.lineTo(X(0.62), Y(0.62));
  ctx.closePath();
  const mg = ctx.createLinearGradient(0, Y(0.14), 0, Y(0.6));
  mg.addColorStop(0, 'rgba(62,70,64,0.32)');
  mg.addColorStop(1, 'rgba(90,100,88,0.12)');
  ctx.fillStyle = mg;
  ctx.fill();
  ctx.strokeStyle = ink(0.55);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();
  texture(700, 0, X(0.62), Y(0.15), Y(0.6), 0.35, 22);
  // 苔點
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = ink(R(0.4, 0.8));
    ctx.beginPath();
    ctx.ellipse(R(0, X(0.5)), R(Y(0.15), Y(0.5)), R(1.5, 3), R(1, 2), R(0, 3), 0, 6.3);
    ctx.fill();
  }
  ctx.restore();

  // 雲霧帶：以紙色柔霧遮掩山腰
  const mist = (x, y, r, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${PAPER[0] + 8},${PAPER[1] + 10},${PAPER[2] + 14},${a})`);
    g.addColorStop(1, `rgba(${PAPER[0] + 8},${PAPER[1] + 10},${PAPER[2] + 14},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.fill();
  };
  for (let i = 0; i < 70; i++) mist(R(-40, W + 40), R(Y(0.29), Y(0.39)), R(40, 110), R(0.35, 0.7));
  // 雲的勾勒線（淡墨捲雲）
  ctx.strokeStyle = ink(0.1);
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const cx = R(0, W);
    const cy = R(Y(0.29), Y(0.38));
    ctx.beginPath();
    for (let k = 0; k < 4; k++) ctx.arc(cx + k * 22, cy + Math.sin(k) * 4, 14, Math.PI, Math.PI * 1.9);
    ctx.stroke();
  }

  // 平台與坡岸
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(X(0.0), Y(0.82));
  ctx.bezierCurveTo(X(0.2), Y(0.76), X(0.4), Y(0.74), X(0.62), Y(0.738));
  ctx.lineTo(X(1.02), Y(0.735));
  ctx.lineTo(X(1.02), Y(0.79));
  ctx.bezierCurveTo(X(0.7), Y(0.8), X(0.4), Y(0.84), X(0.0), Y(0.9));
  ctx.closePath();
  ctx.fillStyle = 'rgba(150,140,105,0.35)';
  ctx.fill();
  ctx.strokeStyle = ink(0.6);
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.clip();
  texture(200, 0, W, Y(0.74), Y(0.9), 0.3, 10);
  ctx.restore();

  // 前景巨石
  const rock = (pts, tint) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i][0]), Y(pts[i][1]));
    ctx.closePath();
    ctx.fillStyle = tint;
    ctx.fill();
    ctx.strokeStyle = ink(0.75);
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.clip();
    const xs = pts.map((p) => X(p[0]));
    const ys = pts.map((p) => Y(p[1]));
    texture(260, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), 0.45, 16);
    ctx.restore();
  };
  rock([[0, 0.86], [0.12, 0.83], [0.3, 0.86], [0.42, 0.93], [0.46, 1.01], [0, 1.01]], 'rgba(95,100,80,0.35)');
  rock([[0.62, 0.9], [0.78, 0.84], [0.95, 0.85], [1.01, 0.88], [1.01, 1.01], [0.56, 1.01]], 'rgba(110,105,80,0.3)');
  // 溪水
  ctx.strokeStyle = ink(0.22);
  ctx.lineWidth = 1;
  for (let i = 0; i < 16; i++) {
    const y = R(Y(0.88), Y(0.99));
    const x = R(X(0.38), X(0.6));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 20, y - 3, x + R(30, 60), y);
    ctx.stroke();
  }

  // 軒宇
  const roofY = Y(0.6), eaveY = Y(0.632), floorY = Y(0.738);
  const L = X(0.49), Rr = X(0.89);
  ctx.fillStyle = 'rgba(200,185,150,0.5)';
  ctx.fillRect(L + 10, eaveY, Rr - L - 20, floorY - eaveY);
  ctx.strokeStyle = ink(0.8);
  ctx.lineWidth = 2.2;
  // 柱
  for (const px of [L + 14, X(0.68), Rr - 14]) {
    ctx.beginPath();
    ctx.moveTo(px, eaveY);
    ctx.lineTo(px, floorY);
    ctx.stroke();
  }
  // 台基
  ctx.fillStyle = 'rgba(120,110,90,0.55)';
  ctx.fillRect(L - 4, floorY, Rr - L + 8, Y(0.01));
  ctx.strokeRect(L - 4, floorY, Rr - L + 8, Y(0.01));
  // 欄杆
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(X(0.77), floorY - Y(0.018));
  ctx.lineTo(Rr - 14, floorY - Y(0.018));
  ctx.stroke();
  // 屋頂（起翹的簷）
  ctx.beginPath();
  ctx.moveTo(L - 22, eaveY - 8);
  ctx.quadraticCurveTo(L, eaveY, L + 40, eaveY - 2);
  ctx.lineTo(Rr - 40, eaveY - 2);
  ctx.quadraticCurveTo(Rr, eaveY, Rr + 20, eaveY - 10);
  ctx.lineTo(Rr - 30, roofY);
  ctx.lineTo(L + 30, roofY);
  ctx.closePath();
  ctx.fillStyle = 'rgba(55,55,50,0.8)';
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(230,220,200,0.35)';
  ctx.lineWidth = 1;
  for (let x = L + 36; x < Rr - 30; x += 7) {
    ctx.beginPath();
    ctx.moveTo(x, roofY + 2);
    ctx.lineTo(x - 4, eaveY - 4);
    ctx.stroke();
  }

  // 二士人對坐
  const scholar = (cx, facing, robe) => {
    const base = floorY - 2;
    const h = Y(0.055);
    ctx.save();
    ctx.translate(cx, base);
    ctx.scale(facing, 1);
    ctx.beginPath();
    ctx.moveTo(-h * 0.42, 0);
    ctx.quadraticCurveTo(-h * 0.45, -h * 0.55, -h * 0.12, -h * 0.72);
    ctx.lineTo(h * 0.12, -h * 0.72);
    ctx.quadraticCurveTo(h * 0.4, -h * 0.5, h * 0.48, 0);
    ctx.closePath();
    ctx.fillStyle = robe;
    ctx.fill();
    ctx.strokeStyle = ink(0.85);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // 衣褶與袖
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.6);
    ctx.quadraticCurveTo(h * 0.25, -h * 0.35, h * 0.42, -h * 0.3);
    ctx.stroke();
    // 頭與巾
    ctx.fillStyle = 'rgb(232,214,186)';
    ctx.beginPath();
    ctx.arc(h * 0.03, -h * 0.84, h * 0.13, 0, 6.3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink(0.9);
    ctx.beginPath();
    ctx.arc(-h * 0.02, -h * 0.93, h * 0.1, Math.PI, 0);
    ctx.fill();
    ctx.restore();
  };
  scholar(X(0.6), 1, 'rgb(236,232,220)');
  scholar(X(0.77), -1, 'rgb(186,205,206)');
  // 几案
  ctx.strokeStyle = ink(0.8);
  ctx.lineWidth = 1.4;
  ctx.strokeRect(X(0.66), floorY - Y(0.018), X(0.05), Y(0.006));
  ctx.beginPath();
  ctx.arc(X(0.685), floorY - Y(0.021), 3, 0, 6.3);
  ctx.stroke();

  // 奚僮：屋簷下抱膝打盹
  {
    const bx = X(0.455);
    const by = floorY - 1;
    const s = Y(0.04);
    ctx.save();
    ctx.translate(bx, by);
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, 0);
    ctx.quadraticCurveTo(-s * 0.55, -s * 0.6, -s * 0.15, -s * 0.75);
    ctx.quadraticCurveTo(s * 0.35, -s * 0.85, s * 0.45, -s * 0.45);
    ctx.quadraticCurveTo(s * 0.5, -s * 0.1, s * 0.35, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgb(160,182,190)';
    ctx.fill();
    ctx.strokeStyle = ink(0.85);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // 抱膝的手臂
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.55);
    ctx.quadraticCurveTo(s * 0.2, -s * 0.35, s * 0.42, -s * 0.5);
    ctx.stroke();
    // 低垂的頭與雙髻
    ctx.fillStyle = 'rgb(232,214,186)';
    ctx.beginPath();
    ctx.arc(s * 0.22, -s * 0.85, s * 0.2, 0, 6.3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink(0.9);
    for (const dx of [0.05, 0.38]) {
      ctx.beginPath();
      ctx.arc(s * dx, -s * 1.02, s * 0.09, 0, 6.3);
      ctx.fill();
    }
    ctx.restore();
  }

  // 雙松
  const pine = (bx, by, height, lean, seed) => {
    const r2 = mulberry32(seed);
    const RR = (a, b) => a + (b - a) * r2();
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const v = i / 20;
      pts.push([bx + lean * height * v * v + Math.sin(v * 5 + seed) * 10, by - height * v]);
    }
    // 樹幹
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        const w = (1 - i / 20) * 12 + 3;
        if (i === 0) ctx.moveTo(x + side * w, y);
        else ctx.lineTo(x + side * w, y);
      });
      ctx.strokeStyle = ink(0.85);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(95,75,55,0.55)';
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const w = (1 - i / 20) * 12 + 3;
      if (i === 0) ctx.moveTo(x - w, y);
      else ctx.lineTo(x - w, y);
    });
    for (let i = 20; i >= 0; i--) ctx.lineTo(pts[i][0] + ((1 - i / 20) * 12 + 3), pts[i][1]);
    ctx.fill();
    // 鱗皮
    for (let i = 0; i < 60; i++) {
      const k = Math.floor(RR(0, 19));
      const [x, y] = pts[k];
      ctx.strokeStyle = ink(0.5);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x + RR(-8, 8), y + RR(-6, 6), RR(2, 4), 0.2, 2.8);
      ctx.stroke();
    }
    // 枝與針葉團
    for (let b = 0; b < 7; b++) {
      const k = 8 + Math.floor(RR(0, 12));
      const [x, y] = pts[Math.min(k, 20)];
      const dir = r2() < 0.5 ? -1 : 1;
      const len = RR(50, 120) * (1 - k / 30);
      const ex = x + dir * len;
      const ey = y - RR(-10, 30);
      ctx.strokeStyle = ink(0.8);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo((x + ex) / 2, y - 25, ex, ey);
      ctx.stroke();
      // 葉團底色
      const cg = ctx.createRadialGradient(ex, ey, 0, ex, ey, 46);
      cg.addColorStop(0, 'rgba(60,92,72,0.55)');
      cg.addColorStop(1, 'rgba(60,92,72,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 52, 26, 0, 0, 6.3);
      ctx.fill();
      // 放射狀針葉
      for (let c = 0; c < 6; c++) {
        const cx = ex + RR(-36, 36);
        const cy = ey + RR(-14, 10);
        ctx.strokeStyle = 'rgba(22,32,26,0.75)';
        ctx.lineWidth = 0.9;
        for (let a = -2.6; a <= -0.5; a += 0.18) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * 13, cy + Math.sin(a) * 13);
          ctx.stroke();
        }
      }
    }
  };
  pine(X(0.22), Y(0.8), Y(0.42), 0.18, 7);
  pine(X(0.36), Y(0.79), Y(0.36), -0.12, 19);

  // 示意標記（避免與原作混淆）
  ctx.fillStyle = 'rgba(60,50,40,0.45)';
  ctx.font = `${Math.round(W * 0.026)}px serif`;
  ctx.textAlign = 'right';
  ctx.fillText('示意底圖｜請替換為原作圖檔', W - 12, H - 12);

  return c;
}
