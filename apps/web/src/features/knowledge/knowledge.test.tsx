import type { KnowledgeDocument } from '@resolveai/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/query-client';
import { DocumentList } from './document-list';
import { UploadButton } from './upload-button';

const api = vi.hoisted(() => vi.fn());
const canManage = vi.hoisted(() => ({ value: true }));
vi.mock('@/lib/api', async (original) => ({ ...(await original<object>()), api }));
vi.mock('@/layouts/app-shell', () => ({
  useWorkspace: () => ({ organizationId: 'org', can: () => canManage.value }),
}));

const show = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={queryClient}>
      {ui}
      <Toaster />
    </QueryClientProvider>,
  );
const failed: KnowledgeDocument = {
  id: 'd1',
  name: 'policy.pdf',
  type: 'pdf',
  size: 2048,
  version: 2,
  status: 'failed',
  error: 'This PDF is protected with a password',
  isSearchable: true,
  isPublic: false,
  updatedAt: new Date().toISOString(),
};
beforeEach(() => {
  api.mockReset().mockResolvedValue(undefined);
  canManage.value = true;
});

it('explains a failure, and starts the document again', async () => {
  show(<DocumentList documents={[failed]} />);
  expect(screen.getByText('This PDF is protected with a password')).toBeVisible();
  expect(screen.getByText('The last working version is still used.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Try policy.pdf again' }));
  expect(api).toHaveBeenCalledWith(
    '/knowledge/documents/d1/reindex',
    expect.objectContaining({ method: 'POST' }),
  );
});

it('offers another try only when the first one is over', () => {
  const processing = { ...failed, status: 'processing', error: null } as const;
  const lost = new Date(Date.now() - 11 * 60_000).toISOString();
  show(<DocumentList documents={[processing]} />);
  expect(screen.queryByRole('button', { name: /again/ })).toBeNull();
  show(<DocumentList documents={[{ ...processing, updatedAt: lost }]} />);
  expect(screen.getByRole('button', { name: /again/ })).toBeVisible();
});

it('shows people without permission no actions', () => {
  canManage.value = false;
  show(<DocumentList documents={[failed]} />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('shares a document with the customer chat', async () => {
  show(<DocumentList documents={[failed]} />);
  await userEvent.click(screen.getByRole('checkbox', { name: /policy.pdf/ }));
  expect(api).toHaveBeenCalledWith(
    '/knowledge/documents/d1',
    expect.objectContaining({ method: 'PATCH', body: { isPublic: true } }),
  );
});

it('uploads the good files and names the bad ones', async () => {
  show(<UploadButton path="/knowledge/documents" label="Upload" />);
  const files = [new File(['x'], 'virus.exe'), new File(['x'], 'rules.md')];
  await userEvent
    .setup({ applyAccept: false })
    .upload(screen.getByLabelText('Upload', { selector: 'input' }), files);
  expect(await screen.findByText('virus.exe')).toBeInTheDocument();
  expect(api).toHaveBeenCalledTimes(1);
  const { body } = api.mock.calls[0]![1] as { body: FormData };
  expect((body.get('file') as File).name).toBe('rules.md');
});
