import {
  nextStatuses,
  STATUS_LABELS,
  type Ticket,
  type UpdateTicket,
  updateTicketSchema,
} from '@resolveai/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { type ReactNode, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { DeleteDialog } from '@/components/delete-dialog';
import { FormError, SelectField, SubmitButton, TextAreaField, TextField } from '@/components/form';
import { ListSkeleton } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { NativeSelectOption } from '@/components/ui/native-select';
import { readNotifications } from '@/features/notifications/notifications-api';
import { Deadlines } from '@/features/sla/deadline';
import { useChange } from '@/hooks/use-change';
import { useWorkspace } from '@/layouts/app-shell';
import { formatDateTime } from '@/lib/dates';
import { AssignDialog } from './assign-dialog';
import { Conversation } from './conversation';
import { ReplyForm } from './reply-form';
import { categoryOptions, priorityOptions, StatusLabel } from './ticket-labels';
import { useTicket } from './tickets-api';
import { isSetByAi, Timeline } from './timeline';

export function TicketPage() {
  const { can, organizationId } = useWorkspace();
  const id = useParams().id!;
  const { data: ticket, error, refetch } = useTicket(id);
  const resolve = useChange();

  const version = ticket?.updatedAt;
  useEffect(() => {
    if (!version || document.hidden) return;
    // If it fails, the notification just stays unread.
    readNotifications(organizationId, id).catch(() => {});
  }, [organizationId, id, version]);

  if (error) return <QueryError error={error} retry={refetch} />;
  if (!ticket) return <ListSkeleton />;

  const canChange = can('tickets:manage') && ticket.status !== 'closed';
  return (
    <div className="grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="space-y-6">
        <div className="space-y-2">
          <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            #{ticket.number} <StatusLabel status={ticket.status} />
          </p>
          <div className="flex flex-wrap items-start gap-3">
            <h1 className="mr-auto text-2xl font-semibold tracking-tight break-words">
              {ticket.subject}
            </h1>
            {canChange && <EditDialog ticket={ticket} />}
            {canChange && ticket.status !== 'resolved' && (
              <Button
                disabled={resolve.isPending}
                onClick={() => resolve.mutate({ method: 'POST', path: `/tickets/${id}/resolve` })}
              >
                Resolve
              </Button>
            )}
          </div>
          <FormError error={resolve.error} />
        </div>
        <p className="break-words whitespace-pre-wrap">{ticket.description}</p>
        {ticket.conversationId && (
          <Conversation id={ticket.conversationId} messages={ticket.conversation ?? []} />
        )}
        <Timeline items={ticket.timeline} />
        {canChange ? (
          <ReplyForm ticket={ticket} />
        ) : (
          ticket.status === 'closed' && (
            <p className="text-sm text-muted-foreground">
              This ticket is closed. Create a new one if the problem comes back.
            </p>
          )
        )}
      </div>
      <TicketSidebar ticket={ticket} canChange={canChange} />
    </div>
  );
}

function TicketSidebar({ ticket, canChange }: { ticket: Ticket; canChange: boolean }) {
  const { can } = useWorkspace();
  const navigate = useNavigate();
  const change = useChange();
  const update = (body: UpdateTicket) =>
    change.mutate({ method: 'PATCH', path: `/tickets/${ticket.id}`, body });
  const { customer } = ticket;
  return (
    <aside className="space-y-6 text-sm lg:border-l lg:pl-8">
      <div className="space-y-4">
        <SelectField
          label="Status"
          disabled={!canChange || change.isPending}
          value={ticket.status}
          onChange={(e) => update({ status: e.target.value as Ticket['status'] })}
        >
          {[ticket.status, ...nextStatuses(ticket.status)].map((status) => (
            <NativeSelectOption key={status} value={status}>
              {STATUS_LABELS[status]}
            </NativeSelectOption>
          ))}
        </SelectField>
        {ticket.status === 'resolved' && canChange && (
          <p className="text-muted-foreground">Closing is final. Reopen it by choosing Open.</p>
        )}
        <SelectField
          label="Priority"
          disabled={!canChange || change.isPending}
          value={ticket.priority}
          onChange={(e) => update({ priority: e.target.value as Ticket['priority'] })}
        >
          {priorityOptions}
        </SelectField>
        {isSetByAi(ticket.timeline, 'priority') && <SetByAi />}
        <SelectField
          label="Category"
          disabled={!canChange || change.isPending}
          value={ticket.category ?? ''}
          onChange={(e) => update({ category: (e.target.value || null) as Ticket['category'] })}
        >
          <NativeSelectOption value="">Not set</NativeSelectOption>
          {categoryOptions}
        </SelectField>
        {isSetByAi(ticket.timeline, 'category') && <SetByAi />}
        {ticket.subcategory && (
          <p className="break-words text-muted-foreground">Subcategory: {ticket.subcategory}</p>
        )}
        <FormError error={change.error} />
      </div>
      {ticket.deadlines && (
        <Section title="Deadlines">
          <Deadlines ticket={ticket} />
        </Section>
      )}
      <Section title="Assigned to">
        <p>{ticket.assignee?.name ?? 'Nobody'}</p>
        {ticket.team && <p className="text-muted-foreground">Team {ticket.team.name}</p>}
        {canChange && (
          <div className="pt-1">
            <AssignDialog ticket={ticket} />
          </div>
        )}
      </Section>
      {ticket.classification && (
        <Section title="AI assessment">
          <p className="break-words">{ticket.classification.intent}</p>
          <p className="text-muted-foreground">Mood: {ticket.classification.sentiment}</p>
          {ticket.classification.team && !ticket.team && (
            <p className="text-muted-foreground">Suggested team: {ticket.classification.team}</p>
          )}
        </Section>
      )}
      <Section title="Customer">
        {customer.isDeleted ? (
          <p>{customer.name} (deleted)</p>
        ) : (
          <Link to={`/customers/${customer.id}`} className="font-medium underline">
            {customer.name}
          </Link>
        )}
        {[customer.email, customer.phone, customer.company].map(
          (value) =>
            value && (
              <p key={value} className="break-all text-muted-foreground">
                {value}
              </p>
            ),
        )}
      </Section>
      <Section title="Dates">
        <p>Created {formatDateTime(ticket.createdAt)}</p>
        {ticket.resolvedAt && <p>Resolved {formatDateTime(ticket.resolvedAt)}</p>}
      </Section>
      {can('tickets:delete') && (
        <DeleteDialog
          path={`/tickets/${ticket.id}`}
          name={`ticket #${ticket.number}`}
          description="It disappears from all lists, with its replies and notes."
          submitLabel="Delete ticket"
          trigger={
            <Button variant="outline" size="sm">
              Delete ticket
            </Button>
          }
          onDeleted={() => void navigate('/tickets', { replace: true })}
        />
      )}
    </aside>
  );
}

const SetByAi = () => <p className="-mt-2 text-muted-foreground">Set by AI</p>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function EditDialog({ ticket }: { ticket: Ticket }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Edit</Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit ticket #{ticket.number}</DialogTitle>
        </DialogHeader>
        <EditForm ticket={ticket} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function EditForm({ ticket, close }: { ticket: Ticket; close: () => void }) {
  const { subject, description, subcategory } = ticket;
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(
      updateTicketSchema.pick({ subject: true, description: true, subcategory: true }),
    ),
    defaultValues: { subject, description, subcategory },
  });
  const save = useChange(close);
  const { errors } = formState;
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) =>
        void handleSubmit((body) =>
          save.mutate({ method: 'PATCH', path: `/tickets/${ticket.id}`, body }),
        )(e)
      }
    >
      <TextField label="Subject" error={errors.subject?.message} {...register('subject')} />
      <TextAreaField
        label="Description"
        rows={6}
        error={errors.description?.message}
        {...register('description')}
      />
      <TextField
        label="Subcategory"
        hint="For example: refund, login, damaged"
        error={errors.subcategory?.message}
        {...register('subcategory')}
      />
      <FormError error={save.error} />
      <SubmitButton pending={save.isPending}>Save changes</SubmitButton>
    </form>
  );
}
