import { type Member, ROLE_LABELS } from '@resolveai/shared';
import { useState } from 'react';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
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

  const meta = members.data?.meta;
  const lastPage = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;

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
        <div className="space-y-3" aria-label="Loading members">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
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
                  {!member.isActive && <Badge variant="secondary">Deactivated</Badge>}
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

      {lastPage > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          Page {page} of {lastPage}
          <Button
            variant="outline"
            size="sm"
            disabled={page >= lastPage}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}

      {editing && <EditMemberDialog member={editing} close={() => setEditing(null)} />}
    </TeamLayout>
  );
}
