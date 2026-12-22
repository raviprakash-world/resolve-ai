import { zodResolver } from '@hookform/resolvers/zod';
import { type Team, teamSchema } from '@resolveai/shared';
import { X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormError, SubmitButton, TextField } from '@/components/form';
import { QueryError } from '@/components/query-error';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebounced } from '@/hooks/use-debounced';
import { useWorkspace } from '@/layouts/app-shell';
import { type Change, useMembers, useTeamChange, useTeams } from './team-api';
import { TeamLayout } from './team-layout';

export function TeamsPage() {
  const { can } = useWorkspace();
  const canManage = can('teams:manage');
  const teams = useTeams();
  return (
    <TeamLayout
      action={
        canManage && (
          <NameDialog
            title="Create team"
            submitLabel="Create team"
            change={{ method: 'POST', path: '/teams' }}
            trigger={<Button>Create team</Button>}
          />
        )
      }
    >
      {teams.isPending ? (
        <Skeleton className="h-28" />
      ) : teams.isError ? (
        <QueryError error={teams.error} retry={teams.refetch} />
      ) : teams.data.length === 0 ? (
        <p className="py-8 text-muted-foreground">
          No teams yet. Teams group people who handle the same kind of tickets, such as Billing.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {teams.data.map((team) => (
            <TeamRow key={team.id} team={team} canManage={canManage} />
          ))}
        </ul>
      )}
    </TeamLayout>
  );
}

function TeamRow({ team, canManage }: { team: Team; canManage: boolean }) {
  const change = useTeamChange();
  const path = `/teams/${team.id}`;
  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold break-words max-sm:basis-full">{team.name}</h2>
        {canManage && (
          <>
            <AddMembersDialog team={team} />
            <NameDialog
              title="Rename team"
              submitLabel="Save name"
              name={team.name}
              change={{ method: 'PATCH', path }}
              trigger={
                <Button variant="outline" size="sm" aria-label={`Rename ${team.name}`}>
                  Rename
                </Button>
              }
            />
            <DeleteDialog team={team} />
          </>
        )}
      </div>
      {team.members.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody in this team yet.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {team.members.map((member) => (
            <li
              key={member.id}
              className="flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-sm"
            >
              {member.name}
              {canManage && (
                <button
                  type="button"
                  aria-label={`Remove ${member.name} from ${team.name}`}
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate({ method: 'DELETE', path: `${path}/members/${member.id}` })
                  }
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <FormError error={change.error} />
    </li>
  );
}

function NameDialog({
  title,
  submitLabel,
  name = '',
  change,
  trigger,
}: {
  title: string;
  submitLabel: string;
  name?: string;
  change: Change;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, formState, reset } = useForm({
    resolver: zodResolver(teamSchema),
    defaultValues: { name },
  });
  const save = useTeamChange(() => setOpen(false));
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        reset({ name });
        save.reset();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(e) => void handleSubmit((body) => save.mutate({ ...change, body }))(e)}
        >
          <TextField
            label="Team name"
            error={formState.errors.name?.message}
            {...register('name')}
          />
          <FormError error={save.error} />
          <SubmitButton pending={save.isPending}>{submitLabel}</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ team }: { team: Team }) {
  const [open, setOpen] = useState(false);
  const remove = useTeamChange(() => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Delete ${team.name}`}>
          Delete
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {team.name}?</DialogTitle>
          <DialogDescription>
            Its members stay in the organization. This can’t be undone.
          </DialogDescription>
        </DialogHeader>
        <FormError error={remove.error} />
        <Button
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => remove.mutate({ method: 'DELETE', path: `/teams/${team.id}` })}
        >
          Delete team
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function AddMembersDialog({ team }: { team: Team }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Add people to ${team.name}`}>
          Add people
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Add people to {team.name}</DialogTitle>
        </DialogHeader>
        <MemberPicker team={team} />
      </DialogContent>
    </Dialog>
  );
}

function MemberPicker({ team }: { team: Team }) {
  const [input, setInput] = useState('');
  const members = useMembers(useDebounced(input.trim()));
  const add = useTeamChange();
  const inTeam = new Set(team.members.map((m) => m.id));
  const active = members.data?.data.filter((m) => m.isActive) ?? [];
  const hidden = (members.data?.meta.total ?? 0) > (members.data?.data.length ?? 0);
  return (
    <div className="grid gap-4">
      <Input
        type="search"
        aria-label="Search members"
        placeholder="Search by name or email"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      {members.isError && <QueryError error={members.error} retry={members.refetch} />}
      {members.isSuccess && active.length === 0 && (
        <p className="text-sm text-muted-foreground">Nobody active matches.</p>
      )}
      <ul className="max-h-72 divide-y overflow-y-auto">
        {active.map((member) => (
          <li key={member.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="block truncate font-medium">{member.name}</span>
              <span className="block truncate text-muted-foreground">{member.email}</span>
            </span>
            {inTeam.has(member.id) ? (
              <span className="px-3 text-muted-foreground">Added</span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Add ${member.name}`}
                disabled={add.isPending}
                onClick={() =>
                  add.mutate({ method: 'PUT', path: `/teams/${team.id}/members/${member.id}` })
                }
              >
                Add
              </Button>
            )}
          </li>
        ))}
      </ul>
      {hidden && (
        <p className="text-sm text-muted-foreground">Not everyone is shown. Search to find more.</p>
      )}
      <FormError error={add.error} />
    </div>
  );
}
