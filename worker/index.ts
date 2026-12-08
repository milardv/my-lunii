// Cloudflare Worker: serves the app behind an access code and stores the library in Workers KV.
import { LOGIN_PAGE } from './login'

interface Env {
  ASSETS: Fetcher
  LIBRARY: KVNamespace
  ACCESS_CODE: string
  LOGIN_LIMITER?: RateLimit
  ALLOWED_ORIGINS?: string
}

const DAY = 86400
const SESSION_DAYS = 30
const ID = /^[0-9a-f-]{36}$/i
const PUBLIC = /^\/(manifest\.webmanifest|favicon\.svg|logo\.svg|apple-touch-icon\.png|icon-[a-z0-9-]+\.png)$/
const enc = new TextEncoder()

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function hmac(env: Env, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`my-lunii:${env.ACCESS_CODE}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

async function sameSecret(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))))
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}

async function newToken(env: Env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * DAY
  return `${exp}.${await hmac(env, String(exp))}`
}

async function validToken(env: Env, token: string | null | undefined) {
  if (!token) return false
  const [exp, sig] = token.split('.')
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false
  return sameSecret(sig, await hmac(env, exp))
}

function tokenOf(req: Request) {
  const auth = req.headers.get('authorization')
  if (auth?.startsWith('Bearer ')) return auth.slice(7)
  return req.headers.get('cookie')?.match(/(?:^|;\s*)session=([^;]+)/)?.[1]
}

function cors(req: Request, env: Env, res: Response) {
  const origin = req.headers.get('origin')
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (origin && allowed.includes(origin)) {
    res.headers.set('access-control-allow-origin', origin)
    res.headers.set('access-control-allow-headers', 'authorization, content-type, x-title, x-description')
    res.headers.set('access-control-allow-methods', 'GET, PUT, POST, DELETE, OPTIONS')
    res.headers.set('vary', 'origin')
  }
  return res
}

const json = (data: unknown, status = 200) => Response.json(data, { status })
const text = (msg: string, status: number) => new Response(msg, { status })

async function login(req: Request, env: Env) {
  if (!env.ACCESS_CODE) return text('ACCESS_CODE non configuré sur le Worker', 500)
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  if (env.LOGIN_LIMITER && !(await env.LOGIN_LIMITER.limit({ key: ip })).success) return text('Trop de tentatives', 429)
  const { code } = (await req.json().catch(() => ({}))) as { code?: string }
  if (!code || !(await sameSecret(code, env.ACCESS_CODE))) {
    await new Promise((r) => setTimeout(r, 600))
    return text('Code incorrect', 401)
  }
  const token = await newToken(env)
  const res = json({ token })
  res.headers.set('set-cookie', `session=${token}; Path=/; Max-Age=${SESSION_DAYS * DAY}; HttpOnly; Secure; SameSite=Lax`)
  return res
}

// Library stored in Workers KV (free plan): archives are split into chunks of at most 20 MB.
type Meta = { title: string; description: string; size: number; updatedAt: string; version: string; chunks: number; hasCover: boolean }
const CHUNK = 20 * 1024 * 1024

async function getMeta(env: Env, id: string) {
  return env.LIBRARY.get<Meta>(`meta:${id}`, 'json')
}

async function putMeta(env: Env, id: string, meta: Meta) {
  const listed = { title: meta.title.slice(0, 200), description: meta.description.slice(0, 300), size: meta.size, updatedAt: meta.updatedAt, hasCover: meta.hasCover }
  await env.LIBRARY.put(`meta:${id}`, JSON.stringify(meta), { metadata: listed })
}

async function dropChunks(env: Env, id: string, version: string, count: number) {
  for (let i = 1; i <= count; i++) await env.LIBRARY.delete(`chunk:${id}:${version}:${i}`)
}

/** Store a new version of an archive, then remove the previous one. */
async function commit(env: Env, id: string, version: string, chunks: number, size: number, info: { title: string; description: string }) {
  const old = await getMeta(env, id)
  await putMeta(env, id, { ...info, size, updatedAt: new Date().toISOString(), version, chunks, hasCover: old?.hasCover ?? false })
  if (old && old.version !== version) await dropChunks(env, id, old.version, old.chunks)
}

async function readBody(req: Request) {
  const buf = await req.arrayBuffer()
  if (buf.byteLength > CHUNK) throw new RangeError('Morceau trop gros')
  return buf
}

async function library(req: Request, env: Env, parts: string[]) {
  const [id, sub, uploadId, partNo] = parts
  if (!id) {
    const items = []
    let cursor: string | undefined
    do {
      const page = await env.LIBRARY.list<Omit<Meta, 'version' | 'chunks'>>({ prefix: 'meta:', cursor })
      for (const k of page.keys) if (k.metadata) items.push({ id: k.name.slice(5), ...k.metadata })
      cursor = page.list_complete ? undefined : page.cursor
    } while (cursor)
    items.sort((a, b) => a.title.localeCompare(b.title, 'fr'))
    return json(items)
  }
  if (!ID.test(id)) return text('Identifiant invalide', 400)
  const info = () => ({
    title: decodeURIComponent(req.headers.get('x-title') ?? '').slice(0, 200) || id,
    description: decodeURIComponent(req.headers.get('x-description') ?? '').slice(0, 2000),
  })

  if (sub === 'cover') {
    if (req.method === 'PUT') {
      await env.LIBRARY.put(`cover:${id}`, await readBody(req), { metadata: { type: req.headers.get('content-type') ?? 'image/png' } })
      const meta = await getMeta(env, id)
      if (meta && !meta.hasCover) await putMeta(env, id, { ...meta, hasCover: true })
      return text('ok', 200)
    }
    const o = await env.LIBRARY.getWithMetadata<{ type: string }>(`cover:${id}`, 'arrayBuffer')
    if (!o.value) return text('Introuvable', 404)
    return new Response(o.value, { headers: { 'content-type': o.metadata?.type ?? 'image/png', 'cache-control': 'private, max-age=300' } })
  }

  // Uploads in parts: POST → uploadId, PUT part n (≤ 20 MB), POST complete.
  if (sub === 'uploads') {
    if (req.method === 'POST' && !uploadId) return json({ uploadId: crypto.randomUUID().slice(0, 8), partSize: CHUNK })
    if (!uploadId || !/^[0-9a-f]{8}$/.test(uploadId)) return text('Envoi inconnu', 400)
    if (req.method === 'PUT' && partNo && /^\d+$/.test(partNo)) {
      const body = await readBody(req)
      await env.LIBRARY.put(`chunk:${id}:${uploadId}:${partNo}`, body)
      return json({ partNumber: Number(partNo), size: body.byteLength })
    }
    if (req.method === 'POST' && partNo === 'complete') {
      const { parts: done } = (await req.json()) as { parts: { partNumber: number; size: number }[] }
      await commit(env, id, uploadId, done.length, done.reduce((n, p) => n + p.size, 0), info())
      return text('ok', 200)
    }
    return text('Méthode non prise en charge', 405)
  }

  if (req.method === 'GET') {
    const meta = await getMeta(env, id)
    if (!meta) return text('Introuvable', 404)
    let i = 0
    const stream = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        if (++i > meta.chunks) return ctrl.close()
        const v = await env.LIBRARY.get(`chunk:${id}:${meta.version}:${i}`, 'arrayBuffer')
        if (!v) return ctrl.error(new Error(`Morceau ${i} manquant`))
        ctrl.enqueue(new Uint8Array(v))
      },
    })
    return new Response(stream, { headers: { 'content-type': 'application/zip', 'content-length': String(meta.size) } })
  }
  if (req.method === 'PUT') {
    const body = await readBody(req)
    const version = crypto.randomUUID().slice(0, 8)
    await env.LIBRARY.put(`chunk:${id}:${version}:1`, body)
    await commit(env, id, version, 1, body.byteLength, info())
    return text('ok', 200)
  }
  if (req.method === 'DELETE') {
    const meta = await getMeta(env, id)
    if (meta) await dropChunks(env, id, meta.version, meta.chunks)
    await Promise.all([env.LIBRARY.delete(`meta:${id}`), env.LIBRARY.delete(`cover:${id}`)])
    return text('ok', 200)
  }
  return text('Méthode non prise en charge', 405)
}

// Catalogue (metadata and download links only, never audio): a single JSON document.
async function catalog(req: Request, env: Env) {
  if (req.method === 'GET') return new Response((await env.LIBRARY.get('catalog')) ?? 'null', { headers: { 'content-type': 'application/json' } })
  if (req.method === 'PUT') {
    const body = await req.text()
    if (body.length > 5_000_000) return text('Catalogue trop gros', 413)
    const parsed = JSON.parse(body) as { books?: unknown[] }
    if (!Array.isArray(parsed.books)) return text('Catalogue invalide', 400)
    await env.LIBRARY.put('catalog', body)
    return text('ok', 200)
  }
  return text('Méthode non prise en charge', 405)
}

/** Reader names from the LibriVox API (no CORS there, hence the relay). */
async function librivoxReaders(url: URL) {
  const id = url.searchParams.get('id') ?? ''
  const title = (url.searchParams.get('title') ?? '').slice(0, 40)
  if (!id || !title) return json([])
  const res = await fetch(`https://librivox.org/api/feed/audiobooks?title=${encodeURIComponent('^' + title)}&extended=1&format=json`, { headers: { 'user-agent': 'my-lunii' } })
  if (!res.ok) return json([])
  const data = (await res.json()) as { books?: { url_iarchive: string; sections: { readers: { display_name: string }[] }[] }[] }
  const book = data.books?.find((b) => b.url_iarchive.includes(id))
  return json([...new Set(book?.sections.flatMap((s) => s.readers.map((r) => r.display_name)) ?? [])])
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return cors(req, env, new Response(null, { status: 204 }))
      const parts = url.pathname.slice(5).split('/').filter(Boolean)
      let res: Response
      try {
        if (parts[0] === 'login' && req.method === 'POST') res = await login(req, env)
        else if (parts[0] === 'logout') {
          res = text('ok', 200)
          res.headers.set('set-cookie', 'session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax')
        } else if (!(await validToken(env, tokenOf(req)))) res = text('Code requis', 401)
        else if (parts[0] === 'session') res = json({ ok: true })
        else if (parts[0] === 'library') res = await library(req, env, parts.slice(1))
        else if (parts[0] === 'catalog') res = await catalog(req, env)
        else if (parts[0] === 'librivox-readers') res = await librivoxReaders(url)
        else res = text('Introuvable', 404)
      } catch (e) {
        console.error('API error', url.pathname, e)
        res = e instanceof RangeError ? text(e.message, 413) : text('Erreur serveur', 500)
      }
      return cors(req, env, res)
    }
    // Install files must be readable without the code: browsers fetch the manifest without cookies.
    if (PUBLIC.test(url.pathname) || (await validToken(env, tokenOf(req)))) return env.ASSETS.fetch(req)
    if (req.method === 'GET' && (req.headers.get('accept') ?? '').includes('text/html'))
      return new Response(LOGIN_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    return text('Code requis', 401)
  },
} satisfies ExportedHandler<Env>
