// Binary layout of a Lunii V2 story pack (.content/XXXXXXXX/{ni,li,ri,si,bt,rf/,sf/}).
import type { ActionNode, Controls, StageNode, Story, Transition } from '../pack'
import { uid } from '../pack'

const NODE_SIZE = 44
const HEADER_SIZE = 512

export type RawNode = {
  image: number
  sound: number
  ok: [number, number, number]
  home: [number, number, number]
  controls: Controls
}

export type PackIndex = { version: number; nodes: RawNode[]; list: number[]; images: string[]; sounds: string[] }

export function uuidFromBytes(b: Uint8Array): string {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function uuidToBytes(uuid: string): Uint8Array {
  const h = uuid.replace(/-/g, '')
  if (!/^[0-9a-f]{32}$/i.test(h)) throw new Error(`UUID invalide : ${uuid}`)
  return Uint8Array.from({ length: 16 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16))
}

export const folderOf = (uuid: string) => uuid.replace(/-/g, '').slice(-8).toUpperCase()

/** ri/si hold 12-char entries like "000\\67D3DD0C". */
function parsePaths(data: Uint8Array): string[] {
  const text = new TextDecoder('latin1').decode(data)
  const out: string[] = []
  for (let i = 0; i + 12 <= text.length; i += 12) out.push(text.slice(i, i + 12).replace('\\', '/'))
  return out
}

function encodePaths(paths: string[]): Uint8Array {
  const text = paths.map((p) => p.replace('/', '\\')).join('')
  return Uint8Array.from(text, (c) => c.charCodeAt(0))
}

export function parseIndex(ni: Uint8Array, li: Uint8Array, ri: Uint8Array, si: Uint8Array): PackIndex {
  const v = new DataView(ni.buffer, ni.byteOffset, ni.byteLength)
  const version = v.getInt16(2, true)
  const offset = v.getInt32(4, true)
  const size = v.getInt32(8, true)
  const count = v.getInt32(12, true)
  const nodes: RawNode[] = []
  for (let i = 0; i < count; i++) {
    const o = offset + i * size
    const int = (k: number) => v.getInt32(o + k * 4, true)
    const flag = (k: number) => v.getInt16(o + 32 + k * 2, true) === 1
    nodes.push({
      image: int(0),
      sound: int(1),
      ok: [int(2), int(3), int(4)],
      home: [int(5), int(6), int(7)],
      controls: { wheel: flag(0), ok: flag(1), home: flag(2), pause: flag(3), autoplay: flag(4) },
    })
  }
  const lv = new DataView(li.buffer, li.byteOffset, li.byteLength)
  const list = Array.from({ length: li.byteLength >> 2 }, (_, i) => lv.getInt32(i * 4, true))
  return { version, nodes, list, images: parsePaths(ri), sounds: parsePaths(si) }
}

/** Turn a raw index into a story graph. Asset names are the device paths ("rf/000/XXXXXXXX"). */
export function indexToStory(index: PackIndex, packUuid: string, title: string): Story {
  const ids = index.nodes.map((_, i) => (i === 0 ? packUuid : uid()))
  const actions = new Map<string, ActionNode>()
  const transition = ([off, count, sel]: [number, number, number]): Transition => {
    if (off < 0 || count <= 0) return null
    const key = `${off}:${count}`
    let a = actions.get(key)
    if (!a) {
      a = { id: uid(), name: count > 1 ? `Menu ${actions.size + 1}` : `Suite ${actions.size + 1}`, options: index.list.slice(off, off + count).map((n) => ids[n]) }
      actions.set(key, a)
    }
    return { actionNode: a.id, optionIndex: Math.max(0, sel) }
  }
  const stageNodes: StageNode[] = index.nodes.map((n, i) => ({
    uuid: ids[i],
    type: 'stage',
    name: i === 0 ? 'Couverture' : `Écran ${i}`,
    image: n.image >= 0 ? `rf/${index.images[n.image]}` : null,
    audio: n.sound >= 0 ? `sf/${index.sounds[n.sound]}` : null,
    okTransition: transition(n.ok),
    homeTransition: transition(n.home),
    controlSettings: n.controls,
    squareOne: i === 0,
  }))
  return { format: 'v1', title, version: index.version, description: '', nightModeAvailable: false, stageNodes, actionNodes: [...actions.values()] }
}

export type BuiltIndex = { ni: Uint8Array; li: Uint8Array; ri: Uint8Array; si: Uint8Array; images: string[]; sounds: string[] }

/** Build ni/li/ri/si (unciphered). Returns the ordered asset names for rf/sf. */
export function buildIndex(story: Story): BuiltIndex {
  const stages = [...story.stageNodes].sort((a, b) => Number(!!b.squareOne) - Number(!!a.squareOne))
  const stageIndex = new Map(stages.map((s, i) => [s.uuid, i]))
  const list: number[] = []
  const actionOffset = new Map<string, number>()
  for (const a of story.actionNodes) {
    actionOffset.set(a.id, list.length)
    for (const o of a.options) {
      const i = stageIndex.get(o)
      if (i === undefined) throw new Error(`Le choix « ${a.name} » pointe vers un écran inexistant.`)
      list.push(i)
    }
  }
  const images: string[] = []
  const sounds: string[] = []
  const idx = (arr: string[], name: string | null) => {
    if (!name) return -1
    let i = arr.indexOf(name)
    if (i < 0) i = arr.push(name) - 1
    return i
  }

  const ni = new Uint8Array(HEADER_SIZE + stages.length * NODE_SIZE)
  const v = new DataView(ni.buffer)
  const encodeT = (o: number, t: Transition) => {
    const a = t && story.actionNodes.find((x) => x.id === t.actionNode)
    v.setInt32(o, a ? actionOffset.get(a.id)! : -1, true)
    v.setInt32(o + 4, a ? a.options.length : -1, true)
    v.setInt32(o + 8, a ? Math.min(t!.optionIndex, a.options.length - 1) : -1, true)
  }
  stages.forEach((s, i) => {
    const o = HEADER_SIZE + i * NODE_SIZE
    v.setInt32(o, idx(images, s.image), true)
    v.setInt32(o + 4, idx(sounds, s.audio), true)
    encodeT(o + 8, s.okTransition)
    encodeT(o + 20, s.homeTransition)
    const c = s.controlSettings
    ;[c.wheel, c.ok, c.home, c.pause, c.autoplay].forEach((f, k) => v.setInt16(o + 32 + k * 2, f ? 1 : 0, true))
  })
  v.setInt16(0, 1, true)
  v.setInt16(2, story.version || 1, true)
  v.setInt32(4, HEADER_SIZE, true)
  v.setInt32(8, NODE_SIZE, true)
  v.setInt32(12, stages.length, true)
  v.setInt32(16, images.length, true)
  v.setInt32(20, sounds.length, true)
  v.setUint8(24, 1)

  const li = new Uint8Array(list.length * 4)
  const lv = new DataView(li.buffer)
  list.forEach((n, i) => lv.setInt32(i * 4, n, true))

  const name = (i: number) => `000/${i.toString(16).toUpperCase().padStart(8, '0')}`
  return {
    ni,
    li,
    ri: encodePaths(images.map((_, i) => name(i))),
    si: encodePaths(sounds.map((_, i) => name(i))),
    images,
    sounds,
  }
}
