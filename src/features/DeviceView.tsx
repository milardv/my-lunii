import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, Reorder, motion, useDragControls } from 'motion/react'
import { toast } from 'sonner'
import { Cloud, Download, FileArchive, GitFork, GripVertical, HardDrive, Pencil, Plus, RefreshCw, Sparkles, Usb, AlertTriangle, Library, Unplug } from 'lucide-react'
import { useDevice, type PackInfo } from '../app/device'
import { useWorkspace } from '../app/workspace'
import { Cover, HoldButton, Modal, ModalHead, EASE_OUT } from '../components/ui'
import { count, download, slug } from '../lib/display'
import { exportZip, importZip, materialize } from '../lib/studio'
import { store, type Draft } from '../lib/store'
import { useAssetUrl } from '../lib/display'
import { squareOne } from '../lib/pack'
import { helperAvailable } from '../lib/helper'
import { DEFAULT_CAPACITY, PackShare, StorageCard, packColor, type Usage } from './Storage'

export function LuniiArt({ cover }: { cover?: string | null }) {
  return (
    <motion.div className="lunii" initial={{ opacity: 0, transform: 'translateY(12px) rotate(-2deg)' }} animate={{ opacity: 1, transform: 'translateY(0px) rotate(-4deg)' }} transition={{ duration: 0.6, ease: EASE_OUT, delay: 0.1 }}>
      <div className="lunii-screen">{cover && <img src={cover} alt="" />}</div>
      <div className="lunii-wheel" />
      <div className="lunii-btn" style={{ right: 108, bottom: 22 }} />
      <div className="lunii-btn" style={{ right: 40, bottom: 22 }} />
    </motion.div>
  )
}

function Connect() {
  const { status, connect, reconnect } = useDevice()
  if (status === 'unsupported')
    return (
      <div className="card empty">
        <AlertTriangle />
        <b>Navigateur non compatible</b>
        <p style={{ maxWidth: '52ch' }}>L’accès à la Lunii utilise l’API « File System Access ». Ouvre cette page dans Chrome, Edge ou Brave sur ordinateur. La bibliothèque et l’atelier restent utilisables ici.</p>
      </div>
    )
  return (
    <div className="card hero">
      <div>
        <h1>Branche ta Lunii</h1>
        <p>Gère les histoires de ta Fabrique à Histoires directement depuis ce navigateur, sans compte Lunii.</p>
        <ol className="hero-steps">
          <li><b>1</b><span>Relie la Lunii à l’ordinateur avec le câble USB et allume-la.</span></li>
          <li><b>2</b><span>Clique sur « Connecter » et choisis le lecteur <strong>LUNII</strong>.</span></li>
          <li><b>3</b><span>Autorise la modification : c’est ce qui permet d’ajouter des histoires.</span></li>
        </ol>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {status === 'reconnect' ? (
            <>
              <button className="btn btn-primary btn-lg" onClick={reconnect}><RefreshCw /> Reconnecter ma Lunii</button>
              <button className="btn btn-ghost btn-lg" onClick={connect}>Choisir un autre lecteur</button>
            </>
          ) : (
            <button className="btn btn-primary btn-lg" onClick={connect}><Usb /> Connecter ma Lunii</button>
          )}
        </div>
        {status === 'reconnect' && <p style={{ fontSize: 13, margin: '14px 0 0' }}>Astuce : choisis « Autoriser à chaque visite » pour qu’elle soit détectée toute seule.</p>}
      </div>
      <div className="hero-art"><LuniiArt /></div>
    </div>
  )
}

type Share = { size: number | undefined; capacity: number; max: number; color: string }

function PackRow({ pack, onDragEnd, share, highlight, onHover }: { pack: PackInfo; onDragEnd: () => void; share: Share; highlight: boolean | null; onHover: (uuid: string | null) => void }) {
  const { device, rename, refresh } = useDevice()
  const { openEditor, upload, install } = useWorkspace()
  const controls = useDragControls()
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const read = async () => device!.readPack(pack.uuid, pack.title)
  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what)
    try {
      await fn()
    } catch (e) {
      console.error(what, pack.uuid, e)
      toast.error('Action impossible', { description: String((e as Error).message ?? e) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Reorder.Item
      value={pack.uuid}
      as="li"
      className="pack-row"
      data-dim={highlight === false}
      onPointerEnter={() => onHover(pack.uuid)}
      onPointerLeave={() => onHover(null)}
      dragListener={false}
      dragControls={controls}
      data-dragging={dragging}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => {
        setDragging(false)
        onDragEnd()
      }}
      layout="position"
      initial={{ opacity: 0, transform: 'translateY(6px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.18 } }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
    >
      <span className="grip" onPointerDown={(e) => controls.start(e)} aria-label="Déplacer" title="Glisser pour changer l’ordre sur la Lunii">
        <GripVertical size={18} />
      </span>
      <span className="pack-dot" style={{ background: share.color }} aria-hidden />
      <Cover url={pack.cover} />
      <div className="grow">
        <input className="inline-edit pack-title" defaultValue={pack.title} aria-label="Titre" onBlur={(e) => e.target.value.trim() && e.target.value !== pack.title && rename(pack.uuid, e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <div className="meta-chips">
          {pack.official ? <span className="chip chip-accent">Officielle</span> : <span className="chip chip-teal">Perso</span>}
          {!pack.present && <span className="chip chip-danger">Fichiers manquants</span>}
          {pack.update && !pack.broken && <span className="chip chip-accent">Version plus récente sur cet ordinateur</span>}
          {pack.broken && <span className="chip chip-danger" title={pack.broken}>Copie incomplète : invisible sur la Lunii</span>}
          <span className="chip tabular">{pack.folder}</span>
        </div>
      </div>
      <PackShare {...share} />
      <div className="pack-actions">
        {(pack.update || (pack.broken && pack.local)) && (
          <button className="btn btn-sm btn-accent" disabled={!!busy} onClick={() => run('update', async () => install((pack.update ?? pack.local)!.pack))} title={`Recopier la version de l’atelier (modifiée le ${new Date((pack.update ?? pack.local)!.updatedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })})`}>
            <RefreshCw /> {pack.broken ? 'Réparer' : 'Mettre à jour'}
          </button>
        )}
        <button className="btn btn-sm" disabled={!pack.present || !!busy} onClick={() => run('tree', async () => openEditor(await read(), { readOnly: true }))}>
          <GitFork /> Arbre
        </button>
        <button className="btn btn-sm" disabled={!pack.present || !!busy} onClick={() => run('edit', async () => openEditor(await materialize(await read())))}>
          <Pencil /> {busy === 'edit' ? 'Chargement…' : 'Modifier'}
        </button>
        <button className="btn btn-sm btn-icon" title="Envoyer dans la bibliothèque" aria-label="Envoyer dans la bibliothèque" disabled={!pack.present || !!busy} onClick={() => run('cloud', async () => upload(await read()))}>
          <Cloud />
        </button>
        <button className="btn btn-sm btn-icon" title="Exporter (.zip)" aria-label="Exporter" disabled={!pack.present || !!busy} onClick={() => run('zip', async () => download(await exportZip(await read()), `${slug(pack.title)}.zip`))}>
          <Download />
        </button>
        <HoldButton
          label=""
          onConfirm={() =>
            run('delete', async () => {
              await device!.removePack(pack.uuid)
              toast.success(`« ${pack.title} » supprimée de la Lunii`)
              await refresh()
            })
          }
        />
      </div>
    </Reorder.Item>
  )
}

function DraftPick({ draft, onPick }: { draft: Draft; onPick: () => void }) {
  const url = useAssetUrl(draft.pack, squareOne(draft.pack.story)?.image)
  return (
    <button className="opt" style={{ width: '100%', border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={onPick}>
      <Cover url={url} />
      <b className="grow">{draft.pack.story.title}</b>
      <Plus size={18} />
    </button>
  )
}

function AddStory({ open, onClose, onLibrary }: { open: boolean; onClose: () => void; onLibrary: () => void }) {
  const { install } = useWorkspace()
  const [drafts, setDrafts] = useState<Draft[]>([])
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) void store.drafts().then(setDrafts)
  }, [open])
  const installFiles = async (files: FileList | null) => {
    onClose()
    for (const f of Array.from(files ?? [])) {
      try {
        await install(await importZip(f))
      } catch (e) {
        toast.error(`${f.name} : import impossible`, { description: String((e as Error).message ?? e) })
      }
    }
  }
  return (
    <Modal open={open} onClose={onClose} label="Ajouter une histoire">
      <ModalHead title="Ajouter une histoire" subtitle="Elle sera convertie puis copiée sur la Lunii." onClose={onClose} />
      <div style={{ display: 'grid', gap: 8 }}>
        <button className="btn btn-lg" style={{ justifyContent: 'flex-start' }} onClick={() => file.current?.click()}>
          <FileArchive /> Importer un fichier .zip (format STUdio)
        </button>
        <button className="btn btn-lg" style={{ justifyContent: 'flex-start' }} onClick={() => { onClose(); onLibrary() }}>
          <Library /> Choisir dans ma bibliothèque en ligne
        </button>
        <input ref={file} type="file" accept=".zip,application/zip" multiple hidden onChange={(e) => installFiles(e.target.files)} />
        {drafts.length > 0 && (
          <>
            <span className="label" style={{ marginTop: 12 }}>Depuis l’atelier</span>
            {drafts.map((d) => (
              <DraftPick key={d.id} draft={d} onPick={() => { onClose(); void install(d.pack) }} />
            ))}
          </>
        )}
      </div>
    </Modal>
  )
}

export function DeviceView({ goLibrary }: { goLibrary: () => void }) {
  const { status, device, packs, refresh, disconnect } = useDevice()
  const { install } = useWorkspace()
  const [order, setOrder] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [over, setOver] = useState(false)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [capacity, setCapacity] = useState(DEFAULT_CAPACITY)
  const [hovered, setHovered] = useState<string | null>(null)
  const [helper, setHelper] = useState<boolean | null>(null)
  useEffect(() => void helperAvailable().then(setHelper), [device])

  useEffect(() => setOrder(packs?.map((p) => p.uuid) ?? []), [packs])
  useEffect(() => {
    if (!device || !packs) return
    let alive = true
    void device.usage().then((u) => alive && setUsage(u)).catch((e) => console.warn('Calcul de la mémoire impossible', e))
    void store.capacity(device.info.serial).then((c) => alive && c && setCapacity(c))
    return () => {
      alive = false
    }
  }, [device, packs])

  if (status !== 'connected' || !device) return <div className="page"><Connect /></div>
  const byId = new Map(packs?.map((p) => [p.uuid, p]))
  const maxPack = Math.max(0, ...(usage ? [...usage.packs.values()] : []))

  const saveOrder = async () => {
    const before = packs?.map((p) => p.uuid).join()
    if (before === order.join()) return
    await device.writeOrder(order)
    toast.success('Ordre enregistré sur la Lunii')
    await refresh()
  }

  return (
    <div
      className="page dropzone"
      data-over={over}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={async (e) => {
        e.preventDefault()
        setOver(false)
        for (const f of Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith('.zip'))) {
          try {
            await install(await importZip(f))
          } catch (err) {
            toast.error(`${f.name} : import impossible`, { description: String((err as Error).message ?? err) })
          }
        }
      }}
    >
      <div className="page-head">
        <div>
          <h1>Ma Lunii</h1>
          <p>Glisse les histoires pour changer leur ordre sur la Lunii. Dépose un .zip ici pour l’installer.</p>
        </div>
        <button className="btn btn-accent btn-lg" onClick={() => setAdding(true)}>
          <Plus /> Ajouter une histoire
        </button>
      </div>

      <motion.div className="card device-card" initial={{ opacity: 0, transform: 'translateY(6px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} transition={{ duration: 0.3, ease: EASE_OUT }}>
        <div className="icon-tile"><HardDrive /></div>
        <div className="grow">
          <b style={{ fontSize: 16 }}>Fabrique à Histoires · {device.name}</b>
          <div className="meta-chips">
            <span className="chip">Firmware {device.info.firmware}</span>
            <span className="chip tabular">N° {device.info.serial}</span>
            <span className="chip chip-teal">{count(packs?.length ?? 0, 'histoire', 'histoires')}</span>
            {!device.info.deviceKey && <span className="chip chip-accent"><Sparkles /> Sans clé appareil</span>}
            {helper === false && <span className="chip chip-accent" title="Lance « npm run helper:install » dans le dossier my-lunii pour que le bouton Éjecter suffise">Éjection : assistant non installé</span>}
          </div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={refresh}><RefreshCw /> Actualiser</button>
        <button className="btn btn-ghost btn-sm" onClick={disconnect}><Unplug /> Éjecter</button>
      </motion.div>

      {packs && (
        <StorageCard
          items={(order.map((id) => byId.get(id)).filter(Boolean) as PackInfo[]).map((p) => ({ id: p.uuid, title: p.title, size: usage?.packs.get(p.folder) ?? 0 }))}
          other={usage ? usage.other + [...usage.packs].filter(([f]) => !packs.some((p) => p.folder === f)).reduce((n, [, v]) => n + v, 0) : 0}
          loaded={!!usage}
          capacity={capacity}
          hovered={hovered}
          onHover={setHovered}
          onCapacity={(bytes) => {
            setCapacity(bytes)
            void store.saveCapacity(device.info.serial, bytes)
          }}
        />
      )}

      {packs && packs.length === 0 && (
        <div className="card empty">
          <Sparkles />
          <b>Aucune histoire sur la Lunii</b>
          <p>Ajoute un .zip, une histoire de ta bibliothèque ou crée la tienne dans l’atelier.</p>
        </div>
      )}
      <Reorder.Group axis="y" values={order} onReorder={setOrder} className="pack-list" as="ul">
        <AnimatePresence initial={false}>
          {order.map((id) => byId.get(id)).filter(Boolean).map((p, i) => (
            <PackRow
              key={p!.uuid}
              pack={p!}
              onDragEnd={saveOrder}
              share={{ size: usage ? usage.packs.get(p!.folder) ?? 0 : undefined, capacity, max: maxPack, color: packColor(i) }}
              highlight={hovered === null ? null : hovered === p!.uuid}
              onHover={setHovered}
            />
          ))}
        </AnimatePresence>
      </Reorder.Group>
      <AddStory open={adding} onClose={() => setAdding(false)} onLibrary={goLibrary} />
    </div>
  )
}
