import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ImageOff, Pause, Play, Trash2, X } from 'lucide-react'
import { player, usePlayer } from '../lib/player'

export const EASE_OUT = [0.23, 1, 0.32, 1] as const

export function Modal({ open, onClose, children, wide, label }: { open: boolean; onClose: () => void; children: ReactNode; wide?: boolean; label: string }) {
  const reduce = useReducedMotion()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ duration: 0.2 }}
          onPointerDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className={`modal ${wide ? 'modal-wide' : ''}`}
            initial={reduce ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.96) translateY(8px)' }}
            animate={{ opacity: 1, transform: 'scale(1) translateY(0px)' }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.97) translateY(4px)', transition: { duration: 0.15, ease: EASE_OUT } }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export function ModalHead({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <div className="modal-head">
      <div>
        <h2>{title}</h2>
        {subtitle && <p className="muted" style={{ marginTop: 4, fontSize: 14 }}>{subtitle}</p>}
      </div>
      <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Fermer">
        <X />
      </button>
    </div>
  )
}

/** Press and hold to confirm a destructive action. */
export function HoldButton({ onConfirm, label = 'Supprimer', small = true }: { onConfirm: () => void; label?: string; small?: boolean }) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<number>(0)
  const start = () => {
    setHolding(true)
    timer.current = window.setTimeout(() => {
      setHolding(false)
      onConfirm()
    }, 1200)
  }
  const cancel = () => {
    clearTimeout(timer.current)
    setHolding(false)
  }
  return (
    <button
      className={`btn btn-danger hold ${small ? 'btn-sm' : ''}`}
      data-holding={holding}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && start()}
      onKeyUp={cancel}
      title="Maintenir pour supprimer"
    >
      <Trash2 /> {label}
      <span className="hold-fill" aria-hidden>
        <Trash2 /> Maintenir…
      </span>
    </button>
  )
}

export function Switch({ checked, onChange, title, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="switch" style={disabled ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
      <span className="switch-text">
        <b>{title}</b>
        {hint && <span>{hint}</span>}
      </span>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      <span className="switch-track" />
    </label>
  )
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, value))})` }} />
    </div>
  )
}

export function Cover({ url, alt = '' }: { url: string | null | undefined; alt?: string }) {
  return <div className="cover">{url ? <img key={url} className="cover-fade" src={url} alt={alt} draggable={false} /> : <ImageOff size={22} />}</div>
}

export function PlayButton({ id, name, getBlob, className = 'play' }: { id: string; name: string; getBlob: () => Promise<Blob | null>; className?: string }) {
  const p = usePlayer()
  const on = p.id === id && p.playing
  return (
    <button
      className={`${className} nodrag`}
      data-on={on}
      aria-label={on ? 'Pause' : `Écouter ${name}`}
      onClick={async (e) => {
        e.stopPropagation()
        if (p.id === id) return player.toggle()
        const blob = await getBlob()
        if (blob) void player.play(id, name, blob)
      }}
    >
      {on ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
    </button>
  )
}
