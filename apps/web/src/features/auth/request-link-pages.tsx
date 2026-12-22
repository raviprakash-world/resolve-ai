import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, type Register, registerSchema } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { FormError, SubmitButton, TextField } from '@/components/form';
import { PublicLayout } from '@/layouts/public-layout';
import { publicApi } from '@/lib/api';

const signInLink = (
  <Link to="/login" className="font-medium text-foreground underline">
    Sign in
  </Link>
);

export function RegisterPage() {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '' },
  });
  const signUp = useMutation({
    mutationFn: (body: Register) => publicApi('/auth/register', body),
  });
  if (signUp.isSuccess) return <CheckInbox email={signUp.variables.email} />;

  return (
    <PublicLayout
      title="Create an account"
      description="We’ll email you a link to choose your password."
      footer={<>Already have an account? {signInLink}</>}
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => void handleSubmit((body) => signUp.mutate(body))(e)}
      >
        <TextField
          label="Your name"
          autoComplete="name"
          error={formState.errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Work email"
          type="email"
          autoComplete="email"
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <FormError error={signUp.error} />
        <SubmitButton pending={signUp.isPending}>Email me a link</SubmitButton>
      </form>
    </PublicLayout>
  );
}

export function ForgotPasswordPage() {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });
  const request = useMutation({
    mutationFn: (body: { email: string }) => publicApi('/auth/forgot-password', body),
  });
  if (request.isSuccess) return <CheckInbox email={request.variables.email} />;

  return (
    <PublicLayout
      title="Set a new password"
      description="We’ll email you a link to choose a new one."
      footer={<>Remembered it? {signInLink}</>}
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => void handleSubmit((body) => request.mutate(body))(e)}
      >
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <FormError error={request.error} />
        <SubmitButton pending={request.isPending}>Email me a link</SubmitButton>
      </form>
    </PublicLayout>
  );
}

function CheckInbox({ email }: { email: string }) {
  return (
    <PublicLayout
      title="Check your inbox"
      description={
        <>
          If <strong className="font-medium text-foreground">{email}</strong> can use ResolveAI, a
          link is on its way. It works once, for 1 hour. Look in the spam folder too.
        </>
      }
      footer={signInLink}
    />
  );
}
