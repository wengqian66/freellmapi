import { useMemo } from 'react'
import { hubProviderColor, type HubModel } from '@/lib/model-hub'

// Intelligence × speed quadrant. Coordinates are 0–1 routing scores (1 is
// better). Bubble area follows the context window. Quadrant guides sit on the
// median of the points currently in view, so the labels describe this filter
// rather than a fixed 0.5 cut.

const WIDTH = 640
const HEIGHT = 400
const MARGIN = { top: 22, right: 16, bottom: 42, left: 46 }
const PAD = 0.06

export function ScatterPlot({
  rows,
  selectedId,
  hoverId,
  xLabel,
  yLabel,
  quadrants,
  emptyLabel,
  ariaLabel,
  onHover,
  onSelect,
}: {
  rows: readonly HubModel[]
  selectedId: number | null
  hoverId: number | null
  xLabel: string
  yLabel: string
  quadrants: readonly [string, string, string, string]
  emptyLabel: string
  ariaLabel: string
  onHover: (row: HubModel | null, x?: number, y?: number) => void
  onSelect: (row: HubModel) => void
}) {
  const plot = useMemo(() => layout(rows), [rows])
  const innerW = WIDTH - MARGIN.left - MARGIN.right
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={ariaLabel} className="block h-auto w-full">
      <g className="fill-current text-muted-foreground/70">
        {plot.ticks.map(tick => (
          <g key={tick}>
            <line x1={sx(tick, innerW)} x2={sx(tick, innerW)} y1={MARGIN.top} y2={MARGIN.top + innerH} className="stroke-current text-border" strokeDasharray="2 4" />
            <line x1={MARGIN.left} x2={MARGIN.left + innerW} y1={sy(tick, innerH)} y2={sy(tick, innerH)} className="stroke-current text-border" strokeDasharray="2 4" />
            <text x={sx(tick, innerW)} y={MARGIN.top + innerH + 16} textAnchor="middle" fontSize="11" className="tabular-nums">{formatTick(tick)}</text>
            <text x={MARGIN.left - 8} y={sy(tick, innerH) + 4} textAnchor="end" fontSize="11" className="tabular-nums">{formatTick(tick)}</text>
          </g>
        ))}
      </g>
      <g className="stroke-current text-border">
        <line x1={MARGIN.left} x2={MARGIN.left + innerW} y1={MARGIN.top + innerH} y2={MARGIN.top + innerH} />
        <line x1={MARGIN.left} x2={MARGIN.left} y1={MARGIN.top} y2={MARGIN.top + innerH} />
      </g>
      <g className="fill-current text-muted-foreground">
        <text x={MARGIN.left + innerW / 2} y={HEIGHT - 8} textAnchor="middle" fontSize="11">{xLabel}</text>
        <text transform={`translate(14 ${MARGIN.top + innerH / 2}) rotate(-90)`} textAnchor="middle" fontSize="11">{yLabel}</text>
      </g>
      {plot.points.length > 0 && (
        <g className="fill-current text-muted-foreground/80">
          <line x1={sx(plot.medianX, innerW)} x2={sx(plot.medianX, innerW)} y1={MARGIN.top} y2={MARGIN.top + innerH} className="stroke-current text-foreground/30" strokeDasharray="4 4" />
          <line x1={MARGIN.left} x2={MARGIN.left + innerW} y1={sy(plot.medianY, innerH)} y2={sy(plot.medianY, innerH)} className="stroke-current text-foreground/30" strokeDasharray="4 4" />
          <text x={MARGIN.left + 8} y={MARGIN.top + 14} fontSize="11">{quadrants[0]}</text>
          <text x={MARGIN.left + innerW - 8} y={MARGIN.top + 14} textAnchor="end" fontSize="11">{quadrants[1]}</text>
          <text x={MARGIN.left + 8} y={MARGIN.top + innerH - 8} fontSize="11">{quadrants[2]}</text>
          <text x={MARGIN.left + innerW - 8} y={MARGIN.top + innerH - 8} textAnchor="end" fontSize="11">{quadrants[3]}</text>
        </g>
      )}
      {plot.points.map(point => {
        const dim = hoverId !== null && hoverId !== point.row.id
        const selected = selectedId === point.row.id
        return (
          <g
            key={point.row.id}
            role="button"
            tabIndex={0}
            aria-label={point.row.name}
            className={dim ? 'cursor-pointer opacity-20' : 'cursor-pointer'}
            onMouseEnter={event => onHover(point.row, event.clientX, event.clientY)}
            onMouseMove={event => onHover(point.row, event.clientX, event.clientY)}
            onMouseLeave={() => onHover(null)}
            onClick={() => onSelect(point.row)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onSelect(point.row)
              }
            }}
          >
            <circle cx={point.cx} cy={point.cy} r={point.radius} fill={point.color} fillOpacity={0.55} stroke={point.color} strokeWidth={selected ? 2.5 : 1.25} />
            {selected && (
              <circle cx={point.cx} cy={point.cy} r={point.radius + 4} fill="none" stroke={point.color} strokeOpacity={0.45} />
            )}
          </g>
        )
      })}
      {plot.points.length === 0 && (
        <text x={WIDTH / 2} y={HEIGHT / 2} textAnchor="middle" fontSize="12" className="fill-current text-muted-foreground">{emptyLabel}</text>
      )}
    </svg>
  )
}

function sx(value: number, innerW: number): number {
  return MARGIN.left + (PAD + clamp(value) * (1 - 2 * PAD)) * innerW
}

function sy(value: number, innerH: number): number {
  return MARGIN.top + (1 - (PAD + clamp(value) * (1 - 2 * PAD))) * innerH
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function formatTick(value: number): string {
  return String(Number(value.toFixed(2)))
}

function median(values: number[]): number {
  if (!values.length) return 0.5
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function layout(rows: readonly HubModel[]) {
  const innerW = WIDTH - MARGIN.left - MARGIN.right
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom
  const plotted = rows.filter(row => row.speed !== null && row.intelligence !== null)
  const sizes = plotted.map(row => row.context).filter((value): value is number => typeof value === 'number' && value > 0)
  const minLog = sizes.length ? Math.log(Math.min(...sizes)) : 0
  const maxLog = sizes.length ? Math.log(Math.max(...sizes)) : 1
  const radiusOf = (value: number | null) => {
    if (value === null || value <= 0 || maxLog === minLog) return 7
    return 5 + ((Math.log(value) - minLog) / (maxLog - minLog)) * 11
  }
  const seen = new Map<string, number>()
  const points = plotted
    .map(row => ({ row, radius: radiusOf(row.context), color: hubProviderColor(row.platform) }))
    .sort((a, b) => b.radius - a.radius)
    .map(point => {
      const speed = point.row.speed ?? 0
      const intelligence = point.row.intelligence ?? 0
      const key = `${speed.toFixed(3)}|${intelligence.toFixed(3)}`
      const overlap = seen.get(key) ?? 0
      seen.set(key, overlap + 1)
      const offset = overlap === 0 ? 0 : 6 + overlap * 2
      const angle = overlap * 2.4
      return {
        ...point,
        cx: sx(speed, innerW) + Math.cos(angle) * offset,
        cy: sy(intelligence, innerH) + Math.sin(angle) * offset,
      }
    })
  return {
    points,
    ticks: [0, 0.25, 0.5, 0.75, 1],
    medianX: median(plotted.map(row => row.speed ?? 0)),
    medianY: median(plotted.map(row => row.intelligence ?? 0)),
  }
}
