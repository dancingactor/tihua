// 區域校正工具（按 E 開關）：拖曳移動、拖曳右下角縮放；S 儲存並下載 regions.json

import { REGION_LABELS } from './config.js';

export class RegionEditor {
  constructor(view, storageKey, toast) {
    this.view = view;
    this.storageKey = storageKey;
    this.toast = toast;
    this.active = false;
    this.sel = null;
    this.drag = null;
  }

  toggle() {
    this.active = !this.active;
    document.body.classList.toggle('editing', this.active);
    this.toast(this.active ? '區域校正：拖曳框選・右下角縮放・S 儲存・X 還原預設・E 離開' : '離開區域校正');
    if (this.active) this.view.reveal(['all']);
  }

  hit(x, y) {
    const keys = Object.keys(this.view.regions).reverse(); // 小框優先
    for (const k of keys) {
      const r = this.view.regionScreen(k);
      if (x >= r.x - 6 && x <= r.x + r.w + 6 && y >= r.y - 6 && y <= r.y + r.h + 6) {
        const corner = Math.abs(x - (r.x + r.w)) < 14 && Math.abs(y - (r.y + r.h)) < 14;
        return { key: k, corner };
      }
    }
    return null;
  }

  pressed(x, y) {
    const h = this.hit(x, y);
    this.sel = h?.key ?? null;
    if (h) this.drag = { ...h, x, y, orig: { ...this.view.regions[h.key] } };
  }

  dragged(x, y) {
    if (!this.drag) return;
    const r = this.view.regions[this.drag.key];
    const dx = (x - this.drag.x) / this.view.rect.w;
    const dy = (y - this.drag.y) / this.view.rect.h;
    const o = this.drag.orig;
    if (this.drag.corner) {
      r.w = Math.max(0.02, o.w + dx);
      r.h = Math.max(0.01, o.h + dy);
    } else {
      r.x = o.x + dx;
      r.y = o.y + dy;
    }
  }

  released() {
    this.drag = null;
  }

  save() {
    const json = JSON.stringify(this.view.regions, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v), 2);
    try { localStorage.setItem(this.storageKey, json); } catch (e) { /* 無法使用 localStorage */ }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = 'regions.json';
    a.click();
    this.toast('已儲存；可將 regions.json 放入 assets/ 資料夾');
  }

  draw(ctx) {
    if (!this.active) return;
    ctx.save();
    ctx.font = '13px sans-serif';
    for (const k of Object.keys(this.view.regions)) {
      const r = this.view.regionScreen(k);
      const on = k === this.sel;
      ctx.strokeStyle = on ? '#b22a1e' : 'rgba(30,60,140,0.8)';
      ctx.lineWidth = on ? 2.5 : 1.5;
      ctx.setLineDash(on ? [] : [6, 4]);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillRect(r.x + r.w - 8, r.y + r.h - 8, 8, 8);
      const label = `${k}・${REGION_LABELS[k] || ''}`;
      ctx.fillStyle = 'rgba(255,250,240,0.85)';
      ctx.fillRect(r.x, r.y, ctx.measureText(label).width + 10, 18);
      ctx.fillStyle = '#111';
      ctx.fillText(label, r.x + 5, r.y + 13);
    }
    ctx.restore();
  }
}
