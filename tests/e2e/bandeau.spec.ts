import { expect, type Locator, test } from "@playwright/test";
import {
  askVersion,
  banner,
  released,
  reloadButton,
  reloadFromBanner,
  showBanner,
} from "./utils/bandeau";
import { formulairePret, reprise } from "./utils/brouillon";

// « A new version is online »: the release is played by answering for the
// server, which says `e2e-build` (playwright.config.ts).

const TITRE = "Une nouvelle version est en ligne.";

const boite = async (cible: Locator) => {
  const mesures = await cible.boundingBox();

  expect(mesures).not.toBeNull();

  return mesures as NonNullable<typeof mesures>;
};

test.describe("bandeau de mise à jour", () => {
  test("la version servie ne se lit dans aucun cache", async ({ request }) => {
    const reponse = await request.get("/api/version");

    expect(await reponse.json()).toEqual({ version: "e2e-build" });
    expect(reponse.headers()["cache-control"]).toBe("no-store");
  });

  test("ne dit rien tant que la version servie est la sienne @critical", async ({
    page,
  }) => {
    await page.goto("/");
    await askVersion(page);

    await expect(banner(page)).toHaveCount(0);
  });

  test("paraît en tête et pousse la page vers le bas @critical", async ({
    page,
  }) => {
    await released(page);
    await page.goto("/");
    await showBanner(page);

    await expect(banner(page)).toContainText(TITRE);
    await expect(banner(page)).toContainText(
      "Recharge la page : ta saisie en cours sera conservée.",
    );
    const bandeau = await boite(banner(page));
    const titre = await boite(page.getByRole("heading", { level: 1 }).first());
    expect(bandeau.y).toBe(0);
    expect(titre.y).toBeGreaterThanOrEqual(bandeau.y + bandeau.height);
    await reloadButton(page).click({ trial: true });
  });

  test("paraît aussi sur la page de connexion @critical", async ({ page }) => {
    await released(page);
    await page.goto("/connexion");
    await showBanner(page);

    // The sign-in page covers the screen: it must stop below the banner.
    await reloadButton(page).click({ trial: true });
    const bandeau = await boite(banner(page));
    const ecran = await boite(page.locator("div.fixed.z-50"));
    expect(ecran.y).toBeGreaterThanOrEqual(bandeau.y + bandeau.height);
  });

  test("reste visible pendant la saisie", async ({ page }) => {
    await released(page);
    await page.goto("/ajouter?type=fiche");
    await formulairePret(page);
    await showBanner(page);
    await page.getByLabel("Nom", { exact: true }).focus();

    await expect(banner(page)).toBeVisible();
    await reloadButton(page).click({ trial: true });
  });

  test("hors ligne, attend le retour du réseau", async ({ page, context }) => {
    await released(page);
    await page.goto("/");
    await showBanner(page);

    await context.setOffline(true);
    await expect(banner(page)).toContainText(
      "Attends le retour du réseau pour recharger.",
    );
    await expect(reloadButton(page)).toBeDisabled();

    await context.setOffline(false);
    await expect(reloadButton(page)).toBeEnabled();
  });

  test("reste touchable quand une fenêtre est ouverte, sans la fermer @critical", async ({
    page,
  }) => {
    await page.goto("/ajouter?type=fiche");
    await formulairePret(page);
    await page.getByLabel("Nom", { exact: true }).fill("Four");
    await page.reload();
    await reprise(page).getByRole("button", { name: "Effacer" }).click();
    const fenetre = page.getByRole("dialog");
    await expect(fenetre).toBeVisible();

    await released(page);
    await askVersion(page);

    const dedans = fenetre.locator("[data-update-banner]");
    await expect(dedans).toBeVisible();
    const bandeau = await boite(dedans);
    const contenu = await boite(
      fenetre.getByText("Effacer la saisie reprise ?"),
    );
    expect(bandeau.y).toBe(0);
    expect(contenu.y).toBeGreaterThanOrEqual(bandeau.y + bandeau.height);
    // A tap on the banner is not a tap outside the window.
    await dedans.getByText(TITRE).click();
    await expect(fenetre).toBeVisible();

    await reloadFromBanner(page, fenetre);
    await expect(page.getByLabel("Nom", { exact: true })).toHaveValue("Four");
  });

  test("« Recharger » rend la saisie en cours @critical", async ({ page }) => {
    await released(page);
    await page.goto("/ajouter?type=fiche");
    await formulairePret(page);
    await page.getByLabel("Nom", { exact: true }).fill("Perceuse");
    await showBanner(page);

    await reloadFromBanner(page);

    await expect(page.getByLabel("Nom", { exact: true })).toHaveValue(
      "Perceuse",
    );
    await expect(reprise(page)).toBeVisible();
  });

  test("tient son texte à 320 px, même agrandi, sans rien recouvrir @critical", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await released(page);
    await page.goto("/fiches/00000000-0000-4000-8000-000000000020");
    await showBanner(page);

    /** The banner holds its text, and what comes next starts under it. */
    const tient = async (suivant: Locator, cadre = banner(page)) => {
      await expect
        .poll(async () => {
          const bandeau = await boite(cadre);
          const apres = await boite(suivant);

          return apres.y - (bandeau.y + bandeau.height);
        })
        .toBeGreaterThanOrEqual(0);

      const debordement = await cadre.evaluate(element => {
        const cadre = element.getBoundingClientRect();

        return [...element.querySelectorAll("*")].filter(enfant => {
          const boite = enfant.getBoundingClientRect();

          return (
            boite.left < cadre.left - 0.5 ||
            boite.right > cadre.right + 0.5 ||
            boite.bottom > cadre.bottom + 0.5 ||
            enfant.scrollWidth > enfant.clientWidth + 1
          );
        }).length;
      });
      expect(debordement).toBe(0);
      expect((await boite(cadre)).width).toBeLessThanOrEqual(320);
    };

    const titre = page.getByRole("heading", { level: 1 });
    await tient(titre);
    const normale = (await boite(banner(page))).height;

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await tient(titre);
    expect((await boite(banner(page))).height).toBeGreaterThan(normale);

    await page.getByRole("button", { name: "Noter une visite" }).click();
    const fenetre = page.getByRole("dialog");
    const dedans = fenetre.locator("[data-update-banner]");
    await tient(
      fenetre.getByRole("heading", { name: "Noter une visite" }),
      dedans,
    );
    await reloadButton(page, fenetre).click({ trial: true });
    // One scroll only: the window's card ends inside the screen.
    const carte = fenetre.locator("> div");
    await expect
      .poll(async () => {
        const mesures = await boite(carte);

        return mesures.y + mesures.height;
      })
      .toBeLessThanOrEqual(640);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await tient(
      fenetre.getByRole("heading", { name: "Noter une visite" }),
      dedans,
    );
  });
});
