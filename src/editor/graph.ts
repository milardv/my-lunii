// Story ⇄ React Flow graph, with automatic layout for packs that have no positions.
import dagre from '@dagrejs/dagre'
import type { Edge, Node } from '@xyflow/react'
import type { Position, Story } from '../lib/pack'

export const STAGE_W = 196
export const STAGE_H = 196
export const ACTION_W = 170
export const ACTION_H = 44

export function autoLayout(story: Story): Map<string, Position> {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', nodesep: 36, ranksep: 80, marginx: 20, marginy: 20 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const s of story.stageNodes) g.setNode(s.uuid, { width: STAGE_W, height: STAGE_H })
  for (const a of story.actionNodes) g.setNode(a.id, { width: ACTION_W, height: ACTION_H })
  for (const s of story.stageNodes) if (s.okTransition) g.setEdge(s.uuid, s.okTransition.actionNode)
  for (const a of story.actionNodes) for (const o of a.options) g.setEdge(a.id, o)
  dagre.layout(g)
  const out = new Map<string, Position>()
  for (const id of g.nodes()) {
    const n = g.node(id)
    if (n) out.set(id, { x: n.x - n.width / 2, y: n.y - n.height / 2 })
  }
  return out
}

/** Fill in missing positions. Returns true if anything changed. */
export function ensurePositions(story: Story, force = false): boolean {
  const all = [...story.stageNodes, ...story.actionNodes]
  if (!force && all.every((n) => n.position)) return false
  const layout = autoLayout(story)
  for (const n of all) if (force || !n.position) n.position = layout.get('uuid' in n ? n.uuid : n.id) ?? { x: 0, y: 0 }
  return true
}

export function toFlow(story: Story, selected: string | null, issues: Set<string>, playing: string | null): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = [
    ...story.stageNodes.map((s) => ({
      id: s.uuid,
      type: 'stage',
      position: s.position ?? { x: 0, y: 0 },
      selected: s.uuid === selected,
      data: { stage: s, issue: issues.has(s.uuid), playing: playing === s.uuid },
    })),
    ...story.actionNodes.map((a) => ({
      id: a.id,
      type: 'action',
      position: a.position ?? { x: 0, y: 0 },
      selected: a.id === selected,
      data: { action: a, issue: issues.has(a.id) },
    })),
  ]
  const edges: Edge[] = []
  const x = new Map<string, number>([...story.stageNodes.map((s) => [s.uuid, s.position?.x ?? 0] as const), ...story.actionNodes.map((a) => [a.id, a.position?.x ?? 0] as const)])
  for (const s of story.stageNodes) {
    if (!s.okTransition) continue
    // Links going back to an earlier menu (end of an episode) stay discreet unless the screen is selected.
    const back = (x.get(s.okTransition.actionNode) ?? 0) < (x.get(s.uuid) ?? 0) - 40
    if (back && s.uuid !== selected) edges.push({ id: `ok:${s.uuid}`, source: s.uuid, target: s.okTransition.actionNode, sourceHandle: 'ok', className: 'edge-back', selectable: false })
    else edges.push({ id: `ok:${s.uuid}`, source: s.uuid, target: s.okTransition.actionNode, sourceHandle: 'ok', animated: s.controlSettings.autoplay })
  }
  for (const s of story.stageNodes) {
    if (s.homeTransition && s.uuid === selected) edges.push({ id: `home:${s.uuid}`, source: s.uuid, target: s.homeTransition.actionNode, sourceHandle: 'home', className: 'edge-home', selectable: false })
  }
  for (const a of story.actionNodes)
    a.options.forEach((o, i) =>
      edges.push({ id: `opt:${a.id}:${i}`, source: a.id, target: o, label: a.options.length > 1 ? String(i + 1) : undefined, labelBgPadding: [6, 3], labelBgBorderRadius: 8 }),
    )
  return { nodes, edges }
}
