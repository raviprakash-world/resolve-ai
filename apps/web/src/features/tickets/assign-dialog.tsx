import type { AssignTicket, Ticket } from '@resolveai/shared';
import { useState } from 'react';
import { FormError, SelectField, TextField } from '@/components/form';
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
import { AvailabilityLabel } from '@/features/team/availability-label';
import { useTeams } from '@/features/team/team-api';
import { useChange } from '@/hooks/use-change';
import { useDebounced } from '@/hooks/use-debounced';
import { useAssignees } from './tickets-api';

export function AssignDialog({ ticket }: { ticket: Ticket }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {ticket.assignee || ticket.team ? 'Reassign' : 'Assign'}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Assign ticket #{ticket.number}</DialogTitle>
        </DialogHeader>
        <AssignForm ticket={ticket} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AssignForm({ ticket, close }: { ticket: Ticket; close: () => void }) {
  const [teamId, setTeamId] = useState(ticket.team?.id ?? '');
  const [input, setInput] = useState('');
  const teams = useTeams();
  const people = useAssignees(useDebounced(input.trim()), teamId);
  const change = useChange(close);
  const assign = (who: AssignTicket) =>
    change.mutate({
      method: 'POST',
      path: `/tickets/${ticket.id}/assign`,
      body: { teamId: teamId || null, ...who },
    });
  return (
    <div className="grid gap-4">
      <SelectField label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
        <NativeSelectOption value="">No team</NativeSelectOption>
        {teams.data?.map((team) => (
          <NativeSelectOption key={team.id} value={team.id}>
            {team.name}
          </NativeSelectOption>
        ))}
      </SelectField>
      <div className="flex flex-wrap gap-2">
        {teamId && (
          <Button size="sm" disabled={change.isPending} onClick={() => assign({ auto: true })}>
            Give to the least busy person
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={change.isPending}
          onClick={() => assign({ assigneeId: null })}
        >
          {teamId ? 'Leave for the whole team' : 'Assign to nobody'}
        </Button>
      </div>
      <TextField
        label="Or choose a person"
        type="search"
        placeholder="Search by name"
        maxLength={100}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      {people.isError && <QueryError error={people.error} retry={people.refetch} />}
      {people.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">Nobody active matches.</p>
      )}
      <ul className="grid max-h-64 gap-1 overflow-y-auto">
        {people.data?.map((person) => (
          <li key={person.id}>
            <Button
              variant="ghost"
              className="w-full justify-between"
              disabled={change.isPending}
              onClick={() => assign({ assigneeId: person.id })}
            >
              <span className="mr-auto truncate">{person.name}</span>
              <AvailabilityLabel availability={person.availability} />
              <span className="font-normal text-muted-foreground">
                {person.activeTickets} active
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <FormError error={change.error} />
    </div>
  );
}
