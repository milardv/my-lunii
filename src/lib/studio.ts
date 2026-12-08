// Import/export of STUdio-compatible zip archives (story.json + assets/).
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { assetBlob, squareOne, type Pack, type Story } from './pack'
import { isLuniiBmp } from './lunii/bmp'
import { isLuniiMp3 } from './lunii/audio'

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', webm: 'audio/webm' }
const EXT: Record<string, string> = Object.fromEntries(Object.entries(MIME).reverse().map(([e, m]) => [m, e]))

export async function importZip(file: Blob): Promise<Pack> {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const storyPath = Object.keys(files).find((p) => p.endsWith('story.json'))
  if (!storyPath) throw new Error('Archive invalide : story.json introuvable.')
  const prefix = storyPath.slice(0, -'story.json'.length)
  const story = JSON.parse(strFromU8(files[storyPath])) as Story
  story.stageNodes ??= []
  story.actionNodes ??= []
  story.title ||= 'Histoire importée'
  story.description ??= ''
  story.version ||= 1
  const assets: Pack['assets'] = {}
  for (const s of story.stageNodes) {
    for (const name of [s.image, s.audio]) {
      if (!name || assets[name]) continue
      const bytes = files[`${prefix}assets/${name}`]
      if (!bytes) throw new Error(`Fichier manquant dans l'archive : ${name}`)
      const ext = name.split('.').pop()!.toLowerCase()
      assets[name] = {
        blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[ext] ?? 'application/octet-stream' }),
        ready: isLuniiBmp(bytes) || (ext === 'mp3' && isLuniiMp3(bytes)),
      }
    }
  }
  const first = squareOne(story)
  if (!first) throw new Error("L'histoire ne contient aucun écran.")
  first.squareOne = true
  return { uuid: first.uuid, story, assets }
}

/** Export with stable, readable asset names. */
export async function exportZip(pack: Pack, cover?: Blob | null): Promise<Blob> {
  const rename = new Map<string, string>()
  const out: Record<string, Uint8Array> = {}
  let i = 0
  for (const s of pack.story.stageNodes) {
    for (const name of [s.image, s.audio]) {
      if (!name || rename.has(name)) continue
      const blob = await assetBlob(pack, name)
      if (!blob) continue
      const ext = EXT[blob.type] ?? (name.includes('.') ? name.split('.').pop() : s.image === name ? 'bmp' : 'mp3')
      const next = `${String(i++).padStart(3, '0')}.${ext}`
      rename.set(name, next)
      out[`assets/${next}`] = new Uint8Array(await blob.arrayBuffer())
    }
  }
  const story: Story = {
    ...pack.story,
    stageNodes: pack.story.stageNodes.map((s) => ({ ...s, image: s.image ? rename.get(s.image) ?? null : null, audio: s.audio ? rename.get(s.audio) ?? null : null })),
  }
  out['story.json'] = strToU8(JSON.stringify(story, null, 2))
  if (cover) out['thumbnail.png'] = new Uint8Array(await cover.arrayBuffer())
  return new Blob([zipSync(out, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

/** Load every lazy asset in memory (needed before storing or rewriting a pack). */
export async function materialize(pack: Pack): Promise<Pack> {
  const assets: Pack['assets'] = {}
  for (const [k, v] of Object.entries(pack.assets)) {
    const blob = v.blob ?? (v.load ? await v.load() : undefined)
    if (blob) assets[k] = { blob, ready: v.ready }
  }
  return { ...pack, story: structuredClone(pack.story), assets }
}
