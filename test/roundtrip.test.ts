// Round trip on a copy of a real Lunii: read a pack, reinstall it under a new UUID, read it back.
import fs from 'node:fs'
import path from 'node:path'
import { LuniiDevice } from '../src/lib/lunii/device'
import { materialize } from '../src/lib/studio'
import { assetBlob } from '../src/lib/pack'
import { isLuniiMp3, encodeMp3 } from '../src/lib/lunii/audio'
import { decodeRle4, encodeRle4, isLuniiBmp } from '../src/lib/lunii/bmp'

const ROOT = process.env.LUNII_COPY!
const READONLY = process.env.LUNII_CHECK
;(globalThis as any).ImageData = class { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4) } }

class FileH {
  kind = 'file' as const
  constructor(public p: string, public name = path.basename(p)) {}
  async getFile() { const b = fs.readFileSync(this.p); return new Blob([b]) }
  async createWritable() { const p = this.p; let buf = Buffer.alloc(0); return { write: async (d: Uint8Array) => { buf = Buffer.concat([buf, Buffer.from(d)]) }, close: async () => fs.writeFileSync(p, buf) } }
}
class DirH {
  kind = 'directory' as const
  constructor(public p: string, public name = path.basename(p)) {}
  async getDirectoryHandle(n: string, o: { create?: boolean } = {}) { const p = path.join(this.p, n); if (!fs.existsSync(p)) { if (!o.create) throw new Error('NotFound ' + p); fs.mkdirSync(p) } return new DirH(p) }
  async getFileHandle(n: string, o: { create?: boolean } = {}) { const p = path.join(this.p, n); if (!fs.existsSync(p)) { if (!o.create) throw new Error('NotFound ' + p); fs.writeFileSync(p, '') } return new FileH(p) }
  async removeEntry(n: string) { fs.rmSync(path.join(this.p, n), { recursive: true }) }
  async *entries() { for (const n of fs.readdirSync(this.p)) { const p = path.join(this.p, n); yield [n, fs.statSync(p).isDirectory() ? new DirH(p) : new FileH(p)] as const } }
  async *values() { for await (const [, h] of this.entries()) yield h }
}

const assert = (c: unknown, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1) } else console.log('ok  ', m) }

if (READONLY) {
  // Read-only health check of a real device: node test/roundtrip.test.ts with LUNII_CHECK=/media/$USER/LUNII
  const d = await LuniiDevice.open(new DirH(READONLY) as any)
  for (const p of await d.listPacks()) console.log(p.folder, p.present ? (p.broken ?? 'OK') : 'absent')
  process.exit(0)
}
const dev = await LuniiDevice.open(new DirH(ROOT) as any)
assert(dev.info.firmware === '2.19' && dev.info.deviceKey, `device fw ${dev.info.firmware}, key present`)
const [orig] = await dev.listPacks()
const pack = await materialize(await dev.readPack(orig.uuid, 'Original'))
assert(pack.story.stageNodes.length === 167, `parsed ${pack.story.stageNodes.length} stages, ${pack.story.actionNodes.length} actions`)
const img = new Uint8Array(await (await assetBlob(pack, pack.story.stageNodes[0].image))!.arrayBuffer())
const snd = new Uint8Array(await (await assetBlob(pack, pack.story.stageNodes[0].audio))!.arrayBuffer())
assert(isLuniiBmp(img) && isLuniiMp3(snd), 'decrypted assets are Lunii BMP / MP3')

// BMP codec: decode → grey levels → encode → decode gives the same picture.
const a = decodeRle4(img)
const levels = new Uint8Array(320 * 240).map((_, i) => Math.round(a.data[i * 4] / 17))
const b = decodeRle4(encodeRle4(levels))
let diff = 0
for (let i = 0; i < 320 * 240; i++) diff += Math.abs(Math.round(a.data[i * 4] / 17) * 17 - b.data[i * 4]) > 0 ? 1 : 0
assert(diff === 0, 'RLE4 encode/decode round trip')

// MP3 encoder output is accepted as Lunii format.
const sine = new Float32Array(44100).map((_, i) => Math.sin((i / 44100) * 2 * Math.PI * 440) * 0.5)
assert(isLuniiMp3(encodeMp3(sine)), 'encoded MP3 is 44.1 kHz mono MPEG1 L3')

// Reinstall under a new UUID and compare the graph.
const copyUuid = '11111111-2222-4333-8444-5555deadbeef'
const story = structuredClone(pack.story)
story.stageNodes[0].uuid = copyUuid
for (const a2 of story.actionNodes) a2.options = a2.options.map((o) => (o === pack.uuid ? copyUuid : o))
await dev.installPack({ uuid: copyUuid, story, assets: pack.assets })
const list = await dev.listPacks()
assert(list.length === 2 && list[1].uuid === copyUuid && list[1].present, `.pi lists ${list.length} packs, new folder ${list[1].folder}`)
const back = await dev.readPack(copyUuid, 'Copie')
const sig = (p: typeof pack) => p.story.stageNodes.map((s, i) => {
  const t = s.okTransition && p.story.actionNodes.find((x) => x.id === s.okTransition!.actionNode)
  const idx = new Map(p.story.stageNodes.map((n, k) => [n.uuid, k]))
  return `${i}:${!!s.image}:${!!s.audio}:${JSON.stringify(s.controlSettings)}:${t ? t.options.map((o) => idx.get(o)).join(',') + '@' + s.okTransition!.optionIndex : '-'}`
}).join('|')
assert(sig(back) === sig(pack), 'reinstalled graph identical (nodes, controls, transitions)')
const f = (n: string) => fs.readFileSync(path.join(ROOT, '.content', n))
assert(Buffer.compare(f('4CDF38C6/ri').subarray(0, 64), f('4CDF38C6/ri').subarray(0, 64)) === 0 && f('DEADBEEF/bt').length === 64, 'bt written (64 bytes)')
const b2 = await assetBlob(back, back.story.stageNodes[5].audio)
assert(isLuniiMp3(new Uint8Array(await b2!.arrayBuffer())), 'audio readable after reinstall')
const sizeOrig = fs.readdirSync(path.join(ROOT, '.content/4CDF38C6/sf/000')).length
const sizeCopy = fs.readdirSync(path.join(ROOT, '.content/DEADBEEF/sf/000')).length
assert(sizeOrig === sizeCopy, `same number of sounds (${sizeCopy})`)
assert((await dev.listPacks())[1].broken === undefined, 'reinstalled pack passes the integrity check')
fs.writeFileSync(path.join(ROOT, '.content/DEADBEEF/sf/000/00000003'), '')
assert(/vide/.test((await dev.listPacks())[1].broken ?? ''), 'empty sound file is reported as broken')
fs.rmSync(path.join(ROOT, '.content/DEADBEEF/bt'))
assert(/bt/.test((await dev.listPacks())[1].broken ?? ''), 'missing bt is reported as broken')
await dev.removePack(copyUuid)
assert((await dev.listPacks()).length === 1 && !fs.existsSync(path.join(ROOT, '.content/DEADBEEF')), 'remove pack cleans .pi and folder')
