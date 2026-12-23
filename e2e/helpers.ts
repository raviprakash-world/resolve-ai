import { type BrowserContext, expect, type Page } from '@playwright/test';

const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
export const PASSWORD = 'correct horse battery';
/** The path and token of the newest link sent to an address. */
export async function emailedLink(
  page: Page,
  to: string,
  pattern = /https?:\/\/[^/\s]+(\/\S+#[\w-]+)/,
) {
  let link: string | undefined;
  await expect(async () => {
    const res = await page.request.get(`${MAILPIT}/view/latest.txt`, {
      params: { query: `to:"${to}"` },
    });
    link = (await res.text()).match(pattern)?.[1];
    expect(link).toBeTruthy();
  }).toPass({ timeout: 10_000 });
  return link!;
}

export async function newPage(context: BrowserContext) {
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  return { page, problems };
}
