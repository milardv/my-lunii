// Single shared audio player, so only one sound plays at a time.
import { useSyncExternalStore } from 'react'

type State = { id: string | null; name: string; playing: boolean }

let state: State = { id: null, name: '', playing: false }
const listeners = new Set<() => void>()
export const audio = typeof Audio !== 'undefined' ? new Audio() : (null as unknown as HTMLAudioElement)
let url: string | null = null
let onEnd: (() => void) | undefined

const emit = (next: Partial<State>) => {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

if (audio) {
  audio.addEventListener('ended', () => {
    emit({ playing: false })
    const cb = onEnd
    onEnd = undefined
    cb?.()
  })
  audio.addEventListener('pause', () => emit({ playing: false }))
  audio.addEventListener('play', () => emit({ playing: true }))
}

export const player = {
  async play(id: string, name: string, blob: Blob, ended?: () => void) {
    if (url) URL.revokeObjectURL(url)
    url = URL.createObjectURL(blob)
    onEnd = ended
    audio.src = url
    emit({ id, name })
    await audio.play().catch(() => emit({ playing: false }))
  },
  toggle() {
    if (!state.id) return
    if (audio.paused) void audio.play()
    else audio.pause()
  },
  stop() {
    onEnd = undefined
    audio.pause()
    emit({ id: null, name: '', playing: false })
  },
  get state() {
    return state
  },
}

export function usePlayer() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
