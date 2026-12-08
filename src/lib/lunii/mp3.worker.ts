// MP3 encoding off the main thread, so the interface stays smooth during long conversions.
import { encodeMp3 } from './audio'

self.onmessage = (e: MessageEvent<{ id: number; samples: Float32Array; kbps: number }>) => {
  const { id, samples, kbps } = e.data
  const out = encodeMp3(samples, kbps)
  ;(self as unknown as Worker).postMessage({ id, out }, [out.buffer])
}
