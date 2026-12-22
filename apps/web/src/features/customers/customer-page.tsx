import { useNavigate, useParams } from 'react-router';
import { DeleteDialog } from '@/components/delete-dialog';
import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NewTicketDialog } from '@/features/tickets/new-ticket-dialog';
import { TicketList } from '@/features/tickets/ticket-list';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { CustomerDialog } from './customer-dialog';
import { useCustomer } from './customers-api';

export function CustomerPage() {
  const { can } = useWorkspace();
  const id = useParams().id!;
  const navigate = useNavigate();
  const { params, setFilter } = useFilters();
  const { data: customer, error, refetch } = useCustomer(id);
  if (error) return <QueryError error={error} retry={refetch} />;
  if (!customer) return <ListSkeleton />;

  const details = [
    ['Email', customer.email],
    ['Phone', customer.phone],
    ['Company', customer.company],
  ].filter(([, value]) => value);
  const tickets = new URLSearchParams({
    customerId: id,
    sort: 'newest',
    page: params.get('page') ?? '1',
  });
  return (
    <div className="max-w-5xl space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-semibold tracking-tight break-words">
            {customer.name}
          </h1>
          {can('customers:manage') && (
            <CustomerDialog customer={customer} trigger={<Button variant="outline">Edit</Button>} />
          )}
          {can('customers:delete') && (
            <DeleteDialog
              path={`/customers/${id}`}
              name={customer.name}
              description="Their tickets stay, but you can’t reply to them any more."
              submitLabel="Delete customer"
              trigger={<Button variant="outline">Delete</Button>}
              onDeleted={() => void navigate('/customers', { replace: true })}
            />
          )}
        </div>
        <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-all">{value}</dd>
            </div>
          ))}
        </dl>
        {customer.tags.length > 0 && (
          <ul aria-label="Tags" className="flex flex-wrap gap-1">
            {customer.tags.map((tag) => (
              <li key={tag}>
                <Badge variant="secondary">{tag}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>

      <section aria-labelledby="tickets" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="tickets" className="text-lg font-semibold">
            Tickets
          </h2>
          {can('tickets:manage') && (
            <NewTicketDialog customer={customer} trigger={<Button size="sm">New ticket</Button>} />
          )}
        </div>
        <TicketList
          query={tickets.toString()}
          setPage={(page) => setFilter('page', String(page))}
          empty="No tickets from this customer yet."
        />
      </section>
    </div>
  );
}
