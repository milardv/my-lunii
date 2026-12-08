import { useCallback, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import { CloudOff, Download, KeyRound, LogOut, Pencil, RefreshCw, Search, Upload, Usb } from 'lucide-react'
import { AuthError, remote, remoteConfig, type RemoteItem } from '../lib/remote'
import { importZip } from '../lib/studio'
import { useWorkspace } from '../app/workspace'
import { useDevice } from '../app/device'
import { Cover, HoldButton, EASE_OUT } from '../components/ui'
import { count, download, formatSize, slug } from '../lib/display'

function Login({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [url, setUrl] = useState(remoteConfig.base)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [shake, setShake] = useState(0)
  return (
    <motion.form
      key={shake}
      className="card"
      style={{ maxWidth: 420, margin: '40px auto', padding: 28, display: 'grid', gap: 14 }}
      animate={shake ? { x: [0, -6, 5, -3, 2, 0] } : { opacity: 1, transform: 'translateY(0px)' }}
      initial={shake ? false : { opacity: 0, transform: 'translateY(8px)' }}
      transition={{ duration: shake ? 0.36 : 0.3, ease: EASE_OUT }}
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        remoteConfig.base = url
        try {
          await remote.login(code)
          toast.success('Bibliothèque connectée')
          onDone()
        } catch (err) {
          setError(err instanceof AuthError ? 'Code incorrect' : String((err as Error).message))
          setShake((s) => s + 1)
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="icon-tile" style={{ width: 48, height: 48, borderRadius: 14, background: 'var(--accent-soft)', color: 'var(--accent-ink)', display: 'grid', placeItems: 'center' }}>
        <KeyRound />
      </div>
      <div>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>Bibliothèque en ligne</h2>
        <p className="muted" style={{ marginTop: 4, fontSize: 14 }}>Ton stock d’histoires, rangé sur Cloudflare et protégé par ton code.</p>
      </div>
      <div>
        <label className="label" htmlFor="code">Code d’accès</label>
        <input id="code" className="input" type="password" autoFocus value={code} onChange={(e) => setCode(e.target.value)} autoComplete="current-password" />
      </div>
      <details>
        <summary className="muted" style={{ cursor: 'pointer', fontSize: 13 }}>Serveur (optionnel)</summary>
        <input className="input" style={{ marginTop: 8 }} placeholder="https://my-lunii.<compte>.workers.dev (vide = ce site)" value={url} onChange={(e) => setUrl(e.target.value)} />
      </details>
      <div style={{ height: 18, fontSize: 13, color: 'var(--danger)', opacity: error ? 1 : 0, transition: 'opacity 200ms ease' }} role="alert">{error}</div>
      <button className="btn btn-primary btn-lg" disabled={busy || !code}>{busy ? 'Vérification…' : 'Se connecter'}</button>
    </motion.form>
  )
}

function RemoteTile({ item, onChanged, index }: { item: RemoteItem; onChanged: () => void; index: number }) {
  const { install, openEditor } = useWorkspace()
  const { device } = useDevice()
  const [cover, setCover] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    if (!item.hasCover) return
    let url: string | null = null
    void remote.cover(item.id).then((b) => setCover((url = URL.createObjectURL(b)))).catch(() => {})
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [item.id, item.hasCover, item.updatedAt])

  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what)
    try {
      await fn()
    } catch (e) {
      toast.error('Action impossible', { description: String((e as Error).message ?? e) })
    } finally {
      setBusy(null)
    }
  }
  const fetchPack = async () => {
    const pack = await importZip(await remote.download(item.id))
    pack.story.title = item.title
    return pack
  }

  return (
    <motion.div
      className="tile"
      initial={{ opacity: 0, transform: 'translateY(8px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      transition={{ duration: 0.3, ease: EASE_OUT, delay: Math.min(index, 8) * 0.04 }}
    >
      <Cover url={cover} />
      <div className="tile-body">
        <h3>{item.title}</h3>
        <div className="meta-chips">
          <span className="chip tabular">{formatSize(item.size)}</span>
          <span className="chip">{new Date(item.updatedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-accent" disabled={!device || !!busy} title={device ? undefined : 'Branche ta Lunii'} onClick={() => run('install', async () => install(await fetchPack()))}>
            <Usb /> {busy === 'install' ? 'Téléchargement…' : 'Installer'}
          </button>
          <button className="btn btn-sm btn-icon" title="Ouvrir dans l’atelier" aria-label="Ouvrir dans l’atelier" disabled={!!busy} onClick={() => run('edit', async () => openEditor(await fetchPack()))}>
            <Pencil />
          </button>
          <button className="btn btn-sm btn-icon" title="Télécharger le .zip" aria-label="Télécharger" disabled={!!busy} onClick={() => run('dl', async () => download(await remote.download(item.id), `${slug(item.title)}.zip`))}>
            <Download />
          </button>
          <HoldButton
            label=""
            onConfirm={() =>
              run('del', async () => {
                await remote.remove(item.id)
                toast.success(`« ${item.title} » retirée de la bibliothèque`)
                onChanged()
              })
            }
          />
        </div>
      </div>
    </motion.div>
  )
}

export function LibraryView() {
  const [state, setState] = useState<'checking' | 'login' | 'ready' | 'error'>('checking')
  const [items, setItems] = useState<RemoteItem[]>([])
  const [query, setQuery] = useState('')
  const [over, setOver] = useState(false)

  const load = useCallback(async () => {
    try {
      setItems(await remote.list())
      setState('ready')
    } catch (e) {
      setState(e instanceof AuthError ? 'login' : 'error')
    }
  }, [])
  useEffect(() => void load(), [load])

  const uploadFiles = async (files: File[]) => {
    for (const f of files) {
      const id = toast.loading(`Envoi de ${f.name}…`)
      try {
        const pack = await importZip(f)
        await remote.upload(pack.uuid, f, { title: pack.story.title, description: pack.story.description })
        toast.success(`« ${pack.story.title} » ajoutée`, { id })
      } catch (e) {
        toast.error(`${f.name} : envoi impossible`, { id, description: String((e as Error).message ?? e) })
      }
    }
    await load()
  }

  if (state === 'login') return <div className="page"><Login onDone={load} /></div>
  if (state === 'error')
    return (
      <div className="page">
        <div className="card empty">
          <CloudOff />
          <b>Bibliothèque injoignable</b>
          <p>Vérifie ta connexion ou l’adresse du serveur.</p>
          <div className="row">
            <button className="btn" onClick={load}><RefreshCw /> Réessayer</button>
            <button className="btn btn-ghost" onClick={() => setState('login')}>Changer de serveur</button>
          </div>
        </div>
      </div>
    )

  const shown = items.filter((i) => i.title.toLowerCase().includes(query.toLowerCase()))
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
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void uploadFiles(Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith('.zip')))
      }}
    >
      <div className="page-head">
        <div>
          <h1>Bibliothèque</h1>
          <p>{state === 'checking' ? 'Chargement…' : `${count(items.length, 'histoire', 'histoires')} en stock. Dépose des .zip pour les ajouter.`}</p>
        </div>
        <div className="row">
          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 13, color: 'var(--faint)' }} />
            <input className="input" style={{ paddingLeft: 36, width: 220 }} placeholder="Rechercher" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <label className="btn btn-accent">
            <Upload /> Ajouter
            <input type="file" accept=".zip" multiple hidden onChange={(e) => uploadFiles(Array.from(e.target.files ?? []))} />
          </label>
          <button className="btn btn-ghost btn-icon" title="Se déconnecter" aria-label="Se déconnecter" onClick={() => { remote.logout(); setState('login') }}>
            <LogOut />
          </button>
        </div>
      </div>
      {state === 'ready' && items.length === 0 && (
        <div className="card empty">
          <Upload />
          <b>Ta bibliothèque est vide</b>
          <p>Envoie une histoire depuis ta Lunii (icône nuage) ou dépose des .zip ici.</p>
        </div>
      )}
      <div className="grid">
        {shown.map((item, i) => (
          <RemoteTile key={item.id} item={item} index={i} onChanged={load} />
        ))}
      </div>
    </div>
  )
}
