"use client";

/**
 * « Noter une visite » from a pet's health log (decision of 14/12/2026): the
 * date, the reason, the followed care and the other échéances done that day —
 * each announces its next date before sending, if it depends on the visit
 * (SPEC § 3.3) —, the cost, what the vet said, and a prescription or an
 * invoice.
 *
 * The visit is saved first, then its file is sent: if the upload fails, the
 * visit stays saved, and only the file is sent again.
 *
 * What is typed is kept on the phone until the visit is saved or cancelled,
 * with the id it was sent under: sent again after a reload, a visit whose answer
 * was lost is not noted twice. The file is never kept.
 *
 * ⚠️ Provisional: not yet drawn in Claude Design (a-dessiner.md).
 */
import { useRouter } from "next/navigation";
import { useReducer, useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { ChampsVisite } from "@/lib/data/saisie";
import type { ResultatVisite, SoinPropose } from "@/lib/data/visite";
import { fromISO } from "@/lib/domain/plain-date";
import { prochainSoin } from "@/lib/domain/soins";
import { HORS_LIGNE } from "@/lib/ui/envoi";
import type { DraftFields } from "@/lib/ui/form-draft";
import { FichierARechoisir } from "./forms/Brouillon";
import { BOUTON, BOUTON_SECONDAIRE, CHAMP, Champ, DATE } from "./forms/Champ";
import { envoyerPieceJointe } from "./forms/fichier";
import { useJourOuverture } from "./forms/jour";
import { Modale } from "./Modale";
import { dateLongue, ZONE_DE_TEXTE } from "./NoterIntervention";
import { SaisieReprise } from "./SaisieReprise";

export interface OptionsVisite {
  readonly ficheId: string;
  /** The care and the échéances that can be ticked (`soinsProposables`). */
  readonly soins: readonly SoinPropose[];
  readonly noter: (champs: ChampsVisite) => Promise<ResultatVisite>;
}

const TITRE = "Noter une visite";

interface Saisie {
  /** As shown: the day it opens when untouched. */
  le: string;
  motif: string;
  /** Keys of `cleSoin`: a tick is that of one occurrence. */
  coches: readonly string[];
  cout: string;
  note: string;
  /** A file had been chosen: it is asked for again. */
  fichier: boolean;
  nom: string;
  /** The id it was sent under, empty while it never was. */
  envoyee: string;
}

/** A ticked care as it is held: done since, its next one is another. */
const cleSoin = (soin: SoinPropose) => `${soin.echeanceId}@${soin.limite}`;

const texte = z.string();

/** What a draft keeps; a care no longer offered is dropped, and said. */
function champs(options: OptionsVisite): DraftFields<Saisie> {
  const offerts = new Set(options.soins.map(cleSoin));

  return {
    le: { label: "Date de la visite", schema: texte, suggested: true },
    motif: { label: "Motif", schema: texte },
    coches: {
      label: "Fait ce jour-là",
      schema: z.array(z.string()),
      prune: coches => coches.filter(c => offerts.has(c)),
    },
    cout: { label: "Coût", schema: texte },
    note: { label: "Note", schema: texte },
    fichier: { label: "Ordonnance ou facture", schema: z.boolean() },
    nom: { label: "Nom du fichier", schema: texte },
    envoyee: { label: "Visite", schema: texte },
  };
}

function Soin({
  soin,
  le,
  coche,
  basculer,
}: Readonly<{
  soin: SoinPropose;
  /** YYYY-MM-DD, or empty while the date is being typed. */
  le: string;
  coche: boolean;
  basculer: () => void;
}>) {
  return (
    <div className="flex flex-col">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={coche}
          onChange={basculer}
          className="size-5 flex-none accent-[var(--brand-strong)]"
        />
        <span className="text-[15px] text-ink">
          {soin.nom}
          {/* Entered by hand, it may be far ahead: say which one is ticked. */}
          {!soin.soin && (
            <span className="ml-1.5 text-[12.5px] text-ink-secondary">
              échéance du {dateLongue(fromISO(soin.limite))}
            </span>
          )}
        </span>
      </label>
      {coche && soin.every !== null && le !== "" && (
        <output className="pb-2 pl-8 text-[13.5px] text-ink">
          Prochaine fois :{" "}
          {dateLongue(
            prochainSoin(
              soin.every,
              fromISO(le),
              soin.dernier === null ? null : fromISO(soin.dernier),
            ),
          )}
        </output>
      )}
    </div>
  );
}

function Formulaire({
  id: idVisite,
  options,
  envoi,
  setEnvoi,
  surEnregistree,
  fermer,
}: Readonly<{
  id: string;
  options: OptionsVisite;
  envoi: boolean;
  setEnvoi: (envoi: boolean) => void;
  surEnregistree: () => void;
  fermer: () => void;
}>) {
  const router = useRouter();
  const aujourdhui = useJourOuverture();
  const [date, setDate] = useState<string | null>(null);
  const le = date ?? aujourdhui;
  const [motif, setMotif] = useState("");
  const [coches, setCoches] = useState<readonly string[]>([]);
  const [cout, setCout] = useState("");
  const [note, setNote] = useState("");
  const [fichier, setFichier] = useState<File | null>(null);
  // « Effacer » empties the file field too, which only a new one does.
  const [champFichier, renouveler] = useReducer((n: number) => n + 1, 0);
  const [nom, setNom] = useState("Ordonnance");
  // A file chosen before a reload is not there any more.
  const [aRechoisir, setARechoisir] = useState(false);
  const [envoyee, setEnvoyee] = useState("");
  // Saved: the draft is done with.
  const [notee, setNotee] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // The visit once saved: only its file remains to be sent.
  const [visite, setVisite] = useState<string | null>(null);

  const basculer = (cle: string) => {
    setCoches(
      coches.includes(cle) ? coches.filter(c => c !== cle) : [...coches, cle],
    );
  };

  const draft = useFormDraft<Saisie>({
    form: notee ? null : `visite.${options.ficheId}`,
    fields: champs(options),
    value: {
      le,
      motif,
      coches,
      cout,
      note,
      fichier: fichier !== null || aRechoisir,
      nom,
      envoyee,
    },
    onResume: saisie => {
      setDate(saisie.le);
      setMotif(saisie.motif);
      setCoches(saisie.coches);
      setCout(saisie.cout);
      setNote(saisie.note);
      setFichier(null);
      renouveler();
      setARechoisir(saisie.fichier);
      setNom(saisie.nom);
      setEnvoyee(saisie.envoyee);
    },
  });

  /** The visit is saved: its draft and its id are done with. */
  const cloreSaisie = () => {
    draft.forget();
    setNotee(true);
    surEnregistree();
  };

  /** The visit's id, saved now or at a previous attempt; `null`: refused. */
  const enregistrerVisite = async (): Promise<string | null> => {
    if (visite !== null) {
      return visite;
    }

    const identifiant = envoyee || idVisite;
    // Kept from now on: the answer may never come.
    setEnvoyee(identifiant);
    const resultat = await options.noter({
      id: identifiant,
      ficheId: options.ficheId,
      le,
      motif,
      soins: options.soins
        .filter(s => coches.includes(cleSoin(s)))
        .map(s => ({ echeanceId: s.echeanceId, limite: s.limite })),
      cout,
      note,
    });

    if (!resultat.ok) {
      setErreur(resultat.erreur);

      // Saved already, its answer lost: only its file may still be sent.
      if (resultat.dejaNotee) {
        cloreSaisie();
        setVisite(identifiant);
        router.refresh();
      }

      return null;
    }

    cloreSaisie();

    return resultat.interventionId;
  };

  const enregistrer = async () => {
    const id = await enregistrerVisite();

    if (id === null) {
      return;
    }

    if (fichier === null) {
      fermer();

      return;
    }

    setVisite(id);
    const echec = await envoyerPieceJointe(
      options.ficheId,
      fichier,
      nom,
      id,
    ).catch(() => "L'envoi du fichier a échoué.");

    if (echec === null) {
      router.refresh();
      fermer();
    } else {
      setErreur(echec);
    }
  };

  const envoyer = () => {
    setEnvoi(true);
    setErreur(null);
    enregistrer()
      .catch(() => setErreur(HORS_LIGNE))
      .finally(() => setEnvoi(false));
  };

  return (
    <div className="flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-[18px] bg-surface p-[18px]">
      <h2 className="m-0 font-display text-[18px] text-ink">{TITRE}</h2>
      <SaisieReprise draft={draft} />
      {visite === null ? (
        <>
          <Champ libelle="Date de la visite">
            <input
              type="date"
              value={le}
              max={aujourdhui}
              onChange={event => setDate(event.target.value)}
              className={DATE}
              required
            />
          </Champ>
          <Champ
            libelle="Motif"
            aide={
              options.soins.length > 0
                ? "Facultatif si tu coches ce qui a été fait."
                : undefined
            }
          >
            <input
              type="text"
              value={motif}
              maxLength={120}
              onChange={event => setMotif(event.target.value)}
              placeholder="Vaccination, contrôle…"
              className={CHAMP}
            />
          </Champ>
          {options.soins.length > 0 && (
            <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
              <legend className="mb-1 p-0 text-[12.5px] text-ink-secondary">
                Fait ce jour-là
              </legend>
              {options.soins.map(soin => (
                <Soin
                  key={soin.echeanceId}
                  soin={soin}
                  le={le}
                  coche={coches.includes(cleSoin(soin))}
                  basculer={() => basculer(cleSoin(soin))}
                />
              ))}
            </fieldset>
          )}
          <Champ
            libelle="Coût (facultatif)"
            aide="Pour toute la visite, en euros."
          >
            <input
              type="text"
              inputMode="decimal"
              value={cout}
              onChange={event => setCout(event.target.value)}
              placeholder="0,00"
              className={CHAMP}
            />
          </Champ>
          <Champ libelle="Note (facultatif)">
            <textarea
              value={note}
              maxLength={2000}
              rows={3}
              onChange={event => setNote(event.target.value)}
              placeholder="Ce que le vétérinaire a dit"
              className={ZONE_DE_TEXTE}
            />
          </Champ>
        </>
      ) : (
        <output className="text-[14.5px] text-ink">
          {envoi
            ? "La visite est enregistrée. Envoi du fichier…"
            : "La visite est enregistrée, mais sans fichier. Tu peux l'envoyer seul."}
        </output>
      )}

      <Champ
        libelle="Ordonnance ou facture (facultatif)"
        aide="Une photo ou un PDF, 25 Mo au plus. La photo est réduite et nettoyée de sa position GPS avant l'envoi."
      >
        <input
          key={champFichier}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={event => {
            setFichier(event.target.files?.[0] ?? null);
            setARechoisir(false);
          }}
          disabled={envoi}
          className="min-h-11 text-[14px] text-ink"
        />
        {aRechoisir && <FichierARechoisir />}
      </Champ>
      {fichier !== null && (
        <Champ libelle="Nom du fichier">
          <input
            type="text"
            value={nom}
            maxLength={120}
            onChange={event => setNom(event.target.value)}
            className={CHAMP}
          />
        </Champ>
      )}

      {erreur && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreur}
        </span>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            draft.forget();
            fermer();
          }}
          className={BOUTON_SECONDAIRE}
          disabled={envoi}
        >
          {visite === null ? "Annuler" : "Fermer"}
        </button>
        <button
          type="button"
          onClick={envoyer}
          className={BOUTON}
          disabled={envoi || (visite === null ? le === "" : fichier === null)}
        >
          {visite === null ? "Enregistrer" : "Envoyer le fichier"}
        </button>
      </div>
    </div>
  );
}

export function NoterVisite({
  options,
}: Readonly<{
  options: OptionsVisite;
}>) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  // The same until a visit is saved, even if the window is closed meanwhile:
  // sent again because its answer was lost, a visit already saved is
  // recognised instead of being noted twice.
  const [id, setId] = useState(() => crypto.randomUUID());

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className={BOUTON_SECONDAIRE}
      >
        {TITRE}
      </button>
      {ouvert && (
        <Modale
          titre={TITRE}
          fermerEnDehors={false}
          retenue={envoi}
          onClose={() => setOuvert(false)}
          className="w-[min(100%-32px,460px)]"
        >
          {fermer => (
            <Formulaire
              id={id}
              options={options}
              envoi={envoi}
              setEnvoi={setEnvoi}
              surEnregistree={() => setId(crypto.randomUUID())}
              fermer={fermer}
            />
          )}
        </Modale>
      )}
    </>
  );
}
