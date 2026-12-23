import type { Me, Membership, Permission } from '@resolveai/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  Bell,
  BookOpen,
  ChevronsUpDown,
  Contact,
  MessagesSquare,
  Settings,
  Ticket,
  Users,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from 'react-router';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { conversationsQuery, useTeamSocket } from '@/features/conversations/conversations-api';
import { useNotifier } from '@/features/notifications/notifications-api';
import { signOut, useMe } from '@/features/auth/session';
import { RequestError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { type Theme, usePreferences } from '@/stores/preferences';

interface Workspace {
  me: Me;
  membership: Membership;
  /** Null while there is no live connection. */
  socket: Socket | null;
}

/** The signed-in person and the open organization, for every page inside AppShell. */
export function useWorkspace() {
  const { me, membership, socket } = useOutletContext<Workspace>();
  return {
    me,
    membership,
    socket,
    organizationId: membership.organization.id,
    // Only hides what would fail: the API checks every call itself.
    can: (permission: Permission) => membership.permissions.includes(permission),
  };
}

const NAVIGATION: { to: string; label: string; icon: typeof Users; permission: Permission }[] = [
  { to: '/tickets', label: 'Tickets', icon: Ticket, permission: 'tickets:read' },
  { to: '/chats', label: 'Chats', icon: MessagesSquare, permission: 'tickets:read' },
  { to: '/notifications', label: 'Notifications', icon: Bell, permission: 'tickets:read' },
  { to: '/customers', label: 'Customers', icon: Contact, permission: 'customers:read' },
  { to: '/knowledge', label: 'Knowledge', icon: BookOpen, permission: 'knowledge:read' },
  { to: '/team', label: 'Team', icon: Users, permission: 'members:read' },
  { to: '/settings', label: 'Settings', icon: Settings, permission: 'organization:update' },
];

export function AppShell() {
  const me = useMe();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const storedId = usePreferences((s) => s.organizationId);
  // Links in emails say which organization they are about.
  const linkedId = params.get('organization');
  const organizationId = linkedId ?? storedId;
  useEffect(() => {
    if (!linkedId || !me.data) return; // sign in first, and keep the address
    if (me.data.memberships.some((m) => m.organization.id === linkedId)) {
      usePreferences.setState({ organizationId: linkedId });
    }
    setParams(
      (old) => {
        old.delete('organization');
        return old;
      },
      { replace: true },
    );
  }, [linkedId, me.data, setParams]);

  if (me.error) {
    if (me.error instanceof RequestError && me.error.status === 401) {
      const next = encodeURIComponent(location.pathname + location.search);
      return <Navigate to={`/login?next=${next}`} replace />;
    }
    return (
      <main className="mx-auto max-w-md px-6 py-24">
        <QueryError error={me.error} retry={me.refetch} />
      </main>
    );
  }
  if (me.isPending) return <p className="p-6 text-muted-foreground">Loading…</p>;

  const { memberships } = me.data;
  const membership =
    memberships.find((m) => m.organization.id === organizationId) ?? memberships[0];
  if (!membership) return <Navigate to="/new-organization" replace />;
  return <Shell me={me.data} membership={membership} />;
}

function Shell({ me, membership }: Omit<Workspace, 'socket'>) {
  const organizationId = membership.organization.id;
  const canRead = membership.permissions.includes('tickets:read');
  const socket = useTeamSocket(organizationId, canRead);
  const waiting = useQuery({
    ...conversationsQuery(organizationId, 'pageSize=1', socket !== null),
    enabled: canRead,
  });
  const unread = useNotifier(organizationId, socket);
  const counts: Record<string, { count: number; of: string }> = {
    '/chats': { count: waiting.data?.meta.total ?? 0, of: 'waiting' },
    '/notifications': { count: unread, of: 'unread' },
  };

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <header className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2 md:sticky md:top-0 md:h-dvh md:w-60 md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:gap-4 md:border-r md:border-b-0 md:py-4">
        <OrganizationMenu current={membership} memberships={me.memberships} />
        <nav
          aria-label="Main"
          className="flex gap-1 max-md:order-last max-md:w-full max-md:justify-between md:flex-1 md:flex-col"
        >
          {NAVIGATION.filter((n) => membership.permissions.includes(n.permission)).map(
            ({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
                    isActive && 'bg-accent text-foreground',
                  )
                }
              >
                <Icon aria-hidden className="size-4" />
                <span className="max-md:sr-only">{label}</span>
                {!!counts[to]?.count && (
                  <Badge className="ml-auto">
                    {counts[to].count}
                    <span className="sr-only"> {counts[to].of}</span>
                  </Badge>
                )}
              </NavLink>
            ),
          )}
        </nav>
        <UserMenu me={me} />
      </header>
      <main className="min-w-0 flex-1 px-4 py-8 md:px-10">
        {/* The key resets page state, such as an open search, when the organization changes. */}
        <Outlet key={organizationId} context={{ me, membership, socket } satisfies Workspace} />
      </main>
    </div>
  );
}

function OrganizationMenu({
  current,
  memberships,
}: {
  current: Membership;
  memberships: Membership[];
}) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="min-w-0 shrink justify-between px-2 max-md:mr-auto">
          <img src="/favicon.svg" alt="" className="size-5" />
          <span className="flex-1 truncate text-left">{current.organization.name}</span>
          <ChevronsUpDown aria-hidden className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Organizations</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current.organization.id}
          onValueChange={(organizationId) => {
            usePreferences.setState({ organizationId });
            // The open ticket or customer does not exist in the other organization.
            void navigate('/');
          }}
        >
          {memberships.map(({ organization }) => (
            <DropdownMenuRadioItem key={organization.id} value={organization.id}>
              <span className="truncate">{organization.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate('/new-organization')}>
          Create organization
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ me }: { me: Me }) {
  const theme = usePreferences((s) => s.theme);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="min-w-0 shrink justify-start px-2">
          <span className="truncate">{me.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
          {me.email}
        </DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link to="/profile">Profile</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => usePreferences.setState({ theme: value as Theme })}
        >
          <DropdownMenuRadioItem value="system">Same as device</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
