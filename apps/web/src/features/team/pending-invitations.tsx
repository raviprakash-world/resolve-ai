import { type Invitation, ROLE_LABELS } from '@resolveai/shared';
import { toast } from 'sonner';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import { useChange } from '@/hooks/use-change';
import { useInvitations } from './team-api';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function PendingInvitations() {
  const invitations = useInvitations();
  if (invitations.isError)
    return <QueryError error={invitations.error} retry={invitations.refetch} />;
  if (!invitations.data?.length) return null;
  return (
    <section aria-labelledby="invitations" className="rounded-lg border bg-card">
      <h2 id="invitations" className="border-b px-4 py-3 text-sm font-semibold">
        Waiting to join
      </h2>
      <ul className="divide-y">
        {invitations.data.map((invitation) => (
          <InvitationRow key={invitation.id} invitation={invitation} />
        ))}
      </ul>
    </section>
  );
}

function InvitationRow({ invitation: { id, email, role, expiresAt } }: { invitation: Invitation }) {
  const resend = useChange(() => toast.success('New invitation sent'));
  const withdraw = useChange(() => toast.success('Invitation withdrawn'));
  const expires = new Date(expiresAt);
  const error = resend.error ?? withdraw.error;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-52">
        <div className="font-medium break-all">{email}</div>
        <div className="text-muted-foreground">
          {ROLE_LABELS[role]}, {expires < new Date() ? 'expired' : 'expires'} {date.format(expires)}
        </div>
        {error && <p className="text-destructive">{error.message}</p>}
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={resend.isPending}
        aria-label={`Send a new invitation to ${email}`}
        onClick={() =>
          resend.mutate({ method: 'POST', path: '/invitations', body: { email, role } })
        }
      >
        Send again
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={withdraw.isPending}
        aria-label={`Withdraw the invitation to ${email}`}
        onClick={() => withdraw.mutate({ method: 'DELETE', path: `/invitations/${id}` })}
      >
        Withdraw
      </Button>
    </li>
  );
}
