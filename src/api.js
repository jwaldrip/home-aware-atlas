// The private Atlas API, reached only through hass.fetchWithAuth so every
// request carries the signed-in admin's bearer token and stays same-origin.

import { safeSplatPath } from "./model.js";
import { preflightAtlasFile, ArchiveError, MAX_ARCHIVE } from "./archive.js";

export const BASE = "/api/home_aware/atlas";
export const CHANGED_EVENT = "home_aware_atlas_changed";
export { MAX_ARCHIVE };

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

  /**
   * Upload a .haatlas archive. The caller confirms any replacement first.
   * The archive is checked here, before any authenticated request, so a raw
   * scan with camera frames never leaves the browser.
   */
  async importArchive(file, revision) {
    let body;
    try {
      body = await preflightAtlasFile(file);
    } catch (err) {
      if (err instanceof ArchiveError) throw new AtlasError(file?.size > MAX_ARCHIVE ? 413 : 0, err.message);
      throw new AtlasError(0, "The file could not be read.");
    }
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
