import type { ReactNode } from 'react';
import { FormError } from '@/components/form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useChange } from '@/hooks/use-change';

/** After a successful deletion the thing it belongs to is gone, so this unmounts with it. */
export function DeleteDialog({
  path,
  name,
  description,
  trigger,
  submitLabel,
  onDeleted,
}: {
  path: string;
  name: string;
  description: string;
  trigger: ReactNode;
  submitLabel: string;
  onDeleted?: () => void;
}) {
  const remove = useChange(onDeleted);
  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">Delete {name}?</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormError error={remove.error} />
        <Button
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => remove.mutate({ method: 'DELETE', path })}
        >
          {submitLabel}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
