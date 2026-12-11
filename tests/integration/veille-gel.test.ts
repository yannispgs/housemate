import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { attributsPlante } from "@/lib/data/plantes";
import {
  appliquerMargePrevision,
  commeMembre,
  declarerNuitChauffee,
  deplacerPlante,
  lireMargePrevision,
  lireVeilleGel,
  type Tx,
} from "@/lib/data/store";
import {
  evaluateEvening,
  proposeMargins,
  reviewNight,
  sendPending,
  weeklyReview,
} from "../../workers/collecteur/src/frost-run";
import type { Mail } from "../../workers/collecteur/src/frost-watch";
import type { Sql } from "../../workers/collecteur/src/store";
import { DIRECT_URL } from "./env";

/**
 * La veille de gel de bout en bout, contre la base locale, avec les seuls
 * droits de `meteo_veille` : relevés et prévisions sont posés par le
 * propriétaire, tout le reste passe par le rôle de la veille.
 */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });

afterAll(async () => {
  await owner.end();
});

let foyer: string;
let auteur: string;
let compte: string;

beforeEach(async () => {
  await owner`delete from meteo.nuits_gel_plantes`;
  await owner`delete from meteo.marges_prevision`;
  await owner`delete from meteo.minima_prevus`;
  await owner`delete from meteo.nuits_gel`;
  await owner`delete from meteo.releves`;
  await owner`delete from meteo.previsions`;
  await owner`grant meteo_veille to current_user`;
  // Un seul foyer suivi : les plantes laissées par les autres suites sortent
  // du jeu, archivées.
  await owner`
    update app.fiches set archivee_le = now()
    where nature = 'plante' and archivee_le is null`;
  const [nous] = await owner`
    insert into app.foyers (nom) values ('Nous') returning id`;
  foyer = nous?.id as string;
  compte = `veille-${crypto.randomUUID()}`;
  const [moi] = await owner`
    insert into app.membres (foyer_id, auth_user_id)
    values (${foyer}, ${compte}) returning id`;
  auteur = moi?.id as string;
});

/**
 * Une fiche de plante, écrite avec les attributs de l'app : la vue de la
 * veille doit les lire tels quels.
 */
async function plante(
  titre: string,
  emplacement: string,
  seuilDegats: number | null,
  { seuilMort = null as number | null, prive = false } = {},
): Promise<string> {
  const attributs = attributsPlante({
    pot: "En pot",
    emplacement,
    seuilDegats,
    seuilMort,
    seuilDegatsChaleur: null,
    seuilMortChaleur: null,
  });
  const [row] = await owner`
    insert into app.fiches (foyer_id, nature, titre, attributs, prive, cree_par)
    values (${foyer}, 'plante', ${titre},
      ${owner.json(attributs as unknown as postgres.JSONValue)}, ${prive},
      ${auteur})
    returning id`;

  return row?.id as string;
}

async function plantes() {
  return owner`
    select titre, emplacement, seuil_degats::float8 as seuil_degats,
      seuil_mort::float8 as seuil_mort, estimation::float8 as estimation,
      borne_basse::float8 as borne_basse, niveau
    from meteo.nuits_gel_plantes where nuit = ${NIGHT}
    order by titre`;
}

async function asWatch<T>(run: (sql: Sql) => Promise<T>): Promise<T> {
  return (await owner.begin(async tx => {
    await tx`set local role meteo_veille`;

    return run(tx as unknown as Sql);
  })) as T;
}

// La nuit du 14 au 15 décembre 2026 : Paris est à UTC+1, donc 20 h = 19 h UTC
// et 9 h = 8 h UTC.
const NIGHT = "2026-12-14";
const EVENING = new Date("2026-12-14T19:02:00Z");
const RETRIEVED = "2026-12-14T19:01:00Z";

async function reading(capteur: string, instant: string, temperature: number) {
  await owner`
    insert into meteo.releves (capteur, instant, temperature, origine)
    values (${capteur}, ${instant}, ${temperature}, 'api')`;
}

async function forecast(
  modele: string,
  cible: string,
  temperature: number,
  recuperee = RETRIEVED,
) {
  await owner`
    insert into meteo.previsions (source, modele, recuperee_le, cible, temperature)
    values ('open-meteo', ${modele}, ${recuperee}, ${cible}, ${temperature})`;
}

async function journal() {
  const rows = await owner`
    select alerte, message, estimation::float8 as estimation,
      borne_basse::float8 as borne_basse, prevision_min::float8 as prevision_min,
      prevision_methode, extrapolation, envoyee_le,
      min_exterieur::float8 as min_exterieur, min_veranda::float8 as min_veranda,
      erreur_prevision::float8 as erreur_prevision,
      erreur_modele::float8 as erreur_modele
    from meteo.nuits_gel where nuit = ${NIGHT}`;

  return rows[0];
}

/** Un soir froid : véranda à 4 °C, extérieur à 1 °C, −4 °C annoncé. */
async function coldEvening() {
  await reading("exterieur", "2026-12-14T19:01:00Z", 1);
  await reading("veranda", "2026-12-14T19:01:00Z", 4);
  await forecast("arome", "2026-12-15T05:00:00Z", -4);
  await forecast("icon_d2", "2026-12-15T05:00:00Z", -2);
}

describe("evaluateEvening", () => {
  it("fait la moyenne des modèles, dans la fenêtre de la nuit", async () => {
    await coldEvening();
    // Hors fenêtre (10 h le 15) : ne compte pas, même plus froid.
    await forecast("arome", "2026-12-15T09:00:00Z", -9);
    // Une récupération plus ancienne du même modèle : périmée.
    await forecast(
      "icon_d2",
      "2026-12-15T05:00:00Z",
      -8,
      "2026-12-14T18:01:00Z",
    );

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const row = await journal();
    const detail = await owner`
      select modele, minimum::float8 as minimum, poids::float8 as poids
      from meteo.minima_prevus where nuit = ${NIGHT} order by modele`;

    // Aucun modèle noté : moyenne simple de −4 et −2.
    expect(row?.prevision_min).toBe(-3);
    expect(row?.prevision_methode).toBe(
      "moyenne simple de 2 modèles, pas encore notés",
    );
    expect(detail).toEqual([
      { modele: "arome", minimum: -4, poids: 0.5 },
      { modele: "icon_d2", minimum: -2, poids: 0.5 },
    ]);
  });

  it("pondère par la fiabilité mesurée les nuits précédentes", async () => {
    // Cinq nuits notées : AROME se trompe de 0,5 °C, ICON de 1 °C.
    for (let day = 9; day <= 13; day += 1) {
      const nuit = `2026-12-${day}`;
      await owner`
        insert into meteo.nuits_gel (nuit, seuil_degats, alerte, min_exterieur)
        values (${nuit}, 0, false, 0)`;
      await owner`
        insert into meteo.minima_prevus (nuit, source, modele, minimum, poids)
        values (${nuit}, 'open-meteo', 'arome', -0.5, 0.5),
          (${nuit}, 'open-meteo', 'icon_d2', 1, 0.5)`;
    }
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const row = await journal();

    // Poids 4 et 1 : 0,8 × −4 + 0,2 × −2 = −3,6.
    expect(row?.prevision_min).toBe(-3.6);
    expect(row?.prevision_methode).toBe(
      "moyenne de 2 modèles sur 2, pondérée par leur fiabilité",
    );
  });

  it("alerte sur le pire cas, et ouvre l'épisode", async () => {
    await plante("Le citronnier", "Véranda", 0, { seuilMort: -5 });
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const row = await journal();

    // Prévision retenue −3 (moyenne). Δ_aube = 1,66 + 0,39 × 3 + 0,32 × 4
    // = 4,11 → −3 + 4,11 = 1,1 ; extrapolation (−3 < 0,3) : marge du modèle
    // doublée à 2,2. Borne basse : 1,1 − 2,2 − 2 − 1,5 = −4,6.
    expect(row?.estimation).toBe(1.1);
    expect(row?.extrapolation).toBe("low");
    expect(row?.borne_basse).toBe(-4.6);
    expect(row?.alerte).toBe(true);
    expect(row?.message).toBe("alerte");
    expect(await plantes()).toEqual([
      {
        titre: "Le citronnier",
        emplacement: "Véranda",
        seuil_degats: 0,
        seuil_mort: -5,
        estimation: 1.1,
        borne_basse: -4.6,
        niveau: "alerte",
      },
    ]);
  });

  it("juge chaque plante avec le modèle de son emplacement", async () => {
    await plante("Le citronnier", "Véranda", -10);
    await plante("Le laurier rose", "Extérieur", -10, { seuilMort: -15 });
    await plante("Le rosier", "Extérieur", -20);
    await plante("Le figuier", "Extérieur", null);
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    // Dehors : −3 − 2 − 3 − 1,5 = −9,5, à 0,5 °C du seuil du laurier.
    expect(await plantes()).toEqual([
      expect.objectContaining({ titre: "Le citronnier", niveau: null }),
      expect.objectContaining({
        titre: "Le figuier",
        seuil_degats: null,
        estimation: -3,
        niveau: null,
      }),
      expect.objectContaining({
        titre: "Le laurier rose",
        estimation: -3,
        borne_basse: -9.5,
        niveau: "vigilance",
      }),
      expect.objectContaining({ titre: "Le rosier", niveau: null }),
    ]);
    // La vigilance seule ne fait pas partir de mail.
    expect(await journal()).toMatchObject({ alerte: false, message: null });
  });

  it("ne suit ni « Autre pièce », ni une fiche archivée", async () => {
    await plante("Le ficus", "Salon", 10);
    const archivee = await plante("Le basilic", "Extérieur", 10);
    await owner`update app.fiches set archivee_le = now() where id = ${archivee}`;
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    expect(await plantes()).toEqual([]);
  });

  it("suit une fiche privée, réservée à son autrice", async () => {
    await plante("Le bonsaï", "Extérieur", 10, { prive: true });
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const [ligne] = await owner`
      select reservee_a::text as reservee_a, niveau
      from meteo.nuits_gel_plantes where nuit = ${NIGHT}`;

    expect(ligne).toEqual({ reservee_a: auteur, niveau: "alerte" });
  });

  it("alerte dehors même quand la véranda est muette", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await plante("Le laurier rose", "Extérieur", -5);
    await forecast("arome", "2026-12-15T05:00:00Z", -3);

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    expect(await journal()).toMatchObject({
      alerte: true,
      message: "alerte",
      estimation: null,
    });
    expect((await plantes()).map(p => [p.titre, p.niveau])).toEqual([
      ["Le citronnier", "indisponible"],
      ["Le laurier rose", "alerte"],
    ]);
  });

  it("prolonge l'épisode par un rappel le lendemain d'une alerte", async () => {
    await owner`
      insert into meteo.nuits_gel (nuit, seuil_degats, alerte, message)
      values ('2026-12-13', 0, true, 'alerte')`;
    await plante("Le citronnier", "Véranda", 0);
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    expect((await journal())?.message).toBe("rappel");
  });

  it("se tait par nuit douce", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await reading("exterieur", "2026-12-14T19:01:00Z", 12);
    await reading("veranda", "2026-12-14T19:01:00Z", 18);
    await forecast("arome", "2026-12-15T05:00:00Z", 9);

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const row = await journal();

    expect(row?.alerte).toBe(false);
    expect(row?.message).toBeNull();
  });

  it("dit qu'il ne peut pas décider quand un capteur manque et que la nuit peut geler", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await reading("exterieur", "2026-12-14T19:01:00Z", 1);
    await forecast("arome", "2026-12-15T05:00:00Z", -1);

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const row = await journal();

    expect(row?.alerte).toBe(false);
    expect(row?.message).toBe("indisponible");
  });

  it("ignore un relevé d'un autre soir", async () => {
    await reading("exterieur", "2026-12-14T19:01:00Z", 1);
    await reading("veranda", "2026-12-13T19:01:00Z", 4);
    await forecast("arome", "2026-12-15T05:00:00Z", 8);

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    expect((await journal())?.estimation).toBeNull();
  });

  it("échoue haut et fort sans aucune prévision", async () => {
    await reading("exterieur", "2026-12-14T19:01:00Z", 1);
    await reading("veranda", "2026-12-14T19:01:00Z", 4);

    await expect(
      asWatch(sql => evaluateEvening(sql, NIGHT, EVENING)),
    ).rejects.toThrow("aucune prévision");
  });

  it("n'écrit qu'une fois si 20 h se déclenche deux fois", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));
    // Une plante ajoutée entre-temps n'entre pas dans une nuit déjà décidée.
    await plante("Le laurier rose", "Extérieur", -5);
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const rows = await owner`select count(*)::int as n from meteo.nuits_gel`;

    expect(rows[0]?.n).toBe(1);
    expect(await plantes()).toHaveLength(1);
  });
});

describe("sendPending", () => {
  it("envoie une fois, et une seule", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await plante("Le laurier rose", "Extérieur", -5);
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));
    const sent: Mail[] = [];

    await asWatch(sql =>
      sendPending(sql, NIGHT, async mail => {
        sent.push(mail);
      }),
    );
    await asWatch(sql =>
      sendPending(sql, NIGHT, async mail => {
        sent.push(mail);
      }),
    );

    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toBe(
      "Gel possible cette nuit : Le citronnier et Le laurier rose",
    );
    expect(sent[0]?.text).toContain("Véranda : chauffer dès ce soir");
    expect(sent[0]?.text).toContain("Dehors : rentrer en véranda");
    expect((await journal())?.envoyee_le).toBeInstanceOf(Date);
  });

  it("rend le message à la tentative suivante si l'envoi échoue", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    await expect(
      asWatch(sql =>
        sendPending(sql, NIGHT, async () => {
          throw new Error("relais indisponible");
        }),
      ),
    ).rejects.toThrow("relais indisponible");

    expect((await journal())?.envoyee_le).toBeNull();
  });

  it("ne cite pas une plante privée dans le mail commun", async () => {
    await plante("Le bonsaï", "Extérieur", 10, { prive: true });
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));
    let calls = 0;

    await asWatch(sql =>
      sendPending(sql, NIGHT, async () => {
        calls += 1;
      }),
    );

    // L'alerte est à la plante, pas à la nuit : rien ne part à l'adresse
    // commune, et le lendemain ne sera pas un simple rappel.
    expect(await journal()).toMatchObject({ alerte: false, message: null });
    expect(calls).toBe(0);
  });

  it("ne décide le mail commun que sur les plantes communes", async () => {
    await plante("Le bonsaï", "Extérieur", 10, { prive: true });
    await plante("Le laurier rose", "Extérieur", -10);
    await coldEvening();

    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    // Une alerte privée et une vigilance commune : pas de mail « Gel possible
    // cette nuit : » sans plante, la carte de l'autrice suffit.
    expect(await journal()).toMatchObject({ alerte: false, message: null });
    expect((await plantes()).map(p => [p.titre, p.niveau])).toEqual([
      ["Le bonsaï", "alerte"],
      ["Le laurier rose", "vigilance"],
    ]);
  });

  it("échoue haut et fort sur un message sans plante commune", async () => {
    await owner`
      insert into meteo.nuits_gel (nuit, seuil_degats, alerte, message)
      values (${NIGHT}, 0, true, 'alerte')`;

    await expect(
      asWatch(sql => sendPending(sql, NIGHT, async () => {})),
    ).rejects.toThrow("sans plante commune concernée");

    expect((await journal())?.envoyee_le).toBeNull();
  });

  it("n'envoie rien une nuit sans message", async () => {
    await owner`
      insert into meteo.nuits_gel (nuit, seuil_degats, alerte)
      values (${NIGHT}, 0, false)`;
    let calls = 0;

    await asWatch(sql =>
      sendPending(sql, NIGHT, async () => {
        calls += 1;
      }),
    );

    expect(calls).toBe(0);
  });
});

describe("reviewNight", () => {
  it("mesure les minima de 20 h à 9 h et sépare les deux erreurs", async () => {
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));
    // Avant 20 h : hors de la nuit, même plus froid.
    await reading("exterieur", "2026-12-14T18:30:00Z", -10);
    await reading("exterieur", "2026-12-15T05:01:00Z", -2);
    await reading("veranda", "2026-12-15T06:01:00Z", 1.2);
    // Après 9 h 30 : le jour, hors de la nuit.
    await reading("veranda", "2026-12-15T10:01:00Z", -5);

    await asWatch(sql => reviewNight(sql, NIGHT));

    const row = await journal();

    // Prévision −3, mesuré −2 : la moyenne était trop froide d'un degré.
    // Modèle avec l'extérieur mesuré : Δ = 1,66 + 1,17 + 0,32 × 3 = 3,79,
    // soit 1,8 prédit pour 1,2 mesuré.
    expect(row?.min_exterieur).toBe(-2);
    expect(row?.min_veranda).toBe(1.2);
    expect(row?.erreur_prevision).toBe(1);
    expect(row?.erreur_modele).toBe(-0.6);
  });

  it("ne fait pas de bilan quand le soir n'avait pas de quoi prédire", async () => {
    await owner`
      insert into meteo.nuits_gel (nuit, seuil_degats, alerte, message, prevision_min)
      values (${NIGHT}, 0, false, 'indisponible', -1)`;
    await reading("exterieur", "2026-12-15T05:01:00Z", -3);

    await asWatch(sql => reviewNight(sql, NIGHT));

    expect((await journal())?.min_exterieur).toBeNull();
  });
});

describe("les droits de la veille", () => {
  it("ne voit des fiches que les plantes suivies, et six colonnes", async () => {
    await plante("Le citronnier", "Véranda", 0);

    const vues = await asWatch(
      sql => sql`select * from meteo.plantes_suivies` as Promise<unknown>,
    );

    expect(vues).toEqual([
      expect.objectContaining({
        titre: "Le citronnier",
        emplacement: "Véranda",
      }),
    ]);
    expect(Object.keys((vues as object[])[0] ?? {})).toHaveLength(6);
    await expect(
      owner.begin(async tx => {
        await tx`set local role meteo_veille`;
        await tx`select titre from app.fiches`;
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it("ne suit plus une plante devenue autre chose, et la reprend", async () => {
    const citronnier = await plante("Le citronnier", "Véranda", 0);
    const suivies = () =>
      asWatch(sql => sql`select titre from meteo.plantes_suivies`);

    await owner`update app.fiches set nature = 'equipement' where id = ${citronnier}`;

    expect(await suivies()).toEqual([]);

    await owner`update app.fiches set nature = 'plante' where id = ${citronnier}`;

    expect(await suivies()).toEqual([{ titre: "Le citronnier" }]);
  });

  it("ne peut pas déclarer une nuit chauffée : c'est au foyer de le dire", async () => {
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    await expect(
      owner.begin(async tx => {
        await tx`set local role meteo_veille`;
        await tx`update meteo.nuits_gel set chauffee = true`;
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it("ne peut pas réécrire la décision du soir", async () => {
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    await expect(
      owner.begin(async tx => {
        await tx`set local role meteo_veille`;
        await tx`update meteo.nuits_gel set alerte = false`;
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("la carte de l'accueil", () => {
  // La nuit du 14 : 21 h, puis 8 h le lendemain, à Paris (UTC+1).
  const SOIR = new Date("2026-12-14T20:00:00Z");
  const MATIN = new Date("2026-12-15T07:00:00Z");
  const JOUR = new Date("2026-12-15T13:00:00Z");

  const commeMoi = <T>(run: (tx: Tx) => Promise<T>) =>
    commeMembre(owner, compte, run);

  async function nuitDeGel() {
    await plante("Le citronnier", "Véranda", 0, { seuilMort: -5 });
    await plante("Le laurier rose", "Extérieur", -5);
    await plante("Le rosier", "Extérieur", -20);
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));
  }

  it("montre les plantes de la nuit en cours, du soir au matin", async () => {
    await nuitDeGel();

    const soir = await commeMoi(tx => lireVeilleGel(tx, SOIR));

    // Le rosier n'a pas de niveau : il n'apparaît pas.
    expect(soir).toEqual([
      {
        nuit: NIGHT,
        chauffee: false,
        ficheId: expect.any(String),
        titre: "Le citronnier",
        emplacementDuSoir: "Véranda",
        emplacement: "Véranda",
        niveau: "alerte",
        estimation: 1.1,
        borneBasse: -4.6,
        seuilDegats: 0,
        seuilMort: -5,
      },
      expect.objectContaining({ titre: "Le laurier rose", niveau: "alerte" }),
    ]);
    expect(await commeMoi(tx => lireVeilleGel(tx, MATIN))).toHaveLength(2);
    expect(await commeMoi(tx => lireVeilleGel(tx, JOUR))).toEqual([]);
  });

  it("ne montre une plante privée qu'à son autrice", async () => {
    const autre = `veille-${crypto.randomUUID()}`;
    const [membre] = await owner`
      insert into app.membres (foyer_id, auth_user_id)
      values (${foyer}, ${autre}) returning id`;
    const attributs = attributsPlante({
      pot: "En pot",
      emplacement: "Extérieur",
      seuilDegats: 5,
      seuilMort: null,
      seuilDegatsChaleur: null,
      seuilMortChaleur: null,
    });
    await owner`
      insert into app.fiches (foyer_id, nature, titre, attributs, prive, cree_par)
      values (${foyer}, 'plante', 'Le basilic',
        ${owner.json(attributs as unknown as postgres.JSONValue)}, true,
        ${membre?.id as string})`;
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    const titres = async (qui: string) =>
      (await commeMembre(owner, qui, tx => lireVeilleGel(tx, SOIR))).map(
        p => p.titre,
      );

    expect(await titres(autre)).toEqual(["Le basilic"]);
    expect(await titres(compte)).toEqual([]);
  });

  it("déplace une plante : son emplacement change, la carte le voit", async () => {
    await nuitDeGel();
    const [laurier] = (await commeMoi(tx => lireVeilleGel(tx, SOIR))).filter(
      p => p.titre === "Le laurier rose",
    );

    expect(
      await commeMoi(tx =>
        deplacerPlante(tx, laurier?.ficheId as string, "Véranda"),
      ),
    ).toBe(true);
    expect(
      (await commeMoi(tx => lireVeilleGel(tx, SOIR))).find(
        p => p.titre === "Le laurier rose",
      ),
    ).toMatchObject({ emplacementDuSoir: "Extérieur", emplacement: "Véranda" });

    // « Annuler » la remet dehors : la carte ne la voit plus déplacée.
    await commeMoi(tx =>
      deplacerPlante(tx, laurier?.ficheId as string, "Extérieur"),
    );

    expect(
      (await commeMoi(tx => lireVeilleGel(tx, SOIR))).find(
        p => p.titre === "Le laurier rose",
      ),
    ).toMatchObject({
      emplacementDuSoir: "Extérieur",
      emplacement: "Extérieur",
    });
    // Une fiche inconnue (ou qui n'est pas une plante) : rien ne change.
    expect(
      await commeMoi(tx => deplacerPlante(tx, crypto.randomUUID(), "Salon")),
    ).toBe(false);
  });

  it("déclare la nuit chauffée, et se ravise, seulement la nuit", async () => {
    await nuitDeGel();
    const chauffee = async () =>
      (
        await owner`select chauffee from meteo.nuits_gel where nuit = ${NIGHT}`
      )[0]?.chauffee;

    expect(await commeMoi(tx => declarerNuitChauffee(tx, SOIR, true))).toBe(
      true,
    );
    expect(await chauffee()).toBe(true);
    expect((await commeMoi(tx => lireVeilleGel(tx, SOIR)))[0]?.chauffee).toBe(
      true,
    );
    expect(await commeMoi(tx => declarerNuitChauffee(tx, MATIN, false))).toBe(
      true,
    );
    expect(await chauffee()).toBe(false);
    // En journée, il n'y a pas de nuit en cours.
    expect(await commeMoi(tx => declarerNuitChauffee(tx, JOUR, true))).toBe(
      false,
    );
    expect(await chauffee()).toBe(false);
  });
});

describe("les marges mesurées", () => {
  /**
   * Des nuits froides déjà bilantées, avant celle du test : de combien le
   * minimum extérieur et celui de la véranda ont fini sous l'attendu.
   */
  async function nuitsFroides(
    ecarts: readonly {
      exterieur: number;
      veranda?: number;
      chauffee?: boolean;
    }[],
    depuis = 1,
  ) {
    for (const [i, ecart] of ecarts.entries()) {
      const nuit = `2026-11-${String(depuis + i).padStart(2, "0")}`;
      await owner`
        insert into meteo.nuits_gel
          (nuit, alerte, message, prevision_min, min_exterieur, erreur_prevision,
           estimation, min_veranda, chauffee)
        values (${nuit}, false, null, 0, 1, ${ecart.exterieur},
          5, ${ecart.veranda === undefined ? null : 5 + ecart.veranda},
          ${ecart.chauffee ?? null})`;
    }
  }

  /** Douze nuits : dehors au pire 1,7 °C plus froid qu'annoncé. */
  const douze = Array.from({ length: 12 }, (_, i) => ({
    exterieur: i % 2 ? 0.6 : -1.7,
  }));

  const propositions = () =>
    owner`
      select emplacement, valeur::float8 as valeur, nuits,
        ecart::float8 as ecart, appliquee_le
      from meteo.marges_prevision order by id`;

  const commeMoi = <T>(run: (tx: Tx) => Promise<T>) =>
    commeMembre(owner, compte, run);

  it("ne propose rien avant dix nuits froides, ni pour une nuit douce", async () => {
    await nuitsFroides(douze.slice(0, 9));
    await owner`
      insert into meteo.nuits_gel
        (nuit, alerte, message, prevision_min, min_exterieur, erreur_prevision)
      values ('2026-10-01', false, null, 9, 8, -3)`;

    expect(await asWatch(proposeMargins)).toEqual([]);
    expect(await propositions()).toEqual([]);
  });

  it("couvre le pire écart dangereux, pas une prévision trop froide", async () => {
    // Une nuit annoncée 2,7 °C trop froide ne compte pas comme un danger.
    await nuitsFroides([...douze, { exterieur: 2.7 }]);

    const [mail] = await asWatch(proposeMargins);

    // 1,7 − 0,5 de tolérance.
    expect(mail?.text).toContain("de 2,0 °C à 1,2 °C");
    expect(await propositions()).toEqual([
      {
        emplacement: "Extérieur",
        valeur: 1.2,
        nuits: 13,
        ecart: 1.7,
        appliquee_le: null,
      },
    ]);
  });

  it("propose une fois par mail, puis met à jour en silence", async () => {
    await nuitsFroides(douze);
    await asWatch(proposeMargins);
    await nuitsFroides([{ exterieur: -1.9 }], 13);

    expect(await asWatch(proposeMargins)).toEqual([]);
    expect(await propositions()).toEqual([
      expect.objectContaining({ valeur: 1.4, nuits: 13, ecart: 1.9 }),
    ]);
  });

  it("retire une proposition en attente que le pire écart ne justifie plus", async () => {
    // Une proposition de la règle d'avant 0018 (erreur quadratique), restée
    // en attente.
    await owner`
      insert into meteo.marges_prevision (emplacement, valeur, nuits, ecart)
      values ('Extérieur', 3.4, 14, 1.7)`;
    // 2,5 − 0,5 de tolérance : la marge de départ, rien à proposer.
    await nuitsFroides(Array.from({ length: 12 }, () => ({ exterieur: -2.5 })));

    expect(await asWatch(proposeMargins)).toEqual([]);
    expect(await propositions()).toEqual([]);
  });

  it("mesure la véranda sur toute la chaîne, sans les nuits chauffées", async () => {
    await nuitsFroides([
      ...Array.from({ length: 11 }, (_, i) => ({
        exterieur: 0,
        veranda: i % 2 ? 1.8 : -1.1,
      })),
      // Chauffée : la véranda n'a pas pu finir plus froid qu'attendu.
      { exterieur: 0, veranda: -4, chauffee: true },
    ]);

    const mails = await asWatch(proposeMargins);

    // Véranda : de 1,1 + 2 (modèle et prévision) à 1,1 − 0,5. Dehors :
    // jamais plus froid qu'annoncé, le plancher.
    expect(mails.map(mail => mail.subject)).toEqual([
      "Veille gel : une nouvelle marge du dehors à valider",
      "Veille gel : une nouvelle marge de la véranda à valider",
    ]);
    expect(mails[1]?.text).toContain("de 3,1 °C à 0,6 °C");
    expect(await propositions()).toEqual([
      expect.objectContaining({
        emplacement: "Extérieur",
        valeur: 0.3,
        nuits: 12,
      }),
      expect.objectContaining({
        emplacement: "Véranda",
        valeur: 0.6,
        nuits: 11,
        ecart: 1.1,
      }),
    ]);
  });

  it("ne change qu'une fois appliquée, et sert dès le soir suivant", async () => {
    await nuitsFroides(
      douze.map((ecart, i) => ({ ...ecart, veranda: i % 2 ? 1 : -1.1 })),
    );
    await asWatch(proposeMargins);

    const avant = await commeMoi(lireMargePrevision);

    expect(avant).toEqual([
      {
        emplacement: "Extérieur",
        actuelle: null,
        appliqueeLe: null,
        proposition: {
          id: expect.any(String),
          valeur: 1.2,
          nuits: 12,
          ecart: 1.7,
        },
      },
      {
        emplacement: "Véranda",
        actuelle: null,
        appliqueeLe: null,
        proposition: {
          id: expect.any(String),
          valeur: 0.6,
          nuits: 12,
          ecart: 1.1,
        },
      },
    ]);

    for (const marge of avant) {
      const id = marge.proposition?.id as string;

      expect(await commeMoi(tx => appliquerMargePrevision(tx, id))).toBe(true);
      // Déjà appliquée : plus rien à faire.
      expect(await commeMoi(tx => appliquerMargePrevision(tx, id))).toBe(false);
    }

    expect(await commeMoi(lireMargePrevision)).toEqual([
      expect.objectContaining({ actuelle: 1.2, proposition: null }),
      expect.objectContaining({ actuelle: 0.6, proposition: null }),
    ]);
    // Appliquées, les mêmes écarts ne proposent plus rien.
    expect(await asWatch(proposeMargins)).toEqual([]);

    await plante("Le laurier rose", "Extérieur", -5);
    await plante("Le citronnier", "Véranda", 0);
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));

    // Dehors : −3 annoncé, moins 1,2 mesurée, 3 de radiatif, 1,5 de sol.
    // Véranda : 1,1 estimé, moins 0,6 doublée (le modèle extrapole) et 0,5
    // de radiatif.
    expect(await plantes()).toEqual([
      expect.objectContaining({
        titre: "Le citronnier",
        estimation: 1.1,
        borne_basse: -0.6,
      }),
      expect.objectContaining({
        titre: "Le laurier rose",
        estimation: -3,
        borne_basse: -8.7,
      }),
    ]);
    expect(await journal()).toMatchObject({ borne_basse: -0.6 });
  });

  it("n'est lue ni appliquée par personne hors du foyer", async () => {
    await nuitsFroides(douze);
    await asWatch(proposeMargins);
    const [{ id }] = (await owner`
      select id::text from meteo.marges_prevision`) as unknown as [
      { id: string },
    ];
    const inconnu = `veille-${crypto.randomUUID()}`;

    expect(await commeMembre(owner, inconnu, lireMargePrevision)).toEqual([]);
    expect(
      await commeMembre(owner, inconnu, tx => appliquerMargePrevision(tx, id)),
    ).toBe(false);
  });

  it("ne peut pas être validée par la veille elle-même", async () => {
    await nuitsFroides(douze);
    await asWatch(proposeMargins);

    await expect(
      owner.begin(async tx => {
        await tx`set local role meteo_veille`;
        await tx`update meteo.marges_prevision set appliquee_le = now()`;
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("weeklyReview", () => {
  it("relit la semaine au journal : nuits, modèles et alertes communes", async () => {
    await plante("Le citronnier", "Véranda", 0);
    await plante("L'oranger", "Véranda", 0, { prive: true });
    await coldEvening();
    await asWatch(sql => evaluateEvening(sql, NIGHT, EVENING));
    // Le matin : −3,5 dehors, 3 dans la véranda.
    await reading("exterieur", "2026-12-15T05:00:00Z", -3.5);
    await reading("veranda", "2026-12-15T05:00:00Z", 3);
    await asWatch(sql => reviewNight(sql, NIGHT));
    // Hors de la semaine : ne compte pas.
    await owner`
      insert into meteo.nuits_gel (nuit, alerte, message, prevision_min)
      values ('2026-12-07', false, null, 9)`;

    const mail = await asWatch(sql =>
      weeklyReview(sql, "2026-12-08", "2026-12-14"),
    );

    expect(mail?.subject).toBe(
      "Veille gel : bilan des nuits du 14 décembre au 14 décembre",
    );
    // Chaque modèle, avec son écart à ce qui a été mesuré.
    expect(mail?.text).toMatch(
      /Modèles : ICON-D2 −2,0.°C \(−1,5.°C\) · open-meteo\/arome/,
    );
    expect(mail?.text).toContain("Alerte, Le citronnier");
    // La fiche privée ne part pas à l'adresse commune.
    expect(mail?.text).not.toContain("L'oranger");
    expect(mail?.text).toContain("alerte de trop.");
  });

  it("ne dit rien d'une semaine sans nuit au journal", async () => {
    expect(
      await asWatch(sql => weeklyReview(sql, "2026-12-08", "2026-12-14")),
    ).toBeNull();
  });
});
