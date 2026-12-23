import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { usePassages } from './knowledge-api';

/** What the documents say about a question. */
export function Passages({ question }: { question: string }) {
  const passages = usePassages(question);
  if (passages.isPending) return <ListSkeleton />;
  if (passages.isError) return <QueryError error={passages.error} retry={passages.refetch} />;
  if (passages.data.length === 0) {
    return (
      <p className="py-8 text-muted-foreground">
        No document answers this. Add one that does, or ask in other words.
      </p>
    );
  }
  return (
    <ol aria-label="Passages" className="space-y-4">
      {passages.data.map((passage) => (
        <li key={passage.id} className="rounded-lg border bg-card p-4">
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-medium break-all">{passage.documentName}</span>
            <span className="text-muted-foreground">
              {[passage.page && `Page ${passage.page}`, passage.heading]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <Badge variant={passage.confidence === 'high' ? 'secondary' : 'outline'}>
              {passage.confidence === 'high' ? 'Strong match' : 'Possible match'}
            </Badge>
          </div>
          <p className="text-sm break-words whitespace-pre-line">{passage.text}</p>
        </li>
      ))}
    </ol>
  );
}
