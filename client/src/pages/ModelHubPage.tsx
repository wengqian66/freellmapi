import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Loader2, RefreshCw, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { ModelDrawer, ModelTestFeedback, StatusBadge } from '@/components/model-hub/model-drawer'
import { ProfileBadge, ProfileFilterBar } from '@/components/model-hub/profile-bar'
import { RankBars } from '@/components/model-hub/rank-bars'
import { ScatterPlot } from '@/components/model-hub/scatter-plot'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SortableHeader } from '@/components/sortable-header'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import {
  buildModelHub,
  filterHubModels,
  formatHubInt,
  formatHubMs,
  formatHubPercent,
  hubProviderColor,
  modelsInScope,
  providerChips,
  sortHubModels,
  statusLabelKey,
  toggleProviderFilter,
  type HubAnalyticsInput,
  type HubCatalogRow,
  type HubMetric,
  type HubModel,
  type HubScope,
  type HubSortKey,
} from '@/lib/model-hub'
import { type RateLimitUsageData, type RoutingData } from '@/lib/routing'
import {
  modelHubTestViewFromBody,
  modelHubTestViewFromError,
  modelTestStartDecision,
  MODEL_TEST_MIN_INTERVAL_MS,
  type ModelHubTestRun,
} from '@/lib/model-hub-test'
import { hubProfileViews, profilesForModel, type HubProfileRecord } from '@/lib/model-hub-profiles'
import { nowMs } from '@/lib/test-models'
import { toast } from '@/lib/toast'
import type { SortState } from '@/lib/table-sort'
import { cn } from '@/lib/utils'
import type { ApiKey } from '../../../shared/types'

const METRICS: HubMetric[] = ['score', 'intelligence', 'speed', 'reliability', 'context']
const CTX_OPTIONS = [0, 32_000, 128_000, 1_000_000] as const

const METRIC_LABEL: Record<HubMetric, string> = {
  score: 'modelHub.metricScore',
  intelligence: 'modelHub.metricIntelligence',
  speed: 'modelHub.metricSpeed',
  reliability: 'modelHub.metricReliability',
  context: 'modelHub.metricContext',
}

export default function ModelHubPage() {
  const { t, locale } = useI18n()
  const queryClient = useQueryClient()
  const keysQ = useQuery<ApiKey[]>({
    queryKey: ['keys'],
    queryFn: () => apiFetch('/api/keys'),
  })
  const catalogQ = useQuery<HubCatalogRow[]>({
    queryKey: ['fallback'],
    queryFn: () => apiFetch('/api/fallback'),
  })
  const routingQ = useQuery<RoutingData>({
    queryKey: ['fallback', 'routing'],
    queryFn: () => apiFetch('/api/fallback/routing'),
  })
  const analyticsQ = useQuery<HubAnalyticsInput[]>({
    queryKey: ['analytics', 'by-model', '30d'],
    queryFn: () => apiFetch('/api/analytics/by-model?range=30d'),
  })
  const rateQ = useQuery<RateLimitUsageData>({
    queryKey: ['fallback', 'rate-limit-usage'],
    queryFn: () => apiFetch('/api/fallback/rate-limit-usage'),
  })
  const profilesQ = useQuery<HubProfileRecord[]>({
    queryKey: ['profiles'],
    queryFn: () => apiFetch('/api/profiles'),
  })

  const [scope, setScope] = useState<HubScope>('configured')
  const [providers, setProviders] = useState<string[] | null>(null)
  const [vision, setVision] = useState(false)
  const [tools, setTools] = useState(false)
  const [hideSafety, setHideSafety] = useState(true)
  const [ctx, setCtx] = useState(0)
  const [search, setSearch] = useState('')
  const [profileId, setProfileId] = useState<number | null>(null)
  const [metric, setMetric] = useState<HubMetric>('score')
  const [sort, setSort] = useState<{ column: HubSortKey; direction: 'asc' | 'desc' }>({ column: 'score', direction: 'desc' })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [hoverId, setHoverId] = useState<number | null>(null)
  const [tip, setTip] = useState<{ row: HubModel; x: number; y: number } | null>(null)
  const [tests, setTests] = useState<Record<number, ModelHubTestRun>>({})
  const [profileTests, setProfileTests] = useState<Record<number, ModelHubTestRun>>({})
  const inFlight = useRef(new Set<number>())
  const testedAt = useRef(new Map<number, number>())
  const profileInFlight = useRef(new Set<number>())
  const profileTestedAt = useRef(new Map<number, number>())

  const snapshot = useMemo(() => buildModelHub({
    keys: keysQ.data,
    catalog: catalogQ.data,
    scores: routingQ.data?.scores,
    analytics: analyticsQ.data,
    rateLimits: rateQ.data?.rows,
  }), [keysQ.data, catalogQ.data, routingQ.data, analyticsQ.data, rateQ.data])

  const profileViews = useMemo(() => hubProfileViews(profilesQ.data), [profilesQ.data])
  const selectedProfile = profileId == null ? null : profileViews.find(profile => profile.id === profileId) ?? null
  const profileModelIds = useMemo(
    () => selectedProfile ? new Set(selectedProfile.enabledModelIds) : null,
    [selectedProfile],
  )

  const scoped = useMemo(() => modelsInScope(snapshot.rows, scope), [snapshot.rows, scope])
  const chips = useMemo(() => providerChips(scoped), [scoped])
  const visible = useMemo(() => filterHubModels(snapshot.rows, {
    scope, providers, vision, tools, hideSafety, ctx, search, profileModelIds,
  }), [snapshot.rows, scope, providers, vision, tools, hideSafety, ctx, search, profileModelIds])
  const sorted = useMemo(() => sortHubModels(visible, sort.column, sort.direction), [visible, sort])
  const selected = snapshot.rows.find(row => row.id === selectedId) ?? null
  const closeDrawer = useCallback(() => setSelectedId(null), [])

  const loading = !keysQ.data || !catalogQ.data
  const failed = loading && (keysQ.isError || catalogQ.isError)
  const refreshing = keysQ.isFetching || catalogQ.isFetching || routingQ.isFetching || analyticsQ.isFetching || rateQ.isFetching || profilesQ.isFetching
  const updatedAt = Math.max(keysQ.dataUpdatedAt, catalogQ.dataUpdatedAt, routingQ.dataUpdatedAt, analyticsQ.dataUpdatedAt, rateQ.dataUpdatedAt, profilesQ.dataUpdatedAt)

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['keys'] })
    void queryClient.invalidateQueries({ queryKey: ['fallback'] })
    void queryClient.invalidateQueries({ queryKey: ['analytics', 'by-model', '30d'] })
    void queryClient.invalidateQueries({ queryKey: ['profiles'] })
  }

  function resetFilters() {
    setProviders(null)
    setVision(false)
    setTools(false)
    setHideSafety(true)
    setCtx(0)
    setSearch('')
    setProfileId(null)
  }

  function toggleSort(column: HubSortKey) {
    setSort(current => {
      if (current.column === column) {
        return { column, direction: current.direction === 'desc' ? 'asc' : 'desc' }
      }
      const ascFirst = column === 'name' || column === 'latency'
      return { column, direction: ascFirst ? 'asc' : 'desc' }
    })
  }

  const hover = useCallback((row: HubModel | null, x?: number, y?: number) => {
    setHoverId(row?.id ?? null)
    setTip(row && x !== undefined && y !== undefined ? { row, x, y } : null)
  }, [])

  useEffect(() => {
    const clear = () => hover(null)
    window.addEventListener('scroll', clear, true)
    return () => window.removeEventListener('scroll', clear, true)
  }, [hover])

  const open = useCallback((row: HubModel) => {
    setTip(null)
    setSelectedId(row.id)
  }, [])

  async function copyPinned(row: HubModel) {
    const copied = await copyText(row.pinned)
    if (copied) toast.success(t('modelHub.copied', { value: row.pinned }))
    else toast.error(t('modelHub.copyFailed'))
  }

  function runTest(row: HubModel) {
    const decision = modelTestStartDecision({
      inFlight: inFlight.current.has(row.id),
      lastStartedAt: testedAt.current.get(row.id) ?? null,
      now: nowMs(),
      minIntervalMs: MODEL_TEST_MIN_INTERVAL_MS,
    })
    if (decision.action === 'ignore') return
    if (decision.action === 'wait') {
      setTests(prev => ({
        ...prev,
        [row.id]: { phase: 'idle', view: { kind: 'wait', seconds: decision.seconds } },
      }))
      return
    }
    const startedAt = nowMs()
    inFlight.current.add(row.id)
    testedAt.current.set(row.id, startedAt)
    setTests(prev => ({ ...prev, [row.id]: { phase: 'loading', view: null } }))
    void (async () => {
      try {
        const body = await apiFetch<unknown>(`/api/models/${row.id}/test`, { method: 'POST' })
        setTests(prev => ({ ...prev, [row.id]: { phase: 'idle', view: modelHubTestViewFromBody(body) } }))
      } catch (err) {
        setTests(prev => ({ ...prev, [row.id]: { phase: 'idle', view: modelHubTestViewFromError(err) } }))
      } finally {
        inFlight.current.delete(row.id)
      }
    })()
  }

  function runProfileTest(profile: { id: number }) {
    const decision = modelTestStartDecision({
      inFlight: profileInFlight.current.has(profile.id),
      lastStartedAt: profileTestedAt.current.get(profile.id) ?? null,
      now: nowMs(),
      minIntervalMs: MODEL_TEST_MIN_INTERVAL_MS,
    })
    if (decision.action === 'ignore') return
    if (decision.action === 'wait') {
      setProfileTests(prev => ({
        ...prev,
        [profile.id]: { phase: 'idle', view: { kind: 'wait', seconds: decision.seconds } },
      }))
      return
    }
    const startedAt = nowMs()
    profileInFlight.current.add(profile.id)
    profileTestedAt.current.set(profile.id, startedAt)
    setProfileTests(prev => ({ ...prev, [profile.id]: { phase: 'loading', view: null } }))
    void (async () => {
      try {
        const body = await apiFetch<unknown>(`/api/profiles/${profile.id}/test`, { method: 'POST' })
        setProfileTests(prev => ({ ...prev, [profile.id]: { phase: 'idle', view: modelHubTestViewFromBody(body) } }))
      } catch (err) {
        setProfileTests(prev => ({ ...prev, [profile.id]: { phase: 'idle', view: modelHubTestViewFromError(err) } }))
      } finally {
        profileInFlight.current.delete(profile.id)
      }
    })()
  }

  const sortState: SortState<HubSortKey> = sort
  const legendPlatforms = [...new Set(visible.map(row => row.platform))]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('modelHub.title')}
        description={t('modelHub.description')}
        divider={false}
        actions={
          <>
            <Badge variant="secondary">{t('modelHub.readOnly')}</Badge>
            {updatedAt > 0 && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {t('modelHub.updatedAt', { time: new Date(updatedAt).toLocaleTimeString(locale, { hour12: false }) })}
              </span>
            )}
            <Button type="button" variant="outline" size="sm" onClick={refresh} disabled={refreshing && loading}>
              {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {t('modelHub.refresh')}
            </Button>
          </>
        }
      />

      {failed ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
          <CircleAlert className="size-6 text-destructive" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium">{t('modelHub.loadFailedTitle')}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t('modelHub.loadFailedDescription')}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={refresh}>
            {t('errors.tryAgain')}
          </Button>
        </div>
      ) : loading ? (
        <HubSkeleton />
      ) : (
        <>
          <ProfileFilterBar
            profiles={profileViews}
            selectedId={selectedProfile?.id ?? null}
            tests={profileTests}
            onSelect={setProfileId}
            onTest={runProfileTest}
          />
          <section aria-label={t('modelHub.title')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi
              label={t('modelHub.kpiHealthy')}
              value={`${snapshot.kpis.healthyProviders} / ${snapshot.kpis.configuredProviders}`}
              sub={snapshot.kpis.providerNames.length ? snapshot.kpis.providerNames.join(' · ') : t('modelHub.kpiNoKeys')}
            />
            <Kpi
              label={t('modelHub.kpiUsable')}
              value={String(snapshot.kpis.usableModels)}
              sub={t('modelHub.kpiUsableSub')}
            />
            <Kpi
              label={t('modelHub.kpiBest')}
              value={snapshot.kpis.best?.name ?? '—'}
              sub={snapshot.kpis.best ? `${snapshot.kpis.best.pinned} · ${formatHubPercent(snapshot.kpis.best.score)}` : t('modelHub.kpiNoScore')}
              compact
              onClick={snapshot.kpis.best ? () => open(snapshot.kpis.best as HubModel) : undefined}
            />
            <Kpi
              label={t('modelHub.kpiFastest')}
              value={snapshot.kpis.fastest?.platform ?? '—'}
              sub={snapshot.kpis.fastest ? t('modelHub.kpiFastestSub', { latency: formatHubMs(snapshot.kpis.fastest.avgMs) }) : t('modelHub.kpiNoLatency')}
            />
            <Kpi
              label={t('modelHub.kpiAlerts')}
              value={String(snapshot.kpis.alerts.length)}
              sub={alertSummary(snapshot.kpis.alerts, t, locale)}
              warn={snapshot.kpis.alerts.length > 0}
            />
          </section>

          <Card>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl
                  ariaLabel={t('modelHub.scopeLabel')}
                  value={scope}
                  onValueChange={value => { setScope(value); setProviders(null) }}
                  options={[
                    { value: 'configured', label: t('modelHub.scopeConfigured') },
                    { value: 'all', label: t('modelHub.scopeAll') },
                  ]}
                />
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('modelHub.scopeLabel')}>
                  {chips.map(chip => {
                    const explicit = providers !== null && providers.includes(chip.platform)
                    const included = providers === null || explicit
                    return (
                      <button
                        key={chip.platform}
                        type="button"
                        title={chip.keyless ? t('modelHub.providerKeyless') : t('modelHub.providerConfigured')}
                        aria-pressed={included}
                        onClick={event => setProviders(current => toggleProviderFilter(current, chip.platform, event.shiftKey || event.metaKey || event.ctrlKey))}
                        className={cn(
                          'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground',
                          explicit && 'border-foreground/30 bg-muted text-foreground',
                          !included && 'opacity-45',
                        )}
                      >
                        <span className="size-1.5 rounded-full" style={{ backgroundColor: hubProviderColor(chip.platform) }} />
                        {chip.platform}
                        {chip.keyless && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">{t('modelHub.keyless')}</span>}
                        <span className="tabular-nums text-[11px] text-muted-foreground">{chip.count}</span>
                      </button>
                    )
                  })}
                </div>
                <div className="relative ms-auto w-full sm:w-60">
                  <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder={t('modelHub.searchPlaceholder')}
                    aria-label={t('modelHub.searchPlaceholder')}
                    className="ps-8"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <FilterToggle pressed={vision} onClick={() => setVision(value => !value)}>{t('modelHub.vision')}</FilterToggle>
                <FilterToggle pressed={tools} onClick={() => setTools(value => !value)}>{t('modelHub.tools')}</FilterToggle>
                <FilterToggle pressed={hideSafety} onClick={() => setHideSafety(value => !value)}>{t('modelHub.hideSafety')}</FilterToggle>
                <SegmentedControl
                  ariaLabel={t('modelHub.contextLabel')}
                  value={String(ctx)}
                  onValueChange={value => setCtx(Number(value))}
                  options={CTX_OPTIONS.map(option => ({
                    value: String(option),
                    label: option === 0 ? t('modelHub.contextAll') : option === 1_000_000 ? '1M+' : `${option / 1000}K+`,
                  }))}
                />
                <span className="ms-auto text-xs tabular-nums text-muted-foreground">
                  {t('modelHub.resultCount', { shown: visible.length, total: scoped.length })}
                </span>
                <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={resetFilters}>
                  {t('modelHub.reset')}
                </button>
              </div>
            </CardContent>
          </Card>

          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle>{t('modelHub.scatterTitle')}</CardTitle>
                    <CardDescription>{t('modelHub.scatterSubtitle')}</CardDescription>
                  </div>
                  <div className="flex flex-wrap justify-end gap-x-3 gap-y-1">
                    {legendPlatforms.map(platform => (
                      <span key={platform} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="size-1.5 rounded-full" style={{ backgroundColor: hubProviderColor(platform) }} />
                        {platform}
                      </span>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent dir="ltr">
                <ScatterPlot
                  rows={visible}
                  selectedId={selectedId}
                  hoverId={hoverId}
                  xLabel={t('modelHub.scatterX')}
                  yLabel={t('modelHub.scatterY')}
                  quadrants={[
                    t('modelHub.quadrantSmartSlow'),
                    t('modelHub.quadrantAllRound'),
                    t('modelHub.quadrantLight'),
                    t('modelHub.quadrantFast'),
                  ]}
                  emptyLabel={t('modelHub.scatterEmpty')}
                  ariaLabel={t('modelHub.scatterAria')}
                  onHover={hover}
                  onSelect={open}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t('modelHub.barsTitle')}</CardTitle>
                <CardDescription>{t('modelHub.barsSubtitle')}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <SegmentedControl
                  ariaLabel={t('modelHub.metricLabel')}
                  value={metric}
                  onValueChange={setMetric}
                  options={METRICS.map(item => ({ value: item, label: t(METRIC_LABEL[item]) }))}
                />
                <RankBars
                  rows={visible}
                  metric={metric}
                  format={value => metric === 'context' ? formatHubInt(value) : formatHubPercent(value)}
                  hoverId={hoverId}
                  emptyLabel={t('modelHub.barsEmpty')}
                  onHover={hover}
                  onSelect={open}
                />
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>{t('modelHub.tableTitle')}</CardTitle>
              <CardDescription>{t('modelHub.tableSubtitle')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              {sorted.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {t('modelHub.empty')}{' '}
                  <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={resetFilters}>{t('modelHub.reset')}</button>
                </p>
              ) : (
                <Table aria-label={t('modelHub.tableTitle')}>
                  <TableHeader>
                    <TableRow>
                      <SortableHeader column="name" label={t('modelHub.colModel')} className="sticky start-0 z-20 w-64 border-e bg-card shadow-[4px_0_8px_-6px_rgba(0,0,0,0.35)]" sort={sortState} onToggle={toggleSort} />
                      <TableHead>{t('modelHub.colStatus')}</TableHead>
                      <TableHead>{t('modelHub.colCapabilities')}</TableHead>
                      <SortableHeader column="score" label={t('modelHub.colScore')} align="right" sort={sortState} onToggle={toggleSort} />
                      <SortableHeader column="intelligence" label={t('modelHub.colIntelligence')} align="right" sort={sortState} onToggle={toggleSort} />
                      <SortableHeader column="speed" label={t('modelHub.colSpeed')} align="right" sort={sortState} onToggle={toggleSort} />
                      <SortableHeader column="reliability" label={t('modelHub.colReliability')} align="right" sort={sortState} onToggle={toggleSort} />
                      <SortableHeader column="context" label={t('modelHub.colContext')} align="right" sort={sortState} onToggle={toggleSort} />
                      <SortableHeader column="latency" label={t('modelHub.colLatency')} align="right" sort={sortState} onToggle={toggleSort} />
                      <SortableHeader column="success" label={t('modelHub.colSuccess')} align="right" sort={sortState} onToggle={toggleSort} />
                      <TableHead className="text-right">{t('modelHub.colLimits')}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sorted.map(row => (
                      <TableRow
                        key={row.id}
                        data-state={selectedId === row.id ? 'selected' : undefined}
                        className={cn('group cursor-pointer', (!row.enabled || row.retired) && 'opacity-60', hoverId === row.id && 'bg-muted/60')}
                        onClick={() => open(row)}
                        onMouseEnter={() => setHoverId(row.id)}
                        onMouseLeave={() => setHoverId(current => current === row.id ? null : current)}
                      >
                        <TableCell className={cn('sticky start-0 z-10 w-64 border-e bg-card shadow-[4px_0_8px_-6px_rgba(0,0,0,0.35)] group-hover:bg-muted/50 group-data-[state=selected]:bg-muted', hoverId === row.id && 'bg-muted/60')}>
                          <div className="flex w-56 flex-col">
                            <span className="truncate font-medium" title={row.name}>{row.name}</span>
                            <span className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span className="size-1.5 rounded-full" style={{ backgroundColor: hubProviderColor(row.platform) }} />
                              {row.platform}{row.keyless ? ` · ${t('modelHub.keyless')}` : ''}
                            </span>
                            <span className="truncate font-mono text-[11px] text-muted-foreground" title={row.pinned}>{row.pinned}</span>
                            <ProfileBadges modelId={row.id} profiles={profileViews} />
                          </div>
                        </TableCell>
                        <TableCell><StatusBadge status={row.status} label={t(statusLabelKey(row.status))} /></TableCell>
                        <TableCell>
                          <span className="inline-flex gap-1">
                            {row.vision && <Cap>{t('modelHub.capVision')}</Cap>}
                            {row.tools && <Cap>{t('modelHub.capTools')}</Cap>}
                            {row.reasoningEfforts && <Cap>{t('modelHub.capReasoning')}</Cap>}
                            {!row.vision && !row.tools && !row.reasoningEfforts && <span className="text-muted-foreground">—</span>}
                          </span>
                        </TableCell>
                        <TableCell className="text-end"><Meter value={row.score} /></TableCell>
                        <TableCell className="text-end"><Meter value={row.intelligence} /></TableCell>
                        <TableCell className="text-end"><Meter value={row.speed} /></TableCell>
                        <TableCell className="text-end"><Meter value={row.reliability} /></TableCell>
                        <TableCell className="text-end tabular-nums">{formatHubInt(row.context)}</TableCell>
                        <TableCell className="text-end tabular-nums">{formatHubMs(row.latency)}</TableCell>
                        <TableCell className="text-end tabular-nums">
                          {row.successRate !== null && row.requests ? t('modelHub.requestsCount', { rate: row.successRate, count: row.requests }) : '—'}
                        </TableCell>
                        <TableCell className="text-end tabular-nums text-muted-foreground">{limitText(row, t)}</TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                data-copy={row.pinned}
                                title={t('modelHub.copyTitle', { id: row.pinned })}
                                onClick={event => { event.stopPropagation(); void copyPinned(row) }}
                              >
                                {t('modelHub.copy')}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                data-test={row.id}
                                aria-label={t('modelHub.testAria', { name: row.name })}
                                aria-busy={tests[row.id]?.phase === 'loading' || undefined}
                                disabled={tests[row.id]?.phase === 'loading'}
                                title={t('modelHub.testAria', { name: row.name })}
                                onClick={event => { event.stopPropagation(); runTest(row) }}
                              >
                                {tests[row.id]?.phase === 'loading' ? <Loader2 className="animate-spin" /> : null}
                                {tests[row.id]?.phase === 'loading' ? t('modelHub.testing') : t('modelHub.test')}
                              </Button>
                            </div>
                            <ModelTestFeedback run={tests[row.id]} compact />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <p className="text-xs leading-relaxed text-muted-foreground">{t('modelHub.footer')}</p>
        </>
      )}

      {selected && (
        <ModelDrawer
          model={selected}
          testRun={tests[selected.id]}
          profiles={profilesForModel(selected.id, profileViews)}
          onTest={runTest}
          onClose={closeDrawer}
        />
      )}
      {tip && <HubTooltip row={tip.row} profiles={profilesForModel(tip.row.id, profileViews)} x={tip.x} y={tip.y} />}
    </div>
  )
}

function alertSummary(
  alerts: readonly HubModel[],
  t: (key: string, vars?: Record<string, string | number>) => string,
  locale: string,
): string {
  if (!alerts.length) return t('modelHub.kpiNoAlerts')
  const list = alerts.slice(0, 3).map(row => `${row.name} (${t(statusLabelKey(row.status))})`).join(locale.startsWith('zh') ? '、' : ', ')
  if (alerts.length <= 3) return list
  return t('modelHub.kpiAlertsMore', { list, count: alerts.length - 3 })
}

function limitText(row: HubModel, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const parts: string[] = []
  if (row.rpm !== null) parts.push(t('modelHub.perMin', { count: row.rpm }))
  if (row.rpd !== null) parts.push(t('modelHub.perDay', { count: formatHubInt(row.rpd) }))
  return parts.length ? parts.join(' · ') : '—'
}

function Kpi({ label, value, sub, compact, warn, onClick }: {
  label: string
  value: string
  sub: string
  compact?: boolean
  warn?: boolean
  onClick?: () => void
}) {
  return (
    <Card
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onClick()
        }
      } : undefined}
      className={cn('gap-1.5 py-3.5', onClick && 'cursor-pointer transition-colors hover:bg-muted/40')}
    >
      <CardHeader className="gap-0">
        <CardDescription>{label}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <div className={cn('font-semibold tracking-tight tabular-nums', compact ? 'line-clamp-2 text-base leading-snug' : 'text-2xl', warn && 'text-amber-600 dark:text-amber-400')}>
          {value}
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  )
}

function FilterToggle({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center rounded-full border px-3 text-xs transition-colors',
        pressed ? 'border-foreground bg-foreground font-medium text-background' : 'border-border text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

function ProfileBadges({ modelId, profiles }: { modelId: number; profiles: ReturnType<typeof hubProfileViews> }) {
  const badges = profilesForModel(modelId, profiles)
  if (badges.length === 0) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {badges.map(profile => <ProfileBadge key={profile.id} profile={profile} />)}
    </span>
  )
}

function Meter({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>
  const width = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="h-1 w-8 overflow-hidden rounded-full bg-foreground/15">
        <span className="block h-full rounded-full bg-foreground/70" style={{ width: `${width}%` }} />
      </span>
      <span className="w-9 text-end text-xs tabular-nums">{width}%</span>
    </span>
  )
}

function Cap({ children }: { children: string }) {
  return <span className="rounded-full border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{children}</span>
}

function HubTooltip({ row, profiles, x, y }: { row: HubModel; profiles: ReturnType<typeof profilesForModel>; x: number; y: number }) {
  const { t } = useI18n()
  const left = Math.min(Math.max(8, x + 14), window.innerWidth - 248)
  const top = Math.min(Math.max(8, y + 14), window.innerHeight - 220)
  const pairs: [string, string][] = [
    [t('modelHub.tipProvider'), row.platform + (row.keyless ? ` (${t('modelHub.keyless')})` : '')],
    [t('modelHub.tipStatus'), t(statusLabelKey(row.status))],
    [t('modelHub.tipScore'), formatHubPercent(row.score)],
    [t('modelHub.tipIntelligence'), formatHubPercent(row.intelligence)],
    [t('modelHub.tipSpeed'), formatHubPercent(row.speed)],
    [t('modelHub.tipReliability'), formatHubPercent(row.reliability)],
    [t('modelHub.tipContext'), row.context !== null ? formatHubInt(row.context) : t('modelHub.contextUnknown')],
  ]
  if (row.latency !== null) pairs.push([t('modelHub.tipLatency'), formatHubMs(row.latency)])
  if (row.successRate !== null) pairs.push([t('modelHub.tipSuccess'), `${row.successRate}%`])
  return createPortal(
    <div role="tooltip" className="pointer-events-none fixed z-[60] w-56 rounded-lg border bg-popover p-2.5 text-xs text-popover-foreground shadow-lg" style={{ left, top }}>
      <p className="mb-1 font-medium">{row.name}</p>
      {profiles.length > 0 && (
        <p className="mb-1.5 flex flex-wrap gap-1">
          {profiles.map(profile => <ProfileBadge key={profile.id} profile={profile} />)}
        </p>
      )}
      {pairs.map(([label, value]) => (
        <p key={label} className="flex justify-between gap-3 text-muted-foreground">
          <span>{label}</span>
          <span className="tabular-nums text-foreground">{value}</span>
        </p>
      ))}
    </div>,
    document.body,
  )
}

function HubSkeleton() {
  const { t } = useI18n()
  return (
    <div className="space-y-4" role="status" aria-label={t('common.loading')}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-28 rounded-3xl" />)}
      </div>
      <Skeleton className="h-28 rounded-3xl" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-3xl" />
        <Skeleton className="h-80 rounded-3xl" />
      </div>
    </div>
  )
}
