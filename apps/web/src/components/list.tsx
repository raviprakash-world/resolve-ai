import type { Page } from '@resolveai/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  );
}

export function Pagination({
  meta,
  setPage,
}: {
  meta?: Page<unknown>['meta'];
  setPage: (page: number) => void;
}) {
  if (!meta) return null;
  const { page, pageSize, total } = meta;
  const lastPage = Math.ceil(total / pageSize);
  // Past the end after deletions: the way back must stay visible.
  if (lastPage <= 1 && page === 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
        Previous
      </Button>
      Page {page} of {Math.max(1, lastPage)}
      <Button
        variant="outline"
        size="sm"
        disabled={page >= lastPage}
        onClick={() => setPage(page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
