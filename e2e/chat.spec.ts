import { expect, test } from '@playwright/test';
import { emailedLink, newPage, PASSWORD } from './helpers.js';

const POLICY = `# Returns

You can return items within 30 days of delivery.

# Refunds

The refund reaches your card in 5 working days.
`;

test('share a document, chat as a visitor, ask a person, see the ticket', async ({ browser }) => {
  const team = await newPage(await browser.newContext());
  const visitor = await newPage(await browser.newContext());
  const { page } = team;
  let link = '';

  await test.step('prepare an account (accounts.spec.ts covers these pages)', async () => {
    const email = `cleo-${Date.now()}@example.com`;
    const post = (path: string, data: object, headers = {}) =>
      page.request.post(`/api/v1${path}`, { data, headers });
    await post('/auth/register', { email, name: 'Cleo Chat' });
    const token = (await emailedLink(page, email)).split('#')[1];
    const res = await post('/auth/set-password', { token, password: PASSWORD });
    const { data } = (await res.json()) as { data: { accessToken: string } };
    const headers = { authorization: `Bearer ${data.accessToken}` };
    expect((await post('/organizations', { name: 'Globex' }, headers)).ok()).toBe(true);
  });

  await test.step('share a document and turn the chat on', async () => {
    await page.goto('/knowledge');
    await page
      .getByLabel('Upload documents')
      .first()
      .setInputFiles({
        name: 'policy.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from(POLICY),
      });
    const share = page.getByRole('checkbox', { name: 'Use policy.md in customer chat' });
    await expect(share).not.toBeChecked();
    await share.click();
    await expect(share).toBeChecked();
    await expect(page.getByText('Ready').or(page.getByText('AI is not set up'))).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Turn chat on' }).click();
    link = await page.getByRole('link', { name: /\/chat\// }).innerText();
  });

  await test.step('ask questions without an account', async () => {
    const { page } = visitor;
    await page.goto(link);
    await expect(page.getByRole('heading', { name: 'Globex' })).toBeVisible();
    await page.getByLabel('Your question').fill('How long can I return something?');
    await page.keyboard.press('Enter');
    // Without a Gemini key, as on GitHub, the visitor learns that it does not work, but not why.
    const source = page.getByText(/^Source: policy\.md/);
    const off = page.getByText('The assistant can’t answer right now');
    await expect(source.or(off)).toBeVisible({ timeout: 45_000 });
    const hasAi = await source.isVisible();
    if (process.env.E2E_AI) expect(hasAi).toBe(true);
    if (hasAi) {
      await expect(page.getByRole('log')).toContainText('30');
      await page.getByRole('button', { name: 'Helpful', exact: true }).click();
      await page.getByLabel('Your question').fill('And when do I get the money?');
      await page.keyboard.press('Enter');
      await expect(source).toHaveCount(2, { timeout: 45_000 });
      await expect(page.getByRole('listitem').last()).toContainText('5');
      await page.reload();
      await expect(source).toHaveCount(2);
    }
  });

  await test.step('visitors see whether someone is there', async () => {
    const guest = visitor.page;
    const choose = async (status: string) => {
      await page.getByRole('button', { name: /^Cleo Chat/ }).click();
      await page.getByRole('menuitemradio', { name: status }).click();
    };
    const talk = async () => {
      await guest.reload();
      await guest.getByRole('button', { name: 'Talk to a person' }).last().click();
    };
    await choose('Away');
    await expect(page.getByRole('button', { name: 'Cleo Chat Away' })).toBeVisible();
    await talk();
    await expect(guest.getByText(/^Nobody from our team is here right now/)).toBeVisible();
    await choose('Available');
    await expect(page.getByRole('button', { name: 'Cleo Chat', exact: true })).toBeVisible();
    await talk();
    await expect(guest.getByText(/^Someone from our team is here now/)).toBeVisible();
    await guest.getByRole('button', { name: 'Back to chat' }).click();
  });

  await test.step('ask a person', async () => {
    const { page } = visitor;
    await page.getByRole('button', { name: 'Talk to a person' }).last().click();
    await page.getByLabel('Your name').fill('Noor Haddad');
    await page.getByLabel('Email').fill('noor@example.com');
    await page.getByLabel('How can we help?').fill('My parcel arrived broken');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('#1');
  });

  await test.step('the team sees the ticket with the chat', async () => {
    await page.getByRole('link', { name: 'Tickets' }).click();
    await page.getByRole('link', { name: 'My parcel arrived broken' }).click();
    await expect(page.getByRole('heading', { name: 'Customer chat' })).toBeVisible();
    await expect(page.getByText('Noor Haddad created the ticket')).toBeVisible();
    if (process.env.E2E_AI) {
      await expect(page.getByText('How long can I return something?')).toBeVisible();
      await expect(page.getByText(/Rated helpful/)).toBeVisible();
    }
  });

  await test.step('a person joins, and both sides talk without reloading', async () => {
    const guest = visitor.page;
    const waiting = page.getByRole('link', { name: /^Chats 1 waiting$/ });
    await expect(waiting).toBeVisible();
    await waiting.click();
    await page.getByRole('link', { name: 'Noor Haddad' }).click();
    await expect(page.getByText(/^Online · The AI answers/)).toBeVisible();
    await expect(page.getByText('Asked for a person: My parcel arrived broken')).toBeVisible();
    await page.getByRole('button', { name: 'Join chat' }).click();
    await expect(guest.getByText('You are talking to Cleo Chat.')).toBeVisible();

    await guest.getByLabel('Your question').pressSequentially('Are you there?');
    await expect(page.getByText('The customer is typing')).toBeAttached();
    await page.getByLabel('Your message').fill('Hello Noor');
    await page.keyboard.press('Enter');
    await expect(guest.getByRole('log')).toContainText('Hello Noor');
    await guest.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('log')).toContainText('Are you there?');
    await expect(waiting).toBeVisible();
    await page.getByLabel('Your message').fill('Yes, I am');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(guest.getByRole('log')).toContainText('Yes, I am');
    await expect(waiting).toBeHidden();

    await page.getByRole('button', { name: 'Hand back to the AI' }).click();
    await expect(guest.getByText(/^AI assistant\./)).toBeVisible();
    await guest.goto('about:blank');
    await expect(page.getByText(/^Not in the chat now/)).toBeVisible();
    await page.getByRole('link', { name: 'Ticket #1' }).click();
    await expect(page.getByText('Yes, I am')).toBeVisible();
  });

  await test.step('the AI drafts a reply, the agent edits and sends it', async () => {
    await page.getByRole('button', { name: 'Suggest reply' }).click();
    const draft = page.getByRole('region', { name: 'Suggested reply' });
    const off = page.getByRole('alert').filter({ hasText: 'AI is not set up' });
    await expect(draft.or(off)).toBeVisible({ timeout: 50_000 });
    if (process.env.E2E_AI) await expect(draft).toBeVisible();
    const reply = page.getByLabel('Reply', { exact: true });
    if (await draft.isVisible()) {
      await draft.getByRole('button', { name: 'Use as draft' }).click();
      await expect(reply).not.toHaveValue('');
    }
    await reply.press('End');
    await reply.pressSequentially(' Checked by Cleo.');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByRole('article')).toContainText('Checked by Cleo.');
  });

  expect([...team.problems, ...visitor.problems]).toEqual([]);
});
