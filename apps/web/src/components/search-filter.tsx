import { useEffect, useEffectEvent, useState } from 'react';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/use-debounced';
import type { useFilters } from '@/hooks/use-filters';

/** Searches while typing, without a request for every letter. */
export function SearchFilter({
  filters: { params, setFilter },
  label,
  placeholder,
}: {
  filters: ReturnType<typeof useFilters>;
  label: string;
  placeholder: string;
}) {
  const [input, setInput] = useState(params.get('search') ?? '');
  const search = useDebounced(input.trim());
  const apply = useEffectEvent((value: string) => {
    if (value !== (params.get('search') ?? '')) setFilter('search', value);
  });
  useEffect(() => apply(search), [search]);
  return (
    <Input
      type="search"
      aria-label={label}
      placeholder={placeholder}
      className="max-w-xs"
      maxLength={100}
      value={input}
      onChange={(e) => setInput(e.target.value)}
    />
  );
}
