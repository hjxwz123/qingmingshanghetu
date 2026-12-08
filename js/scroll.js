import { REGIONS, regionAt, PAINT } from './layout.js';

// Horizontal hand-scroll viewer. Reads right-to-left like a real handscroll: wheel down advances toward the city.
export class ScrollView {
  constructor(root, { onEnter }) {
    this.root = root; this.onEnter = onEnter;
    this.stage = root.querySelector('.sv-stage'); this.track = root.querySelector('.sv-track');
    this.ring = root.querySelector('.sv-ring'); this.card = root.querySelector('.sv-card'); this.marker = root.querySelector('.sv-marker');
    this.over = root.querySelector('.sv-over'); this.win = root.querySelector('.sv-win');
    this.aspect = PAINT.aspect; this.target = null; this.drag = null;
    // hi-res tiles
    this.tiles = [];
    for (let i = 0; i < 4; i++) {
      const im = new Image(); im.decoding = 'async'; im.alt = ''; im.className = 'sv-tile'; im.draggable = false;
      im.style.left = `${i * 25}%`; im.style.width = '25.02%';
      im.onload = () => im.classList.add('on');
      this.track.appendChild(im); this.tiles.push(im);
    }
    this._labels();
    this.layout();
    addEventListener('resize', () => this.layout());
    this.stage.addEventListener('wheel', (e) => {
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? -e.deltaY : e.deltaX;
      this.target = (this.target ?? this.stage.scrollLeft) + d * 1.4; this.target = Math.max(0, Math.min(this.max(), this.target));
      e.preventDefault(); this._kick();
    }, { passive: false });
    this.stage.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; this.drag = { x: e.clientX, sl: this.stage.scrollLeft, moved: false }; this.target = null; });
    addEventListener('pointermove', (e) => {
      if (this.drag) { const dx = e.clientX - this.drag.x; if (Math.abs(dx) > 5) this.drag.moved = true; if (this.drag.moved) { this.stage.scrollLeft = this.drag.sl - dx; this.root.classList.add('dragging'); } }
      this._hover(e);
    });
    addEventListener('pointerup', (e) => {
      if (!this.drag) return; const moved = this.drag.moved; this.drag = null; this.root.classList.remove('dragging');
      if (!moved && this.track.contains(e.target)) this._click(e);
    });
    this.stage.addEventListener('click', (e) => { if (this._touchTap) { this._touchTap = false; this._click(e); } });
    this.stage.addEventListener('touchend', (e) => { this._touchTap = true; });
    this.stage.addEventListener('touchmove', () => { this._touchTap = false; }, { passive: true });
    this.stage.addEventListener('pointerleave', () => { this.ring.hidden = true; this.card.hidden = true; });
    this.stage.addEventListener('scroll', () => this._win());
    // overview strip navigation
    const nav = (e) => { const r = this.over.getBoundingClientRect(); const s = (e.clientX - r.left) / r.width; this.scrollToS(s, true); };
    let ovDrag = false;
    this.over.addEventListener('pointerdown', (e) => { ovDrag = true; nav(e); this.over.setPointerCapture(e.pointerId); });
    this.over.addEventListener('pointermove', (e) => { if (ovDrag) nav(e); });
    this.over.addEventListener('pointerup', () => { ovDrag = false; });
    addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if (e.key === 'ArrowLeft') { this.target = (this.target ?? this.stage.scrollLeft) - 260; this._kick(); }
      if (e.key === 'ArrowRight') { this.target = (this.target ?? this.stage.scrollLeft) + 260; this._kick(); }
    });
  }
  loadTiles(urls) { urls.forEach((u, i) => { if (!this.tiles[i].src) this.tiles[i].src = u; }); }
  max() { return Math.max(0, this.track.offsetWidth - this.stage.clientWidth); }
  layout() {
    const h = this.stage.clientHeight; this.H = h; this.W = Math.round(h * this.aspect);
    const s = this.centerS();
    this.track.style.width = `${this.W}px`; this.track.style.height = `${h}px`;
    if (s != null && this._laid) this.scrollToS(s, false); this._laid = true;
    this._win();
  }
  centerS() { if (!this.W) return null; return (this.stage.scrollLeft + this.stage.clientWidth / 2) / this.W; }
  scrollToS(s, smooth) { const x = s * this.W - this.stage.clientWidth / 2; if (smooth) { this.target = Math.max(0, Math.min(this.max(), x)); this._kick(); } else { this.target = null; this.stage.scrollLeft = x; } this._win(); }
  _kick() {
    if (this._raf) return;
    const step = () => {
      this._raf = null; if (this.target == null) return;
      const cur = this.stage.scrollLeft; const d = this.target - cur;
      if (Math.abs(d) < 0.6) { this.stage.scrollLeft = this.target; this.target = null; return; }
      this.stage.scrollLeft = cur + d * 0.16; this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }
  _win() {
    if (!this.W) return; const a = this.stage.scrollLeft / this.W, b = (this.stage.scrollLeft + this.stage.clientWidth) / this.W;
    this.win.style.left = `${a * 100}%`; this.win.style.width = `${Math.min(1, b - a) * 100}%`;
    const r = regionAt(this.centerS() ?? 0.95); if (this._lastR !== r) { this._lastR = r; this.onRegion && this.onRegion(r); }
  }
  _labels() {
    const box = this.root.querySelector('.sv-regions');
    for (const r of REGIONS) {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'sv-reg';
      const c = (Math.max(0, r.s0) + Math.min(1, r.s1)) / 2; el.style.left = `${c * 100}%`; el.textContent = r.name;
      el.addEventListener('click', () => this.scrollToS(c, true));
      box.appendChild(el);
    }
  }
  _sv(e) { const r = this.track.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r]; }
  _hover(e) {
    if (this.root.hidden || this.drag?.moved || e.pointerType === 'touch') return;
    const [s, v, r] = this._sv(e);
    const inside = s >= 0 && s <= 1 && v >= 0 && v <= 1 && e.clientY >= this.stage.getBoundingClientRect().top && e.clientY <= this.stage.getBoundingClientRect().bottom;
    if (!inside || !this.track.contains(e.target) && e.target !== this.track) { this.ring.hidden = true; this.card.hidden = true; return; }
    this.ring.hidden = false; this.card.hidden = false;
    this.ring.style.left = `${s * this.W}px`; this.ring.style.top = `${v * this.H}px`;
    const reg = regionAt(s); const cm = ((1 - s) * PAINT.cm).toFixed(0);
    this.card.querySelector('.n').textContent = reg.name; this.card.querySelector('.d').textContent = `距卷首 ${cm} 厘米`;
    const cw = 190; let x = e.clientX + 18; if (x + cw > innerWidth - 12) x = e.clientX - cw - 18;
    this.card.style.transform = `translate(${x}px, ${e.clientY + 16}px)`;
  }
  _click(e) {
    const [s, v] = this._sv(e); if (s < 0 || s > 1 || v < 0 || v > 1) return;
    this.onEnter && this.onEnter(s, v, e.clientX, e.clientY);
  }
  showMarker(s, v) { this.marker.hidden = false; this.marker.style.left = `${s * 100}%`; this.marker.style.top = `${v * 100}%`; }
}
