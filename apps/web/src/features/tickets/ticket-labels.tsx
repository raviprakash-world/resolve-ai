import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  type TicketPriority,
  type TicketStatus,
} from '@resolveai/shared';
import { ChevronDown, ChevronsUp, ChevronUp, Equal } from 'lucide-react';
import { NativeSelectOption } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';

const DOTS: Record<TicketStatus, string> = {
  open: 'bg-destructive',
  in_progress: 'bg-primary',
  pending_customer: 'bg-warning',
  pending_internal: 'bg-warning',
  resolved: 'bg-success',
  closed: 'bg-muted-foreground',
};

export function StatusLabel({ status }: { status: TicketStatus }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden className={cn('size-2 rounded-full', DOTS[status])} />
      {STATUS_LABELS[status]}
    </span>
  );
}

const PRIORITY_ICONS = {
  low: [ChevronDown, 'text-muted-foreground'],
  medium: [Equal, 'text-muted-foreground'],
  high: [ChevronUp, 'text-warning'],
  critical: [ChevronsUp, 'text-destructive'],
} as const;

export function PriorityLabel({ priority }: { priority: TicketPriority }) {
  const [Icon, color] = PRIORITY_ICONS[priority];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon aria-hidden className={cn('size-4', color)} />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

function options(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => (
    <NativeSelectOption key={value} value={value}>
      {label}
    </NativeSelectOption>
  ));
}
export const priorityOptions = options(PRIORITY_LABELS);
export const categoryOptions = options(CATEGORY_LABELS);
export const statusOptions = options(STATUS_LABELS);
