import { expect, test } from "@playwright/test";

// Appareils connectés, en démo : la liste change sur place, sans Neon Auth.
// La révocation réelle se vérifie sur la preview (Plan de test de la PR).

test.describe("appareils connectés", () => {
  test("s'ouvre depuis Réglages et montre cet appareil en premier @critical", async ({
    page,
  }) => {
    await page.goto("/reglages");
    await page.getByRole("link", { name: /^Appareils connectés/ }).click();

    await expect(page).toHaveURL(/\/reglages\/appareils$/);
    const lignes = page.getByRole("listitem");
    await expect(lignes).toHaveCount(3);
    await expect(lignes.first()).toContainText("Safari sur iPhone");
    await expect(lignes.first()).toContainText("cet appareil");
    await expect(lignes.first()).toContainText("Connecté le");
    await expect(lignes.first()).toContainText("Actif le");
    await expect(page.getByText("Adresse IP 198.51.100.42")).toBeVisible();

    // La session de cet appareil se ferme par « Se déconnecter », pas ici.
    await expect(
      page.getByRole("button", { name: "Déconnecter : Safari sur iPhone" }),
    ).toHaveCount(0);
  });

  test("déconnecte un appareil après confirmation, qu'on peut annuler @critical", async ({
    page,
  }) => {
    await page.goto("/reglages/appareils");
    const bouton = page.getByRole("button", {
      name: "Déconnecter : Chrome sur Windows",
    });

    await bouton.click();
    await expect(
      page.getByText("Déconnecter Chrome sur Windows ?"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Annuler" }).click();
    await expect(bouton).toBeVisible();

    await bouton.click();
    await page
      .getByRole("button", { name: "Déconnecter", exact: true })
      .click();
    await expect(page.getByText("Chrome sur Windows")).toHaveCount(0);
    await expect(page.getByRole("listitem")).toHaveCount(2);
  });

  test("accorde la confirmation au singulier quand il ne reste qu'un autre appareil", async ({
    page,
  }) => {
    await page.goto("/reglages/appareils");
    await page
      .getByRole("button", { name: /^Déconnecter : Chrome sur Windows/ })
      .click();
    await page
      .getByRole("button", { name: "Déconnecter", exact: true })
      .click();
    await expect(page.getByRole("listitem")).toHaveCount(2);

    await page
      .getByRole("button", { name: "Déconnecter tous les autres appareils" })
      .click();
    await expect(
      page.getByText("Déconnecter l'autre appareil ?"),
    ).toBeVisible();
  });

  test("déconnecte tous les autres appareils d'un coup", async ({ page }) => {
    await page.goto("/reglages/appareils");

    await page
      .getByRole("button", { name: "Déconnecter tous les autres appareils" })
      .click();
    await expect(
      page.getByText("Déconnecter les 2 autres appareils ?"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Tout déconnecter" }).click();

    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("listitem")).toContainText("Safari sur iPhone");
    await expect(
      page.getByRole("button", {
        name: "Déconnecter tous les autres appareils",
      }),
    ).toHaveCount(0);
  });

  test("revient à Réglages", async ({ page }) => {
    await page.goto("/reglages/appareils");

    await page.getByRole("link", { name: "Retour" }).click();
    await expect(page).toHaveURL(/\/reglages$/);
  });
});
