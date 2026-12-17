// 畫面：墨暈顯影、區域小動態（條帶形變）、霧氣粒子、夜色

import { makeCanvas, makeFaint } from './painting.js';

const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));

export class PaintingView {
  constructor(srcCanvas, regions) {
    this.src = srcCanvas;
    this.W = srcCanvas.width;
    this.H = srcCanvas.height;
    this.faint = makeFaint(srcCanvas);
    this.mask = makeCanvas(this.W, this.H);
    this.revealed = makeCanvas(this.W, this.H);
    this.regions = regions;
    this.blots = [];
    this.anims = [];
    this.fog = [];
    this.night = 0;
    this.nightTarget = 0;
    this.fade = 0; // 收尾淡出 0..1
    this.frozen = false;
    this.t = 0;
    this.rect = { x: 0, y: 0, w: 1, h: 1 };
    this.fogSprite = this.makeFogSprite();
    this.maskDirty = true;
  }

  makeFogSprite() {
    const s = 128;
    const c = makeCanvas(s, s);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(246,242,232,0.9)');
    g.addColorStop(0.5, 'rgba(246,242,232,0.35)');
    g.addColorStop(1, 'rgba(246,242,232,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return c;
  }

  layout(rect) {
    this.rect = rect;
  }

  regionPx(key) {
    if (key === 'all') return { x: 0, y: 0, w: this.W, h: this.H };
    const r = this.regions[key];
    return { x: r.x * this.W, y: r.y * this.H, w: r.w * this.W, h: r.h * this.H };
  }

  // 畫幅像素 → 螢幕
  toScreen(x, y) {
    const s = this.rect.w / this.W;
    return { x: this.rect.x + x * s, y: this.rect.y + y * s };
  }

  regionScreen(key) {
    const r = this.regionPx(key);
    const p = this.toScreen(r.x, r.y);
    const s = this.rect.w / this.W;
    return { x: p.x, y: p.y, w: r.w * s, h: r.h * s };
  }

  reset() {
    clearTimeout(this.nightTimer);
    this.mask.getContext('2d').clearRect(0, 0, this.W, this.H);
    this.maskDirty = true;
    this.blots = [];
    this.anims = [];
    this.fog = [];
    this.night = 0;
    this.nightTarget = 0;
    this.fade = 0;
    this.frozen = false;
  }

  // ── 墨暈顯影 ──────────────────────────────
  reveal(keys) {
    for (const key of keys) {
      const r = this.regionPx(key);
      const big = key === 'all';
      // 以格狀排列的墨點覆蓋區域，墨暈只稍微溢出邊界
      const cell = big ? Math.max(r.w, r.h) / 4 : Math.max(24, Math.min(r.w, r.h) * 0.6);
      const cols = Math.max(1, Math.ceil(r.w / cell));
      const rows = Math.max(1, Math.ceil(r.h / cell));
      const order = [];
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) order.push([i, j]);
      // 由中心向外暈開
      order.sort((a, b) => Math.hypot(a[0] - (cols - 1) / 2, a[1] - (rows - 1) / 2) - Math.hypot(b[0] - (cols - 1) / 2, b[1] - (rows - 1) / 2));
      order.forEach(([i, j], k) => {
        this.blots.push({
          x: r.x + ((i + 0.5) / cols) * r.w + (Math.random() - 0.5) * cell * 0.2,
          y: r.y + ((j + 0.5) / rows) * r.h + (Math.random() - 0.5) * cell * 0.2,
          r: 2,
          maxR: Math.max(r.w / cols, r.h / rows) * 0.78 * (0.95 + Math.random() * 0.15),
          born: this.t + k * (big ? 0.12 : 0.15) + Math.random() * 0.15,
          life: big ? 4.5 : 3.6,
          depth: 1,
        });
      });
    }
  }

  updateBlots(dt) {
    if (!this.blots.length) return;
    const ctx = this.mask.getContext('2d');
    const next = [];
    for (const b of this.blots) {
      const age = this.t - b.born;
      if (age < 0) {
        next.push(b);
        continue;
      }
      if (age > b.life) continue;
      b.r += (b.maxR - b.r) * Math.min(1, dt * 1.6);
      const a = 0.09 * (1 - age / b.life) + 0.03;
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(0,0,0,${a * 1.6})`);
      g.addColorStop(0.65, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      // 墨的觸鬚：沿邊緣生出小墨點
      if (b.depth < 2 && Math.random() < 0.25 && b.r > 10) {
        const ang = Math.random() * Math.PI * 2;
        next.push({
          x: b.x + Math.cos(ang) * b.r * 0.85,
          y: b.y + Math.sin(ang) * b.r * 0.85,
          r: 1,
          maxR: b.r * (0.2 + Math.random() * 0.25),
          born: this.t,
          life: 1.6,
          depth: b.depth + 1,
        });
      }
      next.push(b);
    }
    this.blots = next.length > 400 ? next.slice(-400) : next;
    this.maskDirty = true;
  }

  compose() {
    if (!this.maskDirty) return;
    const ctx = this.revealed.getContext('2d');
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.drawImage(this.mask, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.drawImage(this.src, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.maskDirty = false;
  }

  // ── 小動態 ────────────────────────────────
  play(type) {
    const dur = { cloud: 6, pine: 5.5, scholars: 4.5, pavilion: 5, boy: 5, doze: 5, dream: 10 }[type] || 4;
    this.anims = this.anims.filter((a) => a.type !== type);
    this.anims.push({ type, start: this.t, dur });
    if (type === 'cloud') this.spawnFog('cloud', 14, 1);
    if (type === 'pavilion') this.spawnFog('pavilion', 6, 0.5);
    if (type === 'dream') {
      this.spawnFog('all', 26, 0.7);
      this.nightTarget = 0.42;
      clearTimeout(this.nightTimer);
      this.nightTimer = setTimeout(() => (this.nightTarget = 0.18), 8000);
    }
  }

  spawnFog(key, n, speed) {
    const r = this.regionPx(key);
    for (let i = 0; i < n; i++) {
      this.fog.push({
        x: r.x + Math.random() * r.w - r.w * 0.15,
        y: r.y + Math.random() * r.h,
        vx: (12 + Math.random() * 18) * speed,
        vy: (Math.random() - 0.5) * 4,
        size: (key === 'all' ? 160 : Math.min(r.h * 1.2, 160)) * (0.6 + Math.random() * 0.8),
        born: this.t + Math.random() * 1.5,
        life: 5 + Math.random() * 3,
        alpha: 0.35 + Math.random() * 0.3,
      });
    }
  }

  envOf(a) {
    const u = (this.t - a.start) / a.dur;
    if (u >= 1) return -1;
    return ease(u / 0.15) * ease((1 - u) / 0.35);
  }

  // 以水平條帶重繪區域，達成擺動、呼吸等形變
  warp(ctx, key, fn) {
    const r = this.regionPx(key);
    const s = this.rect.w / this.W;
    const step = 2;
    for (let y = 0; y < r.h; y += step) {
      const v = y / r.h;
      const { dx = 0, sy = 0 } = fn(v);
      const srcY = r.y + y + sy;
      if (srcY < 0 || srcY > this.H - step) continue;
      const p = this.toScreen(r.x + dx, r.y + y);
      ctx.drawImage(this.revealed, r.x, srcY, r.w, step, p.x, p.y, r.w * s, step * s + 0.6);
    }
  }

  drawAnims(ctx) {
    const t = this.t;
    this.anims = this.anims.filter((a) => this.envOf(a) >= 0);
    for (const a of this.anims) {
      const e = Math.max(0, this.envOf(a));
      const lt = t - a.start;
      switch (a.type) {
        case 'cloud':
          this.warp(ctx, 'cloud', (v) => ({ dx: e * 7 * Math.sin(lt * 1.1 + v * 7) * Math.sin(Math.PI * v) }));
          break;
        case 'pine':
          this.warp(ctx, 'pine', (v) => ({ dx: e * 6 * (1 - v) * (1 - v) * Math.sin(lt * 2.4) }));
          break;
        case 'scholars':
          this.warp(ctx, 'people', (v) => ({
            dx: e * 1.6 * Math.sin(lt * 3.1) * Math.max(0, 1 - v * 1.6),
            sy: -e * 1.2 * Math.max(0, Math.sin(lt * 2.2)) * Math.max(0, 1 - v * 1.4),
          }));
          break;
        case 'boy':
        case 'doze': {
          const breath = Math.sin((lt / 2.4) * Math.PI * 2);
          const nod = a.type === 'doze' ? Math.max(0, Math.sin(lt * 1.3)) : 0;
          const r = this.regionPx('boy');
          this.warp(ctx, 'boy', (v) => ({
            sy: (1 - v) * r.h * 0.035 * e * breath + (v < 0.5 ? -e * nod * 2.5 * (1 - v * 2) : 0),
          }));
          break;
        }
        case 'pavilion': {
          const r = this.regionScreen('pavilion');
          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          const g = ctx.createRadialGradient(r.x + r.w / 2, r.y + r.h / 2, 0, r.x + r.w / 2, r.y + r.h / 2, r.w * 0.7);
          g.addColorStop(0, `rgba(150,175,215,${0.55 * e})`);
          g.addColorStop(1, 'rgba(150,175,215,0)');
          ctx.fillStyle = g;
          ctx.fillRect(r.x - r.w * 0.2, r.y - r.h * 0.5, r.w * 1.4, r.h * 2);
          ctx.restore();
          break;
        }
      }
    }
  }

  drawFog(ctx) {
    const s = this.rect.w / this.W;
    this.fog = this.fog.filter((f) => this.t - f.born < f.life);
    for (const f of this.fog) {
      const age = this.t - f.born;
      if (age < 0) continue;
      const u = age / f.life;
      const a = f.alpha * Math.sin(Math.PI * u);
      const p = this.toScreen(f.x + f.vx * age, f.y + f.vy * age);
      const size = f.size * s * (1 + u * 0.4);
      ctx.globalAlpha = a;
      ctx.drawImage(this.fogSprite, p.x - size, p.y - size * 0.5, size * 2, size);
    }
    ctx.globalAlpha = 1;
  }

  draw(ctx, dt) {
    if (!this.frozen) {
      this.t += dt;
      this.updateBlots(dt);
      this.night += (this.nightTarget - this.night) * Math.min(1, dt * 0.6);
    }
    this.compose();
    const { x, y, w, h } = this.rect;

    // 畫幅陰影與裱邊
    ctx.save();
    ctx.shadowColor = 'rgba(40,28,10,0.35)';
    ctx.shadowBlur = 30;
    ctx.fillStyle = 'rgb(214,205,186)';
    ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(this.faint, x, y, w, h);
    ctx.drawImage(this.revealed, x, y, w, h);
    this.drawAnims(ctx);
    this.drawFog(ctx);
    if (this.night > 0.005) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(40,48,72,${this.night})`;
      ctx.fillRect(x, y, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.fade > 0) {
      // 淡回待機的淺墨狀態
      ctx.globalAlpha = ease(this.fade);
      ctx.drawImage(this.faint, x, y, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}
