import { useEffect, useState } from 'react'
import { assetBlob, type Pack } from './pack'
import { bmpToPng, isLuniiBmp } from './lunii/bmp'

const cache = new WeakMap<Blob, Promise<string>>()

/** Object URL for showing an image asset; Lunii BMPs are converted to PNG first. */
export function displayUrl(blob: Blob): Promise<string> {
  let p = cache.get(blob)
  if (!p) {
    p = (async () => {
      const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer())
      if (head[0] === 0x42 && head[1] === 0x4d) {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        if (isLuniiBmp(bytes)) return URL.createObjectURL(await bmpToPng(bytes))
      }
      return URL.createObjectURL(blob)
    })()
    cache.set(blob, p)
  }
  return p
}

export function useAssetUrl(pack: Pack | null | undefined, name: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null)
  const entry = name && pack ? pack.assets[name] : undefined
  useEffect(() => {
    let alive = true
    if (!pack || !name || !entry) {
      setUrl(null)
      return
    }
    assetBlob(pack, name)
      .then((b) => (b ? displayUrl(b) : null))
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setUrl(null))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, name])
  return url
}

/** Decimal units, like the operating system and Cloudflare quotas (1 Go = 10⁹ octets). */
export const formatSize = (n: number) => {
  const f = (v: number, d: number) => v.toFixed(d).replace('.', ',')
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1e3))} Ko`
  if (n < 1e9) return `${f(n / 1e6, n < 1e8 ? 1 : 0)} Mo`
  return `${f(n / 1e9, 2).replace(/,00$/, "")} Go`
}

export const formatTime = (s: number) => {
  if (!Number.isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

const plural = new Intl.PluralRules('fr')
export const count = (n: number, one: string, many: string) => `${n} ${plural.select(n) === 'one' ? one : many}`

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'histoire'
