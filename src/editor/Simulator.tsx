import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, Home, Pause, RotateCcw } from 'lucide-react'
import { assetBlob, squareOne, type Pack, type Transition } from '../lib/pack'
import { displayUrl } from '../lib/display'
import { player } from '../lib/player'
import { Modal, ModalHead } from '../components/ui'

type Cursor = { stage: string; action?: { id: string; index: number } }

/** Plays a pack like the real device: wheel, OK, home and pause buttons. */
export function Simulator({ pack, open, onClose, onStage }: { pack: Pack; open: boolean; onClose: () => void; onStage?: (id: string) => void }) {
  const first = squareOne(pack.story)!
  const [cur, setCur] = useState<Cursor>({ stage: first.uuid })
  const [img, setImg] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const [ended, setEnded] = useState(false)
  const audio = useRef<HTMLAudioElement | null>(null)
  const stage = pack.story.stageNodes.find((s) => s.uuid === cur.stage) ?? first
  const c = stage.controlSettings

  const follow = useCallback(
    (t: Transition) => {
      if (!t) {
        setCur({ stage: first.uuid })
        setEnded(true)
        return
      }
      const a = pack.story.actionNodes.find((x) => x.id === t.actionNode)
      if (!a || !a.options.length) return setCur({ stage: first.uuid })
      const index = Math.min(t.optionIndex, a.options.length - 1)
      setEnded(false)
      setCur({ stage: a.options[index], action: { id: a.id, index } })
    },
    [pack, first.uuid],
  )

  useEffect(() => {
    if (open) {
      player.stop()
      setCur({ stage: first.uuid })
      setEnded(false)
    } else audio.current?.pause()
  }, [open, first.uuid])

  useEffect(() => {
    if (!open) return
    onStage?.(stage.uuid)
    let alive = true
    setPaused(false)
    void assetBlob(pack, stage.image).then(async (b) => alive && setImg(b ? await displayUrl(b) : null))
    audio.current?.pause()
    if (stage.audio) {
      void assetBlob(pack, stage.audio).then((b) => {
        if (!alive || !b) return
        const a = new Audio(URL.createObjectURL(b))
        audio.current = a
        a.onended = () => {
          URL.revokeObjectURL(a.src)
          if (alive && stage.controlSettings.autoplay) follow(stage.okTransition)
        }
        void a.play().catch(() => {})
      })
    } else if (stage.controlSettings.autoplay) {
      const t = setTimeout(() => alive && follow(stage.okTransition), 1200)
      return () => {
        alive = false
        clearTimeout(t)
      }
    }
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cur])

  const wheel = (d: number) => {
    if (!c.wheel || !cur.action) return
    const a = pack.story.actionNodes.find((x) => x.id === cur.action!.id)
    if (!a) return
    const index = (cur.action.index + d + a.options.length) % a.options.length
    setCur({ stage: a.options[index], action: { id: a.id, index } })
  }
  const ok = () => c.ok && follow(stage.okTransition)
  const home = () => {
    if (!c.home && stage.uuid !== first.uuid) return
    if (stage.homeTransition) follow(stage.homeTransition)
    else setCur({ stage: first.uuid })
  }
  const pause = () => {
    if (!c.pause || !audio.current) return
    if (audio.current.paused) void audio.current.play()
    else audio.current.pause()
    setPaused(audio.current.paused)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') wheel(-1)
      else if (e.key === 'ArrowRight') wheel(1)
      else if (e.key === 'Enter') ok()
      else if (e.key === ' ') {
        e.preventDefault()
        pause()
      } else if (e.key.toLowerCase() === 'h') home()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const canWheel = c.wheel && !!cur.action
  return (
    <Modal open={open} onClose={onClose} wide label="Tester l’histoire">
      <ModalHead title="Tester l’histoire" subtitle="Comme sur la Lunii. Clavier : ← → molette, Entrée OK, Espace pause, H maison." onClose={onClose} />
      <div className="sim">
        <div className="sim-device">
          <div className="sim-screen">
            <AnimatePresence initial={false}>
              {img && (
                <motion.img
                  key={img + cur.stage}
                  src={img}
                  alt=""
                  initial={{ opacity: 0, filter: 'blur(2px)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, filter: 'blur(2px)' }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                />
              )}
            </AnimatePresence>
          </div>
          <div className="sim-controls">
            <div className="sim-wheel">
              <button className="sim-small" disabled={!canWheel} onClick={() => wheel(-1)} aria-label="Molette gauche"><ChevronLeft /></button>
              <button className="sim-knob" disabled={!c.ok} onClick={ok} aria-label="OK">OK</button>
              <button className="sim-small" disabled={!canWheel} onClick={() => wheel(1)} aria-label="Molette droite"><ChevronRight /></button>
            </div>
            <div className="sim-row">
              <button className="sim-small" disabled={!c.home && stage.uuid !== first.uuid} onClick={home} aria-label="Maison"><Home /></button>
              <button className="sim-small" disabled={!c.pause} onClick={pause} aria-label="Pause"><Pause /></button>
            </div>
          </div>
        </div>
        <div className="row" style={{ minHeight: 32 }}>
          <span className="chip chip-teal">{stage.name}</span>
          {paused && <span className="chip">En pause</span>}
          {ended && stage.uuid === first.uuid && <span className="chip chip-accent">Fin de l’histoire : retour à la couverture</span>}
          <button className="btn btn-ghost btn-sm" onClick={() => { setEnded(false); setCur({ stage: first.uuid }) }}><RotateCcw /> Recommencer</button>
        </div>
      </div>
    </Modal>
  )
}
