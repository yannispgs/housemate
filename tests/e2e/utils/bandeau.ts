import { expect, type Locator, type Page } from "@playwright/test";

/** The « new version » banner, and a release played by answering for it. */

export const VERSION = "**/api/version";

export const banner = (page: Page) => page.locator("[data-update-banner]");

export const reloadButton = (page: Page, dans?: Locator) =>
  (dans ? dans.locator("[data-update-banner]") : banner(page)).getByRole(
    "button",
    { name: "Recharger", exact: true },
  );

export const released = (page: Page) =>
  page.route(VERSION, route =>
    route.fulfill({ json: { version: "next-build" } }),
  );

/** What coming back to the app does: the page asks which version is served. */
export const comeBack = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

/**
 * Comes back until the page has had an answer: it only listens once it has
 * hydrated.
 */
export async function askVersion(page: Page): Promise<void> {
  let answered = false;

  void page.waitForResponse(VERSION).then(() => {
    answered = true;
  });

  await expect
    .poll(async () => {
      await comeBack(page);

      return answered;
    })
    .toBe(true);
}

export async function showBanner(page: Page): Promise<void> {
  await askVersion(page);
  await expect(banner(page)).toBeVisible();
}

/**
 * « Recharger », waited for: the old page is gone, and with it anything it held
 * in memory. The browser must ask nothing on the way out — Playwright answers
 * such a question on its own unless somebody listens.
 */
export async function reloadFromBanner(
  page: Page,
  /** The open modal, whose own banner is the only one touchable. */
  dans?: Locator,
): Promise<void> {
  const asked: string[] = [];

  page.on("dialog", dialog => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });

  // Gone with the old page, which is how the reload is told.
  await page.evaluate(() => {
    document.body.dataset.before = "reload";
  });
  await page.unroute(VERSION);
  await reloadButton(page, dans).click();

  await expect(page.locator("body[data-before]")).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
  expect(asked).toEqual([]);
}
