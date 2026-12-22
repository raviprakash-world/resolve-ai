import { Link, useNavigate } from 'react-router';
import { X } from 'lucide-react';
import { ListSkeleton, Pagination } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { SearchFilter } from '@/components/search-filter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { cn } from '@/lib/utils';
import { CustomerDialog } from './customer-dialog';
import { useCustomers } from './customers-api';

export function CustomersPage() {
  const { can } = useWorkspace();
  const navigate = useNavigate();
  const filters = useFilters();
  const { params, setFilter } = filters;
  const tag = params.get('tag');
  const customers = useCustomers(params.toString());

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
        {can('customers:manage') && (
          <CustomerDialog
            trigger={<Button>Add customer</Button>}
            onSaved={({ id }) => void navigate(`/customers/${id}`)}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SearchFilter
          filters={filters}
          label="Search customers"
          placeholder="Name, email, company or phone"
        />
        {tag && (
          <Button variant="outline" size="sm" onClick={() => setFilter('tag', '')}>
            Tag: {tag}
            <X aria-label="Remove this filter" />
          </Button>
        )}
      </div>

      {customers.isPending ? (
        <ListSkeleton />
      ) : customers.isError ? (
        <QueryError error={customers.error} retry={customers.refetch} />
      ) : customers.data.data.length === 0 ? (
        <p className="py-8 text-muted-foreground">
          {params.size
            ? 'No customer matches.'
            : 'No customers yet. Add the first one to create a ticket for them.'}
        </p>
      ) : (
        <Table className={cn(customers.isPlaceholderData && 'opacity-60')}>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="max-sm:hidden">Company</TableHead>
              <TableHead>Tags</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {customers.data.data.map((customer) => (
              <TableRow key={customer.id}>
                <TableCell className="whitespace-normal">
                  <Link to={`/customers/${customer.id}`} className="font-medium hover:underline">
                    {customer.name}
                  </Link>
                  <div className="break-all text-muted-foreground">
                    {customer.email ?? customer.phone}
                  </div>
                </TableCell>
                <TableCell className="whitespace-normal max-sm:hidden">
                  {customer.company}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <span className="flex flex-wrap gap-1">
                    {customer.tags.map((name) => (
                      <Badge key={name} variant="secondary" asChild>
                        <button
                          type="button"
                          aria-label={`Show customers tagged ${name}`}
                          onClick={() => setFilter('tag', name)}
                        >
                          {name}
                        </button>
                      </Badge>
                    ))}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pagination meta={customers.data?.meta} setPage={(page) => setFilter('page', String(page))} />
    </div>
  );
}
