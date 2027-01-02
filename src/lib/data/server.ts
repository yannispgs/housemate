/**
 * Data access from the pages and the server actions: the app's database, and
 * the signed-in person's session.
 *
 * Without authentication (`HOUSEMATE_AUTH=desactivee`: e2e, local
 * development), the screens show the demonstration data and this module is not
 * called.
 */
import postgres from "postgres";
import { neonAuth } from "@/lib/auth/server";
import { commeMembre, lireFoyer, type Tx } from "@/lib/data/store";
import { libelleFoyer } from "@/lib/data/views";

let sql: postgres.Sql | undefined;

export function baseApp(): postgres.Sql {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error("DATABASE_URL manquante.");
  }

  // One connection per function; `prepare: false` for Neon's pooler
  // (PgBouncer in transaction mode).
  sql ??= postgres(url, { max: 1, prepare: false });

  return sql;
}

/** The session's account, or `null` without one (the sign-in page). */
async function compteEventuel(): Promise<string | null> {
  const { data } = await neonAuth().getSession();

  return (data as { user?: { id?: string } } | null)?.user?.id ?? null;
}

/** The session's account; an error without one (the proxy rules it out). */
export async function compteConnecte(): Promise<string> {
  const id = await compteEventuel();

  if (!id) {
    throw new Error(
      "Aucune session : la page aurait dû renvoyer vers /connexion.",
    );
  }

  return id;
}

/** Runs `run` in the name of the signed-in person, under the RLS. */
export async function enMonNom<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return commeMembre(baseApp(), await compteConnecte(), run);
}

/**
 * What the whole app's frame needs of the session: its account (an opaque
 * identifier, none without a session) and « Foyer · … » for the header. The
 * latter is empty without a session, or if the database does not answer: the
 * header is only a landmark, it must never bring the page down.
 */
export async function contexteConnecte(): Promise<{
  compte: string | undefined;
  foyer: string;
}> {
  const id = await compteEventuel();

  if (!id) {
    return { compte: undefined, foyer: "" };
  }

  try {
    const nom = await commeMembre(baseApp(), id, lireFoyer);

    return { compte: id, foyer: libelleFoyer(nom) };
  } catch (error_) {
    console.error("[en-tête] nom du foyer illisible", error_);

    return { compte: id, foyer: "" };
  }
}
