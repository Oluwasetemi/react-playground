import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

const MIN_SPLIT = 20
const MAX_SPLIT = 80

const clamp = (v: number) => Math.min(MAX_SPLIT, Math.max(MIN_SPLIT, v))

function loadSplit(storageKey: string | undefined, fallback: number): number {
  if (!storageKey) return fallback
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw != null) {
      const v = Number(raw)
      if (Number.isFinite(v)) return clamp(v)
    }
  } catch {
    // private mode etc. — ignore
  }
  return fallback
}

export default function SplitPane({
  left,
  right,
  defaultSplit = 50,
  storageKey = 'react-playground-split',
  layout = 'horizontal',
}: {
  left: ReactNode
  right: ReactNode
  defaultSplit?: number
  storageKey?: string | null
  layout?: 'horizontal' | 'vertical'
}) {
  const [split, setSplit] = useState(() => clamp(loadSplit(storageKey ?? undefined, defaultSplit)))
  const [dragging, setDragging] = useState(false)
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 })
  const containerRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const dragState = useRef({ startPos: 0, startSplit: 50, moved: false })
  const splitRef = useRef(split)

  const vertical = layout === 'vertical'

  const persistSplit = useCallback(
    (value: number) => {
      try {
        if (storageKey) localStorage.setItem(storageKey, String(clamp(value)))
      } catch {
        // ignore
      }
    },
    [storageKey],
  )

  const measureForSplit = useCallback(
    (nextSplit: number) => {
      const container = containerRef.current
      if (!container) return
      const w = container.offsetWidth
      const h = container.offsetHeight
      setViewSize(
        vertical
          ? { w, h: Math.round((h * (100 - nextSplit)) / 100) }
          : { w: Math.round((w * (100 - nextSplit)) / 100), h },
      )
    },
    [vertical],
  )

  useEffect(() => {
    splitRef.current = split
  }, [split])

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      const container = containerRef.current
      if (!container) return
      const pos = vertical ? e.clientY : e.clientX
      const total = vertical ? container.offsetHeight : container.offsetWidth
      if (!total) return
      const dp = pos - dragState.current.startPos
      const next = clamp(dragState.current.startSplit + (dp / total) * 100)
      dragState.current.moved = true
      splitRef.current = next
      setSplit(next)
      measureForSplit(next)
    },
    [vertical, measureForSplit],
  )

  const endDrag = useCallback(() => {
    setDragging(false)
    if (dragState.current.moved) {
      persistSplit(splitRef.current)
    }
  }, [persistSplit])

  useEffect(() => {
    if (!dragging) return
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
    }
  }, [dragging, onPointerMove, endDrag])

  const onDraggerPointerDown = (e: React.PointerEvent) => {
    e.preventDefault()
    const current = clamp(splitRef.current)
    dragState.current = {
      startPos: vertical ? e.clientY : e.clientX,
      startSplit: current,
      moved: false,
    }
    measureForSplit(current)
    setDragging(true)
  }

  const onDraggerKeyDown = (e: React.KeyboardEvent) => {
    const decKey = vertical ? 'ArrowUp' : 'ArrowLeft'
    const incKey = vertical ? 'ArrowDown' : 'ArrowRight'
    const step = e.shiftKey ? 10 : 2
    if (e.key !== decKey && e.key !== incKey) return
    e.preventDefault()
    const next = clamp(splitRef.current + (e.key === incKey ? step : -step))
    splitRef.current = next
    setSplit(next)
    persistSplit(next)
  }

  const bound = clamp(split)
  const sizeProp = vertical ? 'height' : 'width'

  return (
    <div
      ref={containerRef}
      className={`split-pane${dragging ? ' dragging' : ''}${vertical ? ' vertical' : ''}`}
    >
      <div className="pane left" style={{ [sizeProp]: `${bound}%` } as React.CSSProperties}>
        {left}
        <div
          className="dragger"
          role="separator"
          tabIndex={0}
          aria-orientation={vertical ? 'horizontal' : 'vertical'}
          aria-label="Resize panes"
          aria-valuemin={MIN_SPLIT}
          aria-valuemax={MAX_SPLIT}
          aria-valuenow={Math.round(bound)}
          onPointerDown={onDraggerPointerDown}
          onKeyDown={onDraggerKeyDown}
        />
      </div>
      <div ref={rightRef} className="pane right" style={{ [sizeProp]: `${100 - bound}%` } as React.CSSProperties}>
        {dragging && (
          <div className="view-size">
            {viewSize.w}px x {viewSize.h}px
          </div>
        )}
        {right}
      </div>
    </div>
  )
}
