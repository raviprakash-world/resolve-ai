import './lib/zod-config';
import { QueryClientProvider } from '@tanstack/react-query';
import { type ComponentType, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { AppShell } from '@/layouts/app-shell';
import { queryClient } from '@/lib/query-client';
import { CrashPage } from '@/pages/crash-page';
import { NotFoundPage } from '@/pages/not-found-page';
import { followTheme, usePreferences } from '@/stores/preferences';
import './index.css';

followTheme();

// After an update the files of the old version are gone, and an open page cannot load the next one.
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('reloadedAt'));
  if (Date.now() - last < 60_000) return; // it did not help
  sessionStorage.setItem('reloadedAt', String(Date.now()));
  location.reload();
});

/** Each page is its own file, loaded when it is opened. */
const page =
  <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  async () => ({ Component: (await load())[name] });

const router = createBrowserRouter([
  {
    errorElement: <CrashPage />,
    hydrateFallbackElement: <p className="p-6 text-muted-foreground">Loading…</p>,
    children: [
      { path: '/login', lazy: page(() => import('@/features/auth/login-page'), 'LoginPage') },
      {
        path: '/register',
        lazy: page(() => import('@/features/auth/request-link-pages'), 'RegisterPage'),
      },
      {
        path: '/forgot-password',
        lazy: page(() => import('@/features/auth/request-link-pages'), 'ForgotPasswordPage'),
      },
      {
        path: '/set-password',
        lazy: page(() => import('@/features/auth/set-password-page'), 'SetPasswordPage'),
      },
      {
        path: '/invitation',
        lazy: page(() => import('@/features/auth/invitation-page'), 'InvitationPage'),
      },
      {
        path: '/new-organization',
        lazy: page(
          () => import('@/features/settings/create-organization-page'),
          'CreateOrganizationPage',
        ),
      },
      {
        path: '/chat/:organizationId',
        lazy: page(() => import('@/features/chat/chat-page'), 'ChatPage'),
      },
      {
        path: '/status',
        lazy: page(() => import('@/features/system-status/system-status-page'), 'SystemStatusPage'),
      },
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <Navigate to="/tickets" replace /> },
          {
            path: '/tickets',
            lazy: page(() => import('@/features/tickets/tickets-page'), 'TicketsPage'),
          },
          {
            path: '/tickets/:id',
            lazy: page(() => import('@/features/tickets/ticket-page'), 'TicketPage'),
          },
          {
            path: '/chats',
            lazy: page(
              () => import('@/features/conversations/conversations-page'),
              'ConversationsPage',
            ),
          },
          {
            path: '/chats/:id',
            lazy: page(
              () => import('@/features/conversations/conversation-page'),
              'ConversationPage',
            ),
          },
          {
            path: '/notifications',
            lazy: page(
              () => import('@/features/notifications/notifications-page'),
              'NotificationsPage',
            ),
          },
          {
            path: '/customers',
            lazy: page(() => import('@/features/customers/customers-page'), 'CustomersPage'),
          },
          {
            path: '/customers/:id',
            lazy: page(() => import('@/features/customers/customer-page'), 'CustomerPage'),
          },
          {
            path: '/knowledge',
            lazy: page(() => import('@/features/knowledge/knowledge-page'), 'KnowledgePage'),
          },
          {
            path: '/team',
            lazy: page(() => import('@/features/team/members-page'), 'MembersPage'),
          },
          {
            path: '/team/groups',
            lazy: page(() => import('@/features/team/teams-page'), 'TeamsPage'),
          },
          {
            path: '/analytics',
            lazy: page(() => import('@/features/analytics/analytics-page'), 'AnalyticsPage'),
          },
          {
            path: '/settings',
            lazy: page(() => import('@/features/settings/settings-page'), 'SettingsPage'),
          },
          {
            path: '/profile',
            lazy: page(() => import('@/features/settings/profile-page'), 'ProfilePage'),
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

function App() {
  const theme = usePreferences((s) => s.theme);
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster theme={theme} position="bottom-right" />
    </QueryClientProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
