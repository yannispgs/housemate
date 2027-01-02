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

  const lire = useCallback(() => {
    const racine = zone.current;

    if (racine === null) {
      return;
    }

    setSaisie(
      lireSaisie(
        champs,
        nom => racine.querySelector<HTMLInputElement>(`[name="${nom}"]`),
        ouvert.current,
      ),
    );
  }, [champs]);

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

  /** The form was saved: the draft goes, and nothing more is kept. */
  const enregistre = () => {
    draft.forget();
    setClose(true);
  };

  return { zone, depart, draft, prete: saisie !== null, enregistre };
}
