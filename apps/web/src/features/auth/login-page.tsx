import { zodResolver } from '@hookform/resolvers/zod';
import { type Login, loginSchema, type Session } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FormError, SubmitButton, TextField } from '@/components/form';
import { PublicLayout } from '@/layouts/public-layout';
import { publicApi } from '@/lib/api';
import { nextPath, signedIn } from './session';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const login = useMutation({
    mutationFn: (body: Login) => publicApi<{ data: Session }>('/auth/login', body),
    onSuccess: async (session) => {
      signedIn(session);
      await navigate(nextPath(params), { replace: true });
    },
  });

  return (
    <PublicLayout
      title="Sign in"
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-foreground underline">
            Create an account
          </Link>
        </>
      }
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => void handleSubmit((body) => login.mutate(body))(e)}
      >
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <FormError error={login.error} />
        <SubmitButton pending={login.isPending}>Sign in</SubmitButton>
        <Link to="/forgot-password" className="text-sm underline">
          Forgot your password?
        </Link>
      </form>
    </PublicLayout>
  );
}
