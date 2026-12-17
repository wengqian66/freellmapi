import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useI18n } from '@/i18n'
import { formatHubMs } from '@/lib/model-hub'
import { type ModelHubTestRun } from '@/lib/model-hub-test'
import { type HubProfileView } from '@/lib/model-hub-profiles'
import { cn } from '@/lib/utils'

const STRATEGY_KEY: Record<string, string> = {
  priority: 'chains.strategyPriority',
  balanced: 'chains.strategyBalanced',
  smartest: 'chains.strategySmartest',
  fastest: 'chains.strategyFastest',
  reliable: 'chains.strategyReliable',
}

export function ProfileFilterBar({
  profiles,
  selectedId,
  tests,
  onSelect,
  onTest,
}: {
  profiles: readonly HubProfileView[]
  selectedId: number | null
  tests: Record<number, ModelHubTestRun | undefined>
  onSelect: (id: number | null) => void
  onTest: (profile: HubProfileView) => void
}) {
  const { t } = useI18n()
  if (profiles.length === 0) return null
  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>{t('modelHub.profilesLabel')}</CardTitle>
        <CardDescription>{t('modelHub.profileTestsHint')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('modelHub.profilesLabel')}>
          <button
            type="button"
            data-profile-filter="all"
            aria-pressed={selectedId === null}
            onClick={() => onSelect(null)}
            className={cn(
              'inline-flex h-7 items-center rounded-full border px-3 text-xs transition-colors',
              selectedId === null
                ? 'border-foreground bg-foreground font-medium text-background'
                : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {t('modelHub.profileAll')}
          </button>
          {profiles.map(profile => {
            const pressed = selectedId === profile.id
            const strategy = strategyLabel(profile.strategy, t)
            return (
              <button
                key={profile.id}
                type="button"
                data-profile-filter={profile.id}
                aria-pressed={pressed}
                aria-label={t('modelHub.profileFilterAria', {
                  name: profile.name,
                  strategy,
                  count: profile.enabledModelIds.length,
                })}
                onClick={() => onSelect(profile.id)}
                className={cn(
                  'inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
                  pressed
                    ? 'bg-muted font-medium text-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
                style={pressed ? { borderColor: profile.color, backgroundColor: `${profile.color}22` } : undefined}
              >
                <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: profile.color }} />
                {profile.emoji ? <span aria-hidden="true">{profile.emoji}</span> : null}
                <span className="truncate font-medium text-foreground">{profile.name}</span>
                <span className="text-muted-foreground">{strategy}</span>
                <span className="tabular-nums text-muted-foreground">{profile.enabledModelIds.length}</span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-col gap-1.5" aria-label={t('modelHub.profileTestsLabel')}>
          {profiles.map(profile => {
            const run = tests[profile.id]
            const loading = run?.phase === 'loading'
            return (
              <div key={profile.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-muted/30 px-2.5 py-1.5">
                <span className="font-mono text-[11px] text-muted-foreground">{profile.virtualModel}</span>
                {profile.emoji ? <span aria-hidden="true" className="text-xs">{profile.emoji}</span> : null}
                <span className="text-xs font-medium">{profile.name}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-profile-test={profile.id}
                  aria-label={t('modelHub.profileTestAria', { model: profile.virtualModel })}
                  aria-busy={loading || undefined}
                  disabled={loading}
                  onClick={() => onTest(profile)}
                >
                  {loading ? <Loader2 className="animate-spin" /> : null}
                  {loading ? t('modelHub.testing') : t('modelHub.test')}
                </Button>
                <ProfileTestResult run={run} />
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

export function ProfileBadge({ profile }: { profile: HubProfileView }) {
  return (
    <span
      data-profile-badge={profile.id}
      title={profile.virtualModel}
      className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-4"
      style={{ borderColor: profile.color, backgroundColor: `${profile.color}22`, color: profile.color }}
    >
      {profile.emoji ? <span aria-hidden="true">{profile.emoji}</span> : null}
      <span className="truncate">{profile.name}</span>
    </span>
  )
}

function strategyLabel(strategy: string | null, t: (key: string) => string): string {
  if (!strategy) return t('chains.strategyInherit')
  const key = STRATEGY_KEY[strategy]
  if (!key) return strategy
  const label = t(key)
  return label === key ? strategy : label
}

function ProfileTestResult({ run }: { run: ModelHubTestRun | undefined }) {
  const { t } = useI18n()
  if (!run || run.phase === 'loading' || !run.view) return null
  const view = run.view
  if (view.kind === 'wait') {
    return <span className="text-xs text-muted-foreground" role="status">{t('modelHub.testWait', { seconds: view.seconds })}</span>
  }
  const status = view.httpStatus != null ? t('modelHub.profileTestHttp', { status: view.httpStatus }) : null
  const latency = view.latencyMs != null && (view.kind === 'success' || view.latencyMs > 0)
    ? formatHubMs(view.latencyMs)
    : null
  const routed = view.platform && view.modelId
    ? t('modelHub.testRouted', { platform: view.platform, model: view.modelId })
    : view.modelId
  if (view.kind === 'success') {
    const summary = [status, latency, routed].filter(Boolean).join(' · ')
    return (
      <span className="min-w-0 text-xs" role="status">
        <span className="font-medium text-emerald-700 dark:text-emerald-400">{summary}</span>
        {view.snippet ? (
          <span className="mt-0.5 block line-clamp-2 text-muted-foreground">
            {t('modelHub.testSnippetLabel')}: {view.snippet}
          </span>
        ) : null}
      </span>
    )
  }
  const detail = view.message || t('modelHub.testFailed')
  const summary = [status, latency, routed, detail].filter(Boolean).join(' · ')
  return (
    <span className="line-clamp-2 min-w-0 text-xs text-red-700 dark:text-red-400" role="status" title={summary}>
      {summary}
    </span>
  )
}
