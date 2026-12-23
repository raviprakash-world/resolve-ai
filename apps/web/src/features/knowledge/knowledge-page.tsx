import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ListSkeleton, Pagination } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { SearchFilter } from '@/components/search-filter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFilters } from '@/hooks/use-filters';
import { useWorkspace } from '@/layouts/app-shell';
import { DocumentList } from './document-list';
import { useDocuments } from './knowledge-api';
import { Passages } from './passages';
import { UploadButton } from './upload-button';

export function KnowledgePage() {
  const { can } = useWorkspace();
  const filters = useFilters();
  const navigate = useNavigate();
  const question = filters.params.get('question') ?? '';
  // A new history entry, so the back button returns to the documents.
  const ask = (q: string) => void navigate(q ? `?${new URLSearchParams({ question: q })}` : '?');

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Knowledge</h1>
        {can('knowledge:manage') && (
          <UploadButton path="/knowledge/documents" label="Upload documents" />
        )}
      </div>
      {/* The key empties the field when the question is cleared. */}
      <QuestionForm key={question} question={question} ask={ask} />
      {question ? <Passages question={question} /> : <Documents filters={filters} />}
    </div>
  );
}

function QuestionForm({ question, ask }: { question: string; ask: (question: string) => void }) {
  const [input, setInput] = useState(question);
  return (
    <form
      role="search"
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        ask(input.trim());
      }}
    >
      <Input
        aria-label="Question"
        placeholder="Ask your documents, for example: How long do refunds take?"
        className="min-w-0 flex-1 max-sm:basis-full"
        maxLength={500}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <Button type="submit" variant="outline">
        Search
      </Button>
      {question && (
        <Button type="button" variant="ghost" onClick={() => ask('')}>
          Show documents
        </Button>
      )}
    </form>
  );
}

function Documents({ filters }: { filters: ReturnType<typeof useFilters> }) {
  const { params, setFilter } = filters;
  const documents = useDocuments(params.toString());
  if (documents.isPending) return <ListSkeleton />;
  if (documents.isError) return <QueryError error={documents.error} retry={documents.refetch} />;
  const { data, meta } = documents.data;
  return (
    <>
      {(params.size > 0 || meta.total > meta.pageSize) && (
        <SearchFilter filters={filters} label="Find a document" placeholder="File name" />
      )}
      {data.length === 0 ? (
        <p className="py-8 text-muted-foreground">
          {params.size
            ? 'No document matches.'
            : 'No documents yet. Upload policies, manuals or answers to common questions: PDF, Word, Markdown or text, up to 10 MB each.'}
        </p>
      ) : (
        <DocumentList documents={data} />
      )}
      <Pagination meta={meta} setPage={(page) => setFilter('page', String(page))} />
    </>
  );
}
