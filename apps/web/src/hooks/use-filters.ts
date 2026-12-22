import { useSearchParams } from 'react-router';

/** Filters of a list, kept in the address: links and the back button then keep them too. */
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const setFilter = (name: string, value: string) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        if (value) next.set(name, value);
        else next.delete(name);
        // Another filter gives another list, so start at its first page.
        if (name !== 'page') next.delete('page');
        return next;
      },
      { replace: name !== 'page' },
    );
  return { params, setFilter };
}
