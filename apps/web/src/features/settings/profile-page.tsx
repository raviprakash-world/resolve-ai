import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ChangePassword,
  changePasswordSchema,
  type Session,
  updateProfileSchema,
} from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError, SubmitButton, TextField } from '@/components/form';
import { NotificationSettings } from '@/features/notifications/notification-settings';
import { useWorkspace } from '@/layouts/app-shell';
import { api, setSession } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

export function ProfilePage() {
  const { me } = useWorkspace();
  return (
    <div className="max-w-sm space-y-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-muted-foreground">{me.email}</p>
      </div>
      <NameForm name={me.name} />
      <NotificationSettings />
      <PasswordForm />
    </div>
  );
}

function NameForm({ name }: { name: string }) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { name },
  });
  const save = useMutation({
    mutationFn: (body: { name: string }) => api('/me', { method: 'PATCH', body }),
    onSuccess: () => {
      toast.success('Name saved');
      // Member lists show the name too.
      return queryClient.invalidateQueries();
    },
  });
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => void handleSubmit((body) => save.mutate(body))(e)}
    >
      <TextField
        label="Name"
        autoComplete="name"
        error={formState.errors.name?.message}
        {...register('name')}
      />
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending} className="justify-self-start">
        Save name
      </SubmitButton>
    </form>
  );
}

function PasswordForm() {
  const { register, handleSubmit, formState, reset } = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const change = useMutation({
    mutationFn: (body: ChangePassword) =>
      api<{ data: Session }>('/auth/change-password', { method: 'POST', body }),
    onSuccess: ({ data }) => {
      setSession(data);
      reset();
      toast.success('Password changed. Other devices are signed out');
    },
  });
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => void handleSubmit((body) => change.mutate(body))(e)}
    >
      <h2 className="text-lg font-semibold">Change password</h2>
      <TextField
        label="Current password"
        type="password"
        autoComplete="current-password"
        error={formState.errors.currentPassword?.message}
        {...register('currentPassword')}
      />
      <TextField
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters."
        error={formState.errors.newPassword?.message}
        {...register('newPassword')}
      />
      <FormError error={change.error} />
      <SubmitButton pending={change.isPending} className="justify-self-start">
        Change password
      </SubmitButton>
    </form>
  );
}
