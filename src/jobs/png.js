// Minimal PNG reader for the tiny thumbnails the Images binding produces (8-bit, non-interlaced grey/RGB/RGBA/palette).
// Returns { width, height, channels, pixels: Uint8Array }.
async function inflate(bytes) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')));
  return new Uint8Array(await out.arrayBuffer());
}

export async function decodePng(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, width, height, depth, type, palette, idat = [];
  while (off < b.length) {
    const len = dv.getUint32(off), kind = String.fromCharCode(...b.subarray(off + 4, off + 8)), data = b.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') { width = dv.getUint32(off + 8); height = dv.getUint32(off + 12); depth = b[off + 16]; type = b[off + 17]; if (b[off + 20]) throw new Error('interlaced PNG'); }
    else if (kind === 'PLTE') palette = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    off += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const okDepth = depth === 8 || ((type === 0 || type === 3) && [1, 2, 4].includes(depth));
  if (!channels || !okDepth) throw new Error(`unsupported PNG (depth ${depth}, type ${type})`);
  const all = new Uint8Array(idat.reduce((n, d) => n + d.length, 0)); let p = 0;
  for (const d of idat) { all.set(d, p); p += d.length; }
  const raw = await inflate(all), stride = Math.ceil((width * channels * depth) / 8), bpp = Math.max(1, (channels * depth) >> 3);
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[row + x - bpp] : 0, up = y ? rows[row - stride + x] : 0, c = y && x >= bpp ? rows[row - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      rows[row + x] = v & 255;
    }
  }
  let px = rows;
  if (depth < 8) { // unpack 1/2/4-bit samples, one per byte
    px = new Uint8Array(width * height);
    const per = 8 / depth, mask = (1 << depth) - 1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const byte = rows[y * stride + Math.floor(x / per)], shift = 8 - depth * ((x % per) + 1);
      px[y * width + x] = (byte >> shift) & mask;
    }
    if (type === 0) px = px.map((v) => Math.round((v * 255) / mask));
  }
  if (type === 3) {
    if (!palette) throw new Error('palette PNG without PLTE');
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) rgb.set(palette.subarray(px[i] * 3, px[i] * 3 + 3), i * 3);
    return { width, height, channels: 3, pixels: rgb };
  }
  return { width, height, channels, pixels: px };
}
