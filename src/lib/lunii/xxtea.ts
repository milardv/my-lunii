// XXTEA as used by Lunii V2 devices: only the first 512 bytes of each file are ciphered.
const DELTA = 0x9e3779b9

export const COMMON_KEY: Uint32Array = new Uint32Array([0x91bd7a0a, 0xa75440a9, 0xbbd49d6c, 0xe0dcc0e3])

function btea(v: Uint32Array, n: number, k: Uint32Array) {
  let y: number, z: number, sum: number, p: number, e: number, rounds: number
  const mx = () => ((((z >>> 5) ^ (y << 2)) + ((y >>> 3) ^ (z << 4))) ^ ((sum ^ y) + (k[(p & 3) ^ e] ^ z))) >>> 0
  if (n > 1) {
    rounds = 1 + Math.floor(52 / n)
    sum = 0
    z = v[n - 1]
    do {
      sum = (sum + DELTA) >>> 0
      e = (sum >>> 2) & 3
      for (p = 0; p < n - 1; p++) {
        y = v[p + 1]
        z = v[p] = (v[p] + mx()) >>> 0
      }
      y = v[0]
      z = v[n - 1] = (v[n - 1] + mx()) >>> 0
    } while (--rounds)
  } else if (n < -1) {
    n = -n
    rounds = 1 + Math.floor(52 / n)
    sum = Math.imul(rounds, DELTA) >>> 0
    y = v[0]
    do {
      e = (sum >>> 2) & 3
      for (p = n - 1; p > 0; p--) {
        z = v[p - 1]
        y = v[p] = (v[p] - mx()) >>> 0
      }
      z = v[n - 1]
      y = v[0] = (v[0] - mx()) >>> 0
      sum = (sum - DELTA) >>> 0
    } while (--rounds)
  }
}

function transform(data: Uint8Array, key: Uint32Array, encrypt: boolean, max = 512): Uint8Array {
  const out = Uint8Array.from(data)
  const len = Math.min(max, out.length) & ~3
  if (len < 8) return out
  const view = new DataView(out.buffer, 0, len)
  const v = new Uint32Array(len / 4)
  for (let i = 0; i < v.length; i++) v[i] = view.getUint32(i * 4, true)
  btea(v, encrypt ? v.length : -v.length, key)
  for (let i = 0; i < v.length; i++) view.setUint32(i * 4, v[i], true)
  return out
}

export const decipher = (data: Uint8Array, key = COMMON_KEY, max = 512) => transform(data, key, false, max)
export const cipher = (data: Uint8Array, key = COMMON_KEY, max = 512) => transform(data, key, true, max)

/** Device-specific key, derived from the 256-byte UUID block stored in .md at 0x100. */
export function deviceKeyFromUuid(uuid: Uint8Array): Uint32Array {
  const k = decipher(uuid)
  const order = [11, 10, 9, 8, 15, 14, 13, 12, 3, 2, 1, 0, 7, 6, 5, 4]
  const bytes = Uint8Array.from(order.map((i) => k[i]))
  const view = new DataView(bytes.buffer)
  return new Uint32Array([0, 1, 2, 3].map((i) => view.getUint32(i * 4, false)))
}
