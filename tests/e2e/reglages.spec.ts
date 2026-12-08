import { expect, test } from "@playwright/test";

// Réglages, hors connexion (HOUSEMATE_AUTH=desactivee) : seul le parcours
// d'écran est testé ici, pas la fermeture de session, qui dépend de Neon Auth.

test.describe("réglages", () => {
  test("se déconnecter demande une confirmation, qu'on peut annuler", async ({
    page,
  }) => {
    await page.goto("/reglages");
    const panneau = page.getByRole("button", { name: "Se déconnecter" });

    await panneau.click();
    await expect(
      page.getByText("Se déconnecter de cet appareil ?"),
    ).toBeVisible();

    await page.getByRole("button", { name: "Annuler" }).click();
    await expect(
      page.getByText("Se déconnecter de cet appareil ?"),
    ).toBeHidden();
    await expect(panneau).toBeVisible();
  });

  test("règle les résumés par e-mail, niveau par niveau", async ({ page }) => {
    await page.goto("/reglages");

    // Par défaut : tout sauf « pour mémoire », le lundi à 6 h.
    const memoire = page.getByRole("switch", { name: "E-mail · Pour mémoire" });
    await expect(memoire).toHaveAttribute("aria-checked", "false");
    await memoire.click();
    await expect(memoire).toHaveAttribute("aria-checked", "true");

    await expect(
      page.getByRole("combobox", { name: "Jour du résumé hebdomadaire" }),
    ).toHaveValue("1");
    await expect(
      page.getByRole("combobox", { name: "Heure du résumé hebdomadaire" }),
    ).toHaveValue("6");

    // Le quotidien n'a d'heure que s'il est voulu.
    const heureQuotidien = page.getByRole("combobox", {
      name: "Heure du résumé quotidien",
    });
    await expect(heureQuotidien).toBeHidden();
    // Désactivé, il dit qu'un rappel par e-mail le fait partir quand même.
    const sansQuotidien = page.getByText("Désactivé, il part quand même");
    await expect(sansQuotidien).toContainText(
      "à 7 h les jours où tombe un rappel par e-mail",
    );
    await expect(sansQuotidien).toContainText("le jour même d'une critique");
    await page.getByRole("switch", { name: "Résumé quotidien" }).click();
    await expect(heureQuotidien).toBeVisible();
    await expect(sansQuotidien).toBeHidden();

    await page.getByRole("button", { name: "30 jours" }).click();
    await expect(
      page.getByRole("button", { name: "30 jours" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("règle les notifications push, niveau par niveau", async ({ page }) => {
    await page.goto("/reglages");

    // Par défaut : critique et important.
    await expect(
      page.getByRole("switch", { name: "Push · Critique" }),
    ).toHaveAttribute("aria-checked", "true");
    const normal = page.getByRole("switch", { name: "Push · Normal" });
    await expect(normal).toHaveAttribute("aria-checked", "false");
    await normal.click();
    await expect(normal).toHaveAttribute("aria-checked", "true");

    // Sans clés VAPID, l'appareil ne peut pas s'abonner.
    await expect(
      page.getByText("Les notifications ne sont pas encore en service."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Activer ici" }),
    ).toBeDisabled();
  });

  test("montre ses délais d'anniversaire, et les enregistre", async ({
    page,
  }) => {
    await page.goto("/reglages");

    await expect(
      page.getByLabel("Cadeau : préavis", { exact: true }),
    ).toHaveValue("2");
    await expect(
      page.getByLabel("Cadeau : unité du préavis", { exact: true }),
    ).toHaveValue("mois");
    await expect(
      page.getByLabel("Sans cadeau : importance", { exact: true }),
    ).toHaveValue("memoire");

    await page.getByLabel("Cadeau : préavis", { exact: true }).fill("3");
    await page
      .getByLabel("Cadeau : unité du préavis", { exact: true })
      .selectOption("semaine");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status")).toHaveText("Enregistré.");
  });
});

test.describe("réglages : veille gel", () => {
  test("applique la marge proposée pour la véranda", async ({ page }) => {
    await page.goto("/reglages");
    const veranda = page.getByRole("region", { name: "Véranda", exact: true });
    const proposee = page.getByRole("region", {
      name: "Marge proposée · Véranda",
    });

    await expect(veranda.getByText("Réglage de départ")).toBeVisible();
    await expect(proposee).toContainText("Proposée : 0,6");

    await proposee.getByRole("button", { name: "Appliquer" }).click();

    await expect(proposee).toBeHidden();
    await expect(veranda.getByText("Appliquée aujourd'hui.")).toBeVisible();
  });
});
