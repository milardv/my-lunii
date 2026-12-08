// Catalogue: metadata and links are kept online (KV); audio is only downloaded locally.
import { createStore, del, get, set } from 'idb-keyval'
import seed from './seed.json'
import { EXTERNAL } from './external'
import type { Book, Catalog, Chapter } from './types'
import { AuthError, remoteConfig } from '../lib/remote'
import { store } from '../lib/store'
import { IMAGES_VERSION } from '../lib/picto'
import { restyle } from './build'

const db = createStore('my-lunii-catalog', 'kv')
const SEED: Catalog = { books: seed as Book[], external: EXTERNAL, updatedAt: '' }

async function api(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (remoteConfig.token) headers.set('authorization', `Bearer ${remoteConfig.token}`)
  const res = await fetch(`${remoteConfig.base}/api${path}`, { ...init, headers })
  if (res.status === 401) throw new AuthError('Code requis')
  if (!res.ok) throw new Error((await res.text()) || `Erreur ${res.status}`)
  return res
}

export type CatalogState = { catalog: Catalog; online: boolean }

/** Online copy first, then the local cache, then the built-in list. Seeds the online copy if empty. */
export async function loadCatalog(): Promise<CatalogState> {
  try {
    const res = await api('/catalog')
    const remote = (await res.json()) as Catalog | null
    // Built-in books follow the app version; books added by hand are kept.
    const merged: Catalog = { books: [...(remote?.books ?? []).filter((b) => b.addedBy === 'user'), ...SEED.books], external: EXTERNAL, updatedAt: remote?.updatedAt ?? '' }
    if (!remote || JSON.stringify({ ...remote, updatedAt: '' }) !== JSON.stringify({ ...merged, updatedAt: '' })) {
      merged.updatedAt = new Date().toISOString()
      await saveCatalog(merged)
    } else await set('catalog', merged, db)
    return { catalog: merged, online: true }
  } catch {
    return { catalog: (await get<Catalog>('catalog', db)) ?? SEED, online: false }
  }
}

export async function saveCatalog(catalog: Catalog) {
  await set('catalog', catalog, db)
  await api('/catalog', { method: 'PUT', body: JSON.stringify(catalog), headers: { 'content-type': 'application/json' } })
}

const clean = (s: unknown) =>
  String(Array.isArray(s) ? s[0] : (s ?? ''))
    .replace(/<[^>]+>/g, '')
    .replace(/&([a-z]+);/gi, (m, e: string) => ({ eacute: 'é', egrave: 'è', agrave: 'à', icirc: 'î', ecirc: 'ê', ccedil: 'ç', ocirc: 'ô', amp: '&', rsquo: '’' } as Record<string, string>)[e] ?? m)
    .trim()
const seconds = (l: string) => (String(l).includes(':') ? String(l).split(':').reduce((a, b) => a * 60 + Number(b), 0) : Math.round(Number(l)))

/** Add a LibriVox book from its archive.org address or identifier. */
export async function bookFromArchive(input: string, age = '?'): Promise<Book> {
  const id = input.trim().replace(/^https?:\/\/(www\.)?archive\.org\/(details|download)\//, '').split(/[/?#]/)[0]
  if (!id) throw new Error('Adresse archive.org invalide')
  const meta = await (await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`)).json()
  if (!meta?.files) throw new Error('Livre introuvable sur archive.org')
  const files = (meta.files as { name: string; size: string; length: string; title?: string }[])
    .filter((f) => f.name.endsWith('_64kb.mp3') || (f.name.endsWith('.mp3') && !meta.files.some((g: { name: string }) => g.name.endsWith('_64kb.mp3'))))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (!files.length) throw new Error('Aucun fichier MP3 dans ce livre')
  const chapters: Chapter[] = files.map((f) => ({ title: clean(f.title).replace(/^\d+\s*[a-z]?\s*-\s*/i, '') || f.name, url: `https://archive.org/download/${id}/${encodeURIComponent(f.name)}`, size: Number(f.size), duration: seconds(f.length) }))
  const m = meta.metadata
  let readers: string[] = []
  try {
    readers = (await (await api(`/librivox-readers?id=${encodeURIComponent(id)}&title=${encodeURIComponent(clean(m.title))}`)).json()) as string[]
  } catch {}
  const librivox = String(m.collection ?? '').includes('librivox') || id.includes('librivox')
  return {
    id,
    title: clean(m.title),
    author: clean(Array.isArray(m.creator) ? m.creator.join(', ') : m.creator),
    summary: clean(m.description).slice(0, 220),
    age,
    language: clean(m.language) || 'fr',
    source: { name: librivox ? 'LibriVox' : 'archive.org', url: `https://archive.org/details/${id}`, host: 'archive.org' },
    license: librivox ? 'Domaine public' : clean(m.licenseurl) || 'Voir la page source',
    voice: librivox
      ? { kind: 'human', detail: 'Lecteurs bénévoles LibriVox (enregistrements humains, aucune synthèse)', readers }
      : { kind: 'unknown', detail: 'Type de voix non précisé par la source', readers },
    duration: chapters.reduce((n, c) => n + c.duration, 0),
    downloadSize: chapters.reduce((n, c) => n + c.size, 0),
    chapters,
    addedBy: 'user',
  }
}

/** Local downloads: book id → draft id in the atelier. */
export const downloads = {
  get: (bookId: string) => get<string>(`dl:${bookId}`, db),
  set: (bookId: string, draftId: string) => set(`dl:${bookId}`, draftId, db),
  remove: (bookId: string) => del(`dl:${bookId}`, db),
}

/** Redraw downloaded books made with older image rules. Returns how many were updated. */
export async function migrateDownloads(books?: Book[]): Promise<number> {
  const list = books ?? ((await get<Catalog>('catalog', db)) ?? SEED).books
  const drafts = await store.drafts()
  let n = 0
  for (const book of list) {
    const draftId = await downloads.get(book.id)
    const d = drafts.find((x) => x.id === draftId)
    if (!d || d.imagesVersion === IMAGES_VERSION) continue
    await store.saveDraft({ ...d, pack: await restyle(d.pack, book), updatedAt: Date.now(), bookId: book.id, imagesVersion: IMAGES_VERSION })
    n++
  }
  return n
}
