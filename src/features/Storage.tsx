import { useState } from 'react'
import { AlertTriangle, Pencil } from 'lucide-react'
import { formatSize } from '../lib/display'

export const PACK_COLORS = ['#14857a', '#f2b230', '#e0785a', '#6c8cd5', '#9b6bc9', '#4fae6b', '#d6567f', '#3ea3c2']
export const packColor = (index: number) => PACK_COLORS[index % PACK_COLORS.length]

/** Default capacity: the FAT partition of a Lunii V2 (7.94 GB). Browsers cannot read free space. */
export const DEFAULT_CAPACITY = 7_939_817_472

export type Usage = { total: number; packs: Map<string, number>; other: number }

const pct = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0).replace('.', ',')} %`

export type StorageItem = { id: string; title: string; size: number }

/** Memory gauge: one coloured segment per story, legend synced with hover. */
export function StorageCard({
  items,
  other = 0,
  loaded,
  capacity,
  title = 'Mémoire',
  otherLabel = 'Système et autres fichiers',
  hovered,
  onHover,
  onCapacity,
}: {
  items: StorageItem[]
  other?: number
  loaded: boolean
  capacity: number
  title?: string
  otherLabel?: string
  hovered: string | null
  onHover: (id: string | null) => void
  onCapacity?: (bytes: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const used = items.reduce((n, i) => n + i.size, other)
  const ratio = Math.min(1, used / capacity)
  const level = ratio > 0.95 ? 'full' : ratio > 0.8 ? 'high' : 'ok'
  let offset = 0
  const segments = items.map((it, i) => {
    const seg = { uuid: it.id, title: it.title, size: it.size, color: packColor(i), offset: offset / capacity, share: it.size / capacity }
    offset += it.size
    return seg
  })
  const rest = { offset: offset / capacity, share: other / capacity }

  return (
    <div className="card storage" data-level={level}>
      <div className="storage-head">
        <div>
          <span className="label">{title}</span>
          <div className="storage-big tabular">
            {loaded ? formatSize(Math.max(0, capacity - used)) : '…'} <span>libres</span>
          </div>
        </div>
        <div className="storage-side">
          {level !== 'ok' && (
            <span className={`chip ${level === 'full' ? 'chip-danger' : 'chip-accent'}`}>
              <AlertTriangle /> {level === 'full' ? 'Presque pleine' : 'Bientôt pleine'}
            </span>
          )}
          <span className="tabular muted" style={{ fontSize: 13 }}>
            {formatSize(used)} utilisés · {pct(ratio)}
          </span>
          {!onCapacity ? (
            <span className="tabular muted" style={{ fontSize: 13 }}>sur {formatSize(capacity)}</span>
          ) : editing ? (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                const go = Number(new FormData(e.currentTarget).get('go')?.toString().replace(',', '.'))
                if (go > 0) onCapacity?.(Math.round(go * 1e9))
                setEditing(false)
              }}
            >
              <input name="go" className="input" style={{ width: 90, height: 32 }} defaultValue={(capacity / 1e9).toFixed(2).replace('.', ',')} autoFocus onBlur={(e) => e.currentTarget.form?.requestSubmit()} />
              <span className="muted" style={{ fontSize: 13 }}>Go</span>
            </form>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} title="Les navigateurs ne donnent pas la taille du lecteur : ajuste-la si besoin">
              sur {formatSize(capacity)} <Pencil />
            </button>
          )}
        </div>
      </div>

      <div className="storage-bar" role="img" aria-label={`${pct(ratio)} de la mémoire utilisée`}>
        {segments.map((s) => (
          <div
            key={s.uuid}
            className="storage-seg"
            data-dim={hovered !== null && hovered !== s.uuid}
            style={{ background: s.color, transform: `translateX(${s.offset * 100}%) scaleX(${Math.max(0, s.share)})` }}
            onPointerEnter={() => onHover(s.uuid)}
            onPointerLeave={() => onHover(null)}
            title={`${s.title} · ${formatSize(s.size)}`}
          />
        ))}
        {other > 0 && <div className="storage-seg" data-dim={hovered !== null} style={{ background: '#c9c0b2', transform: `translateX(${rest.offset * 100}%) scaleX(${rest.share})` }} title={`${otherLabel} · ${formatSize(other)}`} />}
      </div>

      <ul className="storage-legend">
        {segments.map((s) => (
          <li key={s.uuid} data-dim={hovered !== null && hovered !== s.uuid} onPointerEnter={() => onHover(s.uuid)} onPointerLeave={() => onHover(null)}>
            <i style={{ background: s.color }} />
            <span className="storage-name">{s.title}</span>
            <span className="tabular muted">{loaded ? formatSize(s.size) : '…'}</span>
          </li>
        ))}
        {loaded && other > 0 && (
          <li data-dim={hovered !== null}>
            <i style={{ background: '#c9c0b2' }} />
            <span className="storage-name">{otherLabel}</span>
            <span className="tabular muted">{formatSize(other)}</span>
          </li>
        )}
      </ul>
    </div>
  )
}

/** Size of one pack: bar relative to the biggest pack, percentage of the whole Lunii. */
export function PackShare({ size, capacity, max, color }: { size: number | undefined; capacity: number; max: number; color: string }) {
  const share = size ? size / capacity : 0
  return (
    <div className="pack-share" title={size ? `${pct(share)} de la Lunii` : undefined}>
      <span className="tabular">{size === undefined ? '…' : formatSize(size)}</span>
      <div className="pack-share-bar">
        <div style={{ background: color, transform: `scaleX(${size && max ? Math.max(0.03, size / max) : 0})` }} />
      </div>
      <span className="tabular muted">{size === undefined ? '' : pct(share)}</span>
    </div>
  )
}
