// Preflight for a .haatlas archive before any authenticated upload.
//
// A .haatlas is a ZIP holding exactly atlas.json and, optionally,
// scene.splat. A raw .hascan(.zip) holds camera frames, which must never
// reach Home Assistant, so the card refuses anything else here, in the
// browser. The server still runs the full decoder; this only reads the ZIP
// structure (central directory and every local header) and decompresses
// nothing.

const EOCD = 0x06054b50;
const CEN = 0x02014b50;
const LOC = 0x04034b50;
const DESC = 0x08074b50;
export const ALLOWED = ["atlas.json", "scene.splat"];
export const MAX_ARCHIVE = 16 * 1024 * 1024;

export class ArchiveError extends Error {
  constructor(message) {
    super(message);
    this.name = "ArchiveError";
  }
}

const fail = (why) => {
  throw new ArchiveError(why);
};

function findEnd(view) {
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let i = view.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === EOCD && i + 22 + view.getUint16(i + 20, true) === view.byteLength) return i;
  }
  return -1;
}

function decodeName(bytes) {
  for (const b of bytes) if (b < 0x20 || b === 0x7f) fail("The archive has a file with an unreadable name.");
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/**
 * Check a .haatlas archive's structure.
 * @param {ArrayBuffer} buffer   the whole file
 * @param {string} [fileName]    the chosen file's name, if any
 * @returns {{ names: string[] }} member names in archive order
 * @throws {ArchiveError} with a sentence a person can act on
 */
export function checkAtlasArchive(buffer, fileName) {
  if (fileName !== undefined && fileName !== null && !/\.haatlas$/i.test(String(fileName))) {
    fail(/\.hascan/i.test(String(fileName)) ? "That is a raw scan with camera frames. Build it into a .haatlas file on your computer and import that." : "Choose a .haatlas file.");
  }
  if (!(buffer instanceof ArrayBuffer)) fail("The file could not be read.");
  if (buffer.byteLength > MAX_ARCHIVE) fail("That archive is over the 16 MiB limit.");
  if (buffer.byteLength < 22) fail("That file is not a .haatlas archive.");
  const view = new DataView(buffer);
  const end = findEnd(view);
  if (end < 0) fail("That file is not a .haatlas archive.");
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) fail("Split archives are not supported.");
  const count = view.getUint16(end + 10, true);
  if (count !== view.getUint16(end + 8, true)) fail("That archive's directory is inconsistent.");
  const cenSize = view.getUint32(end + 12, true);
  const cenOffset = view.getUint32(end + 16, true);
  if (count === 0xffff || cenSize === 0xffffffff || cenOffset === 0xffffffff) fail("ZIP64 archives are not supported.");
  if (cenOffset + cenSize !== end) fail("That archive has data where its directory should be.");
  if (count < 1 || count > ALLOWED.length) fail("A .haatlas holds atlas.json and optionally scene.splat, nothing else.");

  const entries = [];
  let p = cenOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || view.getUint32(p, true) !== CEN) fail("That archive's directory is damaged.");
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const csize = view.getUint32(p + 20, true);
    const usize = view.getUint32(p + 24, true);
    const nlen = view.getUint16(p + 28, true);
    const xlen = view.getUint16(p + 30, true);
    const clen = view.getUint16(p + 32, true);
    const disk = view.getUint16(p + 34, true);
    const offset = view.getUint32(p + 42, true);
    if (p + 46 + nlen + xlen + clen > end) fail("That archive's directory is damaged.");
    const name = decodeName(new Uint8Array(buffer, p + 46, nlen));
    if (flags & 0x1) fail("Encrypted archives are not supported.");
    if (![0, 8].includes(method)) fail("That archive uses an unsupported compression method.");
    if (disk !== 0) fail("Split archives are not supported.");
    if (csize === 0xffffffff || usize === 0xffffffff || offset === 0xffffffff) fail("ZIP64 archives are not supported.");
    if (!ALLOWED.includes(name)) fail(`A .haatlas may only hold atlas.json and scene.splat, but this one has ${JSON.stringify(name)}.`);
    if (entries.some((e) => e.name === name)) fail(`That archive lists ${name} twice.`);
    entries.push({ name, flags, method, csize, nlen, offset });
    p += 46 + nlen + xlen + clen;
  }
  if (p !== end) fail("That archive's directory is damaged.");
  if (!entries.some((e) => e.name === "atlas.json")) fail("That archive has no atlas.json.");

  // Every local header, in file order, back to back from byte 0 to the directory: no gaps, no hidden members.
  let cursor = 0;
  for (const e of [...entries].sort((a, b) => a.offset - b.offset)) {
    if (e.offset !== cursor) fail("That archive has unlisted data between its files.");
    if (e.offset + 30 > cenOffset || view.getUint32(e.offset, true) !== LOC) fail("That archive's file headers are damaged.");
    const lflags = view.getUint16(e.offset + 6, true);
    const lmethod = view.getUint16(e.offset + 8, true);
    const lnlen = view.getUint16(e.offset + 26, true);
    const lxlen = view.getUint16(e.offset + 28, true);
    if (e.offset + 30 + lnlen + lxlen > cenOffset) fail("That archive's file headers are damaged.");
    const lname = decodeName(new Uint8Array(buffer, e.offset + 30, lnlen));
    if (lname !== e.name || lmethod !== e.method || (lflags & 0x1) !== (e.flags & 0x1)) fail("That archive's file headers disagree with its directory.");
    let next = e.offset + 30 + lnlen + lxlen + e.csize;
    if (e.flags & 0x8) {
      // Data descriptor: 12 bytes, or 16 with its optional signature.
      next += next + 4 <= cenOffset && view.getUint32(next, true) === DESC ? 16 : 12;
    }
    if (next > cenOffset) fail("That archive's files run past its directory.");
    cursor = next;
  }
  if (cursor !== cenOffset) fail("That archive has unlisted data before its directory.");
  return { names: entries.map((e) => e.name) };
}

/** Read a File or Blob and check it. Resolves to the bytes to upload. */
export async function preflightAtlasFile(file) {
  if (!file || typeof file.size !== "number") fail("Choose a .haatlas file.");
  if (file.size > MAX_ARCHIVE) fail("That archive is over the 16 MiB limit.");
  const name = typeof file.name === "string" ? file.name : undefined;
  if (name !== undefined && !/\.haatlas$/i.test(name)) checkAtlasArchive(new ArrayBuffer(0), name);
  const buffer = await file.arrayBuffer();
  checkAtlasArchive(buffer, name);
  return buffer;
}
