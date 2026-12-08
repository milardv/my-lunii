// Lunii plays MP3, 44.1 kHz, mono, without ID3 tags.
import { Mp3Encoder } from '@breezystack/lamejs'

export const RATE = 44100

export function isLuniiMp3(b: Uint8Array): boolean {
  if (b.length < 4 || b[0] !== 0xff || (b[1] & 0xe0) !== 0xe0) return false
  const version = (b[1] >> 3) & 3 // 3 = MPEG1
  const layer = (b[1] >> 1) & 3 // 1 = Layer III
  const rate = (b[2] >> 2) & 3 // 0 = 44100 for MPEG1
  const mode = (b[3] >> 6) & 3 // 3 = mono
  return version === 3 && layer === 1 && rate === 0 && mode === 3
}

export async function decodeToMono(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext()
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
    const length = Math.max(1, Math.ceil(decoded.duration * RATE))
    const offline = new OfflineAudioContext(1, length, RATE)
    const src = offline.createBufferSource()
    src.buffer = decoded
    src.connect(offline.destination)
    src.start()
    const rendered = await offline.startRendering()
    return rendered.getChannelData(0)
  } finally {
    void ctx.close()
  }
}

/** Raise quiet recordings so the peak reaches ~-1 dB (gain capped at x4). */
export function normalize(samples: Float32Array) {
  let peak = 0
  for (const s of samples) peak = Math.max(peak, Math.abs(s))
  if (peak <= 0) return
  const gain = Math.min(4, 0.89 / peak)
  if (gain <= 1.05) return
  for (let i = 0; i < samples.length; i++) samples[i] *= gain
}

export function encodeMp3(samples: Float32Array, kbps = 128): Uint8Array {
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  const enc = new Mp3Encoder(1, RATE, kbps)
  const chunks: Uint8Array[] = []
  for (let i = 0; i < pcm.length; i += 1152) {
    const out = enc.encodeBuffer(pcm.subarray(i, i + 1152))
    if (out.length) chunks.push(new Uint8Array(out))
  }
  const end = enc.flush()
  if (end.length) chunks.push(new Uint8Array(end))
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const res = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    res.set(c, o)
    o += c.length
  }
  return res
}

/** Any audio the browser can decode → Lunii MP3 bytes. Already-compatible MP3s are kept as is. */
export async function toLuniiMp3(blob: Blob, opts: { normalize?: boolean } = {}): Promise<Uint8Array> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (isLuniiMp3(bytes)) return bytes
  const samples = await decodeToMono(blob)
  if (opts.normalize !== false) normalize(samples)
  return encodeMp3Async(samples)
}

export async function duration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio()
    const url = URL.createObjectURL(blob)
    a.preload = 'metadata'
    a.onloadedmetadata = () => {
      resolve(Number.isFinite(a.duration) ? a.duration : 0)
      URL.revokeObjectURL(url)
    }
    a.onerror = () => resolve(0)
    a.src = url
  })
}

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, (b: Uint8Array) => void>()

/** Same as encodeMp3, in a Web Worker. */
export function encodeMp3Async(samples: Float32Array, kbps = 128): Promise<Uint8Array> {
  if (!worker) {
    worker = new Worker(new URL('./mp3.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; out: Uint8Array }>) => {
      pending.get(e.data.id)?.(e.data.out)
      pending.delete(e.data.id)
    }
  }
  const id = ++seq
  return new Promise((resolve) => {
    pending.set(id, resolve)
    worker!.postMessage({ id, samples, kbps }, [samples.buffer])
  })
}

/** First seconds of a recording, with a short fade out. */
export function head(samples: Float32Array, seconds: number): Float32Array {
  const n = Math.min(samples.length, Math.round(seconds * RATE))
  const out = samples.slice(0, n)
  const fade = Math.min(n, Math.round(0.6 * RATE))
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade
  return out
}
