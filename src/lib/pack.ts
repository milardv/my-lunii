// Story model, compatible with the STUdio "story.json" format (zip with story.json + assets/).

export type Controls = { wheel: boolean; ok: boolean; home: boolean; pause: boolean; autoplay: boolean }
export type Transition = { actionNode: string; optionIndex: number } | null
export type Position = { x: number; y: number }

export type StageNode = {
  uuid: string
  type: 'stage'
  name: string
  position?: Position
  image: string | null
  audio: string | null
  okTransition: Transition
  homeTransition: Transition
  controlSettings: Controls
  squareOne?: boolean
}

export type ActionNode = { id: string; name: string; position?: Position; options: string[] }

export type Story = {
  format: 'v1'
  title: string
  version: number
  description: string
  nightModeAvailable: boolean
  stageNodes: StageNode[]
  actionNodes: ActionNode[]
}

/** An asset either held in memory or loaded lazily (e.g. from the device). */
export type AssetEntry = {
  blob?: Blob
  load?: () => Promise<Blob>
  /** Already in Lunii format: 320x240 RLE4 BMP or 44.1 kHz mono MP3. */
  ready?: boolean
}

export type Pack = { uuid: string; story: Story; assets: Record<string, AssetEntry> }

export const uid = () => crypto.randomUUID()

export const CONTROLS = {
  cover: { wheel: true, ok: true, home: false, pause: false, autoplay: false },
  menu: { wheel: true, ok: true, home: true, pause: false, autoplay: false },
  story: { wheel: false, ok: false, home: true, pause: true, autoplay: true },
} satisfies Record<string, Controls>

export async function assetBlob(pack: Pack, name: string | null | undefined): Promise<Blob | null> {
  if (!name) return null
  const entry = pack.assets[name]
  if (!entry) return null
  if (!entry.blob && entry.load) entry.blob = await entry.load()
  return entry.blob ?? null
}

export function squareOne(story: Story): StageNode | undefined {
  return story.stageNodes.find((s) => s.squareOne) ?? story.stageNodes[0]
}

export function newPack(title = 'Mon histoire'): Pack {
  const cover: StageNode = {
    uuid: uid(),
    type: 'stage',
    name: 'Couverture',
    image: null,
    audio: null,
    okTransition: null,
    homeTransition: null,
    controlSettings: { ...CONTROLS.cover },
    squareOne: true,
  }
  const story: Story = {
    format: 'v1',
    title,
    version: 1,
    description: '',
    nightModeAvailable: false,
    stageNodes: [cover],
    actionNodes: [],
  }
  return { uuid: cover.uuid, story, assets: {} }
}

/** fixable: repaired by fixMenus (editor/ops). */
export type Issue = { level: 'error' | 'warning'; message: string; node?: string; fixable?: boolean }

export function validate(pack: Pack): Issue[] {
  const issues: Issue[] = []
  const { story } = pack
  const first = squareOne(story)
  const stageIds = new Set(story.stageNodes.map((s) => s.uuid))
  const actions = new Map(story.actionNodes.map((a) => [a.id, a]))
  if (!first) return [{ level: 'error', message: "L'histoire n'a aucun écran." }]
  if (!first.image) issues.push({ level: 'error', message: 'La couverture doit avoir une image.', node: first.uuid })
  if (!first.audio) issues.push({ level: 'error', message: 'La couverture doit avoir un son (titre lu).', node: first.uuid })
  if (!first.okTransition) issues.push({ level: 'warning', message: "La couverture ne mène à rien : ajoute un choix ou une suite.", node: first.uuid })
  for (const s of story.stageNodes) {
    if (!s.image && !s.audio) issues.push({ level: 'warning', message: `« ${s.name} » n'a ni image ni son.`, node: s.uuid })
    for (const t of [s.okTransition, s.homeTransition]) {
      if (t && !actions.has(t.actionNode)) issues.push({ level: 'error', message: `« ${s.name} » pointe vers un choix supprimé.`, node: s.uuid })
    }
  }
  for (const a of story.actionNodes) {
    if (a.options.length === 0) issues.push({ level: 'error', message: `Le choix « ${a.name} » est vide.`, node: a.id })
    if (a.options.some((o) => !stageIds.has(o))) issues.push({ level: 'error', message: `Le choix « ${a.name} » contient un écran supprimé.`, node: a.id })
    if (a.options.length > 1) {
      for (const o of a.options) {
        const s = story.stageNodes.find((x) => x.uuid === o)
        if (!s) continue
        if (!s.image) issues.push({ level: 'warning', message: `« ${s.name} » est une option de menu sans image.`, node: s.uuid })
        // On the device, turning the wheel in a menu that contains a story screen shows "error".
        if (s.controlSettings.autoplay || !s.controlSettings.wheel || !s.controlSettings.ok)
          issues.push({ level: 'error', message: `« ${s.name} » est une histoire placée dans un menu : la molette affichera « error » sur la Lunii.`, node: s.uuid, fixable: true })
        else if (!s.okTransition) issues.push({ level: 'warning', message: `Le choix « ${s.name} » ne mène à rien : OK ne fait rien, la Lunii reste sur cet écran. Ajoute un écran suivant si besoin.`, node: s.uuid })
        else if (!s.audio) issues.push({ level: 'warning', message: `Le choix « ${s.name} » n’a pas de son : enregistre son titre, il est lu quand on tourne la molette.`, node: s.uuid })
      }
    }
  }
  return issues
}

/** Remove actions and assets that nothing references anymore. */
export function prune(pack: Pack): Pack {
  const { story } = pack
  const usedActions = new Set<string>()
  for (const s of story.stageNodes) {
    if (s.okTransition) usedActions.add(s.okTransition.actionNode)
    if (s.homeTransition) usedActions.add(s.homeTransition.actionNode)
  }
  const actionNodes = story.actionNodes.filter((a) => usedActions.has(a.id) || a.options.length > 0)
  const usedAssets = new Set(story.stageNodes.flatMap((s) => [s.image, s.audio]).filter(Boolean) as string[])
  const assets = Object.fromEntries(Object.entries(pack.assets).filter(([k]) => usedAssets.has(k)))
  return { ...pack, story: { ...story, actionNodes }, assets }
}
