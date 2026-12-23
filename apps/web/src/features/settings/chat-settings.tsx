import type { Membership } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { FormError } from '@/components/form';
import { Button } from '@/components/ui/button';
import { reloadMe } from '@/features/auth/session';
import { api } from '@/lib/api';

export function ChatSettings({ organization }: { organization: Membership['organization'] }) {
  const { id: organizationId, chatEnabled } = organization;
  const link = `${location.origin}/chat/${organizationId}`;
  const change = useMutation({
    mutationFn: async () => {
      const body = { chatEnabled: !chatEnabled };
      await api('/organization', { method: 'PATCH', body, organizationId });
      await reloadMe();
    },
  });
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => toast.success('Link copied'),
      () => toast.error('The browser did not allow copying. Select the link instead'),
    );
  return (
    <section aria-labelledby="chat-settings" className="max-w-xl space-y-4 border-t pt-8">
      <div className="space-y-2">
        <h2 id="chat-settings" className="text-lg font-semibold">
          Customer chat
        </h2>
        <p className="text-muted-foreground">
          An AI assistant answers customers from the documents that you share with it on the{' '}
          <Link to="/knowledge" className="underline">
            Knowledge
          </Link>{' '}
          page. Anyone with the link can use it.
        </p>
      </div>
      {chatEnabled && (
        <div className="flex flex-wrap items-center gap-3">
          <a href={link} target="_blank" className="text-sm break-all underline">
            {link}
          </a>
          <Button variant="outline" size="sm" onClick={() => void copy()}>
            Copy link
          </Button>
        </div>
      )}
      <FormError error={change.error} />
      <Button
        variant={chatEnabled ? 'outline' : 'default'}
        disabled={change.isPending}
        onClick={() => change.mutate()}
      >
        {chatEnabled ? 'Turn chat off' : 'Turn chat on'}
      </Button>
    </section>
  );
}
