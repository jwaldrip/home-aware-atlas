// The private Atlas API, reached only through hass.fetchWithAuth so every
// request carries the signed-in admin's bearer token and stays same-origin.

import { safeSplatPath } from "./model.js";

export const BASE = "/api/home_aware/atlas";
export const CHANGED_EVENT = "home_aware_atlas_changed";
export const MAX_ARCHIVE = 16 * 1024 * 1024;

export class AtlasError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AtlasError";
    this.status = status;
  }
  /** Someone else saved, imported or deleted since this view loaded. */
  get stale() {
    return this.status === 409;
  }
  /** Signed out, not an admin, or the private resource is gone. */
  get denied() {
    return this.status === 401 || this.status === 403;
  }
}

export class AtlasClient {
  /** @param {() => object} getHass returns the current hass object */
  constructor(getHass) {
    this.getHass = getHass;
  }

  async request(path, init = {}) {
    const hass = this.getHass();
    if (!hass || typeof hass.fetchWithAuth !== "function") throw new AtlasError(0, "Home Assistant is not connected.");
    let res;
    try {
      res = await hass.fetchWithAuth(path, { credentials: "same-origin", cache: "no-store", ...init });
    } catch (err) {
      throw new AtlasError(0, "Home Assistant could not be reached.");
    }
    if (!res.ok) {
      let message = `Request failed (${res.status}).`;
      try {
        const body = await res.json();
        if (body && typeof body.error === "string" && body.error) message = body.error;
      } catch {
        /* non-JSON error body: keep the status message */
      }
      if (res.status === 409) message = `${message} The Atlas changed somewhere else.`;
      throw new AtlasError(res.status, message);
    }
    return res;
  }

  async json(path, init) {
    const res = await this.request(path, init);
    return res.json();
  }

  get() {
    return this.json(BASE, { method: "GET" });
  }

  /** Upload a raw .haatlas archive. The caller confirms any replacement first. */
  async importArchive(file, revision) {
    if (!file || typeof file.size !== "number") throw new AtlasError(0, "Choose a .haatlas file.");
    if (file.size > MAX_ARCHIVE) throw new AtlasError(413, "That archive is over the 16 MiB limit.");
    const body = typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : file;
    return this.json(`${BASE}?rev=${Number(revision) || 0}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body,
    });
  }

  propose(revision, membership) {
    return this.json(`${BASE}/propose`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision, membership }),
    });
  }

  save(body) {
    return this.json(BASE, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async remove(revision) {
    await this.request(`${BASE}?rev=${Number(revision) || 0}`, { method: "DELETE" });
  }

  /** Authenticated download of the photographic scene for the current revision. */
  async splat(splatUrl, revision) {
    const path = safeSplatPath(splatUrl, revision);
    if (!path) throw new AtlasError(0, "The scene address is not the expected private path.");
    const res = await this.request(path, { method: "GET" });
    return res.arrayBuffer();
  }
}
