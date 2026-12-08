// Lunii screens use 320x240 BMP, 4 bits per pixel, RLE4 compressed, 16 grey levels.
export const W = 320
export const H = 240

export function isLuniiBmp(b: Uint8Array): boolean {
  if (b.length < 54 || b[0] !== 0x42 || b[1] !== 0x4d) return false
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  return v.getInt32(18, true) === W && Math.abs(v.getInt32(22, true)) === H && v.getUint16(28, true) === 4 && v.getUint32(30, true) === 2
}

/** Decode a 4-bit RLE BMP into RGBA pixels. */
export function decodeRle4(b: Uint8Array): ImageData {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const dataOffset = v.getUint32(10, true)
  const headerSize = v.getUint32(14, true)
  const w = v.getInt32(18, true)
  const hRaw = v.getInt32(22, true)
  const h = Math.abs(hRaw)
  const colors = v.getUint32(46, true) || 16
  const palette: [number, number, number][] = []
  for (let i = 0; i < colors; i++) {
    const o = 14 + headerSize + i * 4
    palette.push([b[o + 2], b[o + 1], b[o]])
  }
  const out = new ImageData(w, h)
  const put = (x: number, y: number, c: number) => {
    if (x >= w || y >= h) return
    const row = hRaw > 0 ? h - 1 - y : y
    const o = (row * w + x) * 4
    const [r, g, bl] = palette[c] ?? [0, 0, 0]
    out.data[o] = r
    out.data[o + 1] = g
    out.data[o + 2] = bl
    out.data[o + 3] = 255
  }
  let p = dataOffset
  let x = 0
  let y = 0
  while (p < b.length - 1 && y < h) {
    const n = b[p++]
    const c = b[p++]
    if (n > 0) {
      for (let i = 0; i < n; i++) put(x++, y, i % 2 === 0 ? c >> 4 : c & 15)
    } else if (c === 0) {
      x = 0
      y++
    } else if (c === 1) {
      break
    } else if (c === 2) {
      x += b[p++]
      y += b[p++]
    } else {
      for (let i = 0; i < c; i++) {
        const byte = b[p + (i >> 1)]
        put(x++, y, i % 2 === 0 ? byte >> 4 : byte & 15)
      }
      const bytes = (c + 1) >> 1
      p += bytes + (bytes & 1)
    }
  }
  return out
}

/** Encode 16-level grey pixels (0..15, top-down rows) as an RLE4 BMP. */
export function encodeRle4(levels: Uint8Array): Uint8Array {
  const body: number[] = []
  for (let row = H - 1; row >= 0; row--) {
    let x = 0
    while (x < W) {
      const c = levels[row * W + x]
      let n = 1
      while (x + n < W && n < 255 && levels[row * W + x + n] === c) n++
      body.push(n, (c << 4) | c)
      x += n
    }
    body.push(0, 0)
  }
  body.push(0, 1)
  const offset = 14 + 40 + 16 * 4
  const out = new Uint8Array(offset + body.length)
  const v = new DataView(out.buffer)
  out[0] = 0x42
  out[1] = 0x4d
  v.setUint32(2, out.length, true)
  v.setUint32(10, offset, true)
  v.setUint32(14, 40, true)
  v.setInt32(18, W, true)
  v.setInt32(22, H, true)
  v.setUint16(26, 1, true)
  v.setUint16(28, 4, true)
  v.setUint32(30, 2, true)
  v.setUint32(34, body.length, true)
  v.setInt32(38, 2835, true)
  v.setInt32(42, 2835, true)
  v.setUint32(46, 16, true)
  v.setUint32(50, 16, true)
  for (let i = 0; i < 16; i++) {
    const g = i * 17
    out.set([g, g, g, 0], 54 + i * 4)
  }
  out.set(body, offset)
  return out
}

/** Quantise RGBA pixels to 16 grey levels with Floyd–Steinberg dithering. */
export function toLevels(img: ImageData, dither = true): Uint8Array {
  const lum = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const a = img.data[i * 4 + 3] / 255
    const l = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2]
    lum[i] = l * a + 255 * (1 - a)
  }
  const out = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const q = Math.max(0, Math.min(15, Math.round(lum[i] / 17)))
      out[i] = q
      if (!dither) continue
      const err = lum[i] - q * 17
      if (x + 1 < W) lum[i + 1] += (err * 7) / 16
      if (y + 1 < H) {
        if (x > 0) lum[i + W - 1] += (err * 3) / 16
        lum[i + W] += (err * 5) / 16
        if (x + 1 < W) lum[i + W + 1] += err / 16
      }
    }
  }
  return out
}

export function levelsToImageData(levels: Uint8Array): ImageData {
  const img = new ImageData(W, H)
  for (let i = 0; i < W * H; i++) {
    const g = levels[i] * 17
    img.data.set([g, g, g, 255], i * 4)
  }
  return img
}

export type Fit = 'contain' | 'cover'

/** Draw any browser-decodable image onto a 320x240 canvas. */
export async function rasterize(blob: Blob, fit: Fit = 'contain', background = '#ffffff'): Promise<ImageData> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (isLuniiBmp(bytes)) return decodeRle4(bytes)
  const bmp = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(W, H)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = background
  ctx.fillRect(0, 0, W, H)
  const scale = fit === 'cover' ? Math.max(W / bmp.width, H / bmp.height) : Math.min(W / bmp.width, H / bmp.height)
  const w = bmp.width * scale
  const h = bmp.height * scale
  ctx.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h)
  return ctx.getImageData(0, 0, W, H)
}

/** Any image (PNG, JPG, BMP…) → Lunii BMP bytes. Already-converted images are kept as is. */
export async function toLuniiBmp(blob: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (isLuniiBmp(bytes)) return bytes
  return encodeRle4(toLevels(await rasterize(blob)))
}

/** Lunii BMP → PNG, for display (browsers don't all decode RLE4). */
export async function bmpToPng(bytes: Uint8Array): Promise<Blob> {
  const img = decodeRle4(bytes)
  const canvas = new OffscreenCanvas(img.width, img.height)
  canvas.getContext('2d')!.putImageData(img, 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}
