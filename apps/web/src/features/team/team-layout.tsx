import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { cn } from '@/lib/utils';

export function TeamLayout({ action, children }: { action?: ReactNode; children: ReactNode }) {
  const tab = ({ isActive }: { isActive: boolean }) =>
    cn(
      'border-b-2 border-transparent pb-2 text-sm font-medium text-muted-foreground hover:text-foreground',
      isActive && 'border-primary text-foreground',
    );
  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
        {action}
      </div>
      <nav aria-label="Team" className="flex gap-5 border-b">
        <NavLink to="/team" end className={tab}>
          Members
        </NavLink>
        <NavLink to="/team/groups" className={tab}>
          Teams
        </NavLink>
      </nav>
      {children}
    </div>
  );
}
