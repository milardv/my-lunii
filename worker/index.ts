// Cloudflare Worker: serves the app behind an access code and stores the library in R2.
import { LOGIN_PAGE } from './login'

interface Env {
  ASSETS: Fetcher
  LIBRARY: R2Bucket
  ACCESS_CODE: string
  LOGIN_LIMITER?: RateLimit
  ALLOWED_ORIGINS?: string
}

const DAY = 86400
const SESSION_DAYS = 30
const ID = /^[0-9a-f-]{36}$/i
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

async function library(req: Request, env: Env, parts: string[]) {
  const [id, sub, uploadId, partNo] = parts
  if (!id) {
    const covers = new Set<string>()
    let cursor: string | undefined
    do {
      const page = await env.LIBRARY.list({ prefix: 'covers/', cursor })
      page.objects.forEach((o) => covers.add(o.key.slice(7)))
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
    const items = []
    do {
      const page = await env.LIBRARY.list({ prefix: 'packs/', cursor, include: ['customMetadata'] })
      for (const o of page.objects) {
        const pid = o.key.slice(6, -4)
        items.push({ id: pid, title: o.customMetadata?.title ?? pid, description: o.customMetadata?.description ?? '', size: o.size, updatedAt: o.uploaded.toISOString(), hasCover: covers.has(pid) })
      }
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
    items.sort((a, b) => a.title.localeCompare(b.title, 'fr'))
    return json(items)
  }
  if (!ID.test(id)) return text('Identifiant invalide', 400)
  const packKey = `packs/${id}.zip`
  const meta = () => ({
    title: decodeURIComponent(req.headers.get('x-title') ?? '').slice(0, 200) || id,
    description: decodeURIComponent(req.headers.get('x-description') ?? '').slice(0, 2000),
  })

  if (sub === 'cover') {
    if (req.method === 'PUT') {
      await env.LIBRARY.put(`covers/${id}`, req.body, { httpMetadata: { contentType: req.headers.get('content-type') ?? 'image/png' } })
      return text('ok', 200)
    }
    const o = await env.LIBRARY.get(`covers/${id}`)
    if (!o) return text('Introuvable', 404)
    return new Response(o.body, { headers: { 'content-type': o.httpMetadata?.contentType ?? 'image/png', 'cache-control': 'private, max-age=300' } })
  }

  // Multipart uploads, for archives larger than the Worker request limit.
  if (sub === 'uploads') {
    if (req.method === 'POST' && !uploadId) {
      const mp = await env.LIBRARY.createMultipartUpload(packKey, { customMetadata: meta(), httpMetadata: { contentType: 'application/zip' } })
      return json({ uploadId: mp.uploadId })
    }
    const mp = env.LIBRARY.resumeMultipartUpload(packKey, uploadId)
    if (req.method === 'PUT' && partNo) return json(await mp.uploadPart(Number(partNo), req.body!))
    if (req.method === 'POST' && partNo === 'complete') {
      await mp.complete(((await req.json()) as { parts: R2UploadedPart[] }).parts)
      return text('ok', 200)
    }
    if (req.method === 'DELETE') {
      await mp.abort()
      return text('ok', 200)
    }
    return text('Méthode non prise en charge', 405)
  }

  if (req.method === 'GET') {
    const o = await env.LIBRARY.get(packKey)
    if (!o) return text('Introuvable', 404)
    return new Response(o.body, { headers: { 'content-type': 'application/zip', 'content-length': String(o.size) } })
  }
  if (req.method === 'PUT') {
    await env.LIBRARY.put(packKey, req.body, { customMetadata: meta(), httpMetadata: { contentType: 'application/zip' } })
    return text('ok', 200)
  }
  if (req.method === 'DELETE') {
    await env.LIBRARY.delete([packKey, `covers/${id}`])
    return text('ok', 200)
  }
  return text('Méthode non prise en charge', 405)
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
        else res = text('Introuvable', 404)
      } catch (e) {
        console.error('API error', url.pathname, e)
        res = text('Erreur serveur', 500)
      }
      return cors(req, env, res)
    }
    if (await validToken(env, tokenOf(req))) return env.ASSETS.fetch(req)
    if (req.method === 'GET' && (req.headers.get('accept') ?? '').includes('text/html'))
      return new Response(LOGIN_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
    return text('Code requis', 401)
  },
} satisfies ExportedHandler<Env>
