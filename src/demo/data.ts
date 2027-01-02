/**
 * Demonstration data, taken from the Claude Design mock-up (`Ecran.dc.html`:
 * BASE, DECO, TAILLES, AVENIR, FICHES, récap).
 *
 * ⚠️ Shown in previews and locally ONLY (see `mode.ts`): production shows the
 * empty states as long as the real data is not wired. The repository being
 * public, whatever would identify the household (family name, town, car model,
 * make, exact varieties) is replaced by neutral equivalents.
 *
 * « Today » is frozen there on 13 September 2026, as in the mock-up: that is
 * what makes the screenshots comparable.
 */
import type { SessionVue } from "@/lib/auth/sessions";
import type { DeadlineView } from "@/lib/ui/deadline";
import {
  type FrostCardView,
  frostCard,
  type MarginView,
  marginView,
} from "@/lib/ui/frost";
import type { RecordView } from "@/lib/ui/inventory";
import type { UpcomingItem, UpcomingRow } from "@/lib/ui/upcoming";

export const DEMO_TODAY = "2026-09-13";

type Required = "id" | "title" | "state" | "when" | "verb" | "note";

/** A demonstration échéance: only what departs from the common case. */
export const deadline = (
  fields: Pick<DeadlineView, Required> & Partial<DeadlineView>,
): DeadlineView => ({
  detail: "",
  category: "Jardin",
  recipient: "Moi",
  importance: "memoire",
  raised: false,
  tenure: "souple",
  tone: "neutral",
  icon: "pruning",
  window: null,
  frostRange: null,
  canPostpone: true,
  history: [],
  plants: null,
  // No fiche screen behind these: no link.
  ficheId: null,
  ...fields,
});

const history = (...entries: [string, string][]) =>
  entries.map(([date, text]) => ({ date, text }));

export const DEMO_DEADLINES: readonly DeadlineView[] = [
  deadline({
    id: "ct",
    title: "Contrôle technique — la voiture",
    detail: "2 octobre 2026 · préavis ouvert depuis 41 jours sur 60",
    state: "en préavis",
    when: "dans 19 jours",
    category: "Véhicule",
    recipient: "Parents",
    verb: "Rendez-vous pris",
    note: "récap seulement",
    importance: "important",
    raised: true,
    tenure: "ferme",
    tone: "serious",
    icon: "vehicle",
    window: { percent: 68, text: "41ᵉ jour sur 60" },
    history: history(
      ["2 oct. 2024", "contrôle favorable · 118 400 km"],
      ["4 oct. 2022", "contrôle favorable après reprise des plaquettes"],
    ),
  }),
  deadline({
    id: "garantie",
    title: "Fin de garantie — la télévision",
    detail: "12 mars 2027 · préavis ouvert depuis 12 jours sur 30",
    state: "en préavis",
    when: "dans 18 jours",
    category: "Garanties",
    recipient: "Foyer",
    verb: "Noté",
    note: "écran seulement",
    tone: "warning",
    icon: "warranty",
    window: { percent: 40, text: "12ᵉ jour sur 30" },
    canPostpone: false,
    history: history(
      ["12 mars 2024", "achat · facture jointe à la fiche"],
      ["12 mars 2024", "garantie légale de 3 ans enregistrée"],
    ),
  }),
  deadline({
    id: "engrais",
    title: "Engrais du citronnier",
    detail:
      "Tous les 15 jours d'avril à septembre · dernière fois il y a 17 jours",
    state: "en tolérance",
    when: "depuis 2 jours",
    verb: "Fait",
    note: "écran seulement",
    icon: "fertiliser",
    history: history(
      ["27 août", "fait · engrais agrumes"],
      ["11 août", "fait"],
      ["26 juil.", "fait"],
    ),
  }),
  deadline({
    id: "fanees",
    title: "Fleurs fanées du rosier grimpant",
    detail:
      "Tous les 15 jours de juin à septembre · dernière fois il y a 9 jours",
    state: "due",
    when: "aujourd'hui",
    verb: "Fait",
    note: "écran seulement",
    history: history(["4 sept.", "fait"], ["20 août", "fait"]),
  }),
  deadline({
    id: "tailles",
    title: "Tailles d'automne · 3 plantes",
    detail:
      "Fenêtre du 1er septembre au 30 novembre. Chaque plante se coche séparément ; la tâche se termine quand les trois sont faites.",
    state: "due",
    when: "jusqu'au 30 nov.",
    verb: "Tout est fait",
    note: "récap à l'ouverture et à la fin",
    importance: "normal",
    window: { percent: 14, text: "13ᵉ jour sur 91" },
    canPostpone: false,
    plants: [
      {
        id: "rosier",
        name: "Rosier grimpant",
        instruction:
          "Rabattre d'un tiers les tiges de l'année, supprimer le bois mort.",
        guideUrl: "https://exemple.fr/guides/taille-rosier-grimpant",
        doneOn: "9 sept.",
        ficheId: null,
      },
      {
        id: "laurier",
        name: "Laurier rose",
        instruction:
          "Couper les tiges qui ont fleuri, juste au-dessus d'un nœud.",
        guideUrl: "",
        doneOn: null,
        ficheId: null,
      },
      {
        id: "framboisier",
        name: "Framboisier remontant",
        instruction: "Couper au ras du sol les cannes qui ont donné cet été.",
        guideUrl: "https://exemple.fr/guides/taille-framboisier-remontant",
        doneOn: null,
        ficheId: null,
      },
    ],
  }),
];

/**
 * A frosty evening (SPEC § 12.8): the oleander on alert outside; in the
 * véranda, the lemon tree below its death threshold and the geranium to watch.
 */
export const DEMO_FROST: {
  readonly card: FrostCardView;
  readonly emplacements: readonly string[];
} | null = (() => {
  const nuit = {
    nuit: DEMO_TODAY,
    chauffee: false,
  } as const;
  const card = frostCard([
    {
      ...nuit,
      ficheId: "laurier",
      titre: "Le laurier rose",
      emplacementDuSoir: "Extérieur",
      emplacement: "Extérieur",
      niveau: "alerte",
      estimation: -1,
      borneBasse: -7.5,
      seuilDegats: -5,
      seuilMort: -10,
    },
    {
      ...nuit,
      ficheId: "citronnier",
      titre: "Le citronnier",
      emplacementDuSoir: "Véranda",
      emplacement: "Véranda",
      niveau: "alerte",
      estimation: 1.1,
      borneBasse: -6.1,
      seuilDegats: 0,
      seuilMort: -5,
    },
    {
      ...nuit,
      ficheId: "geranium",
      titre: "Le géranium",
      emplacementDuSoir: "Véranda",
      emplacement: "Véranda",
      niveau: "vigilance",
      estimation: 1.1,
      borneBasse: -1.2,
      seuilDegats: -3,
      seuilMort: -6,
    },
  ]);

  return card && { card, emplacements: ["Extérieur", "Véranda", "Salon"] };
})();

/** What the empty home page announces, for want of better. */
export const DEMO_NEXT_UP =
  "Le prochain rendez-vous est le 1er octobre : rentrer le citronnier sous abri. Il apparaîtra ici quand son préavis s'ouvrira.";

/** A measured margin of the véranda, to accept in the settings (§ 12.8). */
export const DEMO_MARGIN: MarginView = marginView([
  {
    emplacement: "Extérieur",
    actuelle: null,
    appliqueeLe: null,
    proposition: null,
  },
  {
    emplacement: "Véranda",
    actuelle: null,
    appliqueeLe: null,
    proposition: { id: "1", valeur: 0.6, nuits: 14, ecart: 1.1 },
  },
]);

/** An échéance of « À venir »: garden, flexible and normal unless said. */
const upcoming = (
  date: string,
  title: string,
  detail: string,
  fields: Partial<UpcomingItem> = {},
): UpcomingItem => ({
  date,
  title,
  detail,
  category: "Jardin",
  importance: "normal",
  raised: false,
  tenure: "souple",
  ...fields,
});

/**
 * The échéances of « À venir ». The importance here is the EFFECTIVE one,
 * already raised: the technical inspection (normal, 60 days' notice, 19 days
 * left) has become important. The real data will go through the domain.
 */
export const DEMO_UPCOMING: readonly UpcomingItem[] = [
  upcoming(
    "2026-09-13",
    "Fleurs fanées du rosier grimpant",
    "tous les 15 jours de juin à septembre",
  ),
  upcoming(
    "2026-09-01",
    "Tailles d'automne · 3 plantes",
    "jusqu'au 30 nov. · rosier, laurier rose, framboisier",
  ),
  upcoming(
    "2026-09-14",
    "Engrais du citronnier",
    "en tolérance · tous les 15 jours",
  ),
  upcoming(
    "2026-09-28",
    "Engrais du citronnier",
    "dernier passage de la saison",
  ),
  upcoming(
    "2026-10-01",
    "Rentrer le citronnier sous abri",
    "Citronnier des 4 saisons",
  ),
  upcoming(
    "2026-10-02",
    "Contrôle technique — la voiture",
    "préavis ouvert · Parents",
    {
      category: "Véhicule",
      importance: "important",
      raised: true,
      tenure: "ferme",
    },
  ),
  upcoming("2026-10-24", "Venue des parents", "courses, ménage, draps", {
    category: "Occasions",
    tenure: "ferme",
  }),
  upcoming("2026-11-15", "Hivernage du laurier rose", "Laurier rose", {
    importance: "memoire",
  }),
  upcoming("2026-11-20", "Fertiliser le framboisier", "Framboisier remontant", {
    importance: "memoire",
  }),
  upcoming("2026-12-10", "Entretien annuel de la chaudière", "Chaudière", {
    category: "Bricolage",
  }),
  upcoming(
    "2027-01-01",
    "Renouvellement de l'assurance habitation",
    "Assurance habitation",
    { category: "Administratif", tenure: "ferme" },
  ),
  upcoming(
    "2027-03-12",
    "Fin de garantie — la télévision",
    "préavis de 30 jours",
    { category: "Garanties", importance: "memoire" },
  ),
];

const record = (
  title: string,
  nature: RecordView["nature"],
  category: string,
  descriptor: string,
  plante?: RecordView["plante"],
): RecordView => ({
  title,
  nature,
  category,
  descriptor,
  ...(plante && { plante }),
});

export const DEMO_RECORDS: readonly RecordView[] = [
  record(
    "Citronnier des 4 saisons",
    "Plante",
    "Jardin",
    "Rentrer sous abri — octobre",
    { pot: "En pot", emplacement: "Extérieur" },
  ),
  record("Rosier grimpant", "Plante", "Jardin", "Plantation — oct. → mars", {
    pot: "En terre",
    emplacement: "Extérieur",
  }),
  record("Laurier rose", "Plante", "Jardin", "Hivernage sous abri — novembre", {
    pot: "En pot",
    emplacement: "Véranda",
  }),
  record(
    "Framboisier remontant",
    "Plante",
    "Jardin",
    "Fertilisation — novembre",
    { pot: "En terre", emplacement: "Extérieur" },
  ),
  record("Voiture", "Véhicule", "Véhicule", "Contrôle technique dans 19 jours"),
  record(
    "Télévision",
    "Équipement",
    "Garanties",
    "Fin de garantie dans 18 jours",
  ),
  record("Chaudière", "Équipement", "Bricolage", "Installée dans la maison"),
  record(
    "Assurance habitation",
    "Contrat",
    "Administratif",
    "Couvre la maison",
  ),
  record(
    "Venue des parents",
    "Séjour",
    "Occasions",
    "Grappe : courses, ménage, draps",
  ),
];

/** Archived fiches (§ 4.5): out of the current inventory, still readable. */
export const DEMO_ARCHIVED_RECORDS: readonly RecordView[] = [
  record("Tondeuse thermique", "Équipement", "Jardin", "Revendue"),
];

/** A line of the récap: the date in a column, the rest as in « À venir ». */
const row = (
  weekday: string,
  dayOfMonth: string,
  item: UpcomingItem,
): UpcomingRow => ({ ...item, weekday, dayOfMonth });

/** The récap: what comes this week, and what was done last week. */
export const DEMO_RECAP = {
  coming: [
    row(
      "lun",
      "14",
      upcoming(
        "",
        "Engrais du citronnier",
        "en tolérance depuis 2 jours · tous les 15 jours",
      ),
    ),
    row(
      "mar",
      "15",
      upcoming(
        "",
        "Fleurs fanées du rosier grimpant",
        "tous les 15 jours de juin à septembre",
      ),
    ),
  ],
  comingNote: "Une seule échéance ferme cette semaine. Le reste peut glisser.",
  done: [
    row(
      "dim",
      "13",
      upcoming("", "Gel en véranda", "chauffage 3 h · minimum relevé −1 °C", {
        importance: "critique",
        tenure: "ferme",
      }),
    ),
    row("mer", "09", upcoming("", "Fleurs fanées du rosier", "")),
  ],
} as const;

/** The desktop's side column, on the home page and the récap. */
export const DEMO_ASIDE = {
  upcoming: [
    { title: "Rentrer le citronnier sous abri", when: "oct." },
    { title: "Hivernage du laurier rose", when: "nov." },
    { title: "Taille du citronnier", when: "mars" },
    { title: "Plantation du rosier", when: "oct. → mars" },
  ],
  notifications:
    "Une seule : le gel en véranda. Les quatre autres échéances restent à l'écran sans rien envoyer.",
} as const;

/** What the desktop header says of the household (neutralised: public repo). */
export const DEMO_HOUSEHOLD = "Foyer · Démonstration";

/** The demonstration's connected devices: this one, and two others. */
export const DEMO_SESSIONS: readonly SessionVue[] = [
  {
    id: "ici",
    appareil: "Safari sur iPhone",
    ip: "203.0.113.7",
    connecteeLe: "2026-11-02T08:12:00.000Z",
    activeLe: "2026-12-07T07:40:00.000Z",
    courante: true,
  },
  {
    id: "mac",
    appareil: "Firefox sur Mac",
    ip: "203.0.113.7",
    connecteeLe: "2026-10-14T19:03:00.000Z",
    activeLe: "2026-12-05T21:18:00.000Z",
    courante: false,
  },
  {
    id: "inconnu",
    appareil: "Chrome sur Windows",
    ip: "198.51.100.42",
    connecteeLe: "2026-12-06T03:27:00.000Z",
    activeLe: "2026-12-06T03:29:00.000Z",
    courante: false,
  },
];
