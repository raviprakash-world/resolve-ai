import { useMutation } from '@tanstack/react-query';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

export interface Change {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
}

/**
 * Any change inside the open organization. A change shows up in many places (a renamed customer in
 * tickets, a deactivated member in teams), so everything on the screen is loaded again.
 */
export function useChange<T = void>(onSuccess?: (result: T) => void) {
  const { organizationId } = useWorkspace();
  return useMutation({
    mutationFn: ({ path, ...options }: Change) => api<T>(path, { ...options, organizationId }),
    onSuccess: async (result) => {
      onSuccess?.(result);
      await queryClient.invalidateQueries();
    },
  });
}
