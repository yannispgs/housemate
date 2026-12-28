"use client";

/**
 * A nature's basic infos (SPEC § 4.1, decisions of 27/10/2026), all optional:
 * when creating a fiche as well as on it. ⚠️ Provisional: not yet drawn in
 * Claude Design.
 */
import { type ChampInfo, INFOS } from "@/lib/data/infos";
import type { Nature } from "@/lib/data/views";
import { CHAMP, Champ, DATE, LISTE, NOMBRE } from "./Champ";
import { ChampMarque } from "./ChampMarque";

const MOIS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, i, 1)),
  ),
);

/**
 * A day, a month and a year. A birthday can do without the year; a pet's
 * birth (`jourFacultatif`), without the day.
 */
function Jour({
  cle,
  libelle,
  aide,
  jourFacultatif = false,
  valeurs,
  erreurs,
}: Readonly<{
  cle: string;
  libelle: string;
  aide?: string;
  jourFacultatif?: boolean;
  valeurs: Readonly<Record<string, string>>;
  erreurs: Readonly<Record<string, string>>;
}>) {
  return (
    <Champ
      libelle={libelle}
      aide={aide}
      erreur={
        erreurs[`${cle}Jour`] ?? erreurs[`${cle}Mois`] ?? erreurs[`${cle}Annee`]
      }
    >
      <span className="flex gap-2.5">
        <input
          name={`${cle}Jour`}
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          placeholder="Jour"
          defaultValue={valeurs[`${cle}Jour`]}
          className={NOMBRE}
          aria-label={`${libelle} : jour${jourFacultatif ? ", facultatif" : ""}`}
        />
        <select
          name={`${cle}Mois`}
          defaultValue={valeurs[`${cle}Mois`] ?? ""}
          className={`${LISTE} flex-1`}
          aria-label={`${libelle} : mois`}
        >
          <option value="">Mois</option>
          {MOIS.map((nom, i) => (
            <option key={nom} value={i + 1}>
              {nom}
            </option>
          ))}
        </select>
        <input
          name={`${cle}Annee`}
          type="number"
          inputMode="numeric"
          min={1900}
          max={2100}
          placeholder="Année"
          defaultValue={valeurs[`${cle}Annee`]}
          className={`${NOMBRE} w-24`}
          aria-label={`${libelle} : année${jourFacultatif ? "" : ", facultative"}`}
        />
      </span>
    </Champ>
  );
}

function Saisie({
  champ,
  valeurs,
  erreurs,
  marques,
  surChoix,
}: Readonly<{
  champ: ChampInfo;
  valeurs: Readonly<Record<string, string>>;
  erreurs: Readonly<Record<string, string>>;
  marques: readonly string[];
  surChoix?: (cle: string, valeur: string) => void;
}>) {
  const { cle, libelle, type, aide } = champ;

  if (cle === "marque") {
    return (
      <ChampMarque
        marques={marques}
        erreur={erreurs.marque}
        initiale={valeurs.marque}
      />
    );
  }

  if (type === "jour" || type === "naissance") {
    return (
      <Jour
        cle={cle}
        libelle={libelle}
        aide={aide}
        jourFacultatif={type === "naissance"}
        valeurs={valeurs}
        erreurs={erreurs}
      />
    );
  }

  if (type === "duree") {
    return (
      <Champ
        libelle={libelle}
        erreur={erreurs[`${cle}Nombre`] ?? erreurs[`${cle}Unite`]}
      >
        <span className="flex gap-2.5">
          <input
            name={`${cle}Nombre`}
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            defaultValue={valeurs[`${cle}Nombre`]}
            className={NOMBRE}
            aria-label={libelle}
          />
          <select
            name={`${cle}Unite`}
            defaultValue={valeurs[`${cle}Unite`] ?? "year"}
            className={`${LISTE} flex-1`}
            aria-label={`${libelle} : unité`}
          >
            <option value="year">ans</option>
            <option value="month">mois</option>
          </select>
        </span>
      </Champ>
    );
  }

  if (champ.type === "choix") {
    const actuelle = valeurs[cle] ?? "";
    // A value from before the list, or from another nature: still offered.
    const options: readonly string[] =
      actuelle === "" || champ.options.includes(actuelle)
        ? champ.options
        : [actuelle, ...champ.options];

    return (
      <Champ libelle={libelle} aide={aide} erreur={erreurs[cle]}>
        <select
          name={cle}
          defaultValue={actuelle}
          onChange={event => surChoix?.(cle, event.target.value)}
          className={LISTE}
        >
          <option value="">—</option>
          {options.map(o => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </Champ>
    );
  }

  if (champ.type === "nombre") {
    return (
      <Champ libelle={libelle} aide={aide} erreur={erreurs[cle]}>
        <span className="flex items-center gap-2.5">
          <input
            name={cle}
            type="number"
            inputMode="numeric"
            min={1}
            max={champ.max}
            defaultValue={valeurs[cle]}
            className={`${NOMBRE} w-28`}
          />
          <span className="flex-none text-[15px] text-ink-secondary">
            {champ.unite}
          </span>
        </span>
      </Champ>
    );
  }

  return (
    <Champ libelle={libelle} aide={aide} erreur={erreurs[cle]}>
      {type === "montant" ? (
        <span className="flex items-center gap-2.5">
          <input
            name={cle}
            inputMode="decimal"
            defaultValue={valeurs[cle]}
            placeholder="0,00"
            className={CHAMP}
          />
          <span className="flex-none text-[15px] text-ink-secondary">€</span>
        </span>
      ) : (
        <input
          name={cle}
          type={type === "date" ? "date" : "text"}
          maxLength={type === "texte" ? 120 : undefined}
          defaultValue={valeurs[cle]}
          className={type === "date" ? DATE : CHAMP}
        />
      )}
    </Champ>
  );
}

export function ChampsInfos({
  nature,
  valeurs = {},
  erreurs = {},
  marques = [],
  surChoix,
}: Readonly<{
  nature: Nature;
  valeurs?: Readonly<Record<string, string>>;
  erreurs?: Readonly<Record<string, string>>;
  marques?: readonly string[];
  /** A choice changed, for what depends on it (a pet's species). */
  surChoix?: (cle: string, valeur: string) => void;
}>) {
  return INFOS[nature].map(champ => (
    <Saisie
      key={`${nature}-${champ.cle}`}
      champ={champ}
      valeurs={valeurs}
      erreurs={erreurs}
      marques={marques}
      surChoix={surChoix}
    />
  ));
}
