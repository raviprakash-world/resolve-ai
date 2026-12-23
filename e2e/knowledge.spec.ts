import { expect, test } from '@playwright/test';
import { emailedLink, newPage, PASSWORD } from './helpers.js';

const POLICY = `# Refunds

You can return items within 30 days. The refund reaches your card in 5 working days.

# Delivery

Orders ship every working day and take 2 to 3 days in Germany.
`;

test('upload documents, see why one fails, search, replace, delete', async ({ browser }) => {
  const { page, problems } = await newPage(await browser.newContext());
  const email = `kim-${Date.now()}@example.com`;
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });

  await test.step('prepare an account (accounts.spec.ts covers these pages)', async () => {
    const post = (path: string, data: object, headers = {}) =>
      page.request.post(`/api/v1${path}`, { data, headers });
    await post('/auth/register', { email, name: 'Kim Knows' });
    const token = (await emailedLink(page, email)).split('#')[1];
    const res = await post('/auth/set-password', { token, password: PASSWORD });
    const { data } = (await res.json()) as { data: { accessToken: string } };
    const headers = { authorization: `Bearer ${data.accessToken}` };
    expect((await post('/organizations', { name: 'Initech' }, headers)).ok()).toBe(true);
  });

  await test.step('upload several files at once', async () => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Knowledge' }).click();
    await expect(page.getByText('No documents yet.')).toBeVisible();
    await page
      .getByLabel('Upload documents')
      .first()
      .setInputFiles([
        { name: 'policy.md', mimeType: 'text/markdown', buffer: Buffer.from(POLICY) },
        { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 no') },
        { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') },
      ]);
    await expect(page.getByText('Only PDF, Word, Markdown and text files work')).toBeVisible();
    // This message comes from the real parser in the AI service.
    await expect(row('broken.pdf').getByText('This file is damaged')).toBeVisible({
      timeout: 20_000,
    });
  });

  // Without a Gemini key, as on GitHub, the app must say so instead of pretending to work.
  const ready = row('policy.md').getByText('Ready');
  const off = row('policy.md').getByText('AI is not set up');
  await expect(ready.or(off)).toBeVisible({ timeout: 30_000 });
  const hasAi = await ready.isVisible();
  if (process.env.E2E_AI) expect(hasAi).toBe(true);

  await test.step('ask a question', async () => {
    await page.getByLabel('Question').fill('When do I get my money back?');
    await page.getByRole('button', { name: 'Search' }).click();
    if (hasAi) {
      const first = page.getByRole('list', { name: 'Passages' }).getByRole('listitem').first();
      await expect(first).toContainText('policy.md');
      await expect(first).toContainText('5 working days');
    } else {
      await expect(page.getByRole('alert')).toContainText('AI is not set up', { timeout: 20_000 });
    }
    await page.goBack();
  });

  await test.step('replace the broken file, then delete it', async () => {
    await row('broken.pdf')
      .locator('input[type=file]')
      .setInputFiles({ name: 'faq.txt', mimeType: 'text/plain', buffer: Buffer.from('Hello') });
    await expect(row('faq.txt').getByText('Version 2')).toBeVisible();
    await page.getByRole('button', { name: 'Delete faq.txt' }).click();
    await page.getByRole('button', { name: 'Delete document' }).click();
    await expect(row('faq.txt')).toBeHidden();
    await expect(row('policy.md')).toBeVisible();
  });

  expect(problems).toEqual([]);
});
