import type { KnowledgeDocument } from '@resolveai/shared';
import { DeleteDialog } from '@/components/delete-dialog';
import { FormError } from '@/components/form';
import { Button } from '@/components/ui/button';
import { useChange } from '@/hooks/use-change';
import { useWorkspace } from '@/layouts/app-shell';
import { formatAgo } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { UploadButton } from './upload-button';

const STATUS = {
  processing: { label: 'Processing', dot: 'bg-warning animate-pulse' },
  ready: { label: 'Ready', dot: 'bg-primary' },
  failed: { label: 'Failed', dot: 'bg-destructive' },
};

export function DocumentList({ documents }: { documents: KnowledgeDocument[] }) {
  const { can } = useWorkspace();
  return (
    <ul aria-label="Documents" className="divide-y border-y text-sm">
      {documents.map((document) => {
        const { label, dot } = STATUS[document.status];
        return (
          <li
            key={document.id}
            className="flex flex-col gap-x-6 gap-y-3 py-3 md:flex-row md:items-center"
          >
            <div className="min-w-0 flex-1">
              <div className="font-medium wrap-anywhere">{document.name}</div>
              <div className="text-muted-foreground">
                {formatSize(document.size)}
                {document.version > 1 && ` · Version ${document.version}`}
                {` · ${formatAgo(document.updatedAt)}`}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dot)} />
                {label}
              </span>
              <ChatAccess document={document} />
              {document.error && <p className="text-destructive">{document.error}</p>}
              {document.status !== 'ready' && document.isSearchable && (
                <p className="text-muted-foreground">The last working version is still used.</p>
              )}
            </div>
            {can('knowledge:manage') && <Actions document={document} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Off for new documents, because everyone with the chat link can get their text. */
function ChatAccess({ document }: { document: KnowledgeDocument }) {
  const { can } = useWorkspace();
  const share = useChange();
  if (!can('knowledge:manage')) {
    return document.isPublic && <p className="text-muted-foreground">Used in customer chat</p>;
  }
  return (
    <>
      <label className="flex w-fit items-center gap-2 text-muted-foreground">
        <input
          type="checkbox"
          className="accent-primary"
          aria-label={`Use ${document.name} in customer chat`}
          checked={share.isPending ? !document.isPublic : document.isPublic}
          disabled={share.isPending}
          onChange={(e) =>
            share.mutate({
              method: 'PATCH',
              path: `/knowledge/documents/${document.id}`,
              body: { isPublic: e.target.checked },
            })
          }
        />
        Use in customer chat
      </label>
      <FormError error={share.error} />
    </>
  );
}

function Actions({ document }: { document: KnowledgeDocument }) {
  const path = `/knowledge/documents/${document.id}`;
  const reindex = useChange();
  return (
    <div className="flex flex-wrap gap-2 md:w-72 md:justify-end">
      {(document.status === 'failed' || isStuck(document)) && (
        <Button
          variant="outline"
          size="sm"
          disabled={reindex.isPending}
          aria-label={`Try ${document.name} again`}
          onClick={() => reindex.mutate({ method: 'POST', path: `${path}/reindex` })}
        >
          Try again
        </Button>
      )}
      <UploadButton
        method="PUT"
        path={`${path}/file`}
        label="New version"
        aria-label={`Upload a new version of ${document.name}`}
        variant="outline"
        size="sm"
      />
      <DeleteDialog
        path={path}
        name={document.name}
        description="The file and its text are deleted for good. Nothing can be answered from it any more."
        submitLabel="Delete document"
        trigger={
          <Button variant="outline" size="sm" aria-label={`Delete ${document.name}`}>
            Delete
          </Button>
        }
      />
      <FormError error={reindex.error} />
    </div>
  );
}

/** All automatic tries take about two minutes, so after ten the job must have been lost. */
const isStuck = ({ status, updatedAt }: KnowledgeDocument) =>
  status === 'processing' && Date.now() - Date.parse(updatedAt) > 10 * 60_000;

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
