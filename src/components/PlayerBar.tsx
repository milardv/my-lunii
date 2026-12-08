import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Pause, Play, X } from 'lucide-react'
import { audio, player, usePlayer } from '../lib/player'
import { formatTime } from '../lib/display'
import { EASE_OUT } from './ui'

export function PlayerBar() {
  const p = usePlayer()
  const bar = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!p.id) return
    let raf = 0
    const tick = () => {
      const d = audio.duration || 0
      if (bar.current) bar.current.style.transform = `scaleX(${d ? audio.currentTime / d : 0})`
      if (time.current) time.current.textContent = `${formatTime(audio.currentTime)} / ${formatTime(d)}`
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [p.id])
  return (
    <AnimatePresence>
      {p.id && (
        <motion.div
          className="player"
          initial={{ opacity: 0, transform: 'translateY(24px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          exit={{ opacity: 0, transform: 'translateY(24px)', transition: { duration: 0.18 } }}
          transition={{ duration: 0.35, ease: EASE_OUT }}
        >
          <button className="play" onClick={() => player.toggle()} aria-label={p.playing ? 'Pause' : 'Lecture'}>
            {p.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <div className="player-track">
            <div className="row">
              <span className="player-name grow">{p.name}</span>
              <span className="player-time tabular" ref={time} />
            </div>
            <div
              className="player-bar"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                if (audio.duration) audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration
              }}
            >
              <div ref={bar} />
            </div>
          </div>
          <button className="play" onClick={() => player.stop()} aria-label="Fermer le lecteur">
            <X />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
