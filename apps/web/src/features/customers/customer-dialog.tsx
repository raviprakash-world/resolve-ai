import { zodResolver } from '@hookform/resolvers/zod';
import { type Customer, customerSchema } from '@resolveai/shared';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormError, SubmitButton, TextField } from '@/components/form';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useChange } from '@/hooks/use-change';

/** Adds a customer, or edits the given one. */
export function CustomerDialog({
  customer,
  trigger,
  onSaved,
}: {
  customer?: Customer;
  trigger: ReactNode;
  onSaved?: (customer: { id: string; name: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{customer ? 'Edit customer' : 'Add customer'}</DialogTitle>
        </DialogHeader>
        <CustomerForm
          customer={customer}
          onSaved={(saved) => {
            setOpen(false);
            onSaved?.(saved);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

// Tags are typed as one text, so the form has its own shape for them.
const formSchema = customerSchema.omit({ tags: true });

function CustomerForm({
  customer,
  onSaved,
}: {
  customer?: Customer;
  onSaved: (customer: { id: string; name: string }) => void;
}) {
  const [tags, setTags] = useState(customer?.tags.join(', ') ?? '');
  const { register, handleSubmit, formState, getValues } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: customer?.name ?? '',
      email: customer?.email ?? '',
      phone: customer?.phone ?? '',
      company: customer?.company ?? '',
    },
  });
  const save = useChange<{ data: Customer } | undefined>((res) =>
    onSaved({ id: customer?.id ?? res!.data.id, name: getValues('name') }),
  );
  const { errors } = formState;
  const submit = handleSubmit((fields) =>
    save.mutate({
      method: customer ? 'PUT' : 'POST',
      path: customer ? `/customers/${customer.id}` : '/customers',
      body: { ...fields, tags: tags.split(',').filter((tag) => tag.trim()) },
    }),
  );
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        // This dialog can be open inside another form.
        e.stopPropagation();
        void submit(e);
      }}
    >
      <TextField
        label="Name"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField
        label="Email"
        type="email"
        autoComplete="off"
        hint="Your replies to tickets go here."
        error={errors.email?.message}
        {...register('email')}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Phone"
          type="tel"
          autoComplete="off"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <TextField
          label="Company"
          autoComplete="off"
          error={errors.company?.message}
          {...register('company')}
        />
      </div>
      <TextField
        label="Tags"
        hint="Separate them with commas, for example: vip, trial"
        value={tags}
        onChange={(e) => setTags(e.target.value)}
      />
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending}>
        {customer ? 'Save changes' : 'Add customer'}
      </SubmitButton>
    </form>
  );
}
