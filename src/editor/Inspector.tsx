import { useEffect, useState } from 'react'
import { AnimatePresence, Reorder, motion } from 'motion/react'
import { ArrowRight, AudioLines, GitBranch, GripVertical, ImageUp, Mic, Palette, Plus, Upload, X } from 'lucide-react'
import { assetBlob, type ActionNode, type Controls, type StageNode, type Story, type Transition } from '../lib/pack'
import { duration } from '../lib/lunii/audio'
import { formatTime, useAssetUrl } from '../lib/display'
import { Cover, HoldButton, PlayButton, Switch, EASE_OUT } from '../components/ui'
import { useEditor } from './nodes'
import { Recorder } from './Recorder'

type Mutate = (fn: (story: Story) => void) => void
type Props = {
  story: Story
  mutate: Mutate
  setAsset: (stageId: string, kind: 'image' | 'audio', blob: Blob | null) => void
  openComposer: () => void
  onDelete: (id: string) => void
}

const CONTROL_TEXT: { key: keyof Controls; title: string; hint: string }[] = [
  { key: 'autoplay', title: 'Enchaîner automatiquement', hint: 'À la fin du son, passe tout seul à la suite.' },
  { key: 'wheel', title: 'Molette', hint: 'Permet de tourner pour voir les autres choix du menu.' },
  { key: 'ok', title: 'Bouton OK', hint: 'Valide ce choix et passe à la suite.' },
  { key: 'home', title: 'Bouton maison', hint: 'Autorise le retour en arrière.' },
  { key: 'pause', title: 'Pause', hint: 'Permet de mettre le son en pause.' },
]

function AudioInfo({ stage }: { stage: StageNode }) {
  const { pack } = useEditor()
  const [d, setD] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    setD(null)
    void assetBlob(pack, stage.audio).then((b) => b && duration(b).then((x) => alive && setD(x)))
    return () => {
      alive = false
    }
  }, [pack, stage.audio])
  if (!stage.audio) return <span className="muted" style={{ fontSize: 13 }}>Aucun son pour l’instant.</span>
  return (
    <div className="opt" style={{ marginBottom: 0 }}>
      <PlayButton id={stage.uuid} name={stage.name} getBlob={() => assetBlob(pack, stage.audio)} />
      <AudioLines size={18} className="muted" />
      <span className="grow tabular" style={{ fontWeight: 700, fontSize: 14 }}>{d === null ? '…' : formatTime(d)}</span>
    </div>
  )
}

function TransitionPicker({ story, value, onChange, emptyLabel, exclude }: { story: Story; value: Transition; onChange: (t: Transition) => void; emptyLabel: string; exclude?: string }) {
  return (
    <select
      className="input"
      value={value ? `${value.actionNode}:${value.optionIndex}` : ''}
      onChange={(e) => {
        if (!e.target.value) return onChange(null)
        const [actionNode, i] = e.target.value.split(':')
        onChange({ actionNode, optionIndex: Number(i) })
      }}
    >
      <option value="">{emptyLabel}</option>
      {story.actionNodes.filter((a) => a.id !== exclude).map((a) =>
        a.options.length > 1 ? (
          <optgroup key={a.id} label={a.name}>
            {a.options.map((o, i) => (
              <option key={o} value={`${a.id}:${i}`}>{`${a.name} → ${story.stageNodes.find((s) => s.uuid === o)?.name ?? '?'}`}</option>
            ))}
          </optgroup>
        ) : (
          <option key={a.id} value={`${a.id}:0`}>{`${a.name} → ${story.stageNodes.find((s) => s.uuid === a.options[0])?.name ?? '?'}`}</option>
        ),
      )}
    </select>
  )
}

function StageInspector({ stage, story, mutate, setAsset, openComposer, onDelete }: Props & { stage: StageNode }) {
  const { pack, readOnly, addNext } = useEditor()
  const img = useAssetUrl(pack, stage.image)
  const [recording, setRecording] = useState(false)
  const edit = (fn: (s: StageNode) => void) => mutate((st) => fn(st.stageNodes.find((x) => x.uuid === stage.uuid)!))
  useEffect(() => setRecording(false), [stage.uuid])

  return (
    <>
      <div className="section">
        <span className="label">{stage.squareOne ? 'Couverture' : 'Écran'}</span>
        <input className="inline-edit" style={{ fontSize: 20, fontWeight: 900 }} value={stage.name} readOnly={readOnly} onChange={(e) => edit((s) => (s.name = e.target.value))} aria-label="Nom de l’écran" />
        {stage.squareOne && <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>Affichée quand on tourne la molette pour choisir une histoire. Son son annonce le titre.</p>}
      </div>

      <div className="section">
        <div className="section-title">Image</div>
        <div className="screen-preview">{img ? <img src={img} alt="" /> : <ImageUp size={28} />}</div>
        {!readOnly && (
          <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-sm btn-accent" onClick={openComposer}><Palette /> Créer avec des pictos</button>
            <label className="btn btn-sm">
              <Upload /> Importer
              <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && setAsset(stage.uuid, 'image', e.target.files[0])} />
            </label>
            {stage.image && <button className="btn btn-sm btn-ghost btn-icon" aria-label="Retirer l’image" title="Retirer l’image" onClick={() => setAsset(stage.uuid, 'image', null)}><X /></button>}
          </div>
        )}
      </div>

      <div className="section">
        <div className="section-title">Son</div>
        <AnimatePresence mode="popLayout" initial={false}>
          {recording ? (
            <motion.div key="rec" initial={{ opacity: 0, transform: 'scale(0.98)' }} animate={{ opacity: 1, transform: 'scale(1)' }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ duration: 0.22, ease: EASE_OUT }}>
              <Recorder onCancel={() => setRecording(false)} onSave={(b) => { setAsset(stage.uuid, 'audio', b); setRecording(false) }} />
            </motion.div>
          ) : (
            <motion.div key="info" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ duration: 0.2 }}>
              <AudioInfo stage={stage} />
              {!readOnly && (
                <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                  <button className="btn btn-sm btn-accent" onClick={() => setRecording(true)}><Mic /> Enregistrer ma voix</button>
                  <label className="btn btn-sm">
                    <Upload /> Importer
                    <input type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && setAsset(stage.uuid, 'audio', e.target.files[0])} />
                  </label>
                  {stage.audio && <button className="btn btn-sm btn-ghost btn-icon" aria-label="Retirer le son" title="Retirer le son" onClick={() => setAsset(stage.uuid, 'audio', null)}><X /></button>}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="section">
        <div className="section-title">Après cet écran</div>
        {!readOnly && !stage.okTransition ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <p className="muted" style={{ fontSize: 13 }}>Pour l’instant, l’histoire s’arrête ici et revient au choix des histoires.</p>
            <div className="row">
              <button className="btn btn-sm" onClick={() => addNext(stage.uuid, 'suite')}><ArrowRight /> Écran suivant</button>
              <button className="btn btn-sm" onClick={() => addNext(stage.uuid, 'menu')}><GitBranch /> Menu de choix</button>
            </div>
            <span className="label" style={{ marginTop: 6 }}>…ou aller vers</span>
          </div>
        ) : null}
        <TransitionPicker story={story} value={stage.okTransition} emptyLabel="Fin : retour au choix des histoires" onChange={(t) => !readOnly && edit((s) => (s.okTransition = t))} />
        <div style={{ marginTop: 12 }}>
          <span className="label">Bouton maison</span>
          <TransitionPicker story={story} value={stage.homeTransition} emptyLabel="Retour au choix des histoires" onChange={(t) => !readOnly && edit((s) => (s.homeTransition = t))} />
        </div>
      </div>

      <div className="section">
        <div className="section-title">Comportement</div>
        {CONTROL_TEXT.map((c) => (
          <Switch key={c.key} checked={stage.controlSettings[c.key]} title={c.title} hint={c.hint} disabled={readOnly} onChange={(v) => edit((s) => (s.controlSettings[c.key] = v))} />
        ))}
      </div>

      {!readOnly && !stage.squareOne && (
        <div className="section">
          <HoldButton label="Supprimer cet écran" small={false} onConfirm={() => onDelete(stage.uuid)} />
        </div>
      )}
    </>
  )
}

function OptionRow({ id, story, index, onRemove }: { id: string; story: Story; index: number; onRemove?: () => void }) {
  const { pack, select } = useEditor()
  const s = story.stageNodes.find((x) => x.uuid === id)
  const url = useAssetUrl(pack, s?.image)
  return (
    <Reorder.Item value={id} className="opt" style={{ listStyle: 'none' }} transition={{ duration: 0.2, ease: EASE_OUT }}>
      <GripVertical size={16} className="muted" style={{ cursor: 'grab' }} />
      <span className="opt-num tabular">{index + 1}</span>
      <Cover url={url} />
      <button className="inline-edit grow" style={{ textAlign: 'left', fontWeight: 800, cursor: 'pointer' }} onClick={() => select(id)}>{s?.name ?? '?'}</button>
      {onRemove && <button className="btn btn-ghost btn-sm btn-icon" aria-label="Retirer du menu" title="Retirer du menu" onClick={onRemove}><X /></button>}
    </Reorder.Item>
  )
}

function ActionInspector({ action, story, mutate, onDelete }: Props & { action: ActionNode }) {
  const { readOnly, addOption } = useEditor()
  const edit = (fn: (a: ActionNode) => void) => mutate((st) => fn(st.actionNodes.find((x) => x.id === action.id)!))
  const from = story.stageNodes.filter((s) => s.okTransition?.actionNode === action.id || s.homeTransition?.actionNode === action.id)
  return (
    <>
      <div className="section">
        <span className="label">{action.options.length > 1 ? 'Menu' : 'Suite'}</span>
        <input className="inline-edit" style={{ fontSize: 20, fontWeight: 900 }} value={action.name} readOnly={readOnly} onChange={(e) => edit((a) => (a.name = e.target.value))} aria-label="Nom" />
        <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
          {action.options.length > 1 ? 'L’enfant tourne la molette pour passer d’une option à l’autre, puis appuie sur OK.' : 'Passage direct vers l’écran suivant.'}
          {from.length > 0 && ` Utilisé par ${from.map((s) => `« ${s.name} »`).join(', ')}.`}
        </p>
      </div>
      <div className="section">
        <div className="section-title">Options <span className="chip tabular">{action.options.length}</span></div>
        <Reorder.Group axis="y" values={action.options} onReorder={(v) => !readOnly && edit((a) => (a.options = v))} style={{ padding: 0, margin: 0 }}>
          {action.options.map((o, i) => (
            <OptionRow key={o} id={o} story={story} index={i} onRemove={readOnly ? undefined : () => edit((a) => a.options.splice(i, 1))} />
          ))}
        </Reorder.Group>
        {!readOnly && (
          <button className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => addOption(action.id)}>
            <Plus /> Ajouter une option
          </button>
        )}
      </div>
      {!readOnly && (
        <div className="section">
          <HoldButton label="Supprimer ce lien" small={false} onConfirm={() => onDelete(action.id)} />
        </div>
      )}
    </>
  )
}

export function Inspector(props: Props & { selected: string }) {
  const stage = props.story.stageNodes.find((s) => s.uuid === props.selected)
  const action = props.story.actionNodes.find((a) => a.id === props.selected)
  if (stage) return <StageInspector {...props} stage={stage} />
  if (action) return <ActionInspector {...props} action={action} />
  return null
}
