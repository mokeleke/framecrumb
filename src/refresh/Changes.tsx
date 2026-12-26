import { useEffect, useId, useRef, useState } from 'react'
import type { Locale, Step } from '../types'
import { compareChanges, type ChangeMap, type ChangeStatus } from './diff'

export type { ChangeStatus } from './diff'

interface Props {
  before: Step
  after: Step
  locale: Locale
  onStatus?: (status: ChangeStatus) => void
}

export function Changes({ before, after, locale, onStatus }: Props) {
  const id = useId()
  const latest = useRef(onStatus)
  const [result, setResult] = useState<{ before: Step; after: Step; map: ChangeMap }>()
  useEffect(() => {
    latest.current = onStatus
  }, [onStatus])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void compareChanges(before, after, signal).then(
      (map) => {
        if (signal.aborted) return
        setResult({ before, after, map })
        latest.current?.(map.status)
      },
      () => {
        if (!signal.aborted) latest.current?.('error')
      },
    )
    return () => controller.abort()
  }, [before, after])

  // A changed selection must never display the previous pair's overlay,
  // even for a single paint while the next image is decoding.
  if (!result || result.before !== before || result.after !== after || result.map.status !== 'ready')
    return null
  const { regions, masks } = result.map
  const percent = (v: number) => v * 100 + '%'
  return (
    <svg
      role="img"
      aria-label={locale === 'zh' ? '新画面的可见变化区域' : 'Visible changes on the new screen'}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      {masks.length > 0 && (
        <defs>
          <mask id={id} x="0" y="0" width="100%" height="100%" maskUnits="userSpaceOnUse">
            <rect width="100%" height="100%" fill="white" />
            {masks.map(({ x, y, w, h }, i) => (
              <rect
                key={i}
                x={percent(x)}
                y={percent(y)}
                width={percent(w)}
                height={percent(h)}
                fill="black"
              />
            ))}
          </mask>
        </defs>
      )}
      <g mask={masks.length ? `url(#${id})` : undefined}>
        {regions.map(({ x, y, w, h }, i) => {
          const bounds = { x: percent(x), y: percent(y), width: percent(w), height: percent(h), rx: 4 }
          return (
            <g key={i}>
              <rect {...bounds} fill="none" stroke="white" strokeWidth="3.5" strokeOpacity=".94" />
              <rect {...bounds} fill="#ff9026" fillOpacity=".14" stroke="#db371d" strokeWidth="1.8" />
            </g>
          )
        })}
      </g>
    </svg>
  )
}
