// Access to a Lunii V2 mounted as a USB drive, through the File System Access API.
import { assetBlob, type Pack } from '../pack'
import { cipher, decipher, deviceKeyFromUuid } from './xxtea'
import { buildIndex, folderOf, indexToStory, parseIndex, uuidFromBytes, uuidToBytes } from './format'
import { toLuniiBmp } from './bmp'
import { toLuniiMp3 } from './audio'

export type DeviceInfo = { firmware: string; serial: string; mdVersion: number; deviceKey: Uint32Array | null }
/** broken: files missing or empty (e.g. an interrupted copy); the Lunii ignores such packs. */
export type DevicePack = { uuid: string; folder: string; present: boolean; broken?: string }
export type Progress = (step: string, done: number, total: number) => void

async function dir(root: FileSystemDirectoryHandle, path: string[], create = false) {
  let d = root
  for (const p of path) d = await d.getDirectoryHandle(p, { create })
  return d
}

async function readFile(root: FileSystemDirectoryHandle, path: string): Promise<Uint8Array> {
  const parts = path.split('/')
  const d = await dir(root, parts.slice(0, -1))
  const f = await (await d.getFileHandle(parts.at(-1)!)).getFile()
  return new Uint8Array(await f.arrayBuffer())
}

async function writeFile(root: FileSystemDirectoryHandle, path: string, data: Uint8Array) {
  const parts = path.split('/')
  const d = await dir(root, parts.slice(0, -1), true)
  const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable()
  await w.write(data as Uint8Array<ArrayBuffer>)
  await w.close()
}

async function fileSize(root: FileSystemDirectoryHandle, path: string): Promise<number | null> {
  try {
    const parts = path.split('/')
    const d = await dir(root, parts.slice(0, -1))
    return (await (await d.getFileHandle(parts.at(-1)!)).getFile()).size
  } catch {
    return null
  }
}

async function exists(root: FileSystemDirectoryHandle, path: string) {
  try {
    await readFile(root, path)
    return true
  } catch {
    return false
  }
}

export class NotALuniiError extends Error {}

export class LuniiDevice {
  readonly root: FileSystemDirectoryHandle
  readonly info: DeviceInfo

  private constructor(root: FileSystemDirectoryHandle, info: DeviceInfo) {
    this.root = root
    this.info = info
  }

  get name() {
    return this.root.name
  }

  static async open(root: FileSystemDirectoryHandle): Promise<LuniiDevice> {
    let md: Uint8Array
    try {
      md = await readFile(root, '.md')
      await root.getDirectoryHandle('.content')
    } catch {
      throw new NotALuniiError("Ce dossier n'est pas une Lunii : choisis la racine du lecteur « LUNII ».")
    }
    const v = new DataView(md.buffer)
    const mdVersion = v.getInt16(0, true)
    if (mdVersion > 3) throw new NotALuniiError('Cette Lunii est une V3 : seules les V1/V2 sont prises en charge.')
    const firmware = `${v.getInt16(6, true)}.${v.getInt16(8, true)}`
    const serial = Array.from(md.subarray(10, 18), (b) => b.toString(16).padStart(2, '0')).join('')
    const uuid = md.subarray(0x100, 0x200)
    const hasUuid = uuid.length === 256 && uuid.some((b) => b !== 0 && b !== 0xff)
    return new LuniiDevice(root, { firmware, serial, mdVersion, deviceKey: hasUuid ? deviceKeyFromUuid(uuid) : null })
  }

  /** True while the drive is still plugged and readable. */
  async alive(): Promise<boolean> {
    try {
      await readFile(this.root, '.md')
      return true
    } catch {
      return false
    }
  }

  async readOrder(): Promise<string[]> {
    const pi = await readFile(this.root, '.pi').catch(() => new Uint8Array())
    const out: string[] = []
    for (let i = 0; i + 16 <= pi.length; i += 16) out.push(uuidFromBytes(pi.subarray(i, i + 16)))
    return out
  }

  async writeOrder(uuids: string[]) {
    const pi = new Uint8Array(uuids.length * 16)
    uuids.forEach((u, i) => pi.set(uuidToBytes(u), i * 16))
    await writeFile(this.root, '.pi', pi)
  }

  async listPacks(): Promise<DevicePack[]> {
    const content = await this.root.getDirectoryHandle('.content')
    const folders = new Set<string>()
    for await (const [name, h] of content.entries()) if (h.kind === 'directory') folders.add(name.toUpperCase())
    return Promise.all(
      (await this.readOrder()).map(async (uuid) => {
        const present = folders.has(folderOf(uuid))
        return { uuid, folder: folderOf(uuid), present, broken: present ? await this.checkPack(uuid) : undefined }
      }),
    )
  }

  /** When the pack was last written on the Lunii (date of its ni file), in ms. */
  async installedAt(uuid: string): Promise<number> {
    try {
      const d = await dir(this.root, ['.content', folderOf(uuid)])
      return (await (await d.getFileHandle('ni')).getFile()).lastModified
    } catch {
      return 0
    }
  }

  /** Returns a reason if the pack cannot be played, undefined if it looks complete. */
  async checkPack(uuid: string): Promise<string | undefined> {
    const base = `.content/${folderOf(uuid)}`
    for (const f of ['ni', 'li', 'ri', 'si']) if (!(await fileSize(this.root, `${base}/${f}`))) return `fichier ${f} manquant`
    if (this.info.deviceKey) {
      // bt is the ciphered start of ri: 64 bytes, or less for very small packs.
      const expected = Math.min(64, (await fileSize(this.root, `${base}/ri`))! & ~3)
      if ((await fileSize(this.root, `${base}/bt`)) !== expected) return 'fichier bt manquant'
    }
    try {
      const [ri, si] = await Promise.all(['ri', 'si'].map((f) => readFile(this.root, `${base}/${f}`)))
      for (const [index, folder] of [[ri, 'rf'], [si, 'sf']] as const) {
        const count = Math.floor(index.length / 12)
        const d = await dir(this.root, ['.content', folderOf(uuid), folder, '000'])
        let files = 0
        for await (const h of d.values()) {
          if (h.kind !== 'file') continue
          if ((await (h as FileSystemFileHandle).getFile()).size === 0) return `fichier vide dans ${folder}`
          files++
        }
        if (files < count) return `${count - files} fichier(s) manquant(s) dans ${folder}`
      }
    } catch {
      return 'dossiers rf/sf illisibles'
    }
    return undefined
  }

  /** Space taken on the drive: per pack folder, and everything else. */
  async usage(): Promise<{ total: number; packs: Map<string, number>; other: number }> {
    const sizeOf = async (d: FileSystemDirectoryHandle): Promise<number> => {
      let n = 0
      for await (const h of d.values()) n += h.kind === 'file' ? (await (h as FileSystemFileHandle).getFile()).size : await sizeOf(h as FileSystemDirectoryHandle)
      return n
    }
    const packs = new Map<string, number>()
    let other = 0
    for await (const [name, h] of this.root.entries()) {
      if (name === '.content' && h.kind === 'directory') {
        for await (const [folder, p] of (h as FileSystemDirectoryHandle).entries()) {
          if (p.kind === 'directory') packs.set(folder.toUpperCase(), await sizeOf(p as FileSystemDirectoryHandle))
          else other += (await (p as FileSystemFileHandle).getFile()).size
        }
      } else if (h.kind === 'file') other += (await (h as FileSystemFileHandle).getFile()).size
      else other += await sizeOf(h as FileSystemDirectoryHandle).catch(() => 0)
    }
    const total = other + [...packs.values()].reduce((a, b) => a + b, 0)
    return { total, packs, other }
  }

  async readPack(uuid: string, title: string): Promise<Pack> {
    const base = `.content/${folderOf(uuid)}`
    const [ni, li, ri, si] = await Promise.all(['ni', 'li', 'ri', 'si'].map((f) => readFile(this.root, `${base}/${f}`)))
    const index = parseIndex(ni, decipher(li), decipher(ri), decipher(si))
    const story = indexToStory(index, uuid, title)
    const assets: Pack['assets'] = {}
    const lazy = (name: string, type: string) => ({
      ready: true,
      load: async () => new Blob([(await readFile(this.root, `${base}/${name}`).then((b) => decipher(b))) as Uint8Array<ArrayBuffer>], { type }),
    })
    for (const s of story.stageNodes) {
      if (s.image) assets[s.image] ??= lazy(s.image, 'image/bmp')
      if (s.audio) assets[s.audio] ??= lazy(s.audio, 'audio/mpeg')
    }
    return { uuid, story, assets }
  }

  /** Convert, cipher and write a pack, then register it in .pi. Replaces an existing pack with the same UUID. */
  async installPack(pack: Pack, onProgress: Progress = () => {}) {
    const built = buildIndex(pack.story)
    const total = built.images.length + built.sounds.length
    let done = 0
    const images: Uint8Array[] = []
    const sounds: Uint8Array[] = []
    for (const name of built.images) {
      onProgress('Conversion des images', done++, total)
      images.push(await toLuniiBmp((await assetBlob(pack, name))!))
    }
    for (const name of built.sounds) {
      onProgress('Conversion des sons', done++, total)
      sounds.push(await toLuniiMp3((await assetBlob(pack, name))!))
    }

    const folder = folderOf(pack.uuid)
    // Unlist the pack while it is rewritten: an interrupted copy must never stay visible to the Lunii.
    const before = await this.readOrder()
    const position = before.indexOf(pack.uuid)
    if (position >= 0) await this.writeOrder(before.filter((u) => u !== pack.uuid))
    const content = await this.root.getDirectoryHandle('.content')
    await content.removeEntry(folder, { recursive: true }).catch(() => {})
    const base = `.content/${folder}`
    const files: [string, Uint8Array][] = [
      ['ni', built.ni],
      ['li', cipher(built.li)],
      ['ri', cipher(built.ri)],
      ['si', cipher(built.si)],
      ...images.map((b, i): [string, Uint8Array] => [`rf/000/${i.toString(16).toUpperCase().padStart(8, '0')}`, cipher(b)]),
      ...sounds.map((b, i): [string, Uint8Array] => [`sf/000/${i.toString(16).toUpperCase().padStart(8, '0')}`, cipher(b)]),
    ]
    if (this.info.deviceKey) files.push(['bt', cipher(files[2][1].subarray(0, 64), this.info.deviceKey, 64)])
    done = 0
    for (const [path, data] of files) {
      onProgress('Copie sur la Lunii', done++, files.length)
      await writeFile(this.root, `${base}/${path}`, data)
    }
    onProgress('Vérification', files.length, files.length)
    for (const [path, data] of files) {
      const size = await fileSize(this.root, `${base}/${path}`)
      if (size !== data.length) throw new Error(`Copie incomplète : ${path} (${size ?? 0} / ${data.length} octets). Réessaie sans débrancher la Lunii.`)
    }
    const order = (await this.readOrder()).filter((u) => u !== pack.uuid)
    order.splice(position >= 0 ? Math.min(position, order.length) : order.length, 0, pack.uuid)
    await this.writeOrder(order)
    onProgress('Terminé', files.length, files.length)
  }

  async removePack(uuid: string) {
    await this.writeOrder((await this.readOrder()).filter((u) => u !== uuid))
    const content = await this.root.getDirectoryHandle('.content')
    await content.removeEntry(folderOf(uuid), { recursive: true }).catch(() => {})
  }

  async hasPack(uuid: string) {
    return exists(this.root, `.content/${folderOf(uuid)}/ni`)
  }
}

export const fsAccessSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window
