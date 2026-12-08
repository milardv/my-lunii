// Local helper (helper/lunii-helper.mjs): ejects the Lunii, which a web page cannot do.
const BASE = 'http://127.0.0.1:47321'

export type EjectResult = { ok: boolean; message: string; poweredOff?: boolean }

async function call(path: string, init?: RequestInit, timeout = 1500) {
  try {
    const res = await fetch(`${BASE}${path}`, { ...init, signal: AbortSignal.timeout(timeout) })
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/** True when the helper is installed and running. */
export const helperAvailable = async () => !!(await call('/status'))

/** null: helper not reachable. */
export async function ejectLunii(): Promise<EjectResult | null> {
  return (await call('/eject', { method: 'POST' }, 20000)) as EjectResult | null
}
