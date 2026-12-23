import type { KnowledgeDocument, Page, Passage } from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

/** `query` holds the filters of listSchema. */
export function useDocuments(query: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['documents', organizationId, query],
    queryFn: ({ signal }) =>
      api<Page<KnowledgeDocument>>(`/knowledge/documents?${query}`, { organizationId, signal }),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data?.data.some((d) => d.status === 'processing') ? 2_000 : false,
  });
}

export function usePassages(question: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['passages', organizationId, question],
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({ question });
      const options = { organizationId, signal };
      return (await api<{ data: Passage[] }>(`/knowledge/search?${query}`, options)).data;
    },
  });
}
