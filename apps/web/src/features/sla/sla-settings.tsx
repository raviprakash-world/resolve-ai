import { zodResolver } from '@hookform/resolvers/zod';
import {
  DEFAULT_SLA_POLICY,
  PRIORITY_LABELS,
  type SlaPolicy,
  slaPolicySchema,
  type TicketPriority,
  ticketPrioritySchema,
} from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { FormError, SelectField, SubmitButton, TextField } from '@/components/form';
import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Input } from '@/components/ui/input';
import { NativeSelectOption } from '@/components/ui/native-select';
import { useChange } from '@/hooks/use-change';
import { useWorkspace } from '@/layouts/app-shell';
import { api } from '@/lib/api';
import { formatDuration, parseDuration } from './duration';

const PRIORITIES = ticketPrioritySchema.options.toReversed();
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const durationSchema = z.string().transform((text, ctx) => {
  const minutes = parseDuration(text);
  if (minutes === null) ctx.addIssue('Write it like 30m, 2h or 1h 30m');
  return minutes ?? z.NEVER;
});
const formSchema = z
  .object({
    isEnabled: z.boolean(),
    targets: z.record(
      ticketPrioritySchema,
      z.object({ response: durationSchema, resolution: durationSchema }),
    ),
    hasHours: z.boolean(),
    hours: z.object({
      timeZone: z.string(),
      days: z.array(z.coerce.number<string>()),
      from: z.string(),
      to: z.string(),
    }),
  })
  .transform(({ hasHours, hours, ...rest }) => ({ ...rest, hours: hasHours ? hours : null }))
  .pipe(slaPolicySchema);

export function SlaSettings() {
  const { organizationId } = useWorkspace();
  const { data, error, refetch } = useQuery({
    queryKey: ['sla', organizationId],
    queryFn: async ({ signal }) =>
      (await api<{ data: SlaPolicy }>('/organization/sla', { organizationId, signal })).data,
  });
  return (
    <section aria-labelledby="sla-settings" className="max-w-xl space-y-6 border-t pt-8">
      <div className="space-y-2">
        <h2 id="sla-settings" className="text-lg font-semibold">
          Deadlines
        </h2>
        <p className="text-muted-foreground">
          How fast your team answers and solves tickets. Whoever has a ticket is warned before a
          deadline. If it is missed, all managers and admins hear of it too. While a ticket waits
          for the customer, the time for solving it stands still.
        </p>
      </div>
      {data ? (
        <SlaForm key={organizationId} policy={data} />
      ) : error ? (
        <QueryError error={error} retry={refetch} />
      ) : (
        <ListSkeleton />
      )}
    </section>
  );
}

function SlaForm({ policy }: { policy: SlaPolicy }) {
  const save = useChange(() => toast.success('Deadlines saved'));
  const { register, handleSubmit, formState, control } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: toForm(policy),
  });
  const { errors } = formState;
  const [isEnabled, hasHours, timeZone] = useWatch({
    control,
    name: ['isEnabled', 'hasHours', 'hours.timeZone'],
  });
  return (
    <form
      noValidate
      aria-labelledby="sla-settings"
      className="grid gap-5"
      onSubmit={(e) =>
        void handleSubmit((body) =>
          save.mutate({ method: 'PUT', path: '/organization/sla', body }),
        )(e)
      }
    >
      <Checkbox label="Give new tickets deadlines" {...register('isEnabled')} />
      {isEnabled ? (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="pb-2 font-medium">Priority</th>
                <th className="pb-2 font-medium">First response</th>
                <th className="pb-2 font-medium">Solution</th>
              </tr>
            </thead>
            <tbody>
              {PRIORITIES.map((priority) => {
                const wrong = errors.targets?.[priority];
                const message = wrong?.response?.message ?? wrong?.resolution?.message;
                const field = (name: 'response' | 'resolution', label: string) => (
                  <Input
                    aria-label={`${PRIORITY_LABELS[priority]}: ${label}`}
                    aria-invalid={!!wrong?.[name]}
                    aria-describedby={wrong?.[name] && `${priority}-note`}
                    // The two are compared, so a change of one checks the other again.
                    {...register(`targets.${priority}.${name}`, {
                      deps: name === 'response' ? `targets.${priority}.resolution` : undefined,
                    })}
                  />
                );
                return (
                  <tr key={priority} className="align-top">
                    <th className="py-3 pr-3 text-left font-normal">{PRIORITY_LABELS[priority]}</th>
                    <td className="py-1 pr-3">{field('response', 'first response')}</td>
                    <td className="py-1">
                      {field('resolution', 'solution')}
                      {message && (
                        <p id={`${priority}-note`} className="pt-1 text-destructive">
                          {message}
                        </p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-sm text-muted-foreground">
            For example 30m, 2h or 1h 30m. A change applies to new tickets, and to open ones that
            get another priority.
          </p>
          <Checkbox label="Count only working hours" {...register('hasHours')} />
          {hasHours && (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Working days</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {DAYS.map((day, i) => (
                    <Checkbox key={day} label={day} value={i + 1} {...register('hours.days')} />
                  ))}
                </div>
                {errors.hours?.days?.message && (
                  <p className="text-sm text-destructive">{errors.hours.days.message}</p>
                )}
              </fieldset>
              <div className="grid grid-cols-2 gap-4">
                <TextField
                  label="From"
                  type="time"
                  error={errors.hours?.from?.message}
                  {...register('hours.from', { deps: 'hours.to' })}
                />
                <TextField
                  label="To"
                  type="time"
                  error={errors.hours?.to?.message}
                  {...register('hours.to')}
                />
              </div>
              <SelectField label="Time zone" {...register('hours.timeZone')}>
                {[...new Set([timeZone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map(
                  (zone) => (
                    <NativeSelectOption key={zone} value={zone}>
                      {zone.replaceAll('_', ' ')}
                    </NativeSelectOption>
                  ),
                )}
              </SelectField>
            </>
          )}
        </>
      ) : (
        policy.isEnabled && (
          <p className="text-sm text-muted-foreground">
            Open tickets lose their deadlines when you save this.
          </p>
        )
      )}
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending} className="justify-self-start">
        Save deadlines
      </SubmitButton>
    </form>
  );
}

function Checkbox({ label, ...props }: { label: string } & React.ComponentProps<'input'>) {
  return (
    <label className="flex w-fit items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" {...props} />
      {label}
    </label>
  );
}

function toForm({ isEnabled, targets, hours }: SlaPolicy): z.input<typeof formSchema> {
  const text = (priority: TicketPriority) => {
    const { response, resolution } = targets[priority] ?? DEFAULT_SLA_POLICY.targets[priority];
    return { response: formatDuration(response), resolution: formatDuration(resolution) };
  };
  return {
    isEnabled,
    targets: {
      critical: text('critical'),
      high: text('high'),
      medium: text('medium'),
      low: text('low'),
    },
    hasHours: hours !== null,
    hours: {
      timeZone: hours?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      days: (hours?.days ?? [1, 2, 3, 4, 5]).map(String),
      from: hours?.from ?? '09:00',
      to: hours?.to ?? '17:00',
    },
  };
}
