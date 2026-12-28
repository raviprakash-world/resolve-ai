import { toast } from 'sonner';
import { reloadMe } from '@/features/auth/session';
import { SlaSettings } from '@/features/sla/sla-settings';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';
import { ChatSettings } from './chat-settings';
import { OrganizationForm } from './organization-form';

export function SettingsPage() {
  const { membership, organizationId, can } = useWorkspace();
  const save = async (body: { name: string }) => {
    await api('/organization', { method: 'PATCH', body, organizationId });
    await reloadMe();
    toast.success('Organization saved');
  };
  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      {can('organization:update') ? (
        <>
          <OrganizationForm
            name={membership.organization.name}
            submitLabel="Save changes"
            save={save}
          />
          <SlaSettings />
          <ChatSettings organization={membership.organization} />
        </>
      ) : (
        <p className="text-muted-foreground">Only admins can change these settings.</p>
      )}
    </div>
  );
}
