import { useCallback, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import { FileArchive, Plus, Usb } from 'lucide-react'
import { store, type Draft } from '../lib/store'
import { newPack, squareOne } from '../lib/pack'
import { importZip } from '../lib/studio'
import { useAssetUrl, count } from '../lib/display'
import { useWorkspace } from '../app/workspace'
import { useDevice } from '../app/device'
import { Cover, HoldButton, EASE_OUT } from '../components/ui'

function DraftTile({ draft, index, onChanged }: { draft: Draft; index: number; onChanged: () => void }) {
  const { openEditor, install } = useWorkspace()
  const { device } = useDevice()
  const url = useAssetUrl(draft.pack, squareOne(draft.pack.story)?.image)
  const s = draft.pack.story
  return (
    <motion.div className="tile" initial={{ opacity: 0, transform: 'translateY(8px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} transition={{ duration: 0.3, ease: EASE_OUT, delay: Math.min(index, 8) * 0.04 }}>
      <button style={{ border: 0, padding: 0, background: 'none', cursor: 'pointer' }} onClick={() => openEditor(draft.pack, { draftId: draft.id })} aria-label={`Ouvrir ${s.title}`}>
        <Cover url={url} />
      </button>
      <div className="tile-body">
        <h3>{s.title}</h3>
        <div className="meta-chips">
          <span className="chip">{count(s.stageNodes.length, 'écran', 'écrans')}</span>
          <span className="chip">{new Date(draft.updatedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
        </div>
        <div className="row">
          <button className="btn btn-sm btn-primary" onClick={() => openEditor(draft.pack, { draftId: draft.id })}>Ouvrir</button>
          <button className="btn btn-sm btn-icon" title="Installer sur la Lunii" aria-label="Installer sur la Lunii" disabled={!device} onClick={() => install(draft.pack)}>
            <Usb />
          </button>
          <span className="grow" />
          <HoldButton
            label=""
            onConfirm={async () => {
              await store.deleteDraft(draft.id)
              toast.success(`Brouillon « ${s.title} » supprimé`)
              onChanged()
            }}
          />
        </div>
      </div>
    </motion.div>
  )
}

export function AtelierView() {
  const { openEditor, session } = useWorkspace()
  const [drafts, setDrafts] = useState<Draft[] | null>(null)
  const load = useCallback(() => void store.drafts().then(setDrafts), [])
  useEffect(load, [load, session])

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Atelier</h1>
          <p>Crée tes propres histoires : dessine les écrans avec des pictos, enregistre ta voix, construis les choix. Tout est sauvegardé automatiquement dans ce navigateur.</p>
        </div>
        <label className="btn">
          <FileArchive /> Importer un .zip
          <input
            type="file"
            accept=".zip"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                openEditor(await importZip(f))
              } catch (err) {
                toast.error('Import impossible', { description: String((err as Error).message ?? err) })
              }
            }}
          />
        </label>
      </div>
      <div className="grid">
        <motion.button className="tile-new" onClick={() => openEditor(newPack())} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
          <span style={{ display: 'grid', placeItems: 'center', gap: 8 }}>
            <Plus />
            Nouvelle histoire
          </span>
        </motion.button>
        {drafts?.map((d, i) => <DraftTile key={d.id} draft={d} index={i} onChanged={load} />)}
      </div>
    </div>
  )
}
