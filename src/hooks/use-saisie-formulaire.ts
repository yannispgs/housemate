"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useFormDraft } from "@/hooks/use-form-draft";
import {
  type ChampsSaisie,
  champsOublies,
  lireSaisie,
  presentes,
  type Saisie,
} from "@/lib/ui/saisie-formulaire";

/** What may change a field: typing, a tap (a suggestion), a drag, a key. */
const GESTES = ["input", "change", "click", "pointerup", "keyup"] as const;

/** The values a form is opened on, and how many times it has been opened. */
interface Depart {
  readonly version: number;
  readonly valeurs: Readonly<Record<string, string>>;
}

/**
 * The draft of a form whose fields hold their own state: its named fields are
 * read from the page after each gesture, and a draft taken back is given to the
 * form as opening values (`depart.valeurs`), which is then drawn anew
 * (`depart.version` is its key).
 */
export function useSaisieFormulaire(formulaire: string, champs: ChampsSaisie) {
  const zone = useRef<HTMLDivElement>(null);
  const [saisie, setSaisie] = useState<Saisie | null>(null);
  const [depart, setDepart] = useState<Depart>({ version: 0, valeurs: {} });
  const [close, setClose] = useState(false);
  const ouvert = useRef(depart.valeurs);
  ouvert.current = depart.valeurs;
  const ouverture = useRef<Saisie | null>(null);
  const oublis = useRef(new Set<string>());

  const draft = useFormDraft<Record<string, string | undefined>>({
    form: saisie === null || close ? null : formulaire,
    fields: champs,
    value: saisie ?? {},
    onResume: valeurs => {
      setSaisie(valeurs);
      setDepart(d => ({
        version: d.version + 1,
        valeurs: presentes(valeurs),
      }));
    },
  });

  /** The named fields as they are on screen, `null` without a form. */
  const releve = useCallback(() => {
    const racine = zone.current;

    if (racine === null) {
      return null;
    }

    signalerOublis(racine, champs, oublis.current);

    return lireSaisie(
      champs,
      nom => racine.querySelector<HTMLInputElement>(`[name="${nom}"]`),
      ouvert.current,
      ouverture.current,
    );
  }, [champs]);

  const lire = useCallback(() => {
    const lue = releve();

    if (lue !== null) {
      ouverture.current ??= lue;
      setSaisie(lue);
    }
  }, [releve]);

  // What the form opens on: everything is measured against it.
  useLayoutEffect(lire, [lire]);

  useEffect(() => {
    const racine = zone.current;

    if (racine === null) {
      return;
    }

    // Once React has drawn what the gesture changed.
    const noter = () => {
      window.setTimeout(lire);
    };

    for (const geste of GESTES) {
      racine.addEventListener(geste, noter);
    }

    return () => {
      for (const geste of GESTES) {
        racine.removeEventListener(geste, noter);
      }
    };
  }, [lire]);

  /** Saved or cancelled: the draft goes, and nothing more is kept. */
  const enregistre = () => {
    draft.forget();
    setClose(true);
  };

  /**
   * For a form which stays open once saved. To call as it is sent; what it
   * returns, once saved: what was typed in between is still kept.
   */
  const envoi = () => {
    const envoye = releve();

    return () => draft.saved(envoye ?? {});
  };

  return { zone, depart, draft, prete: saisie !== null, enregistre, envoi };
}

/**
 * Marks the zone with the named fields its declaration misses, which a reload
 * would lose: the e2e fail on it.
 */
function signalerOublis(
  racine: HTMLElement,
  champs: ChampsSaisie,
  oublis: Set<string>,
) {
  const noms = Array.from(
    racine.querySelectorAll<HTMLInputElement>(
      "input[name], select[name], textarea[name]",
    ),
    controle => controle.name,
  );

  for (const nom of champsOublies(noms, champs)) {
    oublis.add(nom);
  }

  if (oublis.size > 0) {
    racine.dataset.saisieOubli = [...oublis].join(" ");
  }
}
