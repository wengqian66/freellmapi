import { hubProviderColor, metricCeiling, metricValue, topHubModels, type HubMetric, type HubModel } from '@/lib/model-hub'
import { cn } from '@/lib/utils'

export function RankBars({
  rows,
  metric,
  format,
  hoverId,
  emptyLabel,
  onHover,
  onSelect,
}: {
  rows: readonly HubModel[]
  metric: HubMetric
  format: (value: number) => string
  hoverId: number | null
  emptyLabel: string
  onHover: (row: HubModel | null, x?: number, y?: number) => void
  onSelect: (row: HubModel) => void
}) {
  const ranked = topHubModels(rows, metric, 15)
  const ceiling = metricCeiling(metric, ranked)
  if (!ranked.length) {
    return <p className="px-1 py-8 text-center text-sm text-muted-foreground">{emptyLabel}</p>
  }
  return (
    <div className="flex flex-col gap-1">
      {ranked.map((row, index) => {
        const value = metricValue(row, metric) ?? 0
        const width = Math.max(1.5, (value / ceiling) * 100)
        return (
          <button
            key={row.id}
            type="button"
            className={cn(
              'grid w-full grid-cols-[1.25rem_minmax(0,1.35fr)_minmax(3.5rem,1fr)_2.75rem] items-center gap-2 rounded-md px-1 py-1 text-start hover:bg-muted',
              hoverId === row.id && 'bg-muted',
            )}
            onClick={() => onSelect(row)}
            onMouseEnter={event => onHover(row, event.clientX, event.clientY)}
            onMouseMove={event => onHover(row, event.clientX, event.clientY)}
            onMouseLeave={() => onHover(null)}
          >
            <span className="text-end text-[11px] tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="flex min-w-0 items-center gap-1.5" title={`${row.name} · ${row.platform}`}>
              <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: hubProviderColor(row.platform) }} />
              <span className="truncate text-xs">{row.name}</span>
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full"
                style={{ width: `${width}%`, backgroundColor: hubProviderColor(row.platform) }}
              />
            </span>
            <span className="text-end text-xs tabular-nums text-muted-foreground">{format(value)}</span>
          </button>
        )
      })}
    </div>
  )
}
