// Pictograms drawn from Lucide icons, and the black-and-white illustrations defined in config/images.json.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ICONS } from '../editor/icons'
import rules from '../../config/images.json'

const cache = new Map<string, Promise<HTMLImageElement>>()

export function iconImage(name: string, color: string, strokeWidth = 1.75): Promise<HTMLImageElement> {
  const key = `${name}:${color}:${strokeWidth}`
  let p = cache.get(key)
  if (!p) {
    const Icon = ICONS[name] ?? ICONS[rules.pictoParDefaut]
    const svg = renderToStaticMarkup(createElement(Icon, { size: 240, color, strokeWidth }))
    p = new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = reject
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    })
    cache.set(key, p)
  }
  return p
}

const norm = (s: string) => ` ${s.toLowerCase().normalize('NFC').replace(/[’'.,;:!?«»"()-]/g, ' ').replace(/\s+/g, ' ')} `

export const IMAGES_VERSION = rules.version

/** Pictogram whose keywords appear in the text, or null. */
export function matchPicto(text: string): string | null {
  const n = norm(text)
  for (const rule of rules.motsCles) if (rule.mots.some((m) => n.includes(` ${m.toLowerCase()} `))) return rule.picto
  return null
}

/** Cover pictogram of a catalogue book: fixed in the config, else guessed from its title and summary. */
export function bookPicto(bookId: string | undefined, title: string, summary = ''): string {
  const fixed = bookId ? (rules.pictoParLivre as Record<string, string>)[bookId] : undefined
  return fixed ?? matchPicto(title) ?? matchPicto(summary) ?? rules.pictoParDefaut
}

/** Pick a pictogram from several texts, in order of priority (episode, then book). */
export function pickPicto(...texts: string[]): string {
  for (const t of texts) {
    const p = matchPicto(t)
    if (p) return p
  }
  return rules.pictoParDefaut
}

function wrap(ctx: OffscreenCanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > max && line) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

/** Black and white screen: schematic pictogram matching the story, short title below, optional number. */
export async function illustrate(opts: { title: string; context?: string; number?: number; picto?: string; subtitle?: string }): Promise<Blob> {
  const s = rules.style
  const font = (size: number) => `${s.texte.graisse} ${size}px "${s.texte.police}", system-ui, sans-serif`
  await document.fonts.load(font(s.texte.tailleMax)).catch(() => {})
  const c = new OffscreenCanvas(s.largeur, s.hauteur)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = s.fond
  ctx.fillRect(0, 0, s.largeur, s.hauteur)

  // Title: as large as possible within the allowed number of lines.
  let size = s.texte.tailleMax
  let lines: string[] = []
  for (; size >= s.texte.tailleMin; size -= 2) {
    ctx.font = font(size)
    lines = wrap(ctx, opts.title, s.largeur - 24)
    if (lines.length <= s.texte.lignesMax) break
  }
  lines = lines.slice(0, s.texte.lignesMax)
  const subSize = 13
  const textH = lines.length * size * 1.12 + (opts.subtitle ? subSize + 6 : 0)
  const area = s.hauteur - textH - 16

  const icon = await iconImage(opts.picto ?? pickPicto(opts.title, opts.context ?? ''), s.encre, s.epaisseurTrait)
  const iconSize = Math.min(area - 8, s.hauteur * s.taillePicto)
  ctx.drawImage(icon, (s.largeur - iconSize) / 2, (area - iconSize) / 2 + 6, iconSize, iconSize)

  ctx.fillStyle = s.encre
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.font = font(size)
  lines.forEach((l, i) => ctx.fillText(l, s.largeur / 2, s.hauteur - textH - 8 + i * size * 1.12))
  if (opts.subtitle) {
    ctx.font = font(subSize)
    ctx.fillText(opts.subtitle.slice(0, 44), s.largeur / 2, s.hauteur - subSize - 10)
  }

  if (s.numero && opts.number !== undefined) {
    ctx.font = font(22)
    ctx.textAlign = 'left'
    ctx.fillText(String(opts.number), 12, 10)
  }

  // Strictly two colours: threshold every pixel.
  const img = ctx.getImageData(0, 0, s.largeur, s.hauteur)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2] < s.seuilNoirBlanc ? 0 : 255
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c.convertToBlob({ type: 'image/png' })
}
