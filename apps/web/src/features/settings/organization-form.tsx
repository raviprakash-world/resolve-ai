import { zodResolver } from '@hookform/resolvers/zod';
import { organizationSchema } from '@resolveai/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { FormError, SubmitButton, TextField } from '@/components/form';

export function OrganizationForm({
  name,
  submitLabel,
  save,
}: {
  name: string;
  submitLabel: string;
  save: (body: { name: string }) => Promise<unknown>;
}) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(organizationSchema),
    defaultValues: { name },
  });
  const mutation = useMutation({ mutationFn: save });
  return (
    <form
      noValidate
      className="grid max-w-sm gap-5"
      onSubmit={(e) => void handleSubmit((body) => mutation.mutate(body))(e)}
    >
      <TextField
        label="Organization name"
        autoComplete="organization"
        error={formState.errors.name?.message}
        {...register('name')}
      />
      <FormError error={mutation.error} />
      <SubmitButton pending={mutation.isPending} className="justify-self-start">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
