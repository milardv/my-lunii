import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { Background, Controls as FlowControls, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node } from '@xyflow/react'
import { AlertCircle, ArrowLeft, ImagePlus, Check, Cloud, Download, LayoutGrid, Loader2, Pencil, Play, Redo2, Undo2, Usb } from 'lucide-react'
import { useWorkspace, type EditorSession } from '../app/workspace'
import { useDevice } from '../app/device'
import { squareOne, uid, validate, type AssetEntry, type Pack, type Story } from '../lib/pack'
import { exportZip, materialize } from '../lib/studio'
import { store } from '../lib/store'
import { download, slug } from '../lib/display'
import { usePlayer } from '../lib/player'
import { EASE_OUT } from '../components/ui'
import { illustrate, matchPicto, pickPicto } from '../lib/picto'
import { ensurePositions, toFlow } from './graph'
import { EditorContext, nodeTypes, type EditorApi } from './nodes'
import * as ops from './ops'
import { Inspector } from './Inspector'
import { PictoComposer } from './PictoComposer'
import { Simulator } from './Simulator'

type Mutator = (story: Story, assets: Record<string, AssetEntry>) => void

function withLayout(pack: Pack): Pack {
  const story = structuredClone(pack.story)
  ensurePositions(story)
  return { ...pack, story }
}

function EditorInner({ session }: { session: EditorSession }) {
  const { closeEditor, install, upload, openEditor } = useWorkspace()
  const { device } = useDevice()
  const flow = useReactFlow()
  const playing = usePlayer()
  const [pack, setPack] = useState<Pack>(() => withLayout(session.pack))
  const [selected, setSelected] = useState<string | null>(null)
  const [simStage, setSimStage] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'idle'>('idle')
  const [composer, setComposer] = useState(false)
  const [sim, setSim] = useState(false)
  const [showIssues, setShowIssues] = useState(false)
  const [busy, setBusy] = useState(false)
  const history = useRef<{ past: Story[]; future: Story[] }>({ past: [], future: [] })
  const [, force] = useState(0)
  const readOnly = session.readOnly
  const story = pack.story

  const mutate = useCallback((fn: Mutator, record = true) => {
    setPack((p) => {
      const next = structuredClone(p.story)
      const assets = { ...p.assets }
      fn(next, assets)
      if (record) {
        history.current.past.push(p.story)
        if (history.current.past.length > 100) history.current.past.shift()
        history.current.future = []
      }
      return { ...p, story: next, assets }
    })
    force((n) => n + 1)
  }, [])

  const undo = useCallback(() => {
    const prev = history.current.past.pop()
    if (!prev) return
    setPack((p) => {
      history.current.future.push(p.story)
      return { ...p, story: prev }
    })
    force((n) => n + 1)
  }, [])
  const redo = useCallback(() => {
    const next = history.current.future.pop()
    if (!next) return
    setPack((p) => {
      history.current.past.push(p.story)
      return { ...p, story: next }
    })
    force((n) => n + 1)
  }, [])

  // Autosave drafts.
  useEffect(() => {
    if (readOnly) return
    setSaveState('saving')
    const t = setTimeout(async () => {
      const assets = Object.fromEntries(Object.entries(pack.assets).filter(([, v]) => v.blob).map(([k, v]) => [k, { blob: v.blob, ready: v.ready }]))
      await store.saveDraft({ id: session.draftId, pack: { uuid: pack.uuid, story: pack.story, assets }, updatedAt: Date.now() })
      setSaveState('saved')
    }, 500)
    return () => clearTimeout(t)
  }, [pack, readOnly, session])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readOnly || (e.target as HTMLElement).closest('input, textarea, select')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, readOnly])

  const issues = useMemo(() => validate(pack), [pack])
  const issueIds = useMemo(() => new Set(issues.map((i) => i.node).filter(Boolean) as string[]), [issues])
  const playingId = simStage ?? (playing.playing ? playing.id : null)

  const derived = useMemo(() => toFlow(story, selected, issueIds, playingId), [story, selected, issueIds, playingId])
  const [nodes, setNodes] = useState<Node[]>(derived.nodes)
  useEffect(() => setNodes(derived.nodes), [derived.nodes])

  const focus = useCallback(
    (id: string) => {
      setSelected(id)
      const n = [...story.stageNodes.map((s) => ({ id: s.uuid, p: s.position })), ...story.actionNodes.map((a) => ({ id: a.id, p: a.position }))].find((x) => x.id === id)
      if (n?.p) void flow.setCenter(n.p.x + 98, n.p.y + 98, { zoom: Math.max(flow.getZoom(), 0.9), duration: 400 })
    },
    [flow, story],
  )

  const api: EditorApi = useMemo(
    () => ({
      pack,
      readOnly,
      select: (id) => id && focus(id),
      addNext: (stageId, kind) => {
        let created = ''
        mutate((s) => {
          created = ops.addNext(s, stageId, kind)
        })
        setTimeout(() => created && focus(created), 30)
      },
      addOption: (actionId) => {
        let created = ''
        mutate((s) => {
          created = ops.addOption(s, actionId)
        })
        setTimeout(() => created && focus(created), 30)
      },
    }),
    [pack, readOnly, mutate, focus],
  )

  const setAsset = (stageId: string, kind: 'image' | 'audio', blob: Blob | null) =>
    mutate((s, assets) => {
      const st = s.stageNodes.find((x) => x.uuid === stageId)!
      if (!blob) {
        st[kind] = null
        return
      }
      const ext = (blob.type.split('/')[1] ?? 'bin').replace('mpeg', 'mp3').split(';')[0]
      const name = `${uid()}.${ext}`
      assets[name] = { blob, ready: false }
      st[kind] = name
      toast.success(kind === 'image' ? 'Image ajoutée' : 'Son ajouté', { duration: 1500 })
    })

  const remove = (id: string) => {
    mutate((s) => (s.stageNodes.some((x) => x.uuid === id) ? ops.deleteStage(s, id) : ops.deleteAction(s, id)))
    setSelected(null)
  }

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
    }
  }

  const editCopy = () =>
    run(async () => {
      const full = await materialize(pack)
      closeEditor()
      setTimeout(() => openEditor(full), 0)
    })

  const missing = story.stageNodes.filter((s) => !s.image)
  const fillImages = () =>
    run(async () => {
      const id = toast.loading(`Images pour ${missing.length} écran${missing.length > 1 ? 's' : ''}…`)
      const main = pickPicto(story.title, story.description)
      const made = new Map<string, Blob>()
      for (const s of missing) {
        const title = s.squareOne ? story.title : s.name
        made.set(s.uuid, await illustrate({ title, picto: matchPicto(title) ?? main }))
      }
      mutate((st, assets) => {
        for (const s of st.stageNodes) {
          const blob = made.get(s.uuid)
          if (!blob || s.image) continue
          const name = `${uid()}.png`
          assets[name] = { blob, ready: false }
          s.image = name
        }
      })
      toast.success('Images ajoutées', { id, description: 'Noir et blanc, picto choisi d’après le nom de chaque écran (config/images.json).' })
    })

  const errors = issues.filter((i) => i.level === 'error').length
  const sel = selected && (story.stageNodes.some((s) => s.uuid === selected) || story.actionNodes.some((a) => a.id === selected)) ? selected : null

  return (
    <EditorContext.Provider value={api}>
      <motion.div className="editor" initial={{ opacity: 0, transform: 'translateY(12px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} exit={{ opacity: 0, transform: 'translateY(8px)', transition: { duration: 0.18 } }} transition={{ duration: 0.32, ease: EASE_OUT }}>
        <div className="editor-bar">
          <button className="btn btn-ghost btn-icon" onClick={closeEditor} aria-label="Retour"><ArrowLeft /></button>
          <input className="inline-edit editor-title" value={story.title} readOnly={readOnly} onChange={(e) => mutate((s) => (s.title = e.target.value), false)} aria-label="Titre de l’histoire" />
          {!readOnly && (
            <span className="save-state" aria-live="polite">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={saveState} className="row" style={{ gap: 6 }} initial={{ opacity: 0, filter: 'blur(2px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, filter: 'blur(2px)' }} transition={{ duration: 0.18 }}>
                  {saveState === 'saving' ? <><Loader2 className="spin" /> Enregistrement…</> : saveState === 'saved' ? <><Check /> Enregistré</> : null}
                </motion.span>
              </AnimatePresence>
            </span>
          )}
          {readOnly && <span className="chip chip-accent">Lecture seule</span>}
          <span className="grow" />
          {!readOnly && (
            <>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={undo} disabled={!history.current.past.length} aria-label="Annuler" title="Annuler (Ctrl+Z)"><Undo2 /></button>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={redo} disabled={!history.current.future.length} aria-label="Rétablir" title="Rétablir (Ctrl+Maj+Z)"><Redo2 /></button>
              {missing.length > 0 && (
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={fillImages} title="Donner une image de base aux écrans qui n’en ont pas">
                  <ImagePlus /> Images ({missing.length})
                </button>
              )}
              <button className="btn btn-ghost btn-sm" onClick={() => { mutate((s) => void ensurePositions(s, true)); setTimeout(() => flow.fitView({ duration: 400 }), 50) }} title="Réorganiser l’arbre"><LayoutGrid /> Ranger</button>
            </>
          )}
          <div style={{ position: 'relative' }}>
            <button className={`btn btn-sm ${errors ? 'btn-danger' : ''}`} onClick={() => setShowIssues((v) => !v)} aria-expanded={showIssues}>
              {issues.length ? <><AlertCircle /> {issues.length} à revoir</> : <><Check /> Prête</>}
            </button>
            <AnimatePresence>
              {showIssues && issues.length > 0 && (
                <motion.div className="card" style={{ position: 'absolute', right: 0, top: 40, width: 320, padding: 8, zIndex: 10, transformOrigin: 'top right', maxHeight: 360, overflow: 'auto' }} initial={{ opacity: 0, transform: 'scale(0.96)' }} animate={{ opacity: 1, transform: 'scale(1)' }} exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12 } }} transition={{ duration: 0.18, ease: EASE_OUT }}>
                  {issues.some((i) => i.fixable) && (
                    <button
                      className="btn btn-sm btn-accent"
                      style={{ width: '100%', marginBottom: 6 }}
                      onClick={() => {
                        let n = 0
                        mutate((s) => {
                          n = ops.fixMenus(s)
                        })
                        setShowIssues(false)
                        toast.success(`Menu réparé (${n} écran${n > 1 ? 's' : ''})`, { description: 'Chaque histoire a maintenant son écran de choix. Ajoute un son de titre à ces nouveaux écrans.' })
                      }}
                    >
                      Corriger les menus automatiquement
                    </button>
                  )}
                  {issues.map((i, k) => (
                    <button key={k} className="btn btn-ghost btn-sm" style={{ width: '100%', justifyContent: 'flex-start', height: 'auto', padding: '8px 10px', whiteSpace: 'normal', textAlign: 'left', fontWeight: 600 }} onClick={() => { if (i.node) focus(i.node); setShowIssues(false) }}>
                      <span className="dot" style={{ background: i.level === 'error' ? 'var(--danger)' : 'var(--accent)', flexShrink: 0 }} /> {i.message}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <button className="btn btn-sm" onClick={() => setSim(true)} disabled={!squareOne(story)}><Play /> Tester</button>
          {readOnly ? (
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={editCopy}><Pencil /> {busy ? 'Chargement…' : 'Modifier'}</button>
          ) : (
            <>
              <button className="btn btn-sm btn-icon" title="Exporter (.zip)" aria-label="Exporter" disabled={busy} onClick={() => run(async () => download(await exportZip(pack), `${slug(story.title)}.zip`))}><Download /></button>
              <button className="btn btn-sm btn-icon" title="Envoyer dans la bibliothèque" aria-label="Envoyer dans la bibliothèque" disabled={busy} onClick={() => run(() => upload(pack))}><Cloud /></button>
              <button className="btn btn-sm btn-accent" disabled={busy || !device} title={device ? undefined : 'Branche ta Lunii'} onClick={() => run(() => install(pack))}><Usb /> Installer</button>
            </>
          )}
        </div>
        <div className="editor-body">
          <div className="canvas">
            <ReactFlow
              nodes={nodes}
              edges={derived.edges as Edge[]}
              nodeTypes={nodeTypes}
              fitView={story.stageNodes.length <= 30}
              fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
              onInit={(rf) => {
                const cover = squareOne(story)?.position
                if (story.stageNodes.length > 30 && cover) void rf.setCenter(cover.x + 300, cover.y + 98, { zoom: 0.75 })
              }}
              minZoom={0.1}
              nodesDraggable
              nodesConnectable={!readOnly}
              deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
              onNodesChange={(changes) => setNodes((ns) => changes.applyTo(ns))}
              onNodeClick={(_, n) => setSelected(n.id)}
              onPaneClick={() => { setSelected(null); setShowIssues(false) }}
              onNodeDragStop={(_, __, dragged) =>
                mutate((s) => {
                  for (const d of dragged) {
                    const n = s.stageNodes.find((x) => x.uuid === d.id) ?? s.actionNodes.find((x) => x.id === d.id)
                    if (n) n.position = { x: Math.round(d.position.x), y: Math.round(d.position.y) }
                  }
                }, false)
              }
              onConnect={(c) => {
                if (readOnly || !c.source || !c.target) return
                let ok = false
                mutate((s) => {
                  ok = ops.connect(s, c.source!, c.target!)
                })
                if (!ok) toast('Lien impossible', { description: 'Relie un écran à un choix, ou un choix à un écran.' })
              }}
              onNodesDelete={(ns) => ns.forEach((n) => remove(n.id))}
              onEdgesDelete={(es) => mutate((s) => es.forEach((e) => ops.removeEdge(s, e.id)))}
            >
              <Background gap={24} size={1.5} color="#e3dccf" />
              <FlowControls showInteractive={false} />
              <MiniMap pannable zoomable nodeColor={(n) => (n.type === 'action' ? '#1f1b16' : '#f2b230')} maskColor="rgba(247,244,238,.7)" />
            </ReactFlow>
          </div>
          <AnimatePresence>
            {sel && (
              <motion.aside
                key="inspector"
                className="inspector"
                initial={{ opacity: 0, transform: 'translateX(24px)' }}
                animate={{ opacity: 1, transform: 'translateX(0px)' }}
                exit={{ opacity: 0, transform: 'translateX(16px)', transition: { duration: 0.16 } }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
              >
                <Inspector selected={sel} story={story} mutate={(fn) => mutate((s) => fn(s))} setAsset={setAsset} openComposer={() => setComposer(true)} onDelete={remove} />
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
        <PictoComposer
          open={composer}
          title={story.stageNodes.find((s) => s.uuid === sel)?.squareOne ? story.title : ''}
          onClose={() => setComposer(false)}
          onSave={(png) => {
            if (sel) setAsset(sel, 'image', png)
            setComposer(false)
          }}
        />
        <Simulator pack={pack} open={sim} onClose={() => { setSim(false); setSimStage(null) }} onStage={setSimStage} />
      </motion.div>
    </EditorContext.Provider>
  )
}

export function Editor() {
  const { session } = useWorkspace()
  return (
    <AnimatePresence>
      {session && (
        <ReactFlowProvider key={session.draftId}>
          <EditorInner session={session} />
        </ReactFlowProvider>
      )}
    </AnimatePresence>
  )
}
