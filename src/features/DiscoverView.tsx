import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { BookOpen, Check, ImageUp, Cloud, CloudOff, Download, ExternalLink, HardDrive, Info, Mic, Pencil, Plus, Search, Usb, X } from 'lucide-react'
import { bookFromArchive, downloads, loadCatalog, saveCatalog } from '../catalog/catalog'
import { buildPack, restyle } from '../catalog/build'
import { luniiSize, type Book, type Catalog, type ExternalSource, type Voice } from '../catalog/types'
import { store } from '../lib/store'
import { uid } from '../lib/pack'
import { formatSize } from '../lib/display'
import { IMAGES_VERSION, bookPicto, illustrate } from '../lib/picto'
import { useWorkspace } from '../app/workspace'
import { useDevice } from '../app/device'
import { HoldButton, Progress, EASE_OUT } from '../components/ui'
import { packColor } from './Storage'

// Downloads keep running when switching tabs: their state lives outside React.
type Job = { label: string; done: number; total: number; abort: AbortController }
const jobs = new Map<string, Job>()
const listeners = new Set<() => void>()
let snapshot = new Map(jobs)
const emit = () => {
  snapshot = new Map(jobs)
  listeners.forEach((l) => l())
}
const useJobs = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snapshot,
  )

const duration = (s: number) => {
  const total = Math.round(s / 60)
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`
}

function VoiceBlock({ voice }: { voice: Voice }) {
  const shown = voice.readers.slice(0, 4)
  return (
    <div className="voice">
      <span className={`chip ${voice.kind === 'human' ? 'chip-teal' : voice.kind === 'synthetic' ? 'chip-danger' : ''}`}>
        <Mic /> {voice.kind === 'human' ? 'Voix humaine' : voice.kind === 'synthetic' ? 'Voix de synthèse' : 'Voix non précisée'}
      </span>
      <span className="voice-detail">{voice.detail}</span>
      {shown.length > 0 && (
        <span className="voice-readers">
          Lu par {shown.join(', ')}
          {voice.readers.length > shown.length && ` et ${voice.readers.length - shown.length} autre${voice.readers.length - shown.length > 1 ? 's' : ''}`}
        </span>
      )}
    </div>
  )
}

function BookCard({ book, index, draftId, onDownloaded, onRemoveLocal, onRemoveBook }: { book: Book; index: number; draftId: string | undefined; onDownloaded: (draftId: string) => void; onRemoveLocal: () => void; onRemoveBook?: () => void }) {
  const running = useJobs().get(book.id)
  const { openEditor, install } = useWorkspace()
  const { device } = useDevice()

  const start = async () => {
    const abort = new AbortController()
    jobs.set(book.id, { label: 'Préparation…', done: 0, total: book.chapters.length, abort })
    emit()
    try {
      const pack = await buildPack(
        book,
        (label, done, total) => {
          jobs.set(book.id, { label, done, total, abort })
          emit()
        },
        abort.signal,
      )
      const id = uid()
      await store.saveDraft({ id, pack, updatedAt: Date.now(), bookId: book.id, imagesVersion: IMAGES_VERSION })
      await downloads.set(book.id, id)
      onDownloaded(id)
      toast.success(`« ${book.title} » est prêt`, { description: 'Disponible dans l’atelier, à installer sur la Lunii.' })
    } catch (e) {
      if (abort.signal.aborted) toast('Téléchargement annulé')
      else {
        console.error('Téléchargement du livre échoué', book.id, e)
        toast.error('Téléchargement impossible', { description: String((e as Error).message ?? e) })
      }
    } finally {
      jobs.delete(book.id)
      emit()
    }
  }

  const openDraft = async () => {
    const d = (await store.drafts()).find((x) => x.id === draftId)
    if (d) openEditor(d.pack, { draftId: d.id })
    else onRemoveLocal()
    return d
  }

  return (
    <motion.article
      className="book"
      initial={{ opacity: 0, transform: 'translateY(8px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      transition={{ duration: 0.3, ease: EASE_OUT, delay: Math.min(index, 8) * 0.04 }}
    >
      <BookCover book={book} index={index} />
      <div className="book-body">
        <div>
          <h3>{book.title}</h3>
          <p className="muted book-summary">{book.summary}</p>
        </div>
        <VoiceBlock voice={book.voice} />
        <div className="meta-chips">
          <a className="chip chip-link" href={book.source.url} target="_blank" rel="noreferrer">
            {book.source.name} <ExternalLink />
          </a>
          <span className="chip">{book.license}</span>
          <span className="chip">{book.age} ans</span>
          <span className="chip tabular">{duration(book.duration)}</span>
          <span className="chip tabular">{book.chapters.length} piste{book.chapters.length > 1 ? 's' : ''}</span>
        </div>
        <div className="book-sizes tabular">
          <span title="Taille des fichiers MP3 téléchargés"><Download /> {formatSize(book.downloadSize)} à télécharger</span>
          <span title="Taille estimée une fois converti pour la Lunii (MP3 128 kbit/s)"><Usb /> ≈ {formatSize(luniiSize(book))} sur la Lunii</span>
        </div>

        <AnimatePresence mode="popLayout" initial={false}>
          {running ? (
            <motion.div key="run" className="book-progress" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              <div className="row">
                <span className="grow book-step">{running.label}</span>
                <span className="tabular muted">{Math.floor(running.done)} / {running.total}</span>
                <button className="btn btn-ghost btn-sm btn-icon" onClick={() => running.abort.abort()} aria-label="Annuler" title="Annuler"><X /></button>
              </div>
              <Progress value={running.total ? running.done / running.total : 0} />
            </motion.div>
          ) : draftId ? (
            <motion.div key="done" className="row" style={{ flexWrap: 'wrap' }} initial={{ opacity: 0, filter: 'blur(2px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <span className="chip chip-teal"><Check /> Sur cet appareil</span>
              <button className="btn btn-sm btn-accent" disabled={!device} title={device ? undefined : 'Branche ta Lunii'} onClick={async () => { const d = (await store.drafts()).find((x) => x.id === draftId); if (d) void install(d.pack) }}>
                <Usb /> Installer
              </button>
              <button className="btn btn-sm" onClick={openDraft}><Pencil /> Atelier</button>
              <button
                className="btn btn-sm btn-icon"
                title="Refaire les images (règles de config/images.json)"
                aria-label="Refaire les images"
                onClick={async () => {
                  const d = (await store.drafts()).find((x) => x.id === draftId)
                  if (!d) return onRemoveLocal()
                  const id = toast.loading('Nouvelles images…')
                  try {
                    await store.saveDraft({ ...d, pack: await restyle(d.pack, book), updatedAt: Date.now(), bookId: book.id, imagesVersion: IMAGES_VERSION })
                    toast.success('Images refaites', { id, description: 'Noir et blanc, un picto par épisode.' })
                  } catch (e) {
                    toast.error('Images impossibles à refaire', { id, description: String((e as Error).message ?? e) })
                  }
                }}
              >
                <ImageUp />
              </button>
              <HoldButton label="" onConfirm={async () => { await store.deleteDraft(draftId); onRemoveLocal(); toast.success('Copie locale supprimée') }} />
            </motion.div>
          ) : (
            <motion.div key="idle" className="row" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              <button className="btn btn-sm btn-primary" onClick={start}><Download /> Télécharger sur cet appareil</button>
              {onRemoveBook && (
                <button className="btn btn-sm btn-ghost" onClick={onRemoveBook} title="Retirer du catalogue"><X /> Retirer</button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.article>
  )
}

// Cover previews, drawn once per book with the same rules as on the Lunii.
const covers = new Map<string, Promise<string>>()
function coverUrl(book: Book) {
  let p = covers.get(book.id)
  if (!p) {
    p = illustrate({ title: book.title, subtitle: book.author, picto: bookPicto(book.id, book.title, book.summary) }).then((b) => URL.createObjectURL(b))
    covers.set(book.id, p)
  }
  return p
}

function BookCover({ book, index }: { book: Book; index: number }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void coverUrl(book).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [book])
  return (
    <div className="book-cover" style={{ background: packColor(index) }}>
      <div className="book-screen">{url ? <img className="cover-fade" src={url} alt="" /> : <BookOpen />}</div>
    </div>
  )
}

function ExternalCard({ src }: { src: ExternalSource }) {
  return (
    <div className="tile" style={{ padding: 16, display: 'grid', gap: 10 }}>
      <div className="row">
        <b className="grow" style={{ fontSize: 15.5 }}>{src.name}</b>
        <a className="btn btn-sm" href={src.url} target="_blank" rel="noreferrer">Ouvrir <ExternalLink /></a>
      </div>
      <VoiceBlock voice={src.voice} />
      <span className="chip" style={{ justifySelf: 'start', height: 'auto', padding: '4px 9px' }}>{src.license}</span>
      <p className="muted" style={{ fontSize: 13 }}>{src.note}</p>
    </div>
  )
}

export function DiscoverView() {
  const [state, setState] = useState<{ catalog: Catalog; online: boolean } | null>(null)
  const [local, setLocal] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [address, setAddress] = useState('')
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null)

  const refreshLocal = useCallback(async (books: Book[]) => {
    const entries = await Promise.all(books.map(async (b) => [b.id, await downloads.get(b.id)] as const))
    const all = await store.drafts()
    const drafts = new Set(all.map((d) => d.id))
    // Downloads made with older image rules get new images automatically.
    const outdated = entries.flatMap(([bookId, draftId]) => {
      const d = all.find((x) => x.id === draftId)
      const book = books.find((b) => b.id === bookId)
      return d && book && d.imagesVersion !== IMAGES_VERSION ? [{ d, book }] : []
    })
    if (outdated.length) {
      const id = toast.loading(`Nouvelles images pour ${outdated.length} livre${outdated.length > 1 ? 's' : ''}…`)
      for (const { d, book } of outdated) await store.saveDraft({ ...d, pack: await restyle(d.pack, book), updatedAt: Date.now(), bookId: book.id, imagesVersion: IMAGES_VERSION })
      toast.success('Images mises à jour', { id, description: 'Un picto noir et blanc par épisode, cohérent avec chaque histoire.' })
    }
    setLocal(Object.fromEntries(entries.filter(([, v]) => v && drafts.has(v)) as [string, string][]))
    const est = await navigator.storage?.estimate?.()
    if (est) setQuota({ usage: est.usage ?? 0, quota: est.quota ?? 0 })
  }, [])

  useEffect(() => {
    void loadCatalog().then((s) => {
      setState(s)
      void refreshLocal(s.catalog.books)
    })
  }, [refreshLocal])

  const update = async (catalog: Catalog) => {
    setState((s) => (s ? { ...s, catalog } : s))
    try {
      await saveCatalog(catalog)
      setState({ catalog, online: true })
    } catch {
      setState({ catalog, online: false })
      toast('Catalogue enregistré sur cet appareil', { description: 'Connecte la bibliothèque en ligne pour le sauvegarder.' })
    }
  }

  const books = useMemo(() => {
    const q = query.toLowerCase()
    return (state?.catalog.books ?? []).filter((b) => `${b.title} ${b.author} ${b.voice.readers.join(' ')}`.toLowerCase().includes(q))
  }, [state, query])

  if (!state) return <div className="page"><p className="muted">Chargement du catalogue…</p></div>
  const totalLocal = state.catalog.books.filter((b) => local[b.id]).length

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Découvrir</h1>
          <p>Livres audio gratuits lus par de vraies voix humaines, prêts à devenir des histoires Lunii : couverture, sommaire à la molette, un épisode par piste.</p>
        </div>
        <div className="row">
          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 13, color: 'var(--faint)' }} />
            <input className="input" style={{ paddingLeft: 36, width: 220 }} placeholder="Titre, auteur, lecteur" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className="btn btn-accent" onClick={() => setAdding((v) => !v)}><Plus /> Ajouter un livre</button>
        </div>
      </div>

      <div className="card notice">
        <Info />
        <div className="grow">
          <b>Les livres sont téléchargés uniquement sur cet appareil.</b>
          <p>L’espace en ligne est limité à 1 Go : il ne garde que le catalogue (liens de téléchargement, provenance, voix, tailles). Les fichiers audio restent dans ce navigateur, puis vont sur la Lunii. Chaque écran reçoit une image en noir et blanc : un picto simple choisi d’après le titre de l’épisode.</p>
          <div className="meta-chips" style={{ marginTop: 8 }}>
            <span className={`chip ${state.online ? 'chip-teal' : 'chip-accent'}`}>
              {state.online ? <><Cloud /> Catalogue sauvegardé en ligne</> : <><CloudOff /> Catalogue local (bibliothèque non connectée)</>}
            </span>
            <span className="chip"><HardDrive /> {totalLocal} livre{totalLocal > 1 ? 's' : ''} sur cet appareil</span>
            {quota && <span className="chip tabular">{formatSize(quota.usage)} utilisés dans le navigateur</span>}
          </div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {adding && (
          <motion.form
            className="card add-book"
            initial={{ opacity: 0, transform: 'translateY(-6px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)' }}
            exit={{ opacity: 0, transform: 'translateY(-4px)', transition: { duration: 0.15 } }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            onSubmit={async (e) => {
              e.preventDefault()
              const id = toast.loading('Lecture des informations du livre…')
              try {
                const book = await bookFromArchive(address)
                if (state.catalog.books.some((b) => b.id === book.id)) throw new Error('Ce livre est déjà dans le catalogue')
                await update({ ...state.catalog, books: [book, ...state.catalog.books], updatedAt: new Date().toISOString() })
                toast.success(`« ${book.title} » ajouté au catalogue`, { id })
                setAddress('')
                setAdding(false)
              } catch (err) {
                toast.error('Ajout impossible', { id, description: String((err as Error).message ?? err) })
              }
            }}
          >
            <label className="grow">
              <span className="label">Adresse archive.org d’un livre LibriVox</span>
              <input className="input" autoFocus placeholder="https://archive.org/details/…_librivox" value={address} onChange={(e) => setAddress(e.target.value)} />
            </label>
            <button className="btn btn-primary" disabled={!address.trim()}>Ajouter</button>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="books">
        {books.map((b, i) => (
          <BookCard
            key={b.id}
            book={b}
            index={i}
            draftId={local[b.id]}
            onDownloaded={(id) => {
              setLocal((l) => ({ ...l, [b.id]: id }))
              void refreshLocal(state.catalog.books)
            }}
            onRemoveLocal={() => {
              void downloads.remove(b.id)
              setLocal(({ [b.id]: _, ...rest }) => rest)
            }}
            onRemoveBook={b.addedBy === 'user' ? () => update({ ...state.catalog, books: state.catalog.books.filter((x) => x.id !== b.id), updatedAt: new Date().toISOString() }) : undefined}
          />
        ))}
      </div>

      <h2 className="section-h">Autres sources de voix humaines</h2>
      <p className="muted" style={{ margin: '4px 0 14px', maxWidth: '70ch' }}>Pas de téléchargement direct depuis l’app : récupère le MP3 sur le site, puis importe-le dans un écran de l’atelier.</p>
      <div className="grid">
        {state.catalog.external.map((s) => <ExternalCard key={s.id} src={s} />)}
      </div>
    </div>
  )
}
