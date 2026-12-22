import { zodResolver } from '@hookform/resolvers/zod';
import { type Member, updateMemberSchema } from '@resolveai/shared';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError, SelectField, SubmitButton, TextField } from '@/components/form';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RoleOptions } from './role-options';
import { useTeamChange } from './team-api';

export function EditMemberDialog({ member, close }: { member: Member; close: () => void }) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(updateMemberSchema),
    defaultValues: { role: member.role, title: member.title, isActive: member.isActive },
  });
  const save = useTeamChange(() => {
    toast.success('Member saved');
    close();
  });
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{member.name}</DialogTitle>
          <DialogDescription>{member.email}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(e) =>
            void handleSubmit((body) =>
              save.mutate({ method: 'PATCH', path: `/members/${member.id}`, body }),
            )(e)
          }
        >
          <SelectField label="Role" {...register('role')}>
            <RoleOptions />
          </SelectField>
          <TextField
            label="Job title"
            error={formState.errors.title?.message}
            {...register('title')}
          />
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              {...register('isActive')}
            />
            <span>
              <span className="font-medium">Active</span>
              <span className="block text-muted-foreground">
                Without this, they lose access at once and leave all teams.
              </span>
            </span>
          </label>
          <FormError error={save.error} />
          <SubmitButton pending={save.isPending}>Save changes</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
