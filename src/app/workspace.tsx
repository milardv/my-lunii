// Shared actions: open the editor, install a pack on the Lunii, send a pack to the cloud.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Progress } from '../components/ui'
import { useDevice } from './device'
import { store } from '../lib/store'
import { assetBlob, squareOne, uid, validate, type Pack } from '../lib/pack'
import { exportZip, materialize } from '../lib/studio'
import { remote } from '../lib/remote'
import { rasterize } from '../lib/lunii/bmp'

export type EditorSession = { pack: Pack; draftId: string; readOnly: boolean }

type Ctx = {
  session: EditorSession | null
  openEditor: (pack: Pack, opts?: { readOnly?: boolean; draftId?: string }) => void
  closeEditor: () => void
  install: (pack: Pack) => Promise<boolean>
  upload: (pack: Pack) => Promise<boolean>
}

const WorkspaceContext = createContext<Ctx>(null as unknown as Ctx)
export const useWorkspace = () => useContext(WorkspaceContext)

/** PNG thumbnail of the cover screen, for the cloud library. */
export async function coverPng(pack: Pack): Promise<Blob | null> {
  const blob = await assetBlob(pack, squareOne(pack.story)?.image)
  if (!blob) return null
  const img = await rasterize(blob)
  const c = new OffscreenCanvas(img.width, img.height)
  c.getContext('2d')!.putImageData(img, 0, 0)
  return c.convertToBlob({ type: 'image/png' })
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { device, refresh } = useDevice()
  const [session, setSession] = useState<EditorSession | null>(null)

  const openEditor = useCallback((pack: Pack, opts: { readOnly?: boolean; draftId?: string } = {}) => {
    setSession({ pack, readOnly: !!opts.readOnly, draftId: opts.draftId ?? uid() })
  }, [])

  const install = useCallback(
    async (pack: Pack) => {
      if (!device) {
        toast.error('Branche ta Lunii d’abord', { description: 'Onglet « Ma Lunii » → Connecter.' })
        return false
      }
      const errors = validate(pack).filter((i) => i.level === 'error')
      if (errors.length) {
        toast.error('Histoire incomplète', { description: errors[0].message })
        return false
      }
      const title = pack.story.title
      const id = toast.loading(`Installation de « ${title} »`, { description: <Progress value={0} /> })
      // Closing or reloading the page in the middle of a copy would leave a damaged pack.
      const guard = (e: BeforeUnloadEvent) => e.preventDefault()
      window.addEventListener('beforeunload', guard)
      try {
        const replacing = await device.hasPack(pack.uuid)
        await device.installPack(pack, (step, done, total) =>
          toast.loading(`${step}…`, {
            id,
            description: (
              <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
                <Progress value={total ? done / total : 0} />
                <span className="tabular" style={{ fontSize: 12 }}>{`${done} / ${total}`}</span>
              </div>
            ),
          }),
        )
        const draft = (await store.drafts()).find((d) => d.pack.uuid === pack.uuid)
        await store.saveMeta(pack.uuid, { title, description: pack.story.description, imagesVersion: draft?.imagesVersion, installedAt: Date.now() })
        toast.success(replacing ? `« ${title} » mise à jour` : `« ${title} » est sur la Lunii`, { id, description: 'Copie vérifiée. Avant de débrancher : bouton « Éjecter… » de Ma Lunii, puis ⏏ dans le gestionnaire de fichiers.', duration: 8000 })
        await refresh()
        return true
      } catch (e) {
        console.error('Installation échouée', pack.uuid, e)
        const name = (e as Error).name
        if (name === 'InvalidStateError' || name === 'NoModificationAllowedError')
          toast.error('La Lunii est en lecture seule', {
            id,
            duration: 20000,
            description: 'Son système de fichiers est abîmé (souvent après un débranchement sans éjecter) et l’ordinateur l’a protégé. Répare-le : éjecte, lance « sudo fsck.vfat -a /dev/sdX1 », puis rebranche. Rien n’a été perdu.',
          })
        else toast.error('Installation échouée', { id, description: String((e as Error).message ?? e) })
        await refresh()
        return false
      } finally {
        window.removeEventListener('beforeunload', guard)
      }
    },
    [device, refresh],
  )

  const upload = useCallback(async (pack: Pack) => {
    const title = pack.story.title
    const id = toast.loading(`Envoi de « ${title} » dans la bibliothèque`, { description: <Progress value={0.05} /> })
    try {
      const full = await materialize(pack)
      const cover = await coverPng(full)
      const zip = await exportZip(full, cover)
      await remote.upload(pack.uuid, zip, { title, description: pack.story.description }, cover, (r) =>
        toast.loading(`Envoi de « ${title} »`, { id, description: <Progress value={0.1 + r * 0.9} /> }),
      )
      toast.success(`« ${title} » est dans la bibliothèque`, { id })
      return true
    } catch (e) {
      console.error('Envoi échoué', pack.uuid, e)
      toast.error('Envoi impossible', { id, description: String((e as Error).message ?? e) })
      return false
    }
  }, [])

  return (
    <WorkspaceContext.Provider value={{ session, openEditor, closeEditor: () => {
          setSession(null)
          // The draft may have changed: Ma Lunii recomputes which packs can be updated.
          window.dispatchEvent(new Event('my-lunii:drafts-changed'))
        }, install, upload }}>{children}</WorkspaceContext.Provider>
  )
}
