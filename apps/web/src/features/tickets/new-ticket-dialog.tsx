import { zodResolver } from '@hookform/resolvers/zod';
import {
  createTicketSchema,
  type Customer,
  type TicketCategory,
  type TicketPriority,
} from '@resolveai/shared';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormError, SelectField, SubmitButton, TextAreaField, TextField } from '@/components/form';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { NativeSelectOption } from '@/components/ui/native-select';
import { CustomerDialog } from '@/features/customers/customer-dialog';
import { useCustomers } from '@/features/customers/customers-api';
import { useChange } from '@/hooks/use-change';
import { useDebounced } from '@/hooks/use-debounced';
import { categoryOptions, priorityOptions } from './ticket-labels';

type ChosenCustomer = Pick<Customer, 'id' | 'name'>;

export function NewTicketDialog({
  customer,
  trigger,
  onCreated,
}: {
  /** Without it, the dialog asks for the customer first. */
  customer?: ChosenCustomer;
  trigger: ReactNode;
  onCreated?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(customer);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setChosen(customer);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words">
            {chosen ? `New ticket for ${chosen.name}` : 'Who is the ticket for?'}
          </DialogTitle>
        </DialogHeader>
        {chosen ? (
          <TicketForm
            customerId={chosen.id}
            onCreated={(id) => {
              setOpen(false);
              onCreated?.(id);
            }}
          />
        ) : (
          <CustomerPicker choose={setChosen} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CustomerPicker({ choose }: { choose: (customer: ChosenCustomer) => void }) {
  const [input, setInput] = useState('');
  const query = new URLSearchParams({ search: useDebounced(input.trim()), pageSize: '8' });
  const customers = useCustomers(query.toString());
  return (
    <div className="grid gap-4">
      <TextField
        label="Search customers"
        type="search"
        maxLength={100}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      {customers.isError && <QueryError error={customers.error} retry={customers.refetch} />}
      {customers.data?.data.length === 0 && (
        <p className="text-sm text-muted-foreground">No customer matches.</p>
      )}
      <ul className="grid gap-1">
        {customers.data?.data.map((customer) => (
          <li key={customer.id}>
            <Button
              variant="ghost"
              className="h-auto w-full flex-col items-start gap-0"
              onClick={() => choose(customer)}
            >
              <span className="max-w-full truncate">{customer.name}</span>
              <span className="max-w-full truncate font-normal text-muted-foreground">
                {customer.email ?? customer.phone}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <CustomerDialog trigger={<Button variant="outline">Add customer</Button>} onSaved={choose} />
    </div>
  );
}

function TicketForm({
  customerId,
  onCreated,
}: {
  customerId: string;
  onCreated: (id: string) => void;
}) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(createTicketSchema),
    defaultValues: {
      customerId,
      subject: '',
      description: '',
      priority: undefined,
      category: null,
      subcategory: '',
    },
  });
  const create = useChange<{ data: { id: string } }>(({ data }) => onCreated(data.id));
  const { errors } = formState;
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) =>
        void handleSubmit((body) => create.mutate({ method: 'POST', path: '/tickets', body }))(e)
      }
    >
      <TextField
        label="Subject"
        autoComplete="off"
        error={errors.subject?.message}
        {...register('subject')}
      />
      <TextAreaField
        label="Description"
        rows={5}
        error={errors.description?.message}
        {...register('description')}
      />
      <div className="flex flex-wrap gap-5">
        <SelectField
          label="Priority"
          {...register('priority', { setValueAs: (v: TicketPriority | '') => v || undefined })}
        >
          <NativeSelectOption value="">Automatic</NativeSelectOption>
          {priorityOptions}
        </SelectField>
        <SelectField
          label="Category"
          {...register('category', { setValueAs: (v: TicketCategory | '') => v || null })}
        >
          <NativeSelectOption value="">Automatic</NativeSelectOption>
          {categoryOptions}
        </SelectField>
      </div>
      <FormError error={create.error} />
      <SubmitButton pending={create.isPending}>Create ticket</SubmitButton>
    </form>
  );
}
