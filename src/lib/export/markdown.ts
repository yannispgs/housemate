/**
 * The human form of the export (SPEC § 14.1): a Markdown readable without
 * HouseMate, once the archive is decrypted. Filed by fiche — what one
 * looks for when something breaks (« when did we change the filter? ») — then what
 * is attached to no fiche. The machine form (the JSON) remains the
 * reference: this one is only a reading of it.
 */
import { celsius, valeurAffichee } from "@/lib/data/fiche-vue";
import type { Attribut } from "@/lib/data/saisie";
import { enKilos } from "@/lib/domain/poids";

import type { Instantane, Json, Ligne } from "./instantane";
import { cheminDePiece } from "./pieces";

function texte(valeur: Json | undefined): string {
  if (valeur === undefined || valeur === null) {
    return "—";
  }

  return typeof valeur === "string" ? valeur : JSON.stringify(valeur);
}

/** The rows of a table attached to `id` by the column `colonne`. */
function de(lignes: readonly Ligne[], colonne: string, id: Json | undefined) {
  return lignes.filter(l => l[colonne] === id);
}

/** A fiche's attributes, in the order entered: `[{ libelle, type, valeur }]`. */
function attributs(valeur: Json | undefined): string[] {
  if (!Array.isArray(valeur)) {
    return [];
  }

  return (valeur as readonly Ligne[]).map(a => {
    const v = a.valeur;

    if (a.type === "temperature" && typeof v === "number") {
      return `- ${texte(a.libelle)} : ${celsius(v)}`;
    }

    if (a.type === "arrosage" && Array.isArray(v)) {
      const periodes = (v as readonly Ligne[]).map(p => {
        const every = p.every as Ligne;

        return `${texte(p.du)}→${texte(p.au)} : ${texte(every.count)} ${texte(every.unit)}, ${texte(p.volume)}`;
      });

      return `- ${texte(a.libelle)} : ${periodes.join(" ; ")}`;
    }

    if (a.type === "mois" || a.type === "soins") {
      return `- ${texte(a.libelle)} : ${valeurAffichee(a as unknown as Attribut)}`;
    }

    if (a.type === "nombre") {
      return `- ${texte(a.libelle)} : ${texte(v)} ${texte(a.unite)}`;
    }

    const duree =
      v !== null && typeof v === "object" && !Array.isArray(v)
        ? `${texte((v as Ligne).count)} ${texte((v as Ligne).unit)}`
        : texte(v);

    return `- ${texte(a.libelle)} : ${duree}`;
  });
}

function echeance(e: Ligne, completions: readonly Ligne[]): string[] {
  const faites = de(completions, "echeance_id", e.id)
    .slice()
    .sort((a, b) => texte(a.faite_le).localeCompare(texte(b.faite_le)))
    .map(c => {
      const annule = c.annulee === true ? ", annulé" : "";
      const note = typeof c.note === "string" ? ` — ${c.note}` : "";

      return `  - fait le ${texte(c.faite_le)} (échéance du ${texte(c.occurrence)})${annule}${note}`;
    });

  return [
    `- **${texte(e.titre)}** — ${texte(e.importance)}, ${texte(e.tenue)}${
      e.archivee_le === null || e.archivee_le === undefined
        ? ""
        : `, archivée le ${texte(e.archivee_le)}`
    }`,
    `  - récurrence : \`${texte(e.recurrence)}\``,
    ...faites,
  ];
}

function consommable(c: Ligne, remplacements: readonly Ligne[]): string[] {
  const duree = [
    c.duree_compteur === null || c.duree_compteur === undefined
      ? null
      : `${texte(c.duree_compteur)} au compteur`,
    c.duree_nombre === null || c.duree_nombre === undefined
      ? null
      : `${texte(c.duree_nombre)} ${texte(c.duree_unite)}`,
  ].filter(d => d !== null);

  return [
    `- **${texte(c.intitule)}** — tous les ${duree.join(" ou ")}`,
    ...de(remplacements, "consommable_id", c.id)
      .slice()
      .sort((a, b) => texte(a.fait_le).localeCompare(texte(b.fait_le)))
      .map(
        r =>
          `  - remplacé le ${texte(r.fait_le)}${
            r.compteur === null || r.compteur === undefined
              ? ""
              : ` à ${texte(r.compteur)}`
          }`,
      ),
  ];
}

/** A log intervention: what was done that day, its cost and its note. */
function intervention(i: Ligne, t: Instantane["tables"]): string[] {
  const entete = [
    texte(i.fait_le),
    ...(i.compteur === null || i.compteur === undefined
      ? []
      : [`${texte(i.compteur)} au compteur`]),
    ...(i.cout === null || i.cout === undefined ? [] : [`${texte(i.cout)} €`]),
  ].join(" · ");
  const intitule = (lignes: readonly Ligne[], id: Json | undefined) =>
    texte(lignes.find(l => l.id === id)?.intitule);
  const titre = (id: Json | undefined) =>
    texte(t.echeances.find(e => e.id === id)?.titre);

  return [
    `- ${entete}`,
    ...de(t.remplacements, "intervention_id", i.id).map(
      r => `  - remplacé : ${intitule(t.consommables, r.consommable_id)}`,
    ),
    // A completion cancelled or corrected since is no longer done.
    ...de(t.completions, "intervention_id", i.id)
      .filter(
        c => c.annulee !== true && !t.completions.some(v => v.corrige === c.id),
      )
      .map(c => `  - fait : ${titre(c.echeance_id)}`),
    ...de(t.lignes_libres, "intervention_id", i.id).map(
      l => `  - ${texte(l.libelle)}`,
    ),
    // Its line breaks stay inside its list item.
    ...(typeof i.note === "string"
      ? [`  - note : ${i.note.replaceAll("\n", "\n    ")}`]
      : []),
  ];
}

/** A reading: the counter as is, a weighing (kept in grams) in kilograms. */
function releve(r: Ligne): string {
  const valeur =
    r.attribut === "poids" && typeof r.valeur === "number"
      ? enKilos(r.valeur)
      : texte(r.valeur);

  return `- ${texte(r.le)} : ${valeur} (${texte(r.attribut)})`;
}

/** An attachment, and the day of the visit it comes from. */
function piece(p: Ligne, interventions: readonly Ligne[]): string {
  const visite = interventions.find(i => i.id === p.intervention_id);

  return `- ${texte(p.nom)} → \`${cheminDePiece(p)}\`${
    visite === undefined ? "" : ` (intervention du ${texte(visite.fait_le)})`
  }`;
}

function section(titre: string, lignes: readonly string[]): string[] {
  return lignes.length === 0 ? [] : ["", titre, "", ...lignes];
}

function fiche(f: Ligne, t: Instantane["tables"]): string[] {
  return [
    "",
    `## ${texte(f.titre)}`,
    "",
    `${texte(f.nature)}, ${texte(f.categorie)}${
      f.archivee_le === null || f.archivee_le === undefined
        ? ""
        : ` — archivée le ${texte(f.archivee_le)}`
    }`,
    ...section("### Attributs", attributs(f.attributs)),
    ...section(
      "### Pièces jointes",
      de(t.pieces_jointes, "fiche_id", f.id).map(p =>
        piece(p, t.interventions),
      ),
    ),
    ...section(
      "### Échéances",
      de(t.echeances, "fiche_id", f.id).flatMap(e =>
        echeance(e, t.completions),
      ),
    ),
    ...section(
      "### Consommables",
      de(t.consommables, "fiche_id", f.id).flatMap(c =>
        consommable(c, t.remplacements),
      ),
    ),
    ...section(
      "### Interventions",
      de(t.interventions, "fiche_id", f.id)
        .slice()
        .sort((a, b) => texte(a.fait_le).localeCompare(texte(b.fait_le)))
        .flatMap(i => intervention(i, t)),
    ),
    ...section(
      "### Relevés",
      de(t.releves, "fiche_id", f.id)
        .slice()
        .sort((a, b) => texte(a.le).localeCompare(texte(b.le)))
        .map(releve),
    ),
  ];
}

export function enMarkdown(i: Instantane, genereLe: string): string {
  const t = i.tables;
  const sansFiche = t.echeances.filter(
    e => e.fiche_id === null || e.fiche_id === undefined,
  );

  return [
    `# Export HouseMate du ${genereLe}`,
    "",
    `Format ${i.format.nom} ${i.format.version}. La référence est \`export.json\` ; ce fichier n'en est qu'une lecture.`,
    ...t.fiches.flatMap(f => fiche(f, t)),
    ...section(
      "## Échéances sans fiche",
      sansFiche.flatMap(e => echeance(e, t.completions)),
    ),
    "",
  ].join("\n");
}
