import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { RequestError } from './api';

const status = (error: Error) => (error instanceof RequestError ? error.status : 0);

// The session ended while working: asking for "me" again fails, and AppShell shows the sign-in page.
const onError = (error: Error) => {
  if (status(error) === 401) void queryClient.resetQueries({ queryKey: ['me'] });
};

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => query.queryKey[0] !== 'me' && onError(error),
  }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Repeating a refused request (4xx) gives the same answer.
      retry: (count, error) => count < 2 && (status(error) === 0 || status(error) >= 500),
    },
  },
});
