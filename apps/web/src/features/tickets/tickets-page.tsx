import type { ListTickets } from '@resolveai/shared';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { SearchFilter } from '@/components/search-filter';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useTeams } from '@/features/team/team-api';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { NewTicketDialog } from './new-ticket-dialog';
import { categoryOptions, priorityOptions, statusOptions } from './ticket-labels';
import { TicketList } from './ticket-list';

const SORT_LABELS: Record<ListTickets['sort'], string> = {
  updated: 'Last updated',
  newest: 'Newest first',
  oldest: 'Oldest first',
  priority: 'Highest priority',
  due: 'Next deadline',
};

export function TicketsPage() {
  const { can } = useWorkspace();
  const navigate = useNavigate();
  const teams = useTeams();
  const filters = useFilters();
  const { params, setFilter } = filters;

  // Finished work is hidden at first. "all" exists only in the address: the API has no such filter.
  const query = new URLSearchParams(params);
  if (!query.has('status')) query.set('status', 'active');
  if (query.get('status') === 'all') query.delete('status');

  const select = (name: string, label: string, options: ReactNode, unset = '') => (
    <NativeSelect
      size="sm"
      aria-label={label}
      value={params.get(name) ?? unset}
      onChange={(e) => setFilter(name, e.target.value === unset ? '' : e.target.value)}
    >
      {options}
    </NativeSelect>
  );

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Tickets</h1>
        {can('tickets:manage') && (
          <NewTicketDialog
            trigger={<Button>New ticket</Button>}
            onCreated={(id) => void navigate(`/tickets/${id}`)}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchFilter
          filters={filters}
          label="Search tickets"
          placeholder="Number, text or customer"
        />
        {select(
          'status',
          'Status',
          <>
            <NativeSelectOption value="active">Needs work</NativeSelectOption>
            <NativeSelectOption value="all">Any status</NativeSelectOption>
            {statusOptions}
          </>,
          'active',
        )}
        {select(
          'assignee',
          'Assigned to',
          <>
            <NativeSelectOption value="">Anyone</NativeSelectOption>
            <NativeSelectOption value="me">Me</NativeSelectOption>
            <NativeSelectOption value="none">Nobody</NativeSelectOption>
          </>,
        )}
        {select(
          'teamId',
          'Team',
          <>
            <NativeSelectOption value="">Any team</NativeSelectOption>
            {teams.data?.map((team) => (
              <NativeSelectOption key={team.id} value={team.id}>
                {team.name}
              </NativeSelectOption>
            ))}
          </>,
        )}
        {select(
          'priority',
          'Priority',
          <>
            <NativeSelectOption value="">Any priority</NativeSelectOption>
            {priorityOptions}
          </>,
        )}
        {select(
          'category',
          'Category',
          <>
            <NativeSelectOption value="">Any category</NativeSelectOption>
            {categoryOptions}
          </>,
        )}
        {select(
          'sla',
          'Deadline',
          <>
            <NativeSelectOption value="">Any deadline</NativeSelectOption>
            <NativeSelectOption value="late">Late now</NativeSelectOption>
            <NativeSelectOption value="missed">Missed a deadline</NativeSelectOption>
          </>,
        )}
        {select(
          'sort',
          'Sort by',
          Object.entries(SORT_LABELS).map(([value, label]) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          )),
          'updated',
        )}
      </div>
      <TicketList
        query={query.toString()}
        setPage={(page) => setFilter('page', String(page))}
        empty={params.size ? 'No ticket matches these filters.' : 'No tickets need work.'}
      />
    </div>
  );
}
