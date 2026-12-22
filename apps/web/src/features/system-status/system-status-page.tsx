import type { Readiness } from '@resolveai/shared';
import { CircleCheck, CircleX, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useReadiness } from './use-readiness';

const SUMMARY: Record<Readiness['status'], { title: string; detail: string; tone: string }> = {
  ok: {
    title: 'All systems running',
    detail: 'Every service is connected and answering.',
    tone: 'text-success',
  },
  degraded: {
    title: 'AI service is down',
    detail: 'Everything else works. AI features are off until it is back.',
    tone: 'text-warning',
  },
  unavailable: {
    title: 'ResolveAI is unavailable',
    detail: 'The database or Redis is not answering. Check the API logs for the cause.',
    tone: 'text-destructive',
  },
};

const SERVICES = [
  ['database', 'Database'],
  ['redis', 'Redis'],
  ['ai', 'AI service'],
] as const;

export function SystemStatusPage() {
  const { data, isError, isPending, isFetching, refetch } = useReadiness();
  const summary = isError
    ? {
        title: 'Can’t reach the API',
        detail: 'Check that the API is running, then try again.',
        tone: 'text-destructive',
      }
    : data && SUMMARY[data.status];

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-8 px-6 py-12">
      <p className="flex items-center gap-2 font-semibold">
        <img src="/favicon.svg" alt="" className="size-6" />
        ResolveAI
      </p>

      <div className="flex min-h-20 items-start justify-between gap-6">
        <div role="status" className="space-y-2">
          {summary ? (
            <>
              <h1 className={cn('text-2xl font-semibold tracking-tight', summary.tone)}>
                {summary.title}
              </h1>
              <p className="text-muted-foreground">{summary.detail}</p>
            </>
          ) : (
            <h1 className="text-2xl font-semibold tracking-tight">Checking services…</h1>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="shrink-0"
        >
          <RefreshCw aria-hidden className={cn(isFetching && 'motion-safe:animate-spin')} />
          Check again
        </Button>
      </div>

      {!isError && (
        <Card className="py-0">
          <ul className="divide-y">
            {SERVICES.map(([key, label]) => (
              <li key={key} className="flex items-center justify-between px-5 py-4">
                <span className="font-medium">{label}</span>
                {isPending ? (
                  <Skeleton className="h-5 w-16" />
                ) : (
                  <CheckResult value={data.checks[key]} />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </main>
  );
}

function CheckResult({ value }: { value: 'up' | 'down' }) {
  const up = value === 'up';
  const Icon = up ? CircleCheck : CircleX;
  return (
    <span
      className={cn('flex items-center gap-1.5 text-sm', up ? 'text-success' : 'text-destructive')}
    >
      <Icon aria-hidden className="size-4" />
      {up ? 'Up' : 'Down'}
    </span>
  );
}
