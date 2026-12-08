// Local persistence (IndexedDB): device handle, pack names, drafts, settings.
import { createStore, del, get, keys, set } from 'idb-keyval'
import type { Pack } from './pack'

const db = createStore('my-lunii', 'kv')

/** imagesVersion: image rules used by the copy installed on the Lunii (catalogue books). */
export type PackMeta = { title: string; description?: string; cover?: Blob; imagesVersion?: number; installedAt?: number }
/** bookId/imagesVersion: set for books downloaded from the catalogue, to redraw their images when the rules change. */
export type Draft = { id: string; pack: Pack; updatedAt: number; bookId?: string; imagesVersion?: number }

export const store = {
  handle: () => get<FileSystemDirectoryHandle>('device-handle', db),
  saveHandle: (h: FileSystemDirectoryHandle) => set('device-handle', h, db),
  forgetHandle: () => del('device-handle', db),

  capacity: (serial: string) => get<number>(`capacity:${serial}`, db),
  saveCapacity: (serial: string, bytes: number) => set(`capacity:${serial}`, bytes, db),

  meta: (uuid: string) => get<PackMeta>(`meta:${uuid}`, db),
  saveMeta: (uuid: string, meta: PackMeta) => set(`meta:${uuid}`, meta, db),

  async drafts(): Promise<Draft[]> {
    const ks = (await keys(db)).filter((k) => String(k).startsWith('draft:'))
    const all = await Promise.all(ks.map((k) => get<Draft>(k, db)))
    return (all.filter(Boolean) as Draft[]).sort((a, b) => b.updatedAt - a.updatedAt)
  },
  saveDraft: (d: Draft) => set(`draft:${d.id}`, d, db),
  deleteDraft: (id: string) => del(`draft:${id}`, db),
}
