import { zodResolver } from '@hookform/resolvers/zod';
import { replySchema, type Ticket } from '@resolveai/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormError, SubmitButton, TextAreaField } from '@/components/form';
import { useChange } from '@/hooks/use-change';
import { cn } from '@/lib/utils';
import { ReplySuggestion } from './reply-suggestion';

export function ReplyForm({ ticket: { id, customer } }: { ticket: Ticket }) {
  const canReply = customer.email !== null && !customer.isDeleted;
  const [wantsNote, setWantsNote] = useState(false);
  const isInternal = wantsNote || !canReply;
  const { register, handleSubmit, formState, reset, getValues, setValue } = useForm({
    resolver: zodResolver(replySchema.pick({ body: true })),
    defaultValues: { body: '' },
  });
  const send = useChange(() => {
    toast.success(isInternal ? 'Note added' : 'Reply sent');
    reset();
  });
  return (
    <form
      noValidate
      className={cn('grid gap-4 rounded-lg border p-4', isInternal ? 'bg-warning/10' : 'bg-card')}
      onSubmit={(e) =>
        void handleSubmit(({ body }) =>
          send.mutate({ method: 'POST', path: `/tickets/${id}/reply`, body: { body, isInternal } }),
        )(e)
      }
    >
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <legend className="sr-only">Who can read this</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="audience"
            className="accent-primary"
            checked={!isInternal}
            disabled={!canReply}
            onChange={() => setWantsNote(false)}
          />
          Reply to customer
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="audience"
            className="accent-primary"
            checked={isInternal}
            onChange={() => setWantsNote(true)}
          />
          Internal note
        </label>
      </fieldset>
      {!isInternal && (
        <ReplySuggestion
          ticketId={id}
          // Added to what the agent has typed, never in place of it.
          use={(draft) => {
            const body = [getValues('body').trim(), draft].filter(Boolean).join('\n\n');
            setValue('body', body, { shouldValidate: true });
          }}
        />
      )}
      <TextAreaField
        label={isInternal ? 'Note' : 'Reply'}
        rows={4}
        hint={
          !canReply
            ? 'You can’t reply: this customer has no email address.'
            : isInternal
              ? 'Only your organization can read this.'
              : `Goes to ${customer.email} by email.`
        }
        error={formState.errors.body?.message}
        {...register('body')}
      />
      <FormError error={send.error} />
      <SubmitButton pending={send.isPending} className="justify-self-start">
        {isInternal ? 'Add note' : 'Send reply'}
      </SubmitButton>
    </form>
  );
}
