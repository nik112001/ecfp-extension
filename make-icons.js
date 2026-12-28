// Generates minimal valid PNG icons for the eCFP extension.
// Run once: node make-icons.js
// Produces icons/icon16.png and icons/icon48.png
// Each is a solid green (#2e7d4f) square.

const fs   = require("fs");
const path = require("path");
const zlib = require("zlib");

/**
 * Build a minimal PNG buffer for a solid-color square.
 * @param {number} size  - width = height in pixels
 * @param {number} r,g,b - fill colour (0–255)
 */
function makePNG(size, r, g, b) {
  // ── Helpers ──────────────────────────────────────────────────────────────────
  function u32BE(n) {
    const b = Buffer.allocUnsafe(4);
    b.writeUInt32BE(n, 0);
    return b;
  }
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const tBuf = Buffer.from(type, "ascii");
    const dBuf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const crcBuf = u32BE(crc32(Buffer.concat([tBuf, dBuf])));
    return Buffer.concat([u32BE(dBuf.length), tBuf, dBuf, crcBuf]);
  }

  // ── IHDR ─────────────────────────────────────────────────────────────────────
  const IHDR = Buffer.allocUnsafe(13);
  IHDR.writeUInt32BE(size, 0);   // width
  IHDR.writeUInt32BE(size, 4);   // height
  IHDR[8]  = 8;   // bit depth
  IHDR[9]  = 2;   // colour type: RGB
  IHDR[10] = 0;   // compression
  IHDR[11] = 0;   // filter
  IHDR[12] = 0;   // interlace

  // ── IDAT — raw scanlines (filter byte 0 + RGB per pixel) ────────────────────
  const rowBytes = 1 + size * 3;           // 1 filter byte + 3 bytes/pixel
  const raw = Buffer.allocUnsafe(size * rowBytes);
  for (let y = 0; y < size; y++) {
    const base = y * rowBytes;
    raw[base] = 0;                          // filter type: None
    for (let x = 0; x < size; x++) {
      raw[base + 1 + x * 3]     = r;
      raw[base + 1 + x * 3 + 1] = g;
      raw[base + 1 + x * 3 + 2] = b;
    }
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  // ── Assemble ──────────────────────────────────────────────────────────────────
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk("IHDR", IHDR),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Forest green #2e7d4f → rgb(46, 125, 79)
const R = 0x2e, G = 0x7d, B = 0x4f;

const outDir = path.join(__dirname, "icons");
fs.mkdirSync(outDir, { recursive: true });

fs.writeFileSync(path.join(outDir, "icon16.png"), makePNG(16, R, G, B));
console.log("icons/icon16.png written (16×16 green square)");

fs.writeFileSync(path.join(outDir, "icon48.png"), makePNG(48, R, G, B));
console.log("icons/icon48.png written (48×48 green square)");
