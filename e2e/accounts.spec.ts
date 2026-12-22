import { type BrowserContext, expect, type Page, test } from '@playwright/test';

const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
const PASSWORD = 'correct horse battery';
const run = Date.now();

/** The path and token of the newest link sent to an address. */
async function emailedLink(page: Page, to: string) {
  let link: string | undefined;
  await expect(async () => {
    const res = await page.request.get(`${MAILPIT}/view/latest.txt`, {
      params: { query: `to:"${to}"` },
    });
    link = (await res.text()).match(/https?:\/\/[^/\s]+(\/\S+#[\w-]+)/)?.[1];
    expect(link).toBeTruthy();
  }).toPass({ timeout: 10_000 });
  return link!;
}

async function newPage(context: BrowserContext) {
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  return { page, problems };
}

test('sign up, invite an agent, work with teams, remove the agent', async ({ browser }) => {
  const adminEmail = `admin-${run}@example.com`;
  const agentEmail = `agent-${run}@example.com`;
  const { page: admin, problems } = await newPage(await browser.newContext());

  await test.step('the start page asks for a sign-in; signing up needs the emailed link', async () => {
    await admin.goto('/');
    await expect(admin.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await admin.getByRole('link', { name: 'Create an account' }).click();
    await admin.getByLabel('Your name').fill('Ada Admin');
    await admin.getByLabel('Work email').fill(adminEmail);
    await admin.getByRole('button', { name: 'Email me a link' }).click();
    await expect(admin.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();

    await admin.goto(await emailedLink(admin, adminEmail));
    await admin.getByLabel('Password').fill('too short');
    await admin.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(admin.getByText('Use at least 12 characters')).toBeVisible();
    await admin.getByLabel('Password').fill(PASSWORD);
    await admin.getByRole('button', { name: 'Save and sign in' }).click();
  });

  await test.step('create the organization and invite an agent', async () => {
    await admin.getByLabel('Organization name').fill('Acme Support');
    await admin.getByRole('button', { name: 'Create organization' }).click();
    await expect(admin.getByRole('cell', { name: /^Ada Admin/ })).toBeVisible();
    await admin.getByRole('button', { name: 'Invite person' }).click();
    await admin.getByLabel('Email').fill(agentEmail);
    await admin.getByRole('button', { name: 'Send invitation' }).click();
    await expect(admin.getByRole('heading', { name: 'Waiting to join' })).toBeVisible();
  });

  const { page: agent, problems: agentProblems } = await newPage(await browser.newContext());
  await test.step('the agent joins and sees no admin controls', async () => {
    await agent.goto(await emailedLink(agent, agentEmail));
    await expect(agent.getByRole('heading', { name: 'Join Acme Support' })).toBeVisible();
    await agent.getByLabel('Your name').fill('Gil Agent');
    await agent.getByLabel('Choose a password').fill(PASSWORD);
    await agent.getByRole('button', { name: 'Create account and join' }).click();
    await expect(agent.getByRole('cell', { name: /^Gil Agent/ })).toBeVisible();
    await expect(agent.getByRole('button', { name: 'Invite person' })).toHaveCount(0);
    await expect(agent.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  });

  await test.step('the session survives a reload and works in a second tab', async () => {
    const { page: second } = await newPage(agent.context());
    await Promise.all([agent.reload(), second.goto('/team')]);
    await expect(agent.getByRole('cell', { name: /^Gil Agent/ })).toBeVisible();
    await expect(second.getByRole('cell', { name: /^Gil Agent/ })).toBeVisible();
    await second.close();
  });

  await test.step('put the agent in a team', async () => {
    await admin.getByRole('link', { name: 'Teams' }).click();
    await admin.getByRole('button', { name: 'Create team' }).click();
    await admin.getByLabel('Team name').fill('Billing');
    await admin.getByRole('dialog').getByRole('button', { name: 'Create team' }).click();
    await admin.getByRole('button', { name: 'Add people to Billing' }).click();
    await admin.getByRole('button', { name: 'Add Gil Agent' }).click();
    await expect(admin.getByText('Added', { exact: true })).toBeVisible();
    await admin.keyboard.press('Escape');
    await expect(
      admin.getByRole('button', { name: 'Remove Gil Agent from Billing' }),
    ).toBeVisible();
  });

  await test.step('deactivating the agent locks them out', async () => {
    await admin.getByRole('link', { name: 'Members' }).click();
    await admin.getByRole('button', { name: 'Edit Gil Agent' }).click();
    await admin.getByRole('checkbox', { name: /Active/ }).uncheck();
    await admin.getByRole('button', { name: 'Save changes' }).click();
    await expect(admin.getByText('Deactivated')).toBeVisible();
    await agent.reload();
    await expect(agent.getByRole('heading', { name: 'Create an organization' })).toBeVisible();
  });

  await test.step('sign out and in again', async () => {
    await admin.getByRole('button', { name: 'Ada Admin', exact: true }).click();
    await admin.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(admin.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await admin.goto('/team/groups');
    await admin.getByLabel('Email').fill(adminEmail);
    await admin.getByLabel('Password').fill('wrong password');
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin.getByRole('alert')).toHaveText('Wrong email or password');
    await admin.getByLabel('Password').fill(PASSWORD);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin.getByRole('heading', { name: 'Billing' })).toBeVisible();
  });

  expect([...problems, ...agentProblems]).toEqual([]);
});
