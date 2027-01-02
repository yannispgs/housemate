import type { Metadata } from "next";
import { connection } from "next/server";
import { Panel } from "@/components/Screen";
import { authMode } from "@/lib/auth/server";
import { FormulaireConnexion } from "./formulaire";

export const metadata: Metadata = { title: "Connexion" };

/**
 * ⚠️ Provisional screen: the sign-in is not drawn in Claude Design yet
 * (`a-dessiner.md`, § 2.5). It reuses the redesign's elements (brand, title,
 * panel, section labels, pill fields) and covers the app's shell rather than
 * sitting inside it, while waiting for its mockup. It starts below the « new
 * version » banner.
 */
export default async function Page() {
  // Rendered on demand: the authentication mode is the one of the environment
  // serving the page, not the build's.
  await connection();
  const desactivee = authMode().kind === "desactivee";

  return (
    <div className="fixed inset-x-0 top-[var(--update-h)] bottom-0 z-50 overflow-y-auto bg-page pb-[var(--clavier,0px)]">
      <main className="mx-auto flex min-h-full w-full max-w-[460px] flex-col gap-[26px] px-[18px] pt-[max(var(--encoche),28px)] pb-10 md:justify-center">
        {/* The brand, as in the app's shell. */}
        <span className="inline-flex flex-none flex-col gap-[5px] self-start px-1">
          <span className="font-display text-[13px] text-ink">HouseMate</span>
          <span className="h-0.5 rounded-sm bg-brand" />
        </span>

        <div className="flex flex-col gap-1.5 px-1">
          <h1 className="m-0 font-display text-[27px] leading-[1.12] font-normal text-ink md:text-[32px] md:leading-[1.1]">
            Connexion
          </h1>
          <p className="m-0 text-[14.5px] leading-[1.45] text-ink-secondary">
            Réservée au foyer.
          </p>
        </div>

        <Panel className="gap-3 p-[18px]">
          {desactivee ? (
            <p className="m-0 text-[14.5px] text-ink-secondary">
              Authentification désactivée dans cet environnement.{" "}
              <a href="/" className="text-ink underline">
                Aller à l'accueil
              </a>
            </p>
          ) : (
            <FormulaireConnexion />
          )}
        </Panel>
      </main>
    </div>
  );
}
