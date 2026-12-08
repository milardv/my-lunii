import { createContext, useContext } from 'react'
import { Handle, Position as Side, type NodeProps } from '@xyflow/react'
import { ArrowRight, GitBranch, Home, ImagePlus, Plus, Repeat } from 'lucide-react'
import type { ActionNode, Pack, StageNode } from '../lib/pack'
import { assetBlob } from '../lib/pack'
import { useAssetUrl } from '../lib/display'
import { PlayButton } from '../components/ui'

export type EditorApi = {
  pack: Pack
  readOnly: boolean
  addNext: (stageId: string, kind: 'suite' | 'menu') => void
  addOption: (actionId: string) => void
  select: (id: string | null) => void
}
export const EditorContext = createContext<EditorApi>(null as unknown as EditorApi)
export const useEditor = () => useContext(EditorContext)

type StageData = { stage: StageNode; issue: boolean; playing: boolean }
type ActionData = { action: ActionNode; issue: boolean }

export function StageNodeView({ data }: NodeProps) {
  const { stage, issue, playing } = data as unknown as StageData
  const { pack, readOnly, addNext } = useEditor()
  const url = useAssetUrl(pack, stage.image)
  const c = stage.controlSettings
  return (
    <div className="node" data-issue={issue} data-playing={playing}>
      <Handle type="target" position={Side.Left} isConnectable={!readOnly} />
      <div className="node-img">{url ? <img src={url} alt="" draggable={false} /> : <ImagePlus size={26} />}</div>
      <div className="node-badges">
        {stage.squareOne && <span className="chip">Couverture</span>}
        {c.wheel && !stage.squareOne && <span className="chip">Option</span>}
        {c.autoplay && <span className="chip" title="Enchaîne tout seul à la fin du son"><Repeat /> Auto</span>}
        {stage.homeTransition && <span className="chip" title="Bouton maison personnalisé"><Home /></span>}
      </div>
      <div className="node-foot">
        <span className="node-name" title={stage.name}>{stage.name}</span>
        {stage.audio && <PlayButton id={stage.uuid} name={stage.name} getBlob={() => assetBlob(pack, stage.audio)} />}
      </div>
      <Handle type="source" id="ok" position={Side.Right} isConnectable={!readOnly} />
      <Handle type="source" id="home" position={Side.Bottom} isConnectable={false} style={{ opacity: 0 }} />
      {!readOnly && !stage.okTransition && (
        <button className="node-add nodrag" title="Ajouter la suite" aria-label="Ajouter la suite" onClick={(e) => { e.stopPropagation(); addNext(stage.uuid, 'suite') }}>
          <Plus />
        </button>
      )}
    </div>
  )
}

export function ActionNodeView({ data }: NodeProps) {
  const { action } = data as unknown as ActionData
  const { readOnly, addOption } = useEditor()
  const menu = action.options.length > 1
  return (
    <div className="node-action" style={{ position: 'relative' }}>
      <Handle type="target" position={Side.Left} isConnectable={!readOnly} />
      {menu ? <GitBranch /> : <ArrowRight />}
      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 120 }}>{action.name}</span>
      <span className="count tabular">{action.options.length}</span>
      <Handle type="source" position={Side.Right} isConnectable={!readOnly} />
      {!readOnly && (
        <button className="node-add nodrag" style={{ right: -14 }} title="Ajouter une option" aria-label="Ajouter une option" onClick={(e) => { e.stopPropagation(); addOption(action.id) }}>
          <Plus />
        </button>
      )}
    </div>
  )
}

export const nodeTypes = { stage: StageNodeView, action: ActionNodeView }
