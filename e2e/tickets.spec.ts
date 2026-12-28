import { expect, test } from '@playwright/test';
import { emailedLink, newPage, PASSWORD } from './helpers.js';

const run = Date.now();
const API = '/api/v1';

test('customer, ticket, assignment, note, reply by email, resolve', async ({ browser }) => {
  const email = `tia-${run}@example.com`;
  const customerEmail = `cleo-${run}@example.com`;
  const { page, problems } = await newPage(await browser.newContext());

  await test.step('prepare an account with a team (accounts.spec.ts covers these pages)', async () => {
    const post = async (path: string, data: object, headers = {}) => {
      const res = await page.request.post(API + path, { data, headers });
      expect(res.ok()).toBe(true);
      return res.status() === 204 ? null : ((await res.json()) as { data: never }).data;
    };
    await post('/auth/register', { email, name: 'Tia Lead' });
    const token = (await emailedLink(page, email)).split('#')[1];
    const session = (await post('/auth/set-password', { token, password: PASSWORD }))!;
    const auth = { authorization: `Bearer ${(session as { accessToken: string }).accessToken}` };
    const org = (await post('/organizations', { name: 'Globex' }, auth))! as { id: string };
    const headers = { ...auth, 'x-organization-id': org.id };
    const team = (await post('/teams', { name: 'Billing' }, headers))! as { id: string };
    const res = await page.request.get(`${API}/members`, { headers });
    const [member] = ((await res.json()) as { data: { id: string }[] }).data;
    await page.request.put(`${API}/teams/${team.id}/members/${member!.id}`, { headers });
  });

  await test.step('add a customer while creating a ticket', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'New ticket' }).click();
    await page.getByRole('button', { name: 'Add customer' }).click();
    await page.getByLabel('Name').fill('Cleo Customer');
    await page.getByLabel('Email').fill(customerEmail);
    await page.getByLabel('Tags').fill('VIP, trial');
    await page.getByRole('button', { name: 'Add customer' }).click();
    await expect(page.getByRole('heading', { name: 'New ticket for Cleo Customer' })).toBeVisible();
    await page.getByRole('button', { name: 'Create ticket' }).click();
    await expect(page.getByText('Enter a subject')).toBeVisible();
    await page.getByLabel('Subject').fill('Charged twice');
    await page.getByLabel('Description').fill('My card was charged two times.');
    await page.getByRole('dialog').getByLabel('Priority').selectOption('high');
    await page.getByRole('button', { name: 'Create ticket' }).click();
    await expect(page.getByRole('heading', { name: 'Charged twice' })).toBeVisible();
  });

  await test.step('change the deadlines, and see those of the ticket', async () => {
    const ticket = page.url();
    await expect(page.getByText('Due in 30 minutes')).toBeVisible();
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Critical: first response').fill('5m');
    await page.getByRole('button', { name: 'Save deadlines' }).click();
    await expect(page.getByText('Deadlines saved')).toBeVisible();
    await page.goto(ticket);
    await page.getByLabel('Priority').selectOption('critical');
    await expect(page.getByText(/Due in [45] minutes/)).toBeVisible();
    await page.getByLabel('Priority').selectOption('high');
    await expect(page.getByText(/Due in (29|30) minutes/)).toBeVisible();
  });

  await test.step('see it in the analytics', async () => {
    const ticket = page.url();
    await page.getByRole('link', { name: 'Analytics' }).click();
    const people = page.getByRole('region', { name: 'People' });
    await expect(people.getByRole('row', { name: /^Tia Lead/ })).toBeVisible();
    const kinds = page.getByRole('list', { name: 'By priority' });
    await expect(kinds.getByRole('listitem').filter({ hasText: 'High' })).toHaveText('High1');
    const chart = page.getByRole('region', { name: 'New and solved tickets' });
    await expect(chart.locator('path.recharts-line-curve')).toHaveCount(2);
    await page.goto(ticket);
  });

  await test.step('assign it automatically and classify it', async () => {
    await page.getByRole('button', { name: 'Assign', exact: true }).click();
    await page.getByRole('dialog').getByLabel('Team').selectOption({ label: 'Billing' });
    await page.getByRole('button', { name: 'Give to the least busy person' }).click();
    await expect(page.getByText(/used automatic assignment: .*assigned it to Tia/)).toBeVisible();
    const category = page.getByLabel('Category');
    if (process.env.E2E_AI) {
      await expect(page.getByText(/AI set category to Billing/)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('Set by AI')).toHaveCount(1);
      await category.selectOption('account');
      await expect(page.getByText('changed category from Billing to Account')).toBeVisible();
      await expect(page.getByText('Set by AI')).toBeHidden();
    } else {
      await category.selectOption('billing');
      await expect(page.getByText('changed category from not set to Billing')).toBeVisible();
    }
    // Chosen by a person while creating the ticket.
    await expect(page.getByLabel('Priority')).toHaveValue('high');
  });

  await test.step('write a note, then a reply that reaches the customer', async () => {
    await page.getByRole('radio', { name: 'Internal note' }).check();
    await page.getByLabel('Note', { exact: true }).fill('Check with finance');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('article').getByText('Check with finance')).toBeVisible();
    await page.getByRole('radio', { name: 'Reply to customer' }).check();
    await page.getByLabel('Reply', { exact: true }).fill('We refunded one payment.');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByRole('article').getByText('We refunded one payment.')).toBeVisible();
    const mailpit = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
    const params = { query: `to:"${customerEmail}"` };
    const mail = await page.request.get(`${mailpit}/view/latest.txt`, { params });
    expect(await mail.text()).toContain('We refunded one payment.');
    expect(await mail.text()).not.toContain('finance');
  });

  await test.step('a colleague hears about a ticket at once and by email', async () => {
    const colleague = `ned-${run}@example.com`;
    await page.getByRole('link', { name: 'Team' }).click();
    await page.getByRole('button', { name: 'Invite person' }).click();
    await page.getByLabel('Email').fill(colleague);
    await page.getByRole('button', { name: 'Send invitation' }).click();
    const invitation = await emailedLink(page, colleague);
    const ned = await newPage(await browser.newContext());
    await ned.page.goto(invitation);
    await ned.page.getByLabel('Your name').fill('Ned Helper');
    await ned.page.getByLabel('Choose a password').fill(PASSWORD);
    await ned.page.getByRole('button', { name: 'Create account and join' }).click();
    await expect(ned.page.getByRole('heading', { name: 'Tickets' })).toBeVisible();

    await page.getByRole('link', { name: 'Tickets' }).click();
    await page.getByRole('link', { name: 'Charged twice' }).click();
    await page.getByRole('button', { name: 'Reassign' }).click();
    await page.getByRole('dialog').getByLabel('Team').selectOption({ label: 'No team' });
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Ned Helper/ })
      .click();

    await expect(ned.page.getByText('Tia Lead assigned a ticket to you')).toBeVisible();
    await ned.page.getByRole('link', { name: 'Notifications 1 unread' }).click();
    await expect(ned.page.getByRole('listitem').getByText('Unread')).toBeVisible();

    const link = await emailedLink(ned.page, colleague, /(\/tickets\/\S+)/);
    expect(link).toContain('?organization=');
    await ned.page.goto(link);
    await expect(ned.page.getByRole('heading', { name: 'Charged twice' })).toBeVisible();
    await expect(ned.page).toHaveURL(/\/tickets\/[\w-]+$/);
    await expect(ned.page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();

    await ned.page.goto('/profile');
    await ned.page.getByLabel('Someone changes the status of my ticket').selectOption('off');
    await expect(ned.page.getByLabel('Someone changes the status of my ticket')).toBeEnabled();
    await ned.page.reload();
    await expect(ned.page.getByLabel('Someone changes the status of my ticket')).toHaveValue('off');
    expect(ned.problems).toEqual([]);
  });

  await test.step('resolve it, and find it again', async () => {
    await page.getByRole('button', { name: 'Resolve' }).click();
    await expect(page.getByLabel('Status')).toHaveValue('resolved');
    await page.getByRole('link', { name: 'Tickets' }).click();
    await expect(page.getByText('No tickets need work.')).toBeVisible();
    await page.getByLabel('Status').selectOption('resolved');
    await page.getByLabel('Search tickets').fill('charged');
    await expect(page).toHaveURL(/status=resolved&search=charged/);
    await page.getByRole('link', { name: 'Charged twice' }).click();
    await page.goBack();
    await expect(page.getByLabel('Search tickets')).toHaveValue('charged');
  });

  await test.step('the customer page shows their tickets', async () => {
    await page.getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('button', { name: 'Show customers tagged vip' }).click();
    await page.getByRole('link', { name: 'Cleo Customer' }).click();
    await expect(page.getByRole('link', { name: 'Charged twice' })).toBeVisible();
  });

  expect(problems).toEqual([]);
});
