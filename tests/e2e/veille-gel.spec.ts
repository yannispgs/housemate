import { expect, test } from "@playwright/test";

// La carte « Gel cette nuit » sur l'accueil de démonstration : le laurier rose
// en alerte dehors ; dans la véranda, le citronnier en alerte et le géranium à
// surveiller (SPEC § 12.8).

test.describe("veille gel", () => {
  test("la carte groupe les plantes par emplacement, et déplie la frise", {
    tag: "@critical",
  }, async ({ page }) => {
    await page.goto("/");
    const carte = page.getByRole("article", { name: "Gel cette nuit" });
    const dehors = carte.getByRole("region", { name: "Extérieur" });

    await expect(dehors.getByText("Le laurier rose")).toBeVisible();
    await expect(
      carte.getByRole("region", { name: "Véranda" }).getByText("Le citronnier"),
    ).toBeVisible();

    await dehors.getByRole("button", { name: /^Le laurier rose/ }).click();

    await expect(dehors.getByText("Décision sur la borne basse")).toBeVisible();
  });

  test("Rentrer met une plante du dehors en véranda, et s'annule", {
    tag: "@critical",
  }, async ({ page }) => {
    await page.goto("/");
    const dehors = page
      .getByRole("article", { name: "Gel cette nuit" })
      .getByRole("region", { name: "Extérieur" });

    await dehors
      .getByRole("button", { name: "Rentrer Le laurier rose en véranda" })
      .click();

    await expect(dehors.getByText("Rentrée : Véranda")).toBeVisible();

    await dehors
      .getByRole("button", {
        name: "Annuler : remettre Le laurier rose dehors",
      })
      .click();

    await expect(
      dehors.getByRole("button", {
        name: "Rentrer Le laurier rose en véranda",
      }),
    ).toBeVisible();
  });

  test("en dernier recours, rentre à l'intérieur une plante de la véranda en alerte", async ({
    page,
  }) => {
    await page.goto("/");
    const veranda = page
      .getByRole("article", { name: "Gel cette nuit" })
      .getByRole("region", { name: "Véranda" });

    // À surveiller seulement : le chauffage suffit, pas de dernier recours.
    await expect(veranda.getByText("Le géranium")).toBeVisible();
    await expect(
      veranda.getByRole("button", { name: "Rentrer à l'intérieur" }),
    ).toHaveCount(1);

    await veranda
      .getByRole("button", { name: "Rentrer à l'intérieur : Le citronnier" })
      .click();

    await expect(
      veranda.getByRole("combobox", { name: "Rentrer Le citronnier dans" }),
    ).toHaveValue("Salon");

    await veranda.getByRole("button", { name: "Rentrer", exact: true }).click();

    await expect(veranda.getByText("Rentrée : Salon")).toBeVisible();
  });

  test("Chauffer vaut pour toute la véranda, et s'annule", async ({ page }) => {
    await page.goto("/");
    const veranda = page
      .getByRole("article", { name: "Gel cette nuit" })
      .getByRole("region", { name: "Véranda" });

    await veranda.getByRole("button", { name: "Chauffer" }).click();

    await expect(veranda.getByText("Chauffée")).toBeVisible();

    await veranda.getByRole("button", { name: "Annuler" }).click();

    await expect(
      veranda.getByRole("button", { name: "Chauffer" }),
    ).toBeVisible();
  });
});
