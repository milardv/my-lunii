import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { Check, Mic, Pause, Play, RotateCcw } from 'lucide-react'
import { formatTime } from '../lib/display'
import { EASE_OUT } from '../components/ui'

const BARS = 28

/** Microphone recording with a live level meter. */
export function Recorder({ onSave, onCancel }: { onSave: (blob: Blob) => void; onCancel: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'review'>('idle')
  const [blob, setBlob] = useState<Blob | null>(null)
  const [playing, setPlaying] = useState(false)
  const bars = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLDivElement>(null)
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; ctx: AudioContext; raf: number } | null>(null)
  const audio = useRef<HTMLAudioElement>(null)

  const cleanup = () => {
    const r = rec.current
    if (!r) return
    cancelAnimationFrame(r.raf)
    r.stream.getTracks().forEach((t) => t.stop())
    void r.ctx.close()
    rec.current = null
  }
  const reviewUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  useEffect(() => () => void (reviewUrl && URL.revokeObjectURL(reviewUrl)), [reviewUrl])
  useEffect(() => cleanup, [])

  const start = async () => {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch {
      toast.error('Micro inaccessible', { description: 'Autorise le micro dans le navigateur, puis réessaie.' })
      return
    }
    const ctx = new AudioContext()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(analyser)
    const mr = new MediaRecorder(stream)
    const chunks: Blob[] = []
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    mr.onstop = () => {
      const b = new Blob(chunks, { type: mr.mimeType || 'audio/webm' })
      setBlob(b)
      setPhase('review')
    }
    const startedAt = performance.now()
    const data = new Uint8Array(analyser.fftSize)
    const history = new Array(BARS).fill(0.06)
    const tick = () => {
      analyser.getByteTimeDomainData(data)
      let peak = 0
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
      history.push(Math.max(0.06, Math.min(1, peak * 1.8)))
      history.shift()
      const els = bars.current?.children
      if (els) for (let i = 0; i < els.length; i++) (els[i] as HTMLElement).style.transform = `scaleY(${history[i]})`
      if (time.current) time.current.textContent = formatTime((performance.now() - startedAt) / 1000)
      if (rec.current) rec.current.raf = requestAnimationFrame(tick)
    }
    rec.current = { mr, stream, ctx, raf: 0 }
    mr.start()
    setPhase('recording')
    tick()
  }

  const stop = () => {
    rec.current?.mr.stop()
    cleanup()
  }

  return (
    <div className="recorder">
      <AnimatePresence mode="popLayout" initial={false}>
        {phase !== 'review' ? (
          <motion.div key="rec" style={{ display: 'grid', justifyItems: 'center', gap: 12 }} initial={{ opacity: 0, filter: 'blur(2px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, filter: 'blur(2px)' }} transition={{ duration: 0.2, ease: EASE_OUT }}>
            <div className="meter" ref={bars} aria-hidden>
              {Array.from({ length: BARS }, (_, i) => <i key={i} style={{ opacity: phase === 'recording' ? 1 : 0.25 }} />)}
            </div>
            <div className="rec-time" ref={time}>0:00</div>
            <button className="rec-btn" onClick={phase === 'recording' ? stop : start} aria-label={phase === 'recording' ? 'Arrêter' : 'Enregistrer'}>
              {phase === 'recording' ? <span className="rec-square" /> : <Mic />}
            </button>
            <span className="muted" style={{ fontSize: 13 }}>{phase === 'recording' ? 'Parle près du micro… clique pour arrêter' : 'Clique pour commencer'}</span>
            {phase === 'idle' && <button className="btn btn-ghost btn-sm" onClick={onCancel}>Annuler</button>}
          </motion.div>
        ) : (
          <motion.div key="review" style={{ display: 'grid', justifyItems: 'center', gap: 12, width: '100%' }} initial={{ opacity: 0, filter: 'blur(2px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, filter: 'blur(2px)' }} transition={{ duration: 0.2, ease: EASE_OUT }}>
            <audio ref={audio} src={reviewUrl ?? undefined} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
            <button className="rec-btn" style={{ background: 'var(--teal)', boxShadow: '0 8px 24px rgba(20,133,122,.3)' }} onClick={() => (audio.current?.paused ? audio.current.play() : audio.current?.pause())} aria-label="Réécouter">
              {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </button>
            <span className="muted" style={{ fontSize: 13 }}>Réécoute avant de garder</span>
            <div className="row">
              <button className="btn" onClick={() => { setBlob(null); setPhase('idle') }}><RotateCcw /> Recommencer</button>
              <button className="btn btn-primary" onClick={() => blob && onSave(blob)}><Check /> Garder</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
