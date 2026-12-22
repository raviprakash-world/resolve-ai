import { zodResolver } from '@hookform/resolvers/zod';
import {
  type InvitationPreview,
  registerFromInvitationSchema,
  ROLE_LABELS,
  type Session,
} from '@resolveai/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { FormError, SubmitButton, TextField } from '@/components/form';
import { Button } from '@/components/ui/button';
import { PublicLayout } from '@/layouts/public-layout';
import { api, publicApi } from '@/lib/api';
import { usePreferences } from '@/stores/preferences';
import { reloadMe, signedIn, signOut, useMe } from './session';

export function InvitationPage() {
  const token = useLocation().hash.slice(1);
  const me = useMe();
  const invitation = useQuery({
    queryKey: ['invitation', token],
    queryFn: async () =>
      (await publicApi<{ data: InvitationPreview }>('/invitations/preview', { token })).data,
  });

  if (invitation.isError) {
    return (
      <PublicLayout title="This invitation can’t be used" description={invitation.error.message} />
    );
  }
  if (invitation.isPending || me.isPending) return <PublicLayout title="Opening invitation…" />;

  const { organizationName, email, role } = invitation.data;
  return (
    <PublicLayout
      title={`Join ${organizationName}`}
      description={
        <>
          You’re invited as {ROLE_LABELS[role]}, with the address{' '}
          <strong className="font-medium text-foreground">{email}</strong>.
        </>
      }
    >
      {!me.data ? (
        <CreateAccount token={token} />
      ) : me.data.email === email ? (
        <Accept token={token} />
      ) : (
        <div className="grid gap-4">
          <p>You’re signed in as {me.data.email}. Sign out, then open the invitation again.</p>
          <Button variant="outline" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      )}
    </PublicLayout>
  );
}

function Accept({ token }: { token: string }) {
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: () =>
      api<{ data: { organizationId: string } }>('/invitations/accept', {
        method: 'POST',
        body: { token },
      }),
    onSuccess: async ({ data }) => {
      usePreferences.setState({ organizationId: data.organizationId });
      await reloadMe();
      await navigate('/', { replace: true });
    },
  });
  return (
    <div className="grid gap-4">
      <FormError error={accept.error} />
      <Button onClick={() => accept.mutate()} disabled={accept.isPending}>
        Accept invitation
      </Button>
    </div>
  );
}

function CreateAccount({ token }: { token: string }) {
  const navigate = useNavigate();
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(registerFromInvitationSchema.omit({ token: true })),
    defaultValues: { name: '', password: '' },
  });
  const join = useMutation({
    mutationFn: (body: { name: string; password: string }) =>
      publicApi<{ data: Session }>('/invitations/register', { token, ...body }),
    onSuccess: async (session) => {
      signedIn(session);
      await navigate('/', { replace: true });
    },
  });
  const signIn = `/login?next=${encodeURIComponent(`/invitation#${token}`)}`;
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => void handleSubmit((body) => join.mutate(body))(e)}
    >
      <TextField
        label="Your name"
        autoComplete="name"
        error={formState.errors.name?.message}
        {...register('name')}
      />
      <TextField
        label="Choose a password"
        type="password"
        autoComplete="new-password"
        hint="At least 12 characters. A few random words work well."
        error={formState.errors.password?.message}
        {...register('password')}
      />
      <FormError error={join.error} />
      <SubmitButton pending={join.isPending}>Create account and join</SubmitButton>
      <Link to={signIn} className="text-sm underline">
        I already have an account
      </Link>
    </form>
  );
}
