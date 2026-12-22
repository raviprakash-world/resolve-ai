import { zodResolver } from '@hookform/resolvers/zod';
import { type Session, setPasswordSchema } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { FormError, SubmitButton, TextField } from '@/components/form';
import { PublicLayout } from '@/layouts/public-layout';
import { publicApi } from '@/lib/api';
import { signedIn } from './session';

/** Opened from the emailed link, for new accounts and for forgotten passwords. */
export function SetPasswordPage() {
  const token = useLocation().hash.slice(1);
  const navigate = useNavigate();
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(setPasswordSchema.pick({ password: true })),
    defaultValues: { password: '' },
  });
  const save = useMutation({
    mutationFn: ({ password }: { password: string }) =>
      publicApi<{ data: Session }>('/auth/set-password', { token, password }),
    onSuccess: async (session) => {
      signedIn(session);
      await navigate('/', { replace: true });
    },
  });

  if (!token) {
    return (
      <PublicLayout
        title="This link is incomplete"
        description="Open the link from your email again, or ask for a new one."
        footer={
          <Link to="/forgot-password" className="underline">
            Get a new link
          </Link>
        }
      />
    );
  }

  return (
    <PublicLayout
      title="Choose a password"
      footer={
        save.isError && (
          <Link to="/forgot-password" className="underline">
            Get a new link
          </Link>
        )
      }
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => void handleSubmit((body) => save.mutate(body))(e)}
      >
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters. A few random words work well."
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <FormError error={save.error} />
        <SubmitButton pending={save.isPending}>Save and sign in</SubmitButton>
      </form>
    </PublicLayout>
  );
}
