import { readinessSchema } from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';

export function useReadiness() {
  return useQuery({
    queryKey: ['readiness'],
    queryFn: async ({ signal }) => {
      // A 503 still carries the list of checks, so the body decides, not the status code.
      const res = await fetch('/api/health/ready', {
        // A frozen API never answers; without a limit the page would keep showing the last result.
        signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
      });
      const body = (await res.json()) as { data?: unknown };
      return readinessSchema.parse(body.data);
    },
    refetchInterval: 15_000,
    retry: false,
  });
}
