#!/usr/bin/env node
// Local helper: lets the web app eject the Lunii, which a browser cannot do.
// Listens on 127.0.0.1 only and answers to the app's own origins.
import http from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const PORT = Number(process.env.LUNII_HELPER_PORT ?? 47321)
const ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'https://my-lunii.marseille-tech.workers.dev', ...(process.env.LUNII_HELPER_ORIGINS ?? '').split(',').filter(Boolean)])

/** Lunii partition: label LUNII, or a FAT partition holding .md and .content. */
async function findLunii() {
  const { stdout } = await run('lsblk', ['-J', '-p', '-o', 'NAME,LABEL,FSTYPE,MOUNTPOINT,PKNAME,RM,TRAN'])
  const parts = []
  const walk = (list) => list?.forEach((d) => (parts.push(d), walk(d.children)))
  walk(JSON.parse(stdout).blockdevices)
  const part = parts.find((p) => p.label === 'LUNII' && p.fstype === 'vfat')
  return part ? { device: part.name, disk: part.pkname, mountpoint: part.mountpoint } : null
}

async function eject() {
  const lunii = await findLunii()
  if (!lunii) return { ok: false, status: 404, message: 'Aucune Lunii branchée' }
  await run('sync')
  if (lunii.mountpoint) {
    try {
      await run('udisksctl', ['unmount', '-b', lunii.device])
    } catch (e) {
      const busy = /busy|occupé/i.test(String(e.stderr ?? e))
      return { ok: false, status: 409, message: busy ? 'La Lunii est encore utilisée (fenêtre ou programme ouvert dessus)' : `Démontage impossible : ${String(e.stderr ?? e).trim()}` }
    }
  }
  // Powering off the port is a bonus: the Lunii is already safe once unmounted.
  let poweredOff = false
  if (lunii.disk) {
    try {
      await run('udisksctl', ['power-off', '-b', lunii.disk])
      poweredOff = true
    } catch {}
  }
  return { ok: true, status: 200, message: 'Lunii éjectée', poweredOff }
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin
  const headers = { 'content-type': 'application/json' }
  if (origin) {
    if (!ORIGINS.has(origin)) return res.writeHead(403, headers).end(JSON.stringify({ ok: false, message: 'Origine refusée' }))
    Object.assign(headers, {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      // Chrome "Private Network Access": a public site calling localhost.
      'access-control-allow-private-network': 'true',
      vary: 'origin',
    })
  }
  if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
  try {
    if (req.method === 'GET' && req.url === '/status') {
      const lunii = await findLunii()
      return res.writeHead(200, headers).end(JSON.stringify({ ok: true, version: 1, lunii }))
    }
    if (req.method === 'POST' && req.url === '/eject') {
      const r = await eject()
      console.log(new Date().toISOString(), 'eject', r.message)
      return res.writeHead(r.status, headers).end(JSON.stringify(r))
    }
    res.writeHead(404, headers).end(JSON.stringify({ ok: false, message: 'Introuvable' }))
  } catch (e) {
    console.error('helper error', e)
    res.writeHead(500, headers).end(JSON.stringify({ ok: false, message: String(e) }))
  }
})

server.listen(PORT, '127.0.0.1', () => console.log(`Assistant Lunii prêt sur http://127.0.0.1:${PORT}`))
