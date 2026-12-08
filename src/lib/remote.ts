// Client for the remote library (Cloudflare Worker + KV). Same origin by default.
export type RemoteItem = { id: string; title: string; description: string; size: number; updatedAt: string; hasCover: boolean }

const PART = 20 * 1024 * 1024
const TOKEN = 'my-lunii-token'
const URL_KEY = 'my-lunii-remote'

export const remoteConfig = {
  get base() {
    return (localStorage.getItem(URL_KEY) ?? '').replace(/\/$/, '')
  },
  set base(v: string) {
    localStorage.setItem(URL_KEY, v.trim())
  },
  get token() {
    return localStorage.getItem(TOKEN)
  },
  set token(v: string | null) {
    if (v) localStorage.setItem(TOKEN, v)
    else localStorage.removeItem(TOKEN)
  },
}

export class AuthError extends Error {}

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (remoteConfig.token) headers.set('authorization', `Bearer ${remoteConfig.token}`)
  const res = await fetch(`${remoteConfig.base}/api${path}`, { ...init, headers })
  if (res.status === 401) throw new AuthError('Code requis')
  if (!res.ok) throw new Error((await res.text()) || `Erreur ${res.status}`)
  return res
}

export const remote = {
  async login(code: string) {
    const res = await fetch(`${remoteConfig.base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }), credentials: 'include' })
    if (res.status === 429) throw new Error('Trop d’essais, patiente une minute.')
    if (!res.ok) throw new AuthError('Code incorrect')
    remoteConfig.token = (await res.json()).token
  },
  async check() {
    try {
      await call('/session')
      return true
    } catch {
      return false
    }
  },
  logout() {
    remoteConfig.token = null
    void fetch(`${remoteConfig.base}/api/logout`, { method: 'POST', credentials: 'include' })
  },
  list: async (): Promise<RemoteItem[]> => (await call('/library')).json(),
  download: async (id: string) => (await call(`/library/${id}`)).blob(),
  cover: async (id: string) => (await call(`/library/${id}/cover`)).blob(),
  async upload(id: string, zip: Blob, meta: { title: string; description: string }, cover?: Blob | null, onProgress?: (ratio: number) => void) {
    const headers = { 'x-title': encodeURIComponent(meta.title), 'x-description': encodeURIComponent(meta.description) }
    if (zip.size <= PART) {
      await call(`/library/${id}`, { method: 'PUT', body: zip, headers })
    } else {
      // The library stores at most 20 MB per piece: send big archives in parts.
      const { uploadId } = await (await call(`/library/${id}/uploads`, { method: 'POST', headers })).json()
      const parts = []
      for (let i = 0, n = 1; i < zip.size; i += PART, n++) {
        onProgress?.(i / zip.size)
        parts.push(await (await call(`/library/${id}/uploads/${uploadId}/${n}`, { method: 'PUT', body: zip.slice(i, i + PART) })).json())
      }
      await call(`/library/${id}/uploads/${uploadId}/complete`, { method: 'POST', body: JSON.stringify({ parts }), headers: { ...headers, 'content-type': 'application/json' } })
    }
    onProgress?.(1)
    if (cover) await call(`/library/${id}/cover`, { method: 'PUT', body: cover, headers: { 'content-type': cover.type } })
  },
  remove: async (id: string) => void (await call(`/library/${id}`, { method: 'DELETE' })),
}
