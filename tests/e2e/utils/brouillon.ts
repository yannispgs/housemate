import { expect, type Page } from "@playwright/test";

/** The drafts of the add forms, as a journey sees them. */

/**
 * From then on, what is typed is kept. Before it, the page is not hydrated,
 * and WebKit would lose the text typed.
 */
export const formulairePret = (page: Page) =>
  expect(page.locator("[data-saisie='prete']")).toHaveCount(1);

/** The « Saisie reprise » notice. */
export const reprise = (page: Page) =>
  page.getByText("Saisie reprise", { exact: true }).locator("xpath=../..");

/** The keys of the drafts the phone holds. */
export const brouillons = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter(cle => cle.startsWith("housemate.draft.")),
  );

/** Reloads the page, and waits for the form to have taken its draft back. */
export async function recharger(page: Page): Promise<void> {
  await page.reload();
  await formulairePret(page);
}
