import type { Customer, Page } from '@resolveai/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

/** `query` holds the filters of listCustomersSchema. */
export function useCustomers(query: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['customers', organizationId, query],
    queryFn: ({ signal }) => api<Page<Customer>>(`/customers?${query}`, { organizationId, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useCustomer(id: string) {
  const { organizationId } = useWorkspace();
  return useQuery({
    queryKey: ['customer', organizationId, id],
    queryFn: async ({ signal }) =>
      (await api<{ data: Customer }>(`/customers/${id}`, { organizationId, signal })).data,
  });
}
