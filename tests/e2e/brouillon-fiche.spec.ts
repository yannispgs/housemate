import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  brouillons,
  formulairePret,
  recharger,
  reprise,
} from "./utils/brouillon";

// What is typed on a fiche, in its modals and in the settings is kept too. The
// journeys run on the demonstration's fiches: nothing is saved.

const VOITURE = "/fiches/00000000-0000-4000-8000-000000000005";
const LAURIER = "/fiches/00000000-0000-4000-8000-000000000003";
const CHAT = "/fiches/00000000-0000-4000-8000-000000000020";

/** A field by the start of its name: its help text is part of the label. */
const champ = (dans: Page | Locator, nom: string) =>
  dans.getByLabel(
    new RegExp(`^${nom.replace(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`)}`),
  );

const bouton = (dans: Page | Locator, nom: string) =>
  dans.getByRole("button", { name: nom, exact: true });

/**
 * Presses what opens a form until it shows: before hydration, a press does
 * nothing.
 */
async function ouvrirPar(declencheur: Locator, ouvert: Locator): Promise<void> {
  await expect(async () => {
    if (!(await ouvert.isVisible())) {
      await declencheur.click();
    }

    await expect(ouvert).toBeVisible({ timeout: 1000 });
  }).toPass();
}

const PDF = {
  name: "ordonnance.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4\n%%EOF"),
};

test.describe("saisie reprise sur une fiche", () => {
  test("une fiche se reprend, s'annule et s'enregistre @critical", async ({
    page,
  }) => {
    const modifier = bouton(page, "Modifier les informations");
    const plaque = champ(page, "Immatriculation");
    const ouvrir = async () => {
      await ouvrirPar(modifier, plaque);
      await formulairePret(page);
    };

    await page.goto(VOITURE);
    await ouvrir();
    await plaque.fill("ZZ-999-ZZ");
    await page.reload();

    // The panel stays closed until reopened.
    await expect(plaque).toHaveCount(0);
    await ouvrir();
    await expect(reprise(page)).toBeVisible();
    await expect(plaque).toHaveValue("ZZ-999-ZZ");

    await bouton(page, "Annuler").click();
    await expect.poll(() => brouillons(page)).toEqual([]);
    await ouvrir();
    await expect(plaque).toHaveValue("AB-123-CD");
    await expect(reprise(page)).toHaveCount(0);

    await plaque.fill("YY-111-YY");
    await expect.poll(() => brouillons(page)).not.toEqual([]);
    await bouton(page, "Enregistrer").click();
    await expect(plaque).toHaveCount(0);
    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("un intervalle d'arrosage vidé revient vide", async ({ page }) => {
    const modifier = bouton(page, "Modifier : arrosage");
    const intervalle = page.getByRole("spinbutton", { name: /^Intervalle, / });

    await page.goto(LAURIER);
    await ouvrirPar(modifier, intervalle);
    await intervalle.fill("");
    await expect.poll(() => brouillons(page)).not.toEqual([]);
    await page.reload();
    await ouvrirPar(modifier, intervalle);

    await expect(reprise(page)).toBeVisible();
    await expect(intervalle).toHaveValue("");
    await expect(bouton(page, "Enregistrer")).toBeDisabled();
  });

  test("une intervention se reprend, s'efface dans sa fenêtre et s'enregistre @critical", async ({
    page,
  }) => {
    const fenetre = page.getByRole("dialog");
    const ouvrir = () =>
      ouvrirPar(bouton(page, "Noter une intervention"), fenetre);
    const cout = champ(fenetre, "Coût (facultatif)");
    const courroie = fenetre.getByRole("checkbox", {
      name: "Courroie de distribution",
    });

    await page.goto(VOITURE);
    await ouvrir();
    await cout.fill("42");
    await courroie.check();
    await champ(fenetre, "Autre chose (hors plan)").fill("Balais");
    await bouton(fenetre, "Ajouter").click();
    await page.reload();

    await expect(fenetre).toHaveCount(0);
    await ouvrir();
    await expect(reprise(page)).toBeVisible();
    await expect(cout).toHaveValue("42");
    await expect(courroie).toBeChecked();
    await expect(fenetre.getByText("Balais", { exact: true })).toBeVisible();

    // Confirmed in place: no window over the window.
    await bouton(reprise(page), "Effacer").click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await bouton(fenetre, "Garder").click();
    await expect(cout).toHaveValue("42");
    await bouton(reprise(page), "Effacer").click();
    await bouton(fenetre, "Effacer").click();
    await expect(cout).toHaveValue("");
    await expect(courroie).not.toBeChecked();
    await expect(fenetre).toBeVisible();
    await expect.poll(() => brouillons(page)).toEqual([]);

    // Escape closes the window without losing anything.
    await cout.fill("57");
    await expect.poll(() => brouillons(page)).not.toEqual([]);
    await page.keyboard.press("Escape");
    await expect(fenetre).toHaveCount(0);
    await ouvrir();
    await expect(cout).toHaveValue("57");

    await courroie.check();
    await bouton(fenetre, "Enregistrer").click();
    await expect(fenetre).toHaveCount(0);
    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("une visite sans réponse repart sous le même identifiant @critical", async ({
    page,
  }) => {
    const fenetre = page.getByRole("dialog");
    const ouvrir = () => ouvrirPar(bouton(page, "Noter une visite"), fenetre);
    const motif = champ(fenetre, "Motif");
    const vermifuge = fenetre.getByRole("checkbox", { name: "Vermifuge" });
    const envois: string[] = [];
    let coupe = true;

    await page.route("**/fiches/**", route => {
      if (route.request().method() !== "POST") {
        return route.continue();
      }

      envois.push(route.request().postData() ?? "");

      return coupe ? route.abort() : route.continue();
    });
    await page.goto(CHAT);
    await ouvrir();
    await motif.fill("Rappel annuel");
    await vermifuge.check();
    await champ(fenetre, "Note (facultatif)").fill("Tout va bien");
    await fenetre.locator("input[type='file']").setInputFiles(PDF);
    await bouton(fenetre, "Enregistrer").click();
    await expect(fenetre.getByRole("alert")).toBeVisible();

    await page.reload();
    await ouvrir();
    await expect(motif).toHaveValue("Rappel annuel");
    await expect(vermifuge).toBeChecked();
    await expect(champ(fenetre, "Note (facultatif)")).toHaveValue(
      "Tout va bien",
    );
    await expect(
      fenetre.getByText("Choisis de nouveau le fichier : il n'est pas gardé."),
    ).toBeVisible();

    coupe = false;
    await bouton(fenetre, "Enregistrer").click();
    await expect(fenetre).toHaveCount(0);
    await expect.poll(() => brouillons(page)).toEqual([]);

    const identifiants = envois.map(
      corps => /"id":"([0-9a-f-]{36})"/.exec(corps)?.[1],
    );
    expect(identifiants).toHaveLength(2);
    expect(identifiants[0]).toBeDefined();
    expect(identifiants[1]).toBe(identifiants[0]);
  });

  test("la confirmation d'un contrôle technique se reprend @critical", async ({
    page,
  }) => {
    const fenetre = page.getByRole("dialog");
    const date = champ(fenetre, "Passé le");
    const defauts = champ(fenetre, "Défauts relevés (facultatif)");
    const ouvrir = async () => {
      await ouvrirPar(
        page.getByRole("button", { name: /^Contrôle technique/ }),
        fenetre,
      );
      await fenetre.getByRole("button", { name: "Fait", exact: true }).click();
    };

    await page.goto(VOITURE);
    await ouvrir();
    await defauts.fill("Pneu avant gauche");
    await date.fill("2026-09-20");
    await page.reload();
    await ouvrir();

    await expect(reprise(page)).toBeVisible();
    await expect(date).toHaveValue("2026-09-20");
    await expect(defauts).toHaveValue("Pneu avant gauche");

    await bouton(fenetre, "Confirmer").click();
    await expect(fenetre).toHaveCount(0);
    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("une date laissée au jour ne bouge pas, reprise le lendemain @critical", async ({
    page,
  }) => {
    const fenetre = page.getByRole("dialog");
    const ouvrir = () => ouvrirPar(bouton(page, "Noter une pesée"), fenetre);

    await page.clock.setFixedTime(new Date("2027-01-01T20:00:00Z"));
    await page.goto(CHAT);
    await ouvrir();
    await champ(fenetre, "Poids (kg)").fill("4,2");
    await expect.poll(() => brouillons(page)).not.toEqual([]);

    await page.clock.setFixedTime(new Date("2027-01-02T07:00:00Z"));
    await page.reload();
    await ouvrir();
    await expect(reprise(page)).toBeVisible();
    await expect(champ(fenetre, "Poids (kg)")).toHaveValue("4,2");
    await expect(champ(fenetre, "Pesé le")).toHaveValue("2027-01-01");
  });

  test("une échéance cochée la veille n'est pas écartée sans le dire @critical", async ({
    page,
  }) => {
    const fenetre = page.getByRole("dialog");
    const ouvrir = () =>
      ouvrirPar(bouton(page, "Noter une intervention"), fenetre);
    const enregistrer = bouton(fenetre, "Enregistrer");
    const avis = fenetre.getByText("à cocher seulement à la date du jour");

    await page.clock.setFixedTime(new Date("2027-01-01T20:00:00Z"));
    await page.goto(VOITURE);
    await ouvrir();
    const echeance = fenetre.getByRole("checkbox", {
      name: "Pression des pneus",
    });
    await echeance.check();
    await expect.poll(() => brouillons(page)).not.toEqual([]);

    await page.clock.setFixedTime(new Date("2027-01-02T07:00:00Z"));
    await page.reload();
    await ouvrir();
    await expect(champ(fenetre, "Faite le")).toHaveValue("2027-01-01");
    await expect(echeance).toBeChecked();
    await expect(avis).toBeVisible();
    await expect(enregistrer).toBeDisabled();

    await champ(fenetre, "Faite le").fill("2027-01-02");
    await expect(avis).toHaveCount(0);
    await expect(echeance).toBeChecked();
    await expect(enregistrer).toBeEnabled();
  });

  test("une date laissée au jour n'est pas une saisie", async ({ page }) => {
    const fenetre = page.getByRole("dialog");

    await page.goto(CHAT);
    await ouvrirPar(bouton(page, "Noter une pesée"), fenetre);
    await champ(fenetre, "Poids (kg)").fill("4,2");
    await expect.poll(() => brouillons(page)).not.toEqual([]);
    await champ(fenetre, "Poids (kg)").fill("");
    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("les anniversaires s'enregistrent deux fois de suite @critical", async ({
    page,
  }) => {
    const preavis = page.getByRole("spinbutton", { name: /: préavis$/ });
    const premier = preavis.first();
    const enregistrer = premier
      .locator("xpath=ancestor::form")
      .getByRole("button", { name: "Enregistrer" });

    await page.goto("/reglages");
    await formulairePret(page);
    await premier.fill("5");
    await expect.poll(() => brouillons(page)).not.toEqual([]);
    await enregistrer.click();
    await expect(page.getByText("Enregistré.", { exact: true })).toBeVisible();
    await expect.poll(() => brouillons(page)).toEqual([]);

    // The form stays open: what is typed afterwards is still kept.
    await premier.fill("6");
    await recharger(page);
    await expect(reprise(page)).toBeVisible();
    await expect(premier).toHaveValue("6");

    await enregistrer.click();
    await expect(page.getByText("Enregistré.", { exact: true })).toBeVisible();
    await expect.poll(() => brouillons(page)).toEqual([]);
  });

  test("se déconnecter efface les saisies @critical", async ({ page }) => {
    await page.goto("/reglages");
    await formulairePret(page);
    await page
      .getByRole("spinbutton", { name: /: préavis$/ })
      .first()
      .fill("5");
    await expect.poll(() => brouillons(page)).not.toEqual([]);

    await bouton(page, "Se déconnecter").click();
    await bouton(page, "Se déconnecter").click();

    await expect(page).toHaveURL(/\/connexion$/);
    await expect.poll(() => brouillons(page)).toEqual([]);
  });
});

/** Lets the gesture be read back. */
const lue = (page: Page) =>
  page.evaluate(() => new Promise(suite => setTimeout(suite, 30)));

/**
 * Goes through every choice of every list and ticks every box of a form, so
 * that each field it can draw is drawn once. A choice may draw new lists and
 * boxes: they are gone through too.
 */
async function parcourir(page: Page, zone: Locator, sauf: string[] = []) {
  const cases = zone.locator("input[type='checkbox'][name]");
  const cocher = async () => {
    for (let i = 0; i < (await cases.count()); i++) {
      await cases.nth(i).setChecked(true, { force: true });
      await lue(page);
    }
  };
  const faites = new Set(sauf);

  await cocher();

  for (;;) {
    const noms = await zone
      .locator("select[name]")
      .evaluateAll(listes =>
        listes.map(liste => liste.getAttribute("name") as string),
      );
    const nom = noms.find(n => !faites.has(n));

    if (nom === undefined) {
      return;
    }

    faites.add(nom);
    const liste = zone.locator(`select[name="${nom}"]`);
    const valeurs = await liste
      .locator("option")
      .evaluateAll(options =>
        options.map(option => (option as HTMLOptionElement).value),
      );

    // The choice which takes another value typed comes last: the list then
    // loses its name.
    for (const valeur of valeurs) {
      await liste.selectOption(valeur);
      await lue(page);
    }

    await cocher();
  }
}

/** No named field drawn which its declaration misses. */
async function sansOubli(page: Page) {
  await lue(page);

  const oublis = await page
    .locator("[data-saisie-oubli]")
    .evaluateAll(zones =>
      zones.map(zone => zone.getAttribute("data-saisie-oubli")),
    );
  expect(oublis).toEqual([]);
}

test.describe("champs déclarés des formulaires", () => {
  test("le garde-fou voit un champ non déclaré @critical", async ({ page }) => {
    await page.goto("/ajouter?type=fiche");
    await formulairePret(page);
    await sansOubli(page);

    await page.locator("[data-saisie]").evaluate(zone => {
      const intrus = document.createElement("input");
      intrus.name = "intrus";
      zone.append(intrus);
      intrus.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await expect(page.locator("[data-saisie-oubli]")).toHaveAttribute(
      "data-saisie-oubli",
      "intrus",
    );
  });

  test("les formulaires d'ajout déclarent tous leurs champs @critical", async ({
    page,
  }) => {
    test.slow();
    const zone = page.locator("[data-saisie]");

    for (const type of ["fiche", "garantie"]) {
      await page.goto(`/ajouter?type=${type}`);
      await formulairePret(page);
      await parcourir(page, zone);

      if (type === "fiche") {
        const natures = zone.locator("[name='nature']");

        for (const nature of ["plante", "animal", "vehicule"]) {
          await natures.selectOption(nature);
          await lue(page);
          await parcourir(page, zone, ["nature"]);
        }
      }

      await sansOubli(page);
    }

    await page.goto("/ajouter?type=echeance");
    await formulairePret(page);
    const motif = zone.locator("[name='motif']");

    for (const valeur of ["once", "interval", "annual", "sinceCompletion"]) {
      await motif.selectOption(valeur);
      await lue(page);
      await parcourir(page, zone, ["motif"]);
    }

    await bouton(page, "Ajouter un rappel").click();
    await bouton(page, "Ajouter un autre rappel").click();
    await parcourir(page, zone, ["motif"]);
    await sansOubli(page);

    await page.getByText("Entretien", { exact: true }).click();
    await formulairePret(page);
    await parcourir(page, zone);
    await sansOubli(page);
  });

  test("les formulaires d'une fiche et des réglages aussi @critical", async ({
    page,
  }) => {
    test.slow();
    const zone = page.locator("[data-saisie]");

    for (const [adresse, declencheur] of [
      [VOITURE, "Modifier les informations"],
      [CHAT, "Modifier les informations"],
      [CHAT, "Modifier les soins réguliers"],
      [LAURIER, "Modifier la plantation"],
      [LAURIER, "Changer le type ou la catégorie"],
    ] as const) {
      await page.goto(adresse);
      await ouvrirPar(bouton(page, declencheur), zone);
      await formulairePret(page);
      await parcourir(page, zone);
      await sansOubli(page);
    }

    await page.goto("/reglages");
    await formulairePret(page);
    await parcourir(page, zone);
    await sansOubli(page);
  });
});
