import { zodResolver } from '@hookform/resolvers/zod';
import { type Contact, contactSchema } from '@resolveai/shared';
import { useForm } from 'react-hook-form';
import { FormError, SubmitButton, TextAreaField, TextField } from '@/components/form';
import { Button } from '@/components/ui/button';

export function ContactForm({
  isTeamAvailable,
  message,
  send,
  pending,
  error,
  cancel,
}: {
  isTeamAvailable: boolean;
  message: string;
  send: (contact: Contact) => void;
  pending: boolean;
  error: Error | null;
  cancel: () => void;
}) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(contactSchema),
    defaultValues: { name: '', email: '', message },
  });
  const { errors } = formState;
  return (
    <form
      noValidate
      aria-label="Talk to a person"
      className="grid gap-4"
      onSubmit={(e) => void handleSubmit(send)(e)}
    >
      <p className="text-sm text-muted-foreground">
        {isTeamAvailable
          ? 'Someone from our team is here now. They read this chat and answer you here or by email.'
          : 'Nobody from our team is here right now. A person reads this chat later and answers you by email.'}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Your name"
          autoComplete="name"
          autoFocus
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
      </div>
      <TextAreaField
        label="How can we help?"
        rows={3}
        error={errors.message?.message}
        {...register('message')}
      />
      <FormError error={error} />
      <div className="flex gap-2">
        <SubmitButton pending={pending}>Send</SubmitButton>
        <Button variant="ghost" onClick={cancel} type="button">
          Back to chat
        </Button>
      </div>
    </form>
  );
}
