import type {
  AgentAnalytics,
  AnalyticsOverview,
  SlaAnalytics,
  TicketAnalytics,
} from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

interface Reports {
  overview: AnalyticsOverview;
  tickets: TicketAnalytics;
  sla: SlaAnalytics;
  agents: AgentAnalytics[];
}

/** `query` holds the dates and the time zone of analyticsQuerySchema. */
export function useReport<K extends keyof Reports>(report: K, query: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['analytics', organizationId, report, query],
    queryFn: async ({ signal }) => {
      const path = `/analytics/${report}?${query}`;
      return (await api<{ data: Reports[K] }>(path, { organizationId, signal })).data;
    },
    placeholderData: keepPreviousData,
  });
}
