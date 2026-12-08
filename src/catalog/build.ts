// Turns a catalogue book into a Lunii pack: cover, a menu with one entry per chapter, and the chapters.
import { CONTROLS, uid, type ActionNode, type Pack, type StageNode, type Story } from '../lib/pack'
import { decodeToMono, encodeMp3Async, head, normalize } from '../lib/lunii/audio'
import { H, W } from '../lib/lunii/bmp'
import type { Book } from './types'

export type BuildProgress = (label: string, done: number, total: number) => void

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

async function card(title: string, subtitle: string, badge: string): Promise<Blob> {
  await document.fonts.load('900 30px "Nunito Variable"').catch(() => {})
  const c = new OffscreenCanvas(W, H)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#1f1b16'
  ctx.textAlign = 'center'
  ctx.font = '900 54px "Nunito Variable", system-ui, sans-serif'
  ctx.textBaseline = 'top'
  ctx.fillText(badge, W / 2, 16)
  let size = 30
  let lines: string[] = []
  do {
    ctx.font = `900 ${size}px "Nunito Variable", system-ui, sans-serif`
    lines = wrap(ctx, title, W - 28)
    size -= 2
  } while (lines.length * size * 1.15 > 110 && size > 14)
  lines.slice(0, 4).forEach((l, i) => ctx.fillText(l, W / 2, 88 + i * size * 1.15))
  ctx.font = '700 15px "Nunito Variable", system-ui, sans-serif'
  ctx.fillStyle = '#555'
  ctx.fillText(subtitle.slice(0, 40), W / 2, H - 28)
  return c.convertToBlob({ type: 'image/png' })
}

/** archive.org mirrors fail now and then: retry a few times before giving up. */
async function fetchWithRetry(url: string, signal?: AbortSignal, tries = 4): Promise<Blob> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.blob()
    } catch (e) {
      if (signal?.aborted || attempt >= tries) throw e
      console.warn('Nouvel essai de téléchargement', url, attempt, e)
      await new Promise((r) => setTimeout(r, 800 * attempt * attempt))
    }
  }
}

const mp3 = (b: Uint8Array) => new Blob([b as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' })

export async function buildPack(book: Book, onProgress: BuildProgress, signal?: AbortSignal): Promise<Pack> {
  const assets: Pack['assets'] = {}
  const add = (blob: Blob, ext: string) => {
    const name = `${uid()}.${ext}`
    assets[name] = { blob, ready: ext === 'mp3' }
    return name
  }
  const total = book.chapters.length
  const chapters: { full: string; teaser: string; image: string }[] = []
  let coverAudio = ''

  for (const [i, ch] of book.chapters.entries()) {
    signal?.throwIfAborted()
    onProgress(`Téléchargement : ${ch.title}`, i, total)
    const blob = await fetchWithRetry(ch.url, signal).catch((e) => {
      throw new Error(`Téléchargement impossible : ${ch.title} (${(e as Error).message})`)
    })
    onProgress(`Conversion : ${ch.title}`, i + 0.5, total)
    const samples = await decodeToMono(blob)
    normalize(samples)
    const teaser = head(samples, 6)
    if (i === 0) coverAudio = add(mp3(await encodeMp3Async(head(samples, 9))), 'mp3')
    const [full, short] = await Promise.all([encodeMp3Async(samples), encodeMp3Async(teaser)])
    chapters.push({
      full: add(mp3(full), 'mp3'),
      teaser: add(mp3(short), 'mp3'),
      image: add(await card(ch.title, book.title, total > 1 ? String(i + 1) : '♪'), 'png'),
    })
  }
  onProgress('Création de l’histoire', total, total)

  const cover: StageNode = {
    uuid: uid(),
    type: 'stage',
    name: 'Couverture',
    image: add(await card(book.title, book.author, '☾'), 'png'),
    audio: coverAudio,
    okTransition: null,
    homeTransition: null,
    controlSettings: { ...CONTROLS.cover },
    squareOne: true,
  }
  const stages: StageNode[] = [cover]
  const actions: ActionNode[] = []
  const stage = (name: string, image: string, audio: string, kind: 'menu' | 'story'): StageNode => {
    const s: StageNode = { uuid: uid(), type: 'stage', name, image, audio, okTransition: null, homeTransition: null, controlSettings: { ...(kind === 'menu' ? CONTROLS.menu : CONTROLS.story) } }
    stages.push(s)
    return s
  }

  if (chapters.length === 1) {
    const s = stage(book.chapters[0].title, chapters[0].image, chapters[0].full, 'story')
    const a: ActionNode = { id: uid(), name: 'Lecture', options: [s.uuid] }
    actions.push(a)
    cover.okTransition = { actionNode: a.id, optionIndex: 0 }
  } else {
    const menu: ActionNode = { id: uid(), name: 'Sommaire', options: [] }
    actions.push(menu)
    cover.okTransition = { actionNode: menu.id, optionIndex: 0 }
    chapters.forEach((c, i) => {
      const title = book.chapters[i].title
      const option = stage(`${i + 1}. ${title}`, c.image, c.teaser, 'menu')
      menu.options.push(option.uuid)
      const story = stage(`${title} (lecture)`, c.image, c.full, 'story')
      const play: ActionNode = { id: uid(), name: `Lecture ${i + 1}`, options: [story.uuid] }
      actions.push(play)
      option.okTransition = { actionNode: play.id, optionIndex: 0 }
      // At the end of a chapter, come back to the menu on the next one; home goes back to this one.
      story.okTransition = { actionNode: menu.id, optionIndex: (i + 1) % chapters.length }
      story.homeTransition = { actionNode: menu.id, optionIndex: i }
    })
  }

  const story: Story = {
    format: 'v1',
    title: book.title,
    version: 1,
    description: `${book.author} · ${book.voice.detail}${book.voice.readers.length ? ` : ${book.voice.readers.join(', ')}` : ''} · ${book.source.name} (${book.license})`,
    nightModeAvailable: false,
    stageNodes: stages,
    actionNodes: actions,
  }
  return { uuid: cover.uuid, story, assets }
}
