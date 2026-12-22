import { Button } from '@/components/ui/button';

export function QueryError({ error, retry }: { error: Error; retry: () => unknown }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-4 rounded-lg border p-5">
      <p className="text-sm">{error.message}</p>
      <Button variant="outline" size="sm" onClick={() => void retry()}>
        Try again
      </Button>
    </div>
  );
}
