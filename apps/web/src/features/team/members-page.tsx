import { type Member, ROLE_LABELS } from '@resolveai/shared';
import { useState } from 'react';
import { ListSkeleton, Pagination } from '@/components/list';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { useWorkspace } from '@/layouts/app-shell';
import { cn } from '@/lib/utils';
import { AvailabilityLabel } from './availability-label';
import { EditMemberDialog } from './edit-member-dialog';
import { InviteDialog } from './invite-dialog';
import { PendingInvitations } from './pending-invitations';
import { useMembers } from './team-api';
import { TeamLayout } from './team-layout';

export function MembersPage() {
  const { can } = useWorkspace();
  const canManage = can('members:manage');
  const [input, setInput] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(input.trim());
  const members = useMembers(search, page);
  const [editing, setEditing] = useState<Member | null>(null);

  return (
    <TeamLayout action={canManage && <InviteDialog />}>
      {canManage && <PendingInvitations />}

      <Input
        type="search"
        aria-label="Search members"
        placeholder="Search by name or email"
        className="max-w-xs"
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          setPage(1);
        }}
      />

      {members.isPending ? (
        <ListSkeleton />
      ) : members.isError ? (
        <QueryError error={members.error} retry={members.refetch} />
      ) : members.data.data.length === 0 ? (
        <p className="py-8 text-muted-foreground">Nobody matches “{search}”.</p>
      ) : (
        <Table className={cn(members.isPlaceholderData && 'opacity-60')}>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="max-sm:hidden">Job title</TableHead>
              {canManage && (
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.data.data.map((member) => (
              <TableRow key={member.id}>
                <TableCell className="whitespace-normal">
                  <div className="font-medium">{member.name}</div>
                  <div className="break-all text-muted-foreground">{member.email}</div>
                </TableCell>
                <TableCell>
                  {ROLE_LABELS[member.role]}{' '}
                  {member.isActive ? (
                    <AvailabilityLabel availability={member.availability} />
                  ) : (
                    <Badge variant="secondary">Deactivated</Badge>
                  )}
                </TableCell>
                <TableCell className="max-sm:hidden">{member.title}</TableCell>
                {canManage && (
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${member.name}`}
                      onClick={() => setEditing(member)}
                    >
                      Edit
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Pagination meta={members.data?.meta} setPage={setPage} />

      {editing && <EditMemberDialog member={editing} close={() => setEditing(null)} />}
    </TeamLayout>
  );
}
