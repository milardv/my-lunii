import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Check, ImageUp, Search } from 'lucide-react'
import { ICONS as ICON_MAP } from './icons'
import { H, W, levelsToImageData, toLevels } from '../lib/lunii/bmp'
import { Modal, ModalHead, Switch } from '../components/ui'

const ICONS = Object.keys(ICON_MAP)
const EMOJIS = '🐱 🐶 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦉 🦄 🐴 🐝 🦋 🐌 🐞 🐢 🐍 🦖 🐉 🐳 🐬 🐟 🐙 🦀 🌳 🌲 🌵 🌻 🌷 🍄 🌙 ⭐ ☀️ 🌈 ☁️ ❄️ 🔥 🌊 🏰 🏠 🏝️ 🌋 🚀 🛸 🚂 🚗 🚒 ⛵ ✈️ 🎈 🎁 🎂 🍎 🍓 🍕 🍪 🧁 👑 💎 🗝️ 🗺️ 🧭 🪄 🧙 🧚 🧜 🧛 🤖 👻 🎃 🎵 🎨 📚 ⚽ 🧸 🪁 😴 😀 😢 😱 ❤️ 👍 👋'.split(' ')

type Mode = 'picto' | 'emoji' | 'photo'
type Props = { open: boolean; onClose: () => void; onSave: (png: Blob) => void; title?: string }

const svgCache = new Map<string, Promise<HTMLImageElement>>()
function iconImage(name: string, color: string): Promise<HTMLImageElement> {
  const key = `${name}:${color}`
  let p = svgCache.get(key)
  if (!p) {
    const Icon = ICON_MAP[name]
    const svg = renderToStaticMarkup(createElement(Icon, { size: 240, color, strokeWidth: 1.75 }))
    p = new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = reject
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    })
    svgCache.set(key, p)
  }
  return p
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (ctx.measureText(next).width > max && line) {
        lines.push(line)
        line = word
      } else line = next
    }
    lines.push(line)
  }
  return lines
}

export function PictoComposer({ open, onClose, onSave, title }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [mode, setMode] = useState<Mode>('picto')
  const [icon, setIcon] = useState('Rabbit')
  const [emoji, setEmoji] = useState('🦊')
  const [photo, setPhoto] = useState<ImageBitmap | null>(null)
  const [fit, setFit] = useState<'cover' | 'contain'>('cover')
  const [dark, setDark] = useState(false)
  const [scale, setScale] = useState(0.62)
  const [text, setText] = useState(title ?? '')
  const [textSize, setTextSize] = useState(30)
  const [preview, setPreview] = useState(true)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (open) setText(title ?? '')
  }, [open, title])

  const icons = useMemo(() => ICONS.filter((n) => n.toLowerCase().includes(query.toLowerCase())), [query])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const draw = async () => {
      const c = canvas.current
      if (!c) return
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      const fg = dark ? '#ffffff' : '#1f1b16'
      ctx.fillStyle = dark ? '#000000' : '#ffffff'
      ctx.fillRect(0, 0, W, H)
      const hasText = text.trim().length > 0
      ctx.font = `900 ${textSize}px "Nunito Variable", system-ui, sans-serif`
      const lines = hasText ? wrap(ctx, text.trim(), W - 24) : []
      const textH = lines.length * textSize * 1.1 + (hasText ? 10 : 0)
      const area = { x: 0, y: 0, w: W, h: H - textH }
      if (mode === 'photo' && photo) {
        const s = fit === 'cover' ? Math.max(W / photo.width, H / photo.height) : Math.min(area.w / photo.width, area.h / photo.height)
        const w = photo.width * s
        const h = photo.height * s
        ctx.drawImage(photo, (W - w) / 2, fit === 'cover' ? (H - h) / 2 : (area.h - h) / 2, w, h)
      } else if (mode === 'picto') {
        const img = await iconImage(icon, fg)
        if (cancelled) return
        const size = Math.min(area.w, area.h) * scale * 1.35
        ctx.drawImage(img, (W - size) / 2, (area.h - size) / 2, size, size)
      } else {
        const size = Math.min(area.w, area.h) * scale * 1.15
        ctx.font = `${size}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(emoji, W / 2, area.h / 2 + size * 0.05)
      }
      if (hasText) {
        ctx.font = `900 ${textSize}px "Nunito Variable", system-ui, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        if (mode === 'photo' && fit === 'cover') {
          ctx.fillStyle = dark ? 'rgba(0,0,0,.65)' : 'rgba(255,255,255,.8)'
          ctx.fillRect(0, H - textH - 6, W, textH + 6)
        }
        ctx.fillStyle = fg
        lines.forEach((l, i) => ctx.fillText(l, W / 2, H - textH + i * textSize * 1.1))
      }
      if (preview) ctx.putImageData(levelsToImageData(toLevels(ctx.getImageData(0, 0, W, H))), 0, 0)
    }
    void document.fonts.ready.then(draw)
    return () => {
      cancelled = true
    }
  }, [open, mode, icon, emoji, photo, fit, dark, scale, text, textSize, preview])

  const save = () => {
    // Export without the dithering preview: conversion happens at install time.
    const was = preview
    setPreview(false)
    requestAnimationFrame(() =>
      setTimeout(() => {
        canvas.current?.toBlob((b) => {
          if (b) onSave(b)
          setPreview(was)
        }, 'image/png')
      }, 60),
    )
  }

  return (
    <Modal open={open} onClose={onClose} wide label="Créer une image">
      <ModalHead title="Créer l’image de l’écran" subtitle="320 × 240, affichée en niveaux de gris sur la Lunii." onClose={onClose} />
      <div className="composer">
        <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <canvas ref={canvas} width={W} height={H} className="composer-canvas" />
          <Switch checked={preview} onChange={setPreview} title="Aperçu Lunii" hint="Montre le rendu réel : 16 niveaux de gris." />
        </div>
        <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div className="seg" role="group" aria-label="Type d’image">
            {(['picto', 'emoji', 'photo'] as Mode[]).map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {m === 'picto' ? 'Pictos' : m === 'emoji' ? 'Émojis' : 'Photo'}
              </button>
            ))}
          </div>
          {mode === 'picto' && (
            <>
              <div style={{ position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: 12, top: 13, color: 'var(--faint)' }} />
                <input className="input" style={{ paddingLeft: 36 }} placeholder="Chercher (en anglais : cat, moon…)" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div className="icon-grid">
                {icons.map((n) => {
                  const I = ICON_MAP[n]
                  return (
                    <button key={n} className="icon-cell" aria-pressed={icon === n} title={n} onClick={() => setIcon(n)}>
                      <I />
                    </button>
                  )
                })}
              </div>
            </>
          )}
          {mode === 'emoji' && (
            <div className="icon-grid">
              {EMOJIS.map((e) => (
                <button key={e} className="icon-cell" aria-pressed={emoji === e} onClick={() => setEmoji(e)}>
                  {e}
                </button>
              ))}
            </div>
          )}
          {mode === 'photo' && (
            <>
              <label className="btn">
                <ImageUp /> {photo ? 'Changer de photo' : 'Choisir une photo'}
                <input type="file" accept="image/*" hidden onChange={async (e) => e.target.files?.[0] && setPhoto(await createImageBitmap(e.target.files[0]))} />
              </label>
              <div className="seg">
                <button aria-pressed={fit === 'cover'} onClick={() => setFit('cover')}>Remplir</button>
                <button aria-pressed={fit === 'contain'} onClick={() => setFit('contain')}>Entière</button>
              </div>
            </>
          )}
          {mode !== 'photo' && (
            <label>
              <span className="label">Taille</span>
              <input type="range" min={0.25} max={1} step={0.01} value={scale} onChange={(e) => setScale(+e.target.value)} />
            </label>
          )}
          <label>
            <span className="label">Texte (optionnel)</span>
            <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex. : La forêt" />
          </label>
          {text && (
            <label>
              <span className="label">Taille du texte</span>
              <input type="range" min={16} max={56} step={1} value={textSize} onChange={(e) => setTextSize(+e.target.value)} />
            </label>
          )}
          <Switch checked={dark} onChange={setDark} title="Fond noir" hint="Plus doux le soir, et très lisible." />
          <button className="btn btn-primary btn-lg" onClick={save}><Check /> Utiliser cette image</button>
        </div>
      </div>
    </Modal>
  )
}
