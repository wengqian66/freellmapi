import { useEffect, useRef } from 'react'
import { CheckCircle2, CircleAlert, Clock, Loader2, X } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { copyText } from '@/lib/clipboard'
import {
  formatHubInt,
  formatHubMs,
  formatHubScore,
  hubProviderColor,
  postmanRequestBodyFor,
  statusLabelKey,
  type HubModel,
  type HubStatusKey,
} from '@/lib/model-hub'
import { type ModelHubTestRun } from '@/lib/model-hub-test'
import { type HubProfileView } from '@/lib/model-hub-profiles'
import { ProfileBadge } from '@/components/model-hub/profile-bar'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

const STATUS_CLASS: Record<HubStatusKey, string> = {
  ok: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  cooldown: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  partial: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  retired: 'bg-red-500/10 text-red-700 dark:text-red-400',
  failing: 'bg-red-500/10 text-red-700 dark:text-red-400',
  safety: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  disabled: 'bg-muted text-muted-foreground',
}

export function ModelDrawer({
  model,
  testRun,
  profiles = [],
  onTest,
  onClose,
}: {
  model: HubModel
  testRun: ModelHubTestRun | undefined
  profiles?: readonly HubProfileView[]
  onTest: (model: HubModel) => void
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const closeRef = useRef<HTMLButtonElement>(null)
  const body = postmanRequestBodyFor(model)
  const testing = testRun?.phase === 'loading'

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [model.id, onClose])

  async function copy(text: string, ok: string) {
    const copied = await copyText(text)
    if (copied) toast.success(ok)
    else toast.error(t('modelHub.copyFailed'))
  }

  const notes = drawerNotes(model, t)
  const specs = specRows(model, t, locale)

  return (
    <div className="fixed inset-0 z-50">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label={t('modelHub.drawerClose')} onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="model-hub-drawer-title"
        className="absolute inset-y-0 end-0 flex w-full max-w-[480px] flex-col border-s bg-background shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            <h2 id="model-hub-drawer-title" className="text-base font-semibold tracking-tight">{model.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: hubProviderColor(model.platform) }} />
                {model.platform} · {model.keyless ? t('modelHub.keyless') : t('modelHub.configured')}
              </span>
              <StatusBadge status={model.status} label={t(statusLabelKey(model.status))} />
              {profiles.map(profile => <ProfileBadge key={profile.id} profile={profile} />)}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
            aria-label={t('modelHub.drawerClose')}
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        <div className="flex flex-col gap-5 overflow-y-auto px-5 py-4">
          {notes.map(note => (
            <p
              key={note.text}
              className={cn(
                'rounded-lg border border-s-4 px-3 py-2 text-xs',
                note.tone === 'bad'
                  ? 'border-red-500/30 border-s-red-500 bg-red-500/10'
                  : 'border-amber-500/30 border-s-amber-500 bg-amber-500/10',
              )}
            >
              {note.text}
            </p>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'max-w-full whitespace-normal text-start')} onClick={() => void copy(model.pinned, t('modelHub.copied', { value: model.pinned }))}>
              {t('modelHub.drawerCopyPinned', { id: model.pinned })}
            </button>
            <button type="button" className={buttonVariants({ size: 'sm' })} onClick={() => void copy(body, t('modelHub.copiedPostman'))}>
              {t('modelHub.drawerCopyPostman')}
            </button>
            <button
              type="button"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              data-test={`drawer-${model.id}`}
              aria-label={t('modelHub.testAria', { name: model.name })}
              aria-busy={testing || undefined}
              disabled={testing}
              onClick={() => onTest(model)}
            >
              {testing ? <Loader2 className="animate-spin" /> : null}
              {testing ? t('modelHub.testing') : t('modelHub.test')}
            </button>
          </div>
          <ModelTestFeedback run={testRun} />
          <section>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">{t('modelHub.requestTitle')}</h3>
            <pre className="overflow-x-auto rounded-xl bg-muted p-3 font-mono text-xs leading-relaxed">{body}</pre>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">{t('modelHub.specsTitle')}</h3>
            <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
              {specs.map(spec => (
                <div key={spec.label} className="contents">
                  <dt className="text-muted-foreground">{spec.label}</dt>
                  <dd className="min-w-0 break-words text-end">{spec.value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">{t('modelHub.scoresTitle')}</h3>
            <div className="flex flex-col gap-2">
              <ScoreLine label={t('modelHub.metricScore')} value={model.score} barClass="bg-foreground" />
              <ScoreLine label={t('modelHub.metricReliability')} value={model.reliability} barClass="bg-emerald-500" />
              <ScoreLine label={t('modelHub.metricSpeed')} value={model.speed} barClass="bg-sky-500" />
              <ScoreLine label={t('modelHub.metricIntelligence')} value={model.intelligence} barClass="bg-violet-500" />
              <ScoreLine label={t('modelHub.headroom')} value={model.headroom} barClass="bg-muted-foreground" />
              <ScoreLine label={t('modelHub.rateFactor')} value={model.rateLimit} barClass="bg-muted-foreground" />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t('modelHub.samples', { count: model.scoreSamples ?? 0 })}</p>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">{t('modelHub.observedTitle')}</h3>
            {model.requests > 0 ? (
              <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                <Spec label={t('modelHub.requests')} value={String(model.requests)} />
                <Spec label={t('modelHub.successRate')} value={model.successRate === null ? '—' : `${model.successRate}%`} />
                <Spec label={t('modelHub.avgLatency')} value={formatHubMs(model.latency)} />
                <Spec label={t('modelHub.tokens')} value={`${model.inTok ?? '—'} / ${model.outTok ?? '—'}`} />
              </dl>
            ) : (
              <p className="text-xs text-muted-foreground">{t('modelHub.noObserved')}</p>
            )}
          </section>
        </div>
      </aside>
    </div>
  )
}

export function ModelTestFeedback({ run, compact = false }: { run: ModelHubTestRun | undefined; compact?: boolean }) {
  const { t } = useI18n()
  if (!run || (run.phase === 'loading' && compact)) return null
  if (run.phase === 'loading') {
    return <p className="text-xs text-muted-foreground" role="status">{t('modelHub.testing')}</p>
  }
  const view = run.view
  if (!view) return null
  if (view.kind === 'wait') {
    return (
      <p className={cn('inline-flex items-center gap-1.5 text-xs text-muted-foreground', !compact && 'rounded-lg border px-3 py-2')} role="status">
        <Clock className="size-3.5 shrink-0" />
        {t('modelHub.testWait', { seconds: view.seconds })}
      </p>
    )
  }
  if (view.kind === 'success') {
    const routed = !compact && (view.platform && view.modelId
      ? t('modelHub.testRouted', { platform: view.platform, model: view.modelId })
      : view.platform || view.modelId)
    return (
      <div className={cn('text-xs', !compact && 'rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2')} role="status">
        <p className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-3.5 shrink-0" />
          {t('modelHub.testWorking', { latency: formatHubMs(view.latencyMs) })}
        </p>
        {routed && <p className="mt-1 text-muted-foreground">{routed}</p>}
        {view.snippet && !compact && (
          <p className="mt-1.5 line-clamp-3 text-foreground">
            <span className="text-muted-foreground">{t('modelHub.testSnippetLabel')}: </span>
            {view.snippet}
          </p>
        )}
      </div>
    )
  }
  const detail = view.message || t('modelHub.testFailed')
  const withStatus = view.httpStatus != null ? t('modelHub.testHttp', { message: detail, status: view.httpStatus }) : detail
  return (
    <p
      className={cn('inline-flex items-start gap-1.5 text-xs text-red-700 dark:text-red-400', !compact && 'rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2')}
      role="status"
      title={withStatus}
    >
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span className={compact ? 'line-clamp-2' : undefined}>
        {withStatus}
        {view.latencyMs != null && view.latencyMs > 0 ? ` · ${formatHubMs(view.latencyMs)}` : ''}
      </span>
    </p>
  )
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-end tabular-nums">{value}</dd>
    </div>
  )
}

function ScoreLine({ label, value, barClass }: { label: string; value: number | null; barClass: string }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
        <span className={cn('block h-full rounded-full', barClass)} style={{ width: `${value === null ? 0 : Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
      </span>
      <span className="text-end tabular-nums">{formatHubScore(value)}</span>
    </div>
  )
}

export function StatusBadge({ status, label }: { status: HubStatusKey; label: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_CLASS[status])}>
      {label}
    </span>
  )
}

function drawerNotes(model: HubModel, t: (key: string, vars?: Record<string, string | number>) => string): { tone: 'bad' | 'warn'; text: string }[] {
  const notes: { tone: 'bad' | 'warn'; text: string }[] = []
  if (model.retired) {
    const reason = model.retiredReason ? t('modelHub.noteRetiredReason', { reason: model.retiredReason }) : ''
    notes.push({ tone: 'bad', text: t('modelHub.noteRetired', { reason }) })
  }
  if (!model.enabled && !model.retired) notes.push({ tone: 'warn', text: t('modelHub.noteDisabled') })
  if (model.cooldown) {
    const eta = model.cooldown.remainingMs
      ? t('modelHub.noteCooldownEta', { minutes: Math.ceil(model.cooldown.remainingMs / 60_000) })
      : ''
    notes.push({ tone: 'warn', text: t('modelHub.noteCooldown', { eta }) })
  }
  if (model.status === 'failing') notes.push({ tone: 'bad', text: t('modelHub.noteFailing', { count: model.requests }) })
  if (model.status === 'partial') notes.push({ tone: 'warn', text: t('modelHub.notePartial', { rate: model.successRate ?? 0, count: model.requests }) })
  if (model.safety) notes.push({ tone: 'warn', text: t('modelHub.noteSafety') })
  if (model.latency !== null && model.latency > 30_000) notes.push({ tone: 'warn', text: t('modelHub.noteSlow', { latency: formatHubMs(model.latency) }) })
  return notes
}

function specRows(model: HubModel, t: (key: string, vars?: Record<string, string | number>) => string, locale: string): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [
    { label: t('modelHub.callId'), value: model.pinned },
  ]
  if (model.unifiedId) rows.push({ label: t('modelHub.unifiedId'), value: model.unifiedId })
  if (model.tier) rows.push({ label: t('modelHub.tier'), value: model.tier })
  if (model.intelRank !== null) rows.push({ label: t('modelHub.intelRank'), value: t('modelHub.rankBest', { rank: model.intelRank }) })
  if (model.speedRank !== null) rows.push({ label: t('modelHub.speedRank'), value: t('modelHub.rankFastest', { rank: model.speedRank }) })
  rows.push({
    label: t('modelHub.contextWindow'),
    value: model.context !== null ? t('modelHub.contextTokens', { count: model.context.toLocaleString(locale) }) : t('modelHub.contextUnknown'),
  })
  if (model.rpm !== null || model.rpd !== null) {
    rows.push({ label: t('modelHub.rpmRpd'), value: `${model.rpm ?? '—'} / ${model.rpd ?? '—'}` })
  }
  if (model.tpm !== null || model.tpd !== null) {
    rows.push({ label: t('modelHub.tpmTpd'), value: `${model.tpm !== null ? formatHubInt(model.tpm) : '—'} / ${model.tpd !== null ? formatHubInt(model.tpd) : '—'}` })
  }
  if (model.budget) rows.push({ label: t('modelHub.freeQuota'), value: model.budget })
  const usage = usageText(model)
  if (usage) rows.push({ label: t('modelHub.windowUsage'), value: usage })
  rows.push(
    { label: t('modelHub.visionInput'), value: model.vision ? t('modelHub.supported') : t('modelHub.unsupported') },
    { label: t('modelHub.toolCalling'), value: model.tools ? t('modelHub.supported') : t('modelHub.unsupported') },
  )
  if (model.reasoningEfforts) rows.push({ label: t('modelHub.reasoningEfforts'), value: model.reasoningEfforts.join(', ') })
  if (model.sharedWith.length) rows.push({ label: t('modelHub.sharedProviders'), value: model.sharedWith.join(', ') })
  if (model.priority !== null) rows.push({ label: t('modelHub.priority'), value: String(model.priority) })
  if (model.source) rows.push({ label: t('modelHub.source'), value: model.source })
  return rows
}

function usageText(model: HubModel): string | null {
  if (!model.usage) return null
  const parts: string[] = []
  for (const kind of ['rpm', 'rpd', 'tpm'] as const) {
    const window = model.usage[kind]
    if (window) parts.push(`${kind.toUpperCase()} ${window.used}/${window.limit}`)
  }
  return parts.length ? parts.join(' · ') : null
}
