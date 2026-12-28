import { expect, type Page, test } from "@playwright/test";

/** What the browser says of each thing the policy blocked. */
function collectViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", message => {
    if (message.text().includes("Content Security Policy")) {
      violations.push(message.text());
    }
  });

  return violations;
}

test("sends the security headers, and a policy the pages comply with", {
  tag: "@critical",
}, async ({ page }) => {
  const violations = collectViolations(page);
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};

  expect(headers).toMatchObject({
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  expect(headers["x-powered-by"]).toBeUndefined();

  const nonce = /'nonce-([^']+)'/.exec(
    headers["content-security-policy"] ?? "",
  )?.[1];
  const scripts = ((await response?.text()) ?? "").match(/<script\b[^>]*>/gi);

  expect(nonce).toBeTruthy();
  expect(scripts?.length).toBeGreaterThan(0);
  expect(scripts?.every(script => script.includes(`nonce="${nonce}"`))).toBe(
    true,
  );

  for (const path of ["/a-venir", "/inventaire", "/ajouter", "/reglages"]) {
    await page.goto(path);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }

  expect(violations).toEqual([]);
});

test("applies the chosen appearance before the first render", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("housemate:apparence", "sombre"),
  );
  // Without the app's own scripts, only the one written in the page can do it.
  await page.route("**/_next/static/**/*.js", route => route.abort());
  await page.goto("/");

  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
