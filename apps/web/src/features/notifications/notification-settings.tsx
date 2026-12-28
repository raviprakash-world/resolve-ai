import type {
  NotificationChannel,
  NotificationKind,
  NotificationSettings as Settings,
} from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';
import { FormError } from '@/components/form';
import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useChange } from '@/hooks/use-change';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

const KINDS: Record<NotificationKind, string> = {
  ticket_assigned: 'A ticket is assigned to me',
  ticket_status: 'Someone changes the status of my ticket',
  ticket_created: 'A new ticket arrives',
  sla_warning: 'A deadline is close',
  sla_missed: 'A deadline is missed',
};
const CHANNELS: Record<NotificationChannel, string> = {
  email: 'In the app and by email',
  app: 'Only in the app',
  off: 'Off',
};

export function NotificationSettings() {
  const { organizationId, membership } = useWorkspace();
  const { data, error, refetch } = useQuery({
    queryKey: ['notification-settings', organizationId],
    queryFn: async ({ signal }) =>
      (await api<{ data: Settings }>('/notifications/settings', { organizationId, signal })).data,
  });
  const save = useChange();
  return (
    <section aria-labelledby="notification-settings" className="grid gap-5">
      <div className="space-y-1">
        <h2 id="notification-settings" className="text-lg font-semibold">
          Notifications
        </h2>
        <p className="text-sm text-muted-foreground">For {membership.organization.name}.</p>
      </div>
      {!data ? (
        error ? (
          <QueryError error={error} retry={refetch} />
        ) : (
          <ListSkeleton />
        )
      ) : (
        (Object.keys(KINDS) as NotificationKind[]).map((kind) => (
          <div key={kind} className="grid gap-2">
            <Label htmlFor={kind}>{KINDS[kind]}</Label>
            <NativeSelect
              id={kind}
              disabled={save.isPending}
              // Shows the new choice at once, and the old one again if saving fails.
              value={(save.isPending && (save.variables.body as Settings)[kind]) || data[kind]}
              onChange={(e) =>
                save.mutate({
                  method: 'PUT',
                  path: '/notifications/settings',
                  body: { ...data, [kind]: e.target.value },
                })
              }
            >
              {Object.entries(CHANNELS).map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        ))
      )}
      <FormError error={save.error} />
    </section>
  );
}
