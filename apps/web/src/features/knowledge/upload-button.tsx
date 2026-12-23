import { documentType, MAX_DOCUMENT_MB } from '@resolveai/shared';
import { type ComponentProps, useRef } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { type Change, useChange } from '@/hooks/use-change';

/** Uploads new documents, or one new version. The API checks the files again. */
export function UploadButton({
  path,
  method = 'POST',
  label,
  ...props
}: Omit<Change, 'body' | 'method'> & { method?: 'POST' | 'PUT'; label: string } & ComponentProps<
    typeof Button
  >) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useChange<unknown>();

  // One after another, so a failure of one file does not stop the others.
  const send = async (files: File[]) => {
    for (const file of files) {
      try {
        if (!documentType(file.name))
          throw new Error('Only PDF, Word, Markdown and text files work');
        if (file.size > MAX_DOCUMENT_MB * 1024 * 1024) {
          throw new Error(`The file is larger than ${MAX_DOCUMENT_MB} MB`);
        }
        const body = new FormData();
        body.append('file', file);
        await upload.mutateAsync({ method, path, body });
      } catch (err) {
        toast.error(file.name, { description: (err as Error).message, duration: 10_000 });
      }
    }
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={label}
        accept=".pdf,.docx,.md,.markdown,.txt"
        multiple={method === 'POST'}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ''; // so the same file can be chosen again
          void send(files);
        }}
      />
      <Button disabled={upload.isPending} onClick={() => input.current?.click()} {...props}>
        {upload.isPending ? 'Uploading…' : label}
      </Button>
    </>
  );
}
