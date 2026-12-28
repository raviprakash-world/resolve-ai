import type { Availability } from '@resolveai/shared';
import { cn } from '@/lib/utils';

const LABELS: Record<Availability, string> = {
  available: 'Available',
  away: 'Away',
  offline: 'Offline',
};

export const AvailabilityLabel = ({ availability }: { availability: Availability }) => (
  <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
    <span
      aria-hidden
      className={cn(
        'size-2 rounded-full border border-muted-foreground',
        availability === 'available' && 'border-primary bg-primary',
        availability === 'away' && 'border-warning bg-warning',
      )}
    />
    {LABELS[availability]}
  </span>
);
