// Live HTML markers projected over the canvas. Each marker with an entity is a real button.
import { projectPoint } from './camera.js';
import { icon } from './style.js';

export class MarkerLayer {
  constructor(container, { onEntity }) {
    this.root = document.createElement('div');
    this.root.className = 'has3d-markers';
    container.appendChild(this.root);
    this.items = new Map();
    this.onEntity = onEntity;
    this.root.addEventListener('click', (ev) => {
      const el = ev.target.closest('.has3d-m');
      if (!el?.dataset.entity) return;
      ev.stopPropagation();
      this.onEntity?.(el.dataset.entity);
    });
    // Pointer presses on markers must not start an orbit drag.
    this.root.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }

  /** Replace the marker set. markers from layers.markersFor; tones resolved colors. */
  set(markers, tones, selectedRoom) {
    const keep = new Set();
    for (const m of markers) {
      keep.add(m.key);
      let item = this.items.get(m.key);
      const tag = m.entity ? 'BUTTON' : 'DIV';
      if (item && item.el.tagName !== tag) { item.el.remove(); item = null; }
      if (!item) {
        const el = document.createElement(tag);
        el.className = 'has3d-m';
        if (tag === 'BUTTON') el.type = 'button';
        this.root.appendChild(el);
        item = { el, sig: '' };
        this.items.set(m.key, item);
      }
      item.position = m.position;
      const sig = `${m.glyph}|${m.tone}|${m.value}|${m.name}|${m.status}|${m.level}|${m.proposed}|${m.entity}`;
      if (sig !== item.sig) {
        item.sig = sig;
        const el = item.el;
        el.dataset.tone = m.tone;
        el.style.setProperty('--t', tones[m.tone] ?? tones.reading);
        el.style.setProperty('--lvl', String(m.level ?? 0));
        el.toggleAttribute('data-proposed', !!m.proposed);
        if (m.entity) { el.dataset.entity = m.entity; delete el.dataset.passive; } else { delete el.dataset.entity; el.dataset.passive = ''; }
        const label = `${m.name}: ${m.status}${m.proposed ? ' (proposed position)' : ''}`;
        el.setAttribute('aria-label', label);
        if (!m.entity) el.setAttribute('role', 'img');
        el.innerHTML = `${icon(m.glyph, 16)}${m.value ? `<span class="v">${escapeHtml(m.value)}</span>` : ''}<span class="n" aria-hidden="true">${escapeHtml(label)}</span>`;
        item.width = 0;
      }
      item.el.toggleAttribute('data-dim', !!selectedRoom && m.room !== selectedRoom);
    }
    for (const [key, item] of this.items) {
      if (!keep.has(key)) { item.el.remove(); this.items.delete(key); }
    }
  }

  /** Reposition every marker for the current camera. viewProj column-major. */
  layout(viewProj, width, height) {
    // Read pass: measure new markers before any style writes.
    for (const item of this.items.values()) if (!item.width) item.width = item.el.offsetWidth || 30;
    let shown = 0;
    const entries = [];
    for (const item of this.items.values()) {
      const p = projectPoint(item.position, viewProj, width, height);
      if (!p || !p.inside) {
        if (item.visible !== false) { item.el.style.visibility = 'hidden'; item.visible = false; }
        continue;
      }
      if (item.visible !== true) { item.el.style.visibility = ''; item.visible = true; }
      item.el.style.transform = `translate3d(${(p.x - item.width / 2).toFixed(1)}px,${(p.y - 15).toFixed(1)}px,0)`;
      entries.push([p.depth, item.el]);
      shown++;
    }
    // Nearer markers stack above farther ones.
    entries.sort((a, b) => b[0] - a[0]);
    entries.forEach(([, el], i) => { el.style.zIndex = String(i + 1); });
    return shown;
  }

  dispose() {
    this.root.remove();
    this.items.clear();
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
