import { expect, type Page, test } from "@playwright/test";
import {
  brouillons,
  formulairePret,
  recharger,
  reprise,
} from "./utils/brouillon";

// What is typed in an add form survives a reload. The journeys run without
// authentication: the actions check the entry and save nothing.

const ouvrir = async (page: Page, adresse: string) => {
  await page.goto(adresse);
  await formulairePret(page);
};

const champ = (page: Page, nom: string) =>
  page.getByLabel(nom, { exact: true });

const PDF = {
  name: "facture.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4\n%%EOF"),
};

test.describe("saisie reprise", () => {
  test("une échéance revient entière après un rechargement @critical", async ({
    page,
  }) => {
    await ouvrir(page, "/ajouter?type=echeance");
    await champ(page, "Quoi").fill("Ramonage");
    await page.locator("[name='motif']").selectOption("interval");
    await champ(page, "Nombre").fill("3");
    await page.getByRole("button", { name: "Ajouter un rappel" }).click();
    await page.getByRole("button", { name: "Ajouter un autre rappel" }).click();
    await champ(page, "Délai du rappel 1").fill("30");
    await champ(page, "Délai du rappel 2").fill("2");
    await page.getByTitle("Rappel 2 par notification").click();
    await page.locator("[name='importance']").selectOption("critique");
    await page.locator("[name='categorie']").selectOption("__nouvelle__");
    await champ(page, "Nouvelle catégorie").fill("Cheminée");

    await recharger(page);

    await expect(reprise(page)).toBeVisible();
    await expect(champ(page, "Quoi")).toHaveValue("Ramonage");
    await expect(page.locator("[name='motif']")).toHaveValue("interval");
    await expect(champ(page, "Nombre")).toHaveValue("3");
    await expect(champ(page, "Délai du rappel 1")).toHaveValue("30");
    await expect(champ(page, "Délai du rappel 2")).toHaveValue("2");
    await expect(champ(page, "Rappel 1 par e-mail")).toBeChecked();
    await expect(champ(page, "Rappel 1 par notification")).not.toBeChecked();
    await expect(champ(page, "Rappel 2 par notification")).toBeChecked();
    await expect(page.locator("[name='importance']")).toHaveValue("critique");
    await expect(champ(page, "Nouvelle catégorie")).toHaveValue("Cheminée");
  });

  test("« Effacer » vide le formulaire, après confirmation @critical", async ({
    page,
  }) => {
    await ouvrir(page, "/ajouter?type=fiche");
    await champ(page, "Nom").fill("Four");
    await recharger(page);

    const effacer = reprise(page).getByRole("button", { name: "Effacer" });
    await effacer.click();
    const fenetre = page.getByRole("dialog");
    await fenetre.getByRole("button", { name: "Garder" }).click();
    await expect(champ(page, "Nom")).toHaveValue("Four");

    await effacer.click();
    await fenetre.getByRole("button", { name: "Effacer" }).click();
    await expect(champ(page, "Nom")).toHaveValue("");
    await expect(reprise(page)).toHaveCount(0);
    await expect.poll(() => brouillons(page)).toEqual([]);

    await recharger(page);
    await expect(champ(page, "Nom")).toHaveValue("");
    await expect(reprise(page)).toHaveCount(0);
  });

  test("un formulaire laissé tel quel ne garde rien", async ({ page }) => {
    await ouvrir(page, "/ajouter?type=fiche");
    await champ(page, "Nom").fill("Four");
    await champ(page, "Nom").fill("");

    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("une plante et un animal gardent leurs champs propres", async ({
    page,
  }) => {
    await ouvrir(page, "/ajouter?type=fiche");
    await page.locator("[name='nature']").selectOption("plante");
    await champ(page, "Nom").fill("Citronnier");
    await page.locator("[name='potOuTerre']").selectOption({ index: 1 });
    await page.locator("[name='emplacement']").selectOption("__autre__");
    await champ(page, "Autre pièce").fill("Serre");
    const pot = await page.locator("[name='potOuTerre']").inputValue();

    await recharger(page);

    await expect(page.locator("[name='nature']")).toHaveValue("plante");
    await expect(page.locator("[name='potOuTerre']")).toHaveValue(pot);
    await expect(champ(page, "Autre pièce")).toHaveValue("Serre");

    await page.locator("[name='nature']").selectOption("animal");
    await page.locator("[name='espece']").selectOption("Chat");
    await page.locator("[name='vaccinSuivi']").check();
    await page.locator("[name='vaccinNombre']").fill("2");
    await recharger(page);

    await expect(page.locator("[name='espece']")).toHaveValue("Chat");
    await expect(page.locator("[name='vaccinSuivi']")).toBeChecked();
    await expect(page.locator("[name='vaccinNombre']")).toHaveValue("2");
  });

  test("un entretien revient, avec la bascule", async ({ page }) => {
    await ouvrir(page, "/ajouter?type=echeance");
    await page.getByText("Entretien", { exact: true }).click();
    await champ(page, "Quoi").fill("Vidange");
    await champ(page, "Kilomètres").fill("15000");

    await recharger(page);

    await expect(champ(page, "Entretien")).toBeChecked();
    await expect(champ(page, "Quoi")).toHaveValue("Vidange");
    await expect(champ(page, "Kilomètres")).toHaveValue("15000");
  });

  test("une date reprise ne devient pas celle de la dernière fois", async ({
    page,
  }) => {
    await ouvrir(page, "/ajouter?type=echeance");
    await champ(page, "Quoi").fill("Détartrer la bouilloire");
    await recharger(page);
    await expect(champ(page, "Quoi")).toHaveValue("Détartrer la bouilloire");
    await expect(page.locator("[name='date']")).not.toHaveValue("");

    await page.locator("[name='motif']").selectOption("sinceCompletion");
    await expect(page.locator("[name='date']")).toHaveValue("");
  });

  test("le fichier est à choisir de nouveau", async ({ page }) => {
    await ouvrir(page, "/ajouter?type=garantie");
    await champ(page, "Objet").fill("Lave-linge");
    await champ(page, "Marque").fill("Acme");
    await champ(page, "Date d'achat").fill("2026-03-04");
    await page.locator("[name='facture-locale']").setInputFiles(PDF);
    const avis = page.getByText(
      "Choisis de nouveau le fichier : il n'est pas gardé.",
    );
    await expect(avis).toHaveCount(0);

    await recharger(page);

    await expect(champ(page, "Objet")).toHaveValue("Lave-linge");
    await expect(champ(page, "Marque")).toHaveValue("Acme");
    await expect(champ(page, "Date d'achat")).toHaveValue("2026-03-04");
    await expect(avis).toBeVisible();

    await page.locator("[name='facture-locale']").setInputFiles(PDF);
    await expect(avis).toHaveCount(0);
  });

  test("un ajout réussi efface la saisie @critical", async ({ page }) => {
    await ouvrir(page, "/ajouter?type=echeance");
    await champ(page, "Quoi").fill("Ramonage");
    await expect.poll(() => brouillons(page)).not.toEqual([]);

    await page.getByRole("button", { name: "Créer l'échéance" }).click();
    await expect(page).toHaveURL(/\/a-venir$/);
    await expect.poll(() => brouillons(page)).toEqual([]);

    await ouvrir(page, "/ajouter?type=echeance");
    await expect(champ(page, "Quoi")).toHaveValue("");
    await expect(reprise(page)).toHaveCount(0);
  });

  test("la saisie part même si la facture n'est pas partie @critical", async ({
    page,
  }) => {
    await page.route("**/api/pieces-jointes/envoi", route =>
      route.fulfill({
        status: 500,
        json: { erreur: "Stockage indisponible." },
      }),
    );
    await ouvrir(page, "/ajouter?type=garantie");
    await champ(page, "Objet").fill("Lave-linge");
    await page.locator("[name='facture-locale']").setInputFiles(PDF);

    await page.getByRole("button", { name: "Enregistrer la garantie" }).click();

    await expect(
      page.getByText("La garantie est enregistrée, mais pas la facture"),
    ).toBeVisible();
    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("sans réponse du serveur, la saisie reste", async ({ page }) => {
    await ouvrir(page, "/ajouter?type=echeance");
    await champ(page, "Quoi").fill("Ramonage");
    await page.route("**/ajouter**", route =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );

    await page.getByRole("button", { name: "Créer l'échéance" }).click();

    await expect(page.getByText("L'ajout est peut-être déjà")).toBeVisible();
    await expect(champ(page, "Quoi")).toHaveValue("Ramonage");
    await recharger(page);
    await expect(champ(page, "Quoi")).toHaveValue("Ramonage");
  });

  test("la saisie d'un autre compte n'est jamais reprise", async ({ page }) => {
    await ouvrir(page, "/ajouter?type=fiche");
    await champ(page, "Nom").fill("Four");
    await expect
      .poll(() => brouillons(page))
      .toEqual(["housemate.draft.demo.ajout.fiche"]);
    await page.evaluate(() => {
      const cle = "housemate.draft.demo.ajout.fiche";
      const garde = localStorage.getItem(cle) as string;
      localStorage.removeItem(cle);
      localStorage.setItem("housemate.draft.autre.ajout.fiche", garde);
    });

    await recharger(page);

    await expect(champ(page, "Nom")).toHaveValue("");
    await expect(reprise(page)).toHaveCount(0);
  });
});
