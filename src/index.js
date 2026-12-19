// <home-aware-atlas>: the live Atlas card for Home Aware.
// Plan view is SVG drawn here; dollhouse and photo views come from scene.js
// through mountScene(host, mode, options). All data goes through the private,
// admin-only /api/home_aware/atlas endpoints via hass.fetchWithAuth.

import { STYLES } from "./styles.js";
import { AtlasClient, AtlasError, CHANGED_EVENT } from "./api.js";
import { renderPlan } from "./plan.js";
import { roomEntities, LAYERS } from "./layers.js";
import {
  stories,
  storyBounds,
  roomAt,
  roomMap,
  draftFrom,
  putBody,
  validateDraft,
  setMembership,
  setNorth,
  mergeProposals,
  confirmPlacements,
  placeEntity,
  unplaceEntity,
  setAnchor,
  updateLink,
  addManualLink,
  removeManualLink,
  layoutOf,
  safeSplatPath,
} from "./model.js";
import { roomDrawer, overview, emptyState, privateView, reviewPanel, dialog, entityRow as entityRowHtml } from "./panel.js";
import { glyph } from "./glyphs.js";
import { esc, domainOf, entityName, areaEntities } from "./util.js";
import { entityKind } from "./layers.js";

export const TAG = "home-aware-atlas";
export const VERSION = "0.1.0";
const VIEWS = ["plan", "dollhouse", "photo"];
const LAYER_IDS = LAYERS.map((l) => l.id);

function storyLabel(s) {
  return s === 0 ? "Ground" : s > 0 ? `Level ${s}` : `Basement ${-s}`;
}

export class HomeAwareAtlas extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.config = {};
    this.client = new AtlasClient(() => this._hass);
    this.payload = null;
    this.phase = "idle"; // idle | loading | ready | denied | error
    this.error = "";
    this.notice = "";
    this.view = "plan";
    this.layer = "lights";
    this.story = 0;
    this.selected = null;
    this.selectedLink = null;
    this.focus = null;
    this.review = null;
    this.modal = null;
    this.picker = null;
    this.busy = "";
    this.splat = null;
    this.splatRev = -1;
    this.scene = null;
    this.sceneMode = null;
    this.sceneToken = 0;
    this.zoom = { k: 1, cx: null, cz: null };
    this._watched = new Map();
    this._frame = 0;
    this._unsub = null;
    this._subConn = null;
    this._built = false;
    this._resize = new ResizeObserver(() => this._schedule("stage"));
    this._pointers = new Map();
  }

  // ------------------------------------------------------------ HA card API

  static getStubConfig() {
    return { type: `custom:${TAG}` };
  }

  setConfig(config) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (config.layer !== undefined && !LAYER_IDS.includes(config.layer)) throw new Error(`layer must be one of ${LAYER_IDS.join(", ")}`);
    if (config.view !== undefined && !VIEWS.includes(config.view)) throw new Error(`view must be one of ${VIEWS.join(", ")}`);
    if (config.story !== undefined && !Number.isInteger(config.story)) throw new Error("story must be an integer");
    if (config.height !== undefined && !(Number(config.height) >= 420)) throw new Error("height must be a number of pixels, at least 420");
    if (config.title !== undefined && typeof config.title !== "string") throw new Error("title must be text");
    this.config = { ...config };
    this.layer = config.layer || this.layer;
    this.view = config.view || this.view;
    if (config.story !== undefined) this.story = config.story;
    this._built = false;
    this._schedule("all");
  }

  getCardSize() {
    return 9;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: 9, min_rows: 6 };
  }

  set hass(hass) {
    const first = !this._hass;
    const prev = this._hass;
    this._hass = hass;
    if (hass?.themes?.darkMode) this.setAttribute("data-dark", "");
    else this.removeAttribute("data-dark");
    if (!this.isAdmin) {
      if (this.phase !== "denied") this._deny();
      return;
    }
    if (prev && prev.user?.id !== hass.user?.id) this._deny();
    if (first || this.phase === "idle" || (prev && (prev.user?.is_admin === false || prev.user?.id !== hass.user?.id))) this.load();
    this._subscribe();
    if (this._statesChanged(hass)) this._schedule(this.review ? "stage" : "live");
  }

  get hass() {
    return this._hass;
  }

  get isAdmin() {
    return this._hass?.user?.is_admin === true;
  }

  connectedCallback() {
    this._resize.observe(this);
    this._schedule("all");
    if (this._hass && this.isAdmin) this._subscribe();
  }

  disconnectedCallback() {
    this._resize.disconnect();
    this._unsubscribe();
    this._destroyScene();
  }

  // ------------------------------------------------------------ data

  async load() {
    if (!this.isAdmin) return this._deny();
    const ticket = this._ticket();
    this.phase = this.payload ? this.phase : "loading";
    this._schedule("all");
    try {
      const payload = await this.client.get();
      if (this._current(ticket)) this._accept(payload);
    } catch (err) {
      if (this._current(ticket)) this._fail(err);
    }
  }

  /**
   * Every request carries a ticket: the access epoch (bumped on sign-out or a
   * denied request) and a load sequence. A late answer from an older request
   * can then never resurrect data the card already dropped.
   */
  _ticket() {
    this._seq = (this._seq || 0) + 1;
    return { epoch: this._epoch || 0, seq: this._seq, user: this._hass?.user?.id };
  }

  _current(ticket) {
    return ticket.epoch === (this._epoch || 0) && ticket.seq === this._seq && ticket.user === this._hass?.user?.id && this.isAdmin;
  }

  /** Same-revision change: only the live indexes (recent movement, sleeping, zones) moved. */
  async _refreshLive() {
    const epoch = this._epoch || 0;
    const rev = this.payload?.revision;
    try {
      const fresh = await this.client.get();
      if (epoch !== (this._epoch || 0) || !this.payload || fresh.revision !== rev || this.payload.revision !== rev) {
        if (fresh.revision !== rev && epoch === (this._epoch || 0)) this._onChanged(fresh.revision);
        return;
      }
      this.payload = { ...this.payload, recent: fresh.recent, rooms: fresh.rooms, zones: fresh.zones };
      this._watch();
      if (this.scene) this.scene.update(this._sceneOptions());
      this._schedule(this.review ? "stage" : "live");
    } catch (err) {
      if (err instanceof AtlasError && err.denied && epoch === (this._epoch || 0)) this._deny();
    }
  }

  _accept(payload) {
    this._seq = (this._seq || 0) + 1; // anything still in flight is now older than this answer
    this.payload = payload;
    this._pendingRev = null;
    this.phase = "ready";
    this.error = "";
    const list = stories(payload);
    if (list.length && !list.includes(this.story)) this.story = list.includes(0) ? 0 : list[0];
    if (this.selected && !roomMap(payload).has(this.selected)) this.selected = null;
    if (this.splatRev !== payload.revision) {
      this.splat = null;
      this.splatRev = -1;
    }
    if (!payload.model) {
      this.review = null;
      this._destroyScene();
      this.view = "plan";
    }
    if (this.view === "photo" && !payload.splat_url) this.view = "plan";
    this._watch();
    this._built = false;
    this._schedule("all");
    if (this.view === "photo") this._ensureSplat();
  }

  _fail(err) {
    if (err instanceof AtlasError && err.denied) return this._deny();
    this.error = err?.message || String(err);
    if (!this.payload) this.phase = "error";
    this.busy = "";
    this._schedule("all");
  }

  /** Private resource refused: forget geometry, scene and controls. */
  _deny() {
    this._epoch = (this._epoch || 0) + 1;
    this.phase = "denied";
    this.payload = null;
    this.review = null;
    this.splat = null;
    this.splatRev = -1;
    this.selected = null;
    this.modal = null;
    this._destroyScene();
    this._unsubscribe();
    this._built = false;
    this._schedule("all");
  }

  _subscribe() {
    const conn = this._hass?.connection;
    if (!conn || typeof conn.subscribeEvents !== "function" || !this.isConnected) return;
    if (this._unsub && this._subConn === conn) return;
    this._unsubscribe();
    this._subConn = conn;
    this._unsub = conn
      .subscribeEvents((event) => this._onChanged(event?.data?.revision), CHANGED_EVENT)
      .catch(() => null);
  }

  _unsubscribe() {
    const pending = this._unsub;
    this._unsub = null;
    this._subConn = null;
    if (pending) pending.then((fn) => typeof fn === "function" && fn()).catch(() => {});
  }

  _onChanged(revision) {
    if (this.phase === "denied" || !this.isAdmin) return;
    if (this.payload && Number(revision) === Number(this.payload.revision)) return this._refreshLive();
    // Until the reload lands, nothing confirmed against the old revision may proceed.
    this._pendingRev = revision;
    if (this.review) {
      this.review.stale = true;
      this._schedule("all");
      return;
    }
    this.load();
  }

  /** Remember the state objects the card reads so unrelated churn skips rendering. */
  _watch() {
    this._watched = new Map();
    if (!this.payload) return;
    const ids = new Set();
    const membership = this.review?.draft.membership || this.payload.membership || {};
    for (const room of layoutOf(this.payload).rooms) {
      roomEntities(this.payload, room.id, membership).forEach((id) => ids.add(id));
      const area = membership[room.id];
      if (area && !this.payload.rooms?.[area]) areaEntities(this._hass, area).forEach((id) => ids.add(id));
    }
    for (const p of this.review?.draft.placements || this.payload.placements || []) ids.add(p.entity_id);
    for (const l of this.review?.draft.links || this.payload.links || []) if (l.contact) ids.add(l.contact);
    for (const id of ids) this._watched.set(id, this._hass?.states?.[id]);
  }

  _statesChanged(hass) {
    let changed = false;
    for (const [id, prev] of this._watched) {
      const now = hass?.states?.[id];
      if (now !== prev) {
        this._watched.set(id, now);
        changed = true;
      }
    }
    return changed;
  }

  // ------------------------------------------------------------ rendering

  _schedule(what) {
    this._pending = this._pending === "all" || what === "all" ? "all" : this._pending === "live" || what === "live" ? "live" : what;
    if (this._frame) return;
    const run = () => {
      this._frame = 0;
      const p = this._pending;
      this._pending = null;
      this._render(p);
    };
    this._frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(run) : setTimeout(run, 0);
  }

  _render(what) {
    if (!this.isConnected && !this._renderDetached) return;
    const root = this.shadowRoot;
    if (!this._view) {
      // Built once. The file input lives outside the re-rendered view so an
      // open file chooser survives any repaint (dialog closing, state updates).
      root.innerHTML = `<style>${STYLES}</style><div data-view></div><input class="visually-hidden" type="file" accept=".haatlas" data-file tabindex="-1" aria-hidden="true">`;
      this._view = root.querySelector("[data-view]");
      this._file = root.querySelector("[data-file]");
      this._file.addEventListener("change", () => {
        const file = this._file.files?.[0];
        // A change we did not start (no click recorded) may only create a first
        // Atlas, never replace one: replacing always goes through the confirmation.
        const bound = this._importBound || (this.payload && !this.payload.model ? this._bind_() : null);
        this._file.value = "";
        this._importBound = null;
        if (!file || !bound) return;
        if (!this._stillCurrent(bound)) return this._refuseStale();
        this._upload(file, bound.rev);
      });
      root.addEventListener("click", (e) => this._onClick(e));
      root.addEventListener("change", (e) => this._onChange(e));
      root.addEventListener("keydown", (e) => this._onKey(e));
    }
    if (!this._built || what === "all") {
      this._withFocus(() => {
        this._view.innerHTML = this._shell();
        this._built = true;
        this._bind();
      });
      this._renderStage();
      return;
    }
    this._renderStage();
    if (what === "live") this._withFocus(() => this._renderSide());
  }

  _shell() {
    const title = this.config.title ?? "Atlas";
    const height = this.config.height ? ` style="--atlas-height:${Number(this.config.height)}px"` : "";
    const card = (inner) => `<ha-card class="card"${height}><div class="wrap">${inner}</div></ha-card>`;
    if (!this._hass) return card(`<div class="side"><p class="note">Connecting…</p></div>`);
    if (this.phase === "denied" || !this.isAdmin) return card(`<div class="title-row"><h2>${esc(title)}</h2></div>${privateView()}`);
    if (this.phase === "loading" || this.phase === "idle") return card(`<div class="title-row"><h2>${esc(title)}</h2></div><div class="side"><p class="note">Loading the Atlas…</p></div>`);
    if (this.phase === "error") {
      return card(`<div class="title-row"><h2>${esc(title)}</h2></div><div class="side"><p class="error" role="alert">${esc(this.error)}</p><div class="actions">${btnHtml("reload", "Try again")}</div></div>`);
    }
    const p = this.payload;
    if (!p.model) {
      const notice = this.notice ? `<p class="note side" role="status">${esc(this.notice)}</p>` : "";
      return card(`<div class="title-row"><h2>${esc(title)}</h2></div>${this.error ? `<p class="error side" role="alert">${esc(this.error)}</p>` : ""}${notice}${emptyState({ busy: this.busy })}${dialog(this.modal)}`);
    }
    const meta = `${p.active ? "Guiding" : "View only"} · rev ${esc(p.revision)}`;
    return card(
      `<div class="title-row"><h2>${esc(title)}</h2><span class="meta">${meta}</span></div>` +
        `<div class="toolbar">${this._toolbar()}</div>` +
        `<div class="body"><div class="stage" data-stage></div><div class="side" data-side>${this._sideHtml()}</div></div>` +
        dialog(this.modal),
    );
  }

  _toolbar() {
    const p = this.payload;
    const views = [
      ["plan", "Plan", "plan", false, ""],
      ["dollhouse", "Dollhouse", "dollhouse", false, ""],
      ["photo", "Photo", "photo", !safeSplatPath(p.splat_url, p.revision), "This import has no photographic scene"],
    ]
      .map(
        ([id, label, icon, disabled, why]) =>
          `<button type="button" data-action="view" data-view="${id}" aria-pressed="${this.view === id}"${disabled ? ` disabled title="${esc(why)}"` : ""}>${glyph(icon, 16)}<span>${label}</span></button>`,
      )
      .join("");
    const layers = LAYERS.map((l) => `<button type="button" data-action="layer" data-layer="${l.id}" aria-pressed="${this.layer === l.id}">${esc(l.label)}</button>`).join("");
    const list = stories(p);
    const storyBar = list.length > 1 ? `<div class="seg" role="group" aria-label="Level">${list.map((s) => `<button type="button" data-action="story" data-story="${s}" aria-pressed="${this.story === s}">${storyLabel(s)}</button>`).join("")}</div>` : "";
    return `<div class="seg views" role="group" aria-label="View">${views}</div><div class="seg layers" role="group" aria-label="Layer">${layers}</div>${storyBar}`;
  }

  _sideHtml() {
    const ctx = this._ctx();
    const err = this.error ? `<p class="error" role="alert">${esc(this.error)}</p>` : "";
    const busy = this.busy ? `<p class="note" role="status">${esc(this.busy)}</p>` : "";
    const notice = this.notice ? `<p class="note" role="status">${esc(this.notice)}</p>` : "";
    if (this.review) {
      const stale = this.review.stale ? `<p class="error" role="alert">The Atlas changed somewhere else while you were reviewing. Reload to start from the current version; your unsaved changes here will be dropped.</p><div class="actions">${btnHtml("reload-review", "Reload current version")}</div>` : "";
      return err + stale + busy + reviewPanel(ctx);
    }
    if (this.selected) return err + busy + notice + roomDrawer(ctx);
    return err + busy + notice + overview(ctx);
  }

  _ctx() {
    const r = this.review;
    const draft = r?.draft;
    return {
      hass: this._hass,
      payload: this.payload,
      layer: this.layer,
      story: this.story,
      selected: this.selected,
      selectedLink: this.selectedLink,
      preview: Boolean(r),
      draft,
      tab: r?.tab,
      fresh: r?.fresh,
      placing: r?.placing,
      newLink: r?.newLink,
      stale: r?.stale,
      errors: draft ? validateDraft(draft, this.payload, this._hass.states) : [],
      busy: this.busy,
    };
  }

  _renderSide() {
    const side = this.shadowRoot.querySelector("[data-side]");
    if (!side) return;
    const top = side.scrollTop;
    side.innerHTML = this._sideHtml();
    side.scrollTop = top;
  }

  _withFocus(fn) {
    const active = this.shadowRoot.activeElement;
    let key = null;
    if (active) {
      key = ["data-action", "data-entity", "data-room", "data-field", "data-link", "data-tab", "data-view", "data-layer", "data-story"]
        .filter((a) => active.hasAttribute(a))
        .map((a) => `[${a}="${CSS.escape(active.getAttribute(a))}"]`)
        .join("");
    }
    fn();
    if (key) {
      const again = this.shadowRoot.querySelector(key);
      if (again && typeof again.focus === "function") again.focus({ preventScroll: true });
    }
  }

  _renderStage() {
    const stage = this.shadowRoot.querySelector("[data-stage]");
    if (!stage || !this.payload?.model) return;
    if (this.view === "plan") {
      this._destroyScene();
      this._renderPlan(stage);
    } else {
      this._renderScene(stage);
    }
  }

  _viewBox() {
    const b = storyBounds(this.payload, this.story);
    const w = b.maxX - b.minX;
    const h = b.maxZ - b.minZ;
    const k = this.zoom.k;
    const cx = this.zoom.cx ?? (b.minX + b.maxX) / 2;
    const cz = this.zoom.cz ?? (b.minZ + b.maxZ) / 2;
    return { x: cx - w / k / 2, z: cz - h / k / 2, w: w / k, h: h / k };
  }

  _renderPlan(stage) {
    const rect = stage.getBoundingClientRect();
    const vb = this._viewBox();
    const ppm = rect.width > 0 ? Math.min(rect.width / vb.w, rect.height / vb.h) : 40;
    const r = this.review;
    const svg = renderPlan(this.payload, {
      story: this.story,
      layer: r?.tab === "links" ? "openings" : this.layer,
      states: this._hass?.states,
      selected: this.selected,
      selectedLink: this.selectedLink,
      membership: r?.draft.membership,
      placements: r?.draft.placements,
      links: r?.draft.links,
      review: Boolean(r),
      ppm,
      placing: r?.placing,
      focus: this.focus,
    });
    const north = Number(this.payload.north_deg) || 0;
    const confirmed = this.payload.north_confirmed;
    const compass = `<div class="compass${confirmed ? "" : " unconfirmed"}" style="--north:${-north}deg" title="${confirmed ? "North, confirmed" : "North from the scan, not confirmed"}"><i><b>N</b></i></div>`;
    const zoom = `<div class="zoom" role="group" aria-label="Zoom"><button type="button" data-action="zoom-in" aria-label="Zoom in">${glyph("plus", 16)}</button><button type="button" data-action="zoom-out" aria-label="Zoom out">${glyph("minus", 16)}</button><button type="button" data-action="zoom-fit" aria-label="Fit plan">${glyph("fit", 16)}</button></div>`;
    const banner = r?.placing ? `<div class="banner" role="status"><span>Tap where ${esc(this._hass?.states?.[r.placing]?.attributes?.friendly_name || r.placing)} really is.</span>${btnHtml("cancel-place", "Cancel")}</div>` : "";
    stage.innerHTML = svg + compass + zoom + banner + this._pickerHtml(rect);
    const el = stage.querySelector("svg.plan");
    el.setAttribute("viewBox", `${vb.x} ${vb.z} ${vb.w} ${vb.h}`);
  }

  async _renderScene(stage) {
    const mode = this.view;
    const options = this._sceneOptions();
    if (this.scene && this.sceneMode === mode && stage.querySelector(".scene-host")) {
      this.scene.update(options);
      return;
    }
    this._destroyScene();
    const token = ++this.sceneToken;
    stage.innerHTML = `<div class="scene-host" data-scene></div><div class="scene-msg" data-scene-msg>${mode === "photo" && !this.splat ? "Downloading the photographic scene…" : "Preparing the 3D view…"}</div>`;
    if (mode === "photo" && !this.splat) {
      this._ensureSplat();
      return;
    }
    try {
      const { mountScene } = await import("./scene.js");
      if (token !== this.sceneToken || this.view !== mode) return;
      const host = stage.querySelector("[data-scene]");
      this.scene = mountScene(host, mode, this._sceneOptions());
      this.sceneMode = mode;
      stage.querySelector("[data-scene-msg]")?.remove();
    } catch (err) {
      if (token !== this.sceneToken) return;
      const msg = stage.querySelector("[data-scene-msg]");
      if (msg) msg.textContent = `The 3D view could not start on this device (${err?.message || err}). The plan view still works.`;
    }
  }

  _sceneOptions() {
    return {
      atlas: this.review ? { ...this.payload, ...putBody(this.review.draft), revision: this.payload.revision } : this.payload,
      story: this.story,
      states: this._hass?.states || {},
      layer: this.layer,
      selected: this.selected,
      splat: this.splat,
      onRoom: (room) => this._selectRoom(room, true),
      onEntity: (id) => this._entityClicked(id),
    };
  }

  _destroyScene() {
    this.sceneToken++;
    if (this.scene) {
      try {
        this.scene.destroy();
      } catch {
        /* a failed teardown must not block the plan */
      }
    }
    this.scene = null;
    this.sceneMode = null;
  }

  async _ensureSplat() {
    const p = this.payload;
    if (!p || this.splat || this._splatLoading === p.revision) return;
    if (!safeSplatPath(p.splat_url, p.revision)) return;
    this._splatLoading = p.revision;
    try {
      const buf = await this.client.splat(p.splat_url, p.revision);
      if (this.payload?.revision !== p.revision) return;
      this.splat = buf;
      this.splatRev = p.revision;
      this._destroyScene();
      this._schedule("stage");
    } catch (err) {
      if (err instanceof AtlasError && err.denied) return this._deny();
      this.error = `The photographic scene did not download: ${err?.message || err}`;
      this.view = "plan";
      this._schedule("all");
    } finally {
      this._splatLoading = null;
    }
  }

  // ------------------------------------------------------------ events

  _bind() {
    const stage = this.shadowRoot.querySelector("[data-stage]");
    if (stage) {
      stage.addEventListener("pointerdown", (e) => this._onPointerDown(e));
      stage.addEventListener("pointermove", (e) => this._onPointerMove(e));
      stage.addEventListener("pointerup", (e) => this._onPointerUp(e));
      stage.addEventListener("pointercancel", (e) => this._onPointerUp(e));
      stage.addEventListener("wheel", (e) => this._onWheel(e), { passive: false });
    }
  }

  _onKey(e) {
    if (e.key === "Escape") {
      if (this.modal) return this._closeModal();
      if (this.picker) return this._closePicker();
      if (this.review?.placing) return this._cancelPlace();
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.getAttribute?.("role") === "button") {
      e.preventDefault();
      e.target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    }
    if (e.target.getAttribute?.("role") === "tab" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const tabs = [...this.shadowRoot.querySelectorAll('[role="tab"]')];
      const i = tabs.indexOf(e.target) + (e.key === "ArrowRight" ? 1 : -1);
      const next = tabs[(i + tabs.length) % tabs.length];
      next.click();
      this.shadowRoot.querySelector(`[data-tab="${next.dataset.tab}"]`)?.focus();
    }
  }

  _onClick(e) {
    if (this._dragged) {
      this._dragged = false;
      if (e.target.closest?.("[data-stage]")) return;
    }
    const target = e.target.closest?.("[data-action],[data-entity],[data-cluster],[data-link],[data-room]");
    if (!target) {
      if (this.picker && e.target.closest?.("[data-stage]") && !e.target.closest(".picker")) this._closePicker();
      return;
    }
    const action = target.dataset.action;
    if (!action) {
      // Plan hits: cluster, marker, link, room.
      if (this.review?.placing && target.closest("svg.plan")) return this._placeAt(e);
      if (target.dataset.cluster) return this._openPicker(target);
      if (this.picker) this.picker = null;
      if (target.dataset.entity) return this._entityClicked(target.dataset.entity);
      if (target.dataset.link) return this._linkClicked(target.dataset.link);
      if (target.dataset.room) return this._selectRoom(target.dataset.room);
      return;
    }
    this._action(action, target, e);
  }

  async _action(action, t) {
    const d = t.dataset;
    switch (action) {
      case "view":
        if (this.view === d.view) return;
        this.view = d.view;
        this.picker = null;
        if (this.view === "photo") this._ensureSplat();
        this._built = false;
        return this._schedule("all");
      case "layer":
        this.layer = d.layer;
        this.picker = null;
        this._built = false;
        return this._schedule("all");
      case "story":
        this.story = Number(d.story);
        this.picker = null;
        this.zoom = { k: 1, cx: null, cz: null };
        this._built = false;
        return this._schedule("all");
      case "select":
        return this._selectRoom(d.room);
      case "deselect":
        this.selected = null;
        this._built = false;
        return this._schedule("all");
      case "more-info":
        return this._moreInfo(d.entity);
      case "close-picker":
        return this._closePicker();
      case "toggle":
        return this._toggle(d.entity);
      case "press":
        return this._call("button", "press", d.entity);
      case "zoom-in":
        return this._zoomBy(1.4);
      case "zoom-out":
        return this._zoomBy(1 / 1.4);
      case "zoom-fit":
        this.zoom = { k: 1, cx: null, cz: null };
        return this._schedule("stage");
      case "reload":
        this.error = "";
        return this.load();
      case "import":
        return this._import();
      case "review":
        return this._startReview(false);
      case "activate":
        return this._confirm({
          title: "Let Home Aware use this layout?",
          body: "Mapped rooms will consider open connections, light spill into sleeping rooms and confirmed window bearings. No new devices or permissions are added, and manual holds still win.",
          confirm: "Let it guide",
          run: (bound) => this._setActive(true, bound.rev),
        });
      case "deactivate":
        return this._confirm({
          title: "Stop using the layout?",
          body: "Home Aware goes back to deciding each room on its own. The Atlas stays here to view.",
          confirm: "Stop guiding",
          run: (bound) => this._setActive(false, bound.rev),
        });
      case "delete":
        return this._confirm({
          title: "Delete the Atlas?",
          body: "This removes the measured layout, the photographic scene, device spots and connections from Home Assistant. Your scan files on other devices are not touched.",
          confirm: "Delete",
          danger: true,
          run: (bound) => this._delete(bound.rev),
        });
      case "dialog-confirm": {
        const modal = this.modal;
        this._closeModal();
        if (!modal?.run) return;
        // The confirmation covers the Atlas as it was when the dialog opened, nothing newer.
        if (!this._stillCurrent(modal.bound)) return this._refuseStale();
        return modal.run(modal.bound);
      }
      case "dialog-cancel":
        return this._closeModal();
      // ---- review
      case "tab":
        this.review.tab = d.tab;
        this.review.placing = null;
        return this._schedule("all");
      case "cancel-review":
        this.review = null;
        this.focus = null;
        this.selectedLink = null;
        this._watch();
        this._built = false;
        return this._schedule("all");
      case "reload-review":
        this.review = null;
        return this.load();
      case "save":
        return this._save();
      case "confirm-all":
        return this._edit(confirmPlacements(this.review.draft, null));
      case "confirm-room":
        return this._edit(confirmPlacements(this.review.draft, d.room));
      case "confirm-entity":
        return this._edit({ ...this.review.draft, placements: this.review.draft.placements.map((p) => (p.entity_id === d.entity ? { ...p, status: "confirmed" } : p)) });
      case "place":
        this.review.placing = this.review.placing === d.entity ? null : d.entity;
        this.focus = d.entity;
        return this._schedule("all");
      case "cancel-place":
        return this._cancelPlace();
      case "unplace":
        return this._edit(unplaceEntity(this.review.draft, d.entity));
      case "focus-entity":
        this.focus = d.entity;
        if (this.review && this.review.tab !== "devices") {
          this.review.tab = "devices";
          this.picker = null;
          return this._schedule("all");
        }
        return this._schedule("stage");
      case "focus-link":
        return this._linkClicked(d.link);
      case "add-link": {
        const nl = this.review.newLink || {};
        const rooms = layoutOf(this.payload).rooms;
        const a = nl.a || rooms[0]?.id;
        const b = nl.b || rooms[1]?.id || "outside";
        if (!a || a === b) {
          this.error = "Pick two different rooms for the new connection.";
          return this._schedule("all");
        }
        this.error = "";
        return this._edit(addManualLink(this.review.draft, a, b, nl.kind || "opening"));
      }
      case "remove-link":
        return this._edit(removeManualLink(this.review.draft, d.link));
      default:
    }
  }

  _onChange(e) {
    const t = e.target;
    if (t === this._file) return; // handled by the input's own listener
    const f = t.dataset?.field;
    if (!f || !this.review) return;
    const r = this.review;
    switch (f) {
      case "membership":
        this._edit(setMembership(r.draft, t.dataset.room, t.value || null));
        return this._propose();
      case "contact":
        return this._edit(updateLink(r.draft, t.dataset.link, { contact: t.value || null }));
      case "enabled":
        return this._edit(updateLink(r.draft, t.dataset.link, { enabled: t.checked }));
      case "link-a":
      case "link-b": {
        const link = r.draft.links.find((l) => l.id === t.dataset.link);
        const rooms = [...link.rooms];
        rooms[f === "link-a" ? 0 : 1] = t.value;
        return this._edit(updateLink(r.draft, link.id, { rooms }));
      }
      case "new-a":
      case "new-b":
      case "new-kind":
        r.newLink = { ...(r.newLink || {}), [f.slice(4)]: t.value };
        return;
      case "anchor":
        return this._edit(setAnchor(r.draft, this.payload, t.dataset.entity, t.value || null));
      case "add-device":
        if (!t.value) return;
        r.placing = t.value;
        r.placingRoom = t.dataset.room;
        this.focus = t.value;
        return this._schedule("all");
      case "north":
        return this._edit(setNorth(r.draft, t.value));
      case "north-confirmed":
        return this._edit({ ...r.draft, north_confirmed: t.checked });
      case "active":
        return this._edit({ ...r.draft, active: t.checked });
      default:
    }
  }

  _edit(draft) {
    this.review.draft = draft;
    this._watch();
    this._schedule("all");
  }

  _selectRoom(roomId, fromScene = false) {
    if (!roomId) return;
    if (this.review) {
      this.selected = roomId;
      return this._schedule(fromScene ? "stage" : "stage");
    }
    this.selected = this.selected === roomId ? null : roomId;
    this._built = false;
    this._schedule("all");
  }

  _entityClicked(entityId) {
    if (this.review) {
      this.focus = entityId;
      this.review.tab = "devices";
      this._schedule("all");
      return;
    }
    this._moreInfo(entityId);
  }

  _linkClicked(linkId) {
    this.selectedLink = this.selectedLink === linkId ? null : linkId;
    if (this.review) {
      this.review.tab = "links";
      this._schedule("all");
      requestAnimationFrame(() => this.shadowRoot.querySelector(`[data-link-row="${CSS.escape(linkId)}"]`)?.scrollIntoView({ block: "nearest" }));
      return;
    }
    const link = (this.payload.links || []).find((l) => l.id === linkId);
    if (link?.contact) return this._moreInfo(link.contact);
    this._schedule("stage");
  }

  /** Co-located markers: list every device in the cluster so each one stays reachable. */
  _openPicker(el) {
    const stage = this.shadowRoot.querySelector("[data-stage]");
    const sr = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    this.picker = { ids: el.dataset.cluster.split(" "), x: r.left + r.width / 2 - sr.left, y: r.top + r.height / 2 - sr.top };
    this._schedule("stage");
    requestAnimationFrame(() => this.shadowRoot.querySelector(".picker button")?.focus());
  }

  _closePicker() {
    if (!this.picker) return;
    this.picker = null;
    this._schedule("stage");
  }

  _pickerHtml(stageRect) {
    const p = this.picker;
    if (!p) return "";
    const review = Boolean(this.review);
    const rows = p.ids
      .map((id) => {
        const st = this._hass?.states?.[id];
        if (review) {
          return `<li><button type="button" class="ent-name" data-action="focus-entity" data-entity="${esc(id)}">${glyph(entityKind(id, st), 16)}<span><b>${esc(entityName(this._hass?.states, id))}</b><small>${esc(st ? st.state : "not found")}</small></span></button></li>`;
        }
        return entityRowHtml(this._hass, id, { control: true });
      })
      .join("");
    const w = 280;
    const left = Math.max(8, Math.min(stageRect.width - w - 8, p.x - w / 2));
    const below = p.y + 24;
    const top = below + 60 + p.ids.length * 52 > stageRect.height ? Math.max(8, p.y - 24 - Math.min(stageRect.height - 16, 60 + p.ids.length * 52)) : below;
    return `<div class="picker" role="dialog" aria-label="Devices at this spot" style="left:${left}px;top:${top}px;width:${w}px"><header><b>${p.ids.length} devices here</b>${btnHtml("close-picker", "Close", "icon-only", glyph("close", 16))}</header><ul class="ents">${rows}</ul></div>`;
  }

  _moreInfo(entityId) {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  async _toggle(entityId) {
    if (this.review) return; // the preview never writes
    const st = this._hass?.states?.[entityId];
    if (!st) return;
    const domain = domainOf(entityId);
    if (domain === "cover") return this._call("cover", st.state === "open" ? "close_cover" : "open_cover", entityId);
    return this._call(domain, st.state === "on" ? "turn_off" : "turn_on", entityId);
  }

  async _call(domain, service, entityId) {
    if (this.review) return;
    try {
      await this._hass.callService(domain, service, { entity_id: entityId });
    } catch (err) {
      this.error = err?.message || `Could not ${service.replace("_", " ")} ${entityId}.`;
      this._schedule("live");
    }
  }

  /** What a person saw when they started an action: the revision and the access epoch. */
  _bind_() {
    return { rev: this.payload?.revision || 0, epoch: this._epoch || 0 };
  }

  _stillCurrent(bound) {
    if (!bound) return false;
    const rev = this.payload?.revision || 0;
    const pending = this._pendingRev;
    return bound.epoch === (this._epoch || 0) && bound.rev === rev && (pending === null || pending === undefined || Number(pending) === rev) && this.isAdmin;
  }

  _refuseStale() {
    this.notice = "The Atlas changed while that was open, so nothing was changed. Check the current version and try again.";
    this.load();
  }

  _confirm(modal) {
    this.modal = { ...modal, bound: this._bind_() };
    this._built = false;
    this._schedule("all");
    requestAnimationFrame(() => this.shadowRoot.querySelector('[data-action="dialog-confirm"]')?.focus());
  }

  _closeModal() {
    this.modal = null;
    this._built = false;
    this._schedule("all");
  }

  // ------------------------------------------------------------ import / review / save

  _import() {
    // The revision the person is replacing is fixed now, at the click. If the
    // Atlas changes while the chooser is open, the server refuses the upload.
    const bound = this._bind_();
    const open = (b = bound) => {
      this._importBound = b;
      this._file?.click();
    };
    if (this.payload?.model) {
      return this._confirm({
        title: "Replace the current Atlas?",
        body: "Importing a new scan replaces the layout, scene, device spots and connections, and turns guiding off until you review and save.",
        confirm: "Choose a file",
        danger: true,
        run: open,
      });
    }
    open();
  }

  /**
   * Import a .haatlas archive programmatically (used by the Pages demo with
   * its synthetic file). Replacement still asks for confirmation first.
   */
  importAtlas(file) {
    if (this.payload?.model) {
      return new Promise((resolve) => {
        this._confirm({
          title: "Replace the current Atlas?",
          body: "Importing a new scan replaces the layout, scene, device spots and connections, and turns guiding off until you review and save.",
          confirm: "Replace",
          danger: true,
          run: (bound) => resolve(this._upload(file, bound.rev)),
        });
      });
    }
    return this._upload(file, this.payload?.revision || 0);
  }

  async _upload(file, rev = this.payload?.revision || 0) {
    this.busy = "Importing and checking the scan…";
    this.error = "";
    this._schedule("all");
    const epoch = this._epoch || 0;
    try {
      const payload = await this.client.importArchive(file, rev ?? 0);
      if (epoch !== (this._epoch || 0)) return;
      this.busy = "";
      this._accept(payload);
      this._startReview(true);
    } catch (err) {
      this.busy = "";
      if (err instanceof AtlasError && err.stale) {
        this.notice = "The Atlas changed while you were choosing the file, so nothing was imported. Check the current version, then import again.";
        return this.load();
      }
      this._fail(err);
    }
  }

  _startReview(fresh) {
    if (!this.payload?.model) return;
    this.review = { draft: draftFrom(this.payload), tab: "rooms", fresh, placing: null, newLink: null, stale: false };
    this.selected = null;
    this.view = "plan";
    this._destroyScene();
    this._watch();
    this._built = false;
    this._schedule("all");
  }

  async _propose() {
    const r = this.review;
    const seq = (this._proposeSeq = (this._proposeSeq || 0) + 1);
    try {
      const res = await this.client.propose(r.draft.revision, putBody(r.draft).membership);
      if (seq !== this._proposeSeq || this.review !== r) return;
      // Membership may have moved again while this answer was in flight: keep only proposals for rooms still mapped.
      res.placements = (res.placements || []).filter((p) => r.draft.membership[p.room]);
      r.draft = { ...r.draft, placements: mergeProposals(r.draft.placements, res.placements) };
      this._watch();
      this._schedule("all");
    } catch (err) {
      if (err instanceof AtlasError && err.stale) r.stale = true;
      else if (err instanceof AtlasError && err.denied) return this._deny();
      else this.error = `Device suggestions did not refresh: ${err.message}`;
      this._schedule("all");
    }
  }

  _cancelPlace() {
    if (!this.review) return;
    this.review.placing = null;
    this._schedule("all");
  }

  _placeAt(e) {
    const r = this.review;
    const svg = this.shadowRoot.querySelector("svg.plan");
    const ctm = svg?.getScreenCTM();
    if (!ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const room = roomAt(this.payload, this.story, pt.x, pt.y);
    if (!room) {
      this.error = "That spot is outside every scanned room. Tap inside a room.";
      return this._schedule("all");
    }
    if (!r.draft.membership[room.id]) {
      this.error = `${room.name || room.id} is not mapped to an area yet. Map it on the Rooms step first.`;
      return this._schedule("all");
    }
    const prior = r.draft.placements.find((p) => p.entity_id === r.placing);
    const elevation = Number(room.elevation) || 0;
    const height = Number(room.height) || 2.4;
    const y = prior && prior.room === room.id ? prior.position[1] : r.placing.startsWith("light.") ? elevation + height - 0.05 : elevation + Math.min(1.2, height - 0.1);
    this.error = "";
    const entity = r.placing;
    r.placing = null;
    r.placingRoom = null;
    this.focus = entity;
    this._edit(placeEntity(r.draft, entity, room.id, [pt.x, y, pt.y]));
  }

  async _save() {
    const r = this.review;
    const errors = validateDraft(r.draft, this.payload, this._hass.states);
    if (errors.length) {
      r.tab = "save";
      return this._schedule("all");
    }
    this.busy = "Saving…";
    this._schedule("all");
    const epoch = this._epoch || 0;
    try {
      const payload = await this.client.save(putBody(r.draft));
      if (epoch !== (this._epoch || 0)) return;
      this.busy = "";
      this.review = null;
      this.notice = payload.active ? "Saved. Home Aware now uses this layout." : "Saved. The layout is view only until you let it guide.";
      this._accept(payload);
    } catch (err) {
      this.busy = "";
      if (err instanceof AtlasError && err.stale) {
        r.stale = true;
        this._schedule("all");
        return;
      }
      this._fail(err);
    }
  }

  async _setActive(active, rev = this.payload?.revision) {
    this.busy = active ? "Turning guiding on…" : "Turning guiding off…";
    this._schedule("all");
    const epoch = this._epoch || 0;
    try {
      const payload = await this.client.save({ ...putBody(draftFrom(this.payload)), revision: rev, active });
      if (epoch !== (this._epoch || 0)) return;
      this.busy = "";
      this.notice = active ? "Home Aware now uses this layout." : "Guiding is off. The Atlas is view only.";
      this._accept(payload);
    } catch (err) {
      this.busy = "";
      if (err instanceof AtlasError && err.stale) {
        this.notice = "The Atlas changed somewhere else, so it was reloaded. Try again.";
        return this.load();
      }
      this._fail(err);
    }
  }

  async _delete(rev = this.payload?.revision) {
    this.busy = "Deleting…";
    this._schedule("all");
    try {
      await this.client.remove(rev);
      this.busy = "";
      this.notice = "";
      this.selected = null;
      this.splat = null;
      this._destroyScene();
      await this.load();
    } catch (err) {
      this.busy = "";
      if (err instanceof AtlasError && err.stale) {
        this.notice = "The Atlas changed somewhere else, so it was reloaded. Delete again if you still want to.";
        return this.load();
      }
      this._fail(err);
    }
  }

  // ------------------------------------------------------------ pan and zoom

  _zoomBy(f, cx, cz) {
    const vb = this._viewBox();
    const k = Math.min(8, Math.max(1, this.zoom.k * f));
    if (k === 1) this.zoom = { k: 1, cx: null, cz: null };
    else {
      const centre = { x: vb.x + vb.w / 2, z: vb.z + vb.h / 2 };
      const ax = cx ?? centre.x;
      const az = cz ?? centre.z;
      const ratio = this.zoom.k / k;
      this.zoom = { k, cx: ax + (centre.x - ax) * ratio, cz: az + (centre.z - az) * ratio };
    }
    this._schedule("stage");
  }

  _planPoint(clientX, clientY) {
    const svg = this.shadowRoot.querySelector("svg.plan");
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, z: p.y };
  }

  _onWheel(e) {
    if (this.view !== "plan" || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const p = this._planPoint(e.clientX, e.clientY);
    this._zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, p?.x, p?.z);
  }

  _onPointerDown(e) {
    if (this.view !== "plan" || e.target.closest?.("button")) return;
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    this._dragged = false;
  }

  _onPointerMove(e) {
    const prev = this._pointers.get(e.pointerId);
    if (!prev) return;
    const svg = this.shadowRoot.querySelector("svg.plan");
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const vb = this._viewBox();
    const mpp = Math.max(vb.w / rect.width, vb.h / rect.height);
    if (this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      const before = Math.hypot(a.x - b.x, a.y - b.y);
      prev.x = e.clientX;
      prev.y = e.clientY;
      const after = Math.hypot(a.x - b.x, a.y - b.y);
      if (before > 0) this._zoomBy(after / before);
      this._dragged = true;
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    if (Math.hypot(e.clientX - prev.x0, e.clientY - prev.y0) > 6) this._dragged = true;
    if (this._dragged && this.zoom.k > 1) {
      this.zoom = { k: this.zoom.k, cx: vb.x + vb.w / 2 - dx * mpp, cz: vb.z + vb.h / 2 - dy * mpp };
      this._schedule("stage");
    }
  }

  _onPointerUp(e) {
    this._pointers.delete(e.pointerId);
  }
}

function btnHtml(action, label, cls = "", icon = "") {
  return `<button type="button" class="b ${cls}" data-action="${action}">${icon}<span>${esc(label)}</span></button>`;
}

if (typeof customElements !== "undefined" && !customElements.get(TAG)) {
  customElements.define(TAG, HomeAwareAtlas);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === TAG)) {
    window.customCards.push({
      type: TAG,
      name: "Home Aware Atlas",
      description: "The measured floor plan, dollhouse and photographic view of your home, with live Home Aware state.",
      preview: false,
      documentationURL: "https://jwaldrip.github.io/home-aware-atlas/guide.html",
    });
  }
}
