import { useNavigate } from 'react-router';
import { reloadMe, signOut } from '@/features/auth/session';
import { PublicLayout } from '@/layouts/public-layout';
import { api } from '@/lib/api';
import { usePreferences } from '@/stores/preferences';
import { OrganizationForm } from './organization-form';

export function CreateOrganizationPage() {
  const navigate = useNavigate();
  const create = async (body: { name: string }) => {
    const { data } = await api<{ data: { id: string } }>('/organizations', {
      method: 'POST',
      body,
    });
    usePreferences.setState({ organizationId: data.id });
    await reloadMe();
    await navigate('/', { replace: true });
  };
  return (
    <PublicLayout
      title="Create an organization"
      description="Your team, tickets and documents live here. Joining a team that already uses ResolveAI? Open the invitation in your email instead."
      footer={
        <button type="button" className="underline" onClick={() => void signOut()}>
          Sign out
        </button>
      }
    >
      <OrganizationForm name="" submitLabel="Create organization" save={create} />
    </PublicLayout>
  );
}
