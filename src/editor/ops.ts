// Story graph edits. Each function mutates the (cloned) story it receives.
import { CONTROLS, uid, type ActionNode, type Position, type StageNode, type Story } from '../lib/pack'
import { STAGE_H, STAGE_W } from './graph'

const GAP_X = 120
const GAP_Y = 36

function stage(story: Story, kind: 'menu' | 'story', position: Position, name?: string): StageNode {
  const s: StageNode = {
    uuid: uid(),
    type: 'stage',
    name: name ?? `Écran ${story.stageNodes.length}`,
    position,
    image: null,
    audio: null,
    okTransition: null,
    homeTransition: null,
    controlSettings: { ...(kind === 'menu' ? CONTROLS.menu : CONTROLS.story) },
  }
  story.stageNodes.push(s)
  return s
}

const pos = (story: Story, id: string): Position => {
  const n = story.stageNodes.find((s) => s.uuid === id) ?? story.actionNodes.find((a) => a.id === id)
  return n?.position ?? { x: 0, y: 0 }
}

/** Create what comes after a screen: a single next screen, or a menu with two options. Returns the first new screen. */
export function addNext(story: Story, stageId: string, kind: 'suite' | 'menu'): string {
  const from = story.stageNodes.find((s) => s.uuid === stageId)!
  const p = pos(story, stageId)
  const a: ActionNode = { id: uid(), name: kind === 'menu' ? `Menu ${story.actionNodes.length + 1}` : `Suite ${story.actionNodes.length + 1}`, options: [], position: { x: p.x + STAGE_W + GAP_X / 2, y: p.y + STAGE_H / 2 - 22 } }
  story.actionNodes.push(a)
  const n = kind === 'menu' ? 2 : 1
  for (let i = 0; i < n; i++) {
    const y = p.y + (i - (n - 1) / 2) * (STAGE_H + GAP_Y)
    const s = stage(story, kind === 'menu' ? 'menu' : 'story', { x: a.position!.x + 170 + GAP_X / 2, y }, kind === 'menu' ? `Choix ${i + 1}` : undefined)
    a.options.push(s.uuid)
  }
  from.okTransition = { actionNode: a.id, optionIndex: 0 }
  // A screen that leads to a menu must let the child press OK; story screens chain automatically.
  if (kind === 'menu' && from.controlSettings.autoplay === false) from.controlSettings.ok = true
  return a.options[0]
}

export function addOption(story: Story, actionId: string): string {
  const a = story.actionNodes.find((x) => x.id === actionId)!
  // Turning a "next screen" into a menu: the existing story screen gets its own choice screen first.
  if (a.options.length === 1) fixMenus(story, [a.id], true)
  const last = a.options.at(-1)
  const lp = last ? pos(story, last) : { x: pos(story, actionId).x + 230, y: pos(story, actionId).y }
  const s = stage(story, 'menu', { x: lp.x, y: lp.y + (last ? STAGE_H + GAP_Y : 0) }, `Choix ${a.options.length + 1}`)
  a.options.push(s.uuid)
  return s.uuid
}

export function deleteStage(story: Story, id: string) {
  const s = story.stageNodes.find((x) => x.uuid === id)
  if (!s || s.squareOne) return
  story.stageNodes = story.stageNodes.filter((x) => x.uuid !== id)
  for (const a of story.actionNodes) a.options = a.options.filter((o) => o !== id)
  const empty = new Set(story.actionNodes.filter((a) => a.options.length === 0).map((a) => a.id))
  for (const e of empty) deleteAction(story, e)
}

export function deleteAction(story: Story, id: string) {
  story.actionNodes = story.actionNodes.filter((a) => a.id !== id)
  for (const s of story.stageNodes) {
    if (s.okTransition?.actionNode === id) s.okTransition = null
    if (s.homeTransition?.actionNode === id) s.homeTransition = null
  }
}

export function connect(story: Story, source: string, target: string): boolean {
  const ss = story.stageNodes.find((s) => s.uuid === source)
  const sa = story.actionNodes.find((a) => a.id === source)
  const ts = story.stageNodes.find((s) => s.uuid === target)
  const ta = story.actionNodes.find((a) => a.id === target)
  if (ss && ta) {
    ss.okTransition = { actionNode: ta.id, optionIndex: 0 }
    return true
  }
  if (sa && ts) {
    if (!sa.options.includes(ts.uuid)) sa.options.push(ts.uuid)
    return true
  }
  if (ss && ts) {
    const p = pos(story, source)
    const a: ActionNode = { id: uid(), name: `Suite ${story.actionNodes.length + 1}`, options: [ts.uuid], position: { x: p.x + STAGE_W + 40, y: p.y + STAGE_H / 2 - 22 } }
    story.actionNodes.push(a)
    ss.okTransition = { actionNode: a.id, optionIndex: 0 }
    return true
  }
  return false
}

export function removeEdge(story: Story, edgeId: string) {
  const [kind, a, b] = edgeId.split(':')
  if (kind === 'ok') {
    const s = story.stageNodes.find((x) => x.uuid === a)
    if (s) s.okTransition = null
  } else if (kind === 'opt') {
    const act = story.actionNodes.find((x) => x.id === a)
    if (act) act.options.splice(Number(b), 1)
  }
}

const isChoice = (s: StageNode) => s.controlSettings.wheel && s.controlSettings.ok && !s.controlSettings.autoplay

/**
 * In a menu, every option must be a choice screen (wheel + OK) leading to its story.
 * Story screens found in a menu get a choice screen in front of them (same image), as on official packs.
 * Returns the number of screens repaired.
 */
export function fixMenus(story: Story, only?: string[], force = false): number {
  let fixed = 0
  for (const a of story.actionNodes) {
    if ((only && !only.includes(a.id)) || (a.options.length < 2 && !force)) continue
    a.options = a.options.map((id, i) => {
      const s = story.stageNodes.find((x) => x.uuid === id)
      if (!s || isChoice(s)) return id
      const p = s.position ?? { x: 0, y: 0 }
      const link: ActionNode = { id: uid(), name: `Lecture ${s.name}`, options: [s.uuid], position: { x: p.x + 40, y: p.y + STAGE_H / 2 - 22 } }
      story.actionNodes.push(link)
      s.position = { x: p.x + 260, y: p.y }
      const choice = stage(story, 'menu', p, `Choix ${i + 1}`)
      choice.image = s.image
      choice.okTransition = { actionNode: link.id, optionIndex: 0 }
      fixed++
      return choice.uuid
    })
  }
  return fixed
}
