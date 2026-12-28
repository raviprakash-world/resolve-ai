import './lib/zod-config';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { InvitationPage } from '@/features/auth/invitation-page';
import { LoginPage } from '@/features/auth/login-page';
import { ForgotPasswordPage, RegisterPage } from '@/features/auth/request-link-pages';
import { SetPasswordPage } from '@/features/auth/set-password-page';
import { ConversationPage } from '@/features/conversations/conversation-page';
import { ConversationsPage } from '@/features/conversations/conversations-page';
import { CustomerPage } from '@/features/customers/customer-page';
import { CustomersPage } from '@/features/customers/customers-page';
import { KnowledgePage } from '@/features/knowledge/knowledge-page';
import { NotificationsPage } from '@/features/notifications/notifications-page';
import { CreateOrganizationPage } from '@/features/settings/create-organization-page';
import { ProfilePage } from '@/features/settings/profile-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { SystemStatusPage } from '@/features/system-status/system-status-page';
import { MembersPage } from '@/features/team/members-page';
import { TeamsPage } from '@/features/team/teams-page';
import { TicketPage } from '@/features/tickets/ticket-page';
import { TicketsPage } from '@/features/tickets/tickets-page';
import { AppShell } from '@/layouts/app-shell';
import { queryClient } from '@/lib/query-client';
import { NotFoundPage } from '@/pages/not-found-page';
import { followTheme, usePreferences } from '@/stores/preferences';
import './index.css';

followTheme();

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/set-password', element: <SetPasswordPage /> },
  { path: '/invitation', element: <InvitationPage /> },
  { path: '/new-organization', element: <CreateOrganizationPage /> },
  {
    path: '/chat/:organizationId',
    // Loaded apart: visitors do not need the app, and the team does not need the chat.
    lazy: async () => ({ Component: (await import('@/features/chat/chat-page')).ChatPage }),
  },
  { path: '/status', element: <SystemStatusPage /> },
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Navigate to="/tickets" replace /> },
      { path: '/tickets', element: <TicketsPage /> },
      { path: '/tickets/:id', element: <TicketPage /> },
      { path: '/chats', element: <ConversationsPage /> },
      { path: '/chats/:id', element: <ConversationPage /> },
      { path: '/notifications', element: <NotificationsPage /> },
      { path: '/customers', element: <CustomersPage /> },
      { path: '/customers/:id', element: <CustomerPage /> },
      { path: '/knowledge', element: <KnowledgePage /> },
      { path: '/team', element: <MembersPage /> },
      { path: '/team/groups', element: <TeamsPage /> },
      {
        path: '/analytics',
        // Loaded apart: the charts are large, and most pages do not need them.
        lazy: async () => ({
          Component: (await import('@/features/analytics/analytics-page')).AnalyticsPage,
        }),
      },
      { path: '/settings', element: <SettingsPage /> },
      { path: '/profile', element: <ProfilePage /> },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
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
