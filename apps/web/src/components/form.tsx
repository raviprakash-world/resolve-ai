import { type ComponentProps, type ReactNode, useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
}

export function TextField({ label, error, hint, ...props }: FieldProps & ComponentProps<'input'>) {
  const [control, note] = useField(error, hint);
  return (
    <div className="grid gap-2">
      <Label htmlFor={control.id}>{label}</Label>
      <Input {...control} {...props} />
      {note}
    </div>
  );
}

export function TextAreaField({
  label,
  error,
  hint,
  ...props
}: FieldProps & ComponentProps<'textarea'>) {
  const [control, note] = useField(error, hint);
  return (
    <div className="grid gap-2">
      <Label htmlFor={control.id}>{label}</Label>
      <Textarea {...control} {...props} />
      {note}
    </div>
  );
}

function useField(error?: string, hint?: string) {
  const id = useId();
  const text = error ?? hint;
  const control = {
    id,
    'aria-invalid': !!error,
    'aria-describedby': text ? `${id}-note` : undefined,
  };
  const note = text && (
    <p
      id={`${id}-note`}
      className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
    >
      {text}
    </p>
  );
  return [control, note] as const;
}

export function SelectField({
  label,
  children,
  ...props
}: { label: string; children: ReactNode } & Omit<ComponentProps<'select'>, 'size'>) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} {...props}>
        {children}
      </NativeSelect>
    </div>
  );
}

export function FormError({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {error.message}
    </p>
  );
}

export function SubmitButton({
  pending,
  children,
  ...props
}: { pending: boolean } & ComponentProps<typeof Button>) {
  return (
    <Button type="submit" disabled={pending} {...props}>
      {children}
    </Button>
  );
}
