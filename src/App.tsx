import { useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { migrateDownloads } from './catalog/catalog'
import { motion } from 'motion/react'
import { Toaster } from 'sonner'
import { Compass, Library, Palette, Usb } from 'lucide-react'
import { DeviceProvider, useDevice } from './app/device'
import { WorkspaceProvider } from './app/workspace'
import { DeviceView } from './features/DeviceView'
import { LibraryView } from './features/LibraryView'
import { AtelierView } from './features/AtelierView'
import { DiscoverView } from './features/DiscoverView'
import { Editor } from './editor/Editor'
import { PlayerBar } from './components/PlayerBar'

type Tab = 'device' | 'discover' | 'library' | 'atelier'
const TABS: { id: Tab; label: string; icon: typeof Usb }[] = [
  { id: 'device', label: 'Ma Lunii', icon: Usb },
  { id: 'discover', label: 'Découvrir', icon: Compass },
  { id: 'library', label: 'Bibliothèque', icon: Library },
  { id: 'atelier', label: 'Atelier', icon: Palette },
]

const mobileQuery = typeof window !== 'undefined' ? window.matchMedia('(max-width: 720px)') : null
const useMobile = () =>
  useSyncExternalStore(
    (l) => {
      mobileQuery?.addEventListener('change', l)
      return () => mobileQuery?.removeEventListener('change', l)
    },
    () => !!mobileQuery?.matches,
  )

function Shell() {
  const mobile = useMobile()
  const [tab, setTab] = useState<Tab>('device')
  const { status, device, connect, reconnect } = useDevice()
  // Downloaded books made with older image rules are redrawn once, at startup.
  useEffect(() => {
    void migrateDownloads().then((n) => {
      if (!n) return
      toast.success(`Nouvelles images pour ${n} livre${n > 1 ? 's' : ''}`, { description: 'Si déjà installés, utilise « Mettre à jour » dans Ma Lunii.' })
      window.dispatchEvent(new Event('my-lunii:drafts-changed'))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const on = status === 'connected'
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src="/logo.svg" alt="" />
          <span>Ma Lunii</span>
        </div>
        <nav className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" className="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {tab === t.id && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }} />}
              <t.icon />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        {status !== 'unsupported' && (
          <button className="status" onClick={() => (on ? setTab('device') : status === 'reconnect' ? reconnect() : connect())} title={on ? 'Lunii connectée' : 'Connecter la Lunii'}>
            <span className="dot" data-on={on} />
            {on ? device?.name ?? 'Lunii' : 'Non branchée'}
          </button>
        )}
      </header>
      <motion.main key={tab} initial={{ opacity: 0, transform: 'translateY(6px)' }} animate={{ opacity: 1, transform: 'translateY(0px)' }} transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}>
        {tab === 'device' && <DeviceView goLibrary={() => setTab('library')} />}
        {tab === 'discover' && <DiscoverView />}
        {tab === 'library' && <LibraryView />}
        {tab === 'atelier' && <AtelierView />}
      </motion.main>
      <Editor />
      <PlayerBar />
      <Toaster position={mobile ? 'top-center' : 'bottom-right'} richColors closeButton toastOptions={{ style: { borderRadius: 16 } }} />
    </div>
  )
}

export default function App() {
  return (
    <DeviceProvider>
      <WorkspaceProvider>
        <Shell />
      </WorkspaceProvider>
    </DeviceProvider>
  )
}
