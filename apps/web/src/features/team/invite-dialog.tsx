import { zodResolver } from '@hookform/resolvers/zod';
import { inviteSchema, type Role } from '@resolveai/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError, SelectField, SubmitButton, TextField } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useChange } from '@/hooks/use-change';
import { RoleOptions } from './role-options';

export function InviteDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Invite person</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite person</DialogTitle>
          <DialogDescription>
            They get an email with a link that works for 7 days.
          </DialogDescription>
        </DialogHeader>
        <InviteForm close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function InviteForm({ close }: { close: () => void }) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', role: 'support_agent' as Role },
  });
  const invite = useChange(() => {
    toast.success('Invitation sent');
    close();
  });
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) =>
        void handleSubmit((body) => invite.mutate({ method: 'POST', path: '/invitations', body }))(
          e,
        )
      }
    >
      <TextField
        label="Email"
        type="email"
        autoComplete="off"
        error={formState.errors.email?.message}
        {...register('email')}
      />
      <SelectField label="Role" {...register('role')}>
        <RoleOptions />
      </SelectField>
      <FormError error={invite.error} />
      <SubmitButton pending={invite.isPending}>Send invitation</SubmitButton>
    </form>
  );
}
