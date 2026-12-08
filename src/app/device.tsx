// Lunii connection state, shared by the whole app.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { LuniiDevice, NotALuniiError, fsAccessSupported, type DevicePack } from '../lib/lunii/device'
import { store } from '../lib/store'
import { ejectLunii } from '../lib/helper'
import { displayUrl } from '../lib/display'
import { assetBlob, squareOne } from '../lib/pack'

import type { Draft } from '../lib/store'

/** update: newer local copy (e.g. a catalogue book with new images) that can replace the one on the Lunii. */
export type PackInfo = DevicePack & { title: string; cover: string | null; official: boolean; update?: Draft; local?: Draft }
type Status = 'unsupported' | 'idle' | 'reconnect' | 'connected'

type Ctx = {
  status: Status
  device: LuniiDevice | null
  packs: PackInfo[] | null
  connect: () => Promise<void>
  reconnect: () => Promise<void>
  disconnect: () => Promise<void>
  refresh: () => Promise<void>
  rename: (uuid: string, title: string) => Promise<void>
}

const DeviceContext = createContext<Ctx>(null as unknown as Ctx)
export const useDevice = () => useContext(DeviceContext)

type PermissionHandle = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>
}

export const defaultTitle = (uuid: string) => `Histoire ${uuid.replace(/-/g, '').slice(-8).toUpperCase()}`

export function DeviceProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(fsAccessSupported() ? 'idle' : 'unsupported')
  const [device, setDevice] = useState<LuniiDevice | null>(null)
  const [packs, setPacks] = useState<PackInfo[] | null>(null)
  const handle = useRef<PermissionHandle | null>(null)

  const load = useCallback(async (d: LuniiDevice) => {
    const list = await d.listPacks()
    const drafts = await store.drafts()
    const infos = await Promise.all(
      list.map(async (p): Promise<PackInfo> => {
        const meta = await store.meta(p.uuid)
        let cover: string | null = null
        if (p.present) {
          try {
            const pack = await d.readPack(p.uuid, '')
            const blob = await assetBlob(pack, squareOne(pack.story)?.image)
            cover = blob ? await displayUrl(blob) : null
          } catch (e) {
            console.warn('Lecture du pack impossible', p.uuid, e)
          }
        }
        // Newest local copy of this pack (Atelier draft or downloaded book).
        const local = drafts.filter((x) => x.pack.uuid === p.uuid).sort((a, b) => b.updatedAt - a.updatedAt)[0]
        // Install time recorded by the app; else the file date (FAT: 2 s precision, time zone may vary).
        const installed = meta?.installedAt ?? (p.present ? await d.installedAt(p.uuid) : 0)
        const newer = !!local && local.updatedAt > installed + 5000
        const images = !!local?.bookId && (local.imagesVersion ?? 0) > (meta?.imagesVersion ?? 1)
        const update = local && (newer || images) ? local : undefined
        return { ...p, title: meta?.title ?? defaultTitle(p.uuid), cover, official: !meta, update, local }
      }),
    )
    setPacks(infos)
  }, [])

  const open = useCallback(
    async (h: PermissionHandle, quiet = false) => {
      const d = await LuniiDevice.open(h)
      handle.current = h
      await store.saveHandle(h)
      setDevice(d)
      setStatus('connected')
      await load(d)
      if (!quiet) toast.success('Lunii connectée', { description: `Firmware ${d.info.firmware}` })
    },
    [load],
  )

  const connect = useCallback(async () => {
    try {
      const h = (await (window as unknown as { showDirectoryPicker(o: object): Promise<PermissionHandle> }).showDirectoryPicker({ id: 'lunii', mode: 'readwrite' }))
      await open(h)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      toast.error(e instanceof NotALuniiError ? e.message : 'Connexion impossible', { description: e instanceof NotALuniiError ? undefined : String(e) })
    }
  }, [open])

  const reconnect = useCallback(async () => {
    const h = handle.current
    if (!h) return connect()
    try {
      if ((await h.requestPermission({ mode: 'readwrite' })) !== 'granted') return
      await open(h)
    } catch {
      toast.error('Lunii introuvable', { description: 'Vérifie qu’elle est branchée et allumée, puis choisis le lecteur.' })
      await connect()
    }
  }, [connect, open])

  const disconnect = useCallback(async () => {
    setDevice(null)
    setPacks(null)
    setStatus(handle.current ? 'reconnect' : 'idle')
    const id = toast.loading('Éjection de la Lunii…')
    const result = await ejectLunii()
    if (result?.ok) {
      toast.success('Lunii éjectée : tu peux la débrancher', { id, description: result.poweredOff ? 'Sa mémoire est enregistrée et le port USB est coupé. Inutile de passer en plus par ⏏ du gestionnaire de fichiers.' : 'Sa mémoire est enregistrée.' })
      return
    }
    if (result) {
      toast.error('Éjection impossible', { id, description: `${result.message}. Réessaie, ou utilise ⏏ dans le gestionnaire de fichiers.`, duration: 15000 })
      return
    }
    // Helper not installed: a web page cannot unmount a drive by itself.
    toast('Éjecte la Lunii avant de la débrancher', {
      id,
      duration: 30000,
      description: 'Clique sur ⏏ à côté de « LUNII » dans le gestionnaire de fichiers. Pour que ce bouton le fasse tout seul, installe l’assistant : npm run helper:install (dans le dossier my-lunii).',
      action: { label: 'Copier la commande', onClick: () => void navigator.clipboard.writeText('udisksctl unmount -b $(findmnt -no SOURCE -T /media/$USER/LUNII)') },
    })
  }, [])

  const refresh = useCallback(async () => {
    if (device) await load(device)
  }, [device, load])

  const rename = useCallback(async (uuid: string, title: string) => {
    const meta = (await store.meta(uuid)) ?? { title }
    await store.saveMeta(uuid, { ...meta, title })
    setPacks((ps) => ps?.map((p) => (p.uuid === uuid ? { ...p, title, official: false } : p)) ?? null)
  }, [])

  // Local copies changed (e.g. new images): recompute which packs can be updated.
  useEffect(() => {
    if (!device) return
    const onChange = () => void load(device)
    window.addEventListener('my-lunii:drafts-changed', onChange)
    return () => window.removeEventListener('my-lunii:drafts-changed', onChange)
  }, [device, load])

  // Restore the last device on startup.
  useEffect(() => {
    if (status === 'unsupported') return
    void store.handle().then(async (h) => {
      if (!h) return
      handle.current = h as PermissionHandle
      setStatus('reconnect')
      if ((await handle.current.queryPermission({ mode: 'readwrite' })) === 'granted') await open(handle.current, true).catch(() => {})
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Detect unplug while connected, and replug while permission is still granted.
  useEffect(() => {
    const id = window.setInterval(async () => {
      if (device) {
        if (!(await device.alive())) {
          setDevice(null)
          setPacks(null)
          setStatus('reconnect')
          toast('Lunii débranchée', { description: 'Rebranche-la pour continuer.' })
        }
      } else if (handle.current && status === 'reconnect' && !document.hidden) {
        if ((await handle.current.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted') {
          await open(handle.current).catch(() => {})
        }
      }
    }, 2500)
    return () => clearInterval(id)
  }, [device, status, open])

  return <DeviceContext.Provider value={{ status, device, packs, connect, reconnect, disconnect, refresh, rename }}>{children}</DeviceContext.Provider>
}
