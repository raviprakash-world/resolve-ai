import type { ReplySuggestion as Suggestion } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { FormError } from '@/components/form';
import { Button } from '@/components/ui/button';
import { sourceLabel } from '@/features/knowledge/source-label';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';

/** An AI draft that the agent can take over into the reply. It never sends anything. */
export function ReplySuggestion({
  ticketId,
  use,
}: {
  ticketId: string;
  use: (reply: string) => void;
}) {
  const { organizationId } = useWorkspace();
  const suggest = useMutation({
    mutationFn: async (previous?: string) => {
      const options = {
        method: 'POST',
        body: { previous },
        organizationId,
        timeout: 50_000,
      } as const;
      return (await api<{ data: Suggestion }>(`/tickets/${ticketId}/suggestion`, options)).data;
    },
  });
  const { data } = suggest;

  if (!data) {
    return (
      <div className="space-y-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={suggest.isPending}
          // After "Write another" has failed, this still asks for another one.
          onClick={() => suggest.mutate(suggest.variables)}
        >
          <Sparkles aria-hidden />
          {suggest.isPending ? 'Writing a draft…' : 'Suggest reply'}
        </Button>
        <FormError error={suggest.error} />
      </div>
    );
  }
  return (
    <section
      aria-label="Suggested reply"
      className="space-y-4 rounded-md border bg-muted p-4 text-sm"
    >
      <div className="space-y-1">
        <p className="break-words">{data.summary}</p>
        <p className="break-words">
          <span className="font-semibold">Next step:</span> {data.nextAction}
        </p>
      </div>
      <blockquote className="border-l-2 border-primary pl-4 break-words whitespace-pre-wrap">
        {data.reply}
      </blockquote>
      <Sources sources={data.sources} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            use(data.reply);
            suggest.reset();
          }}
        >
          Use as draft
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => suggest.mutate(data.reply)}
        >
          Write another
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => suggest.reset()}>
          Dismiss
        </Button>
      </div>
    </section>
  );
}

function Sources({ sources }: { sources: Suggestion['sources'] }) {
  if (sources.length === 0) {
    return (
      <p className="text-warning">No document answers this, so check every statement yourself.</p>
    );
  }
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground">Based on:</p>
      <ul className="list-disc pl-5">
        {sources.map((source) => (
          <li key={JSON.stringify(source)} className="break-words">
            {sourceLabel(source)}
            {!source.isPublic && <span className="text-warning"> (not shared with customers)</span>}
          </li>
        ))}
      </ul>
      {sources.some((source) => !source.isPublic) ? (
        <p className="text-warning">
          Before you send it, check the facts, and that it gives away nothing internal.
        </p>
      ) : (
        <p className="text-muted-foreground">Check the facts before you send it.</p>
      )}
    </div>
  );
}
