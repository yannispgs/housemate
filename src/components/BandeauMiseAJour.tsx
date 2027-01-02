"use client";

/**
 * Says that a newer version is online, at the top of every screen, and offers to
 * reload: a page left open through a release may fail to save what is typed into
 * it. It never reloads by itself and cannot be dismissed; reloading asks
 * nothing, what is typed being kept on the phone.
 *
 * It takes room rather than covering anything: `data-update-banner` is what
 * globals.css sets `--update-h` from, and whatever fills the screen leaves it
 * that much. Hence a fixed height.
 */
import { useOnline } from "@/hooks/use-online";
import { useOutdated } from "@/hooks/use-outdated";

export function BandeauMiseAJour({
  className = "",
}: Readonly<{
  /** Where it sits: in the flow by default, fixed inside a modal. */
  className?: string;
}>) {
  const outdated = useOutdated();
  const online = useOnline();

  if (!outdated) {
    return null;
  }

  return (
    <output
      data-update-banner=""
      className={`block h-[var(--update-h)] flex-none bg-amber-600 pt-[env(safe-area-inset-top)] text-left text-white ${className}`}
    >
      <span className="mx-auto flex h-full max-w-2xl flex-col justify-center gap-1.5 px-4 text-sm leading-5">
        <strong className="text-base leading-5">
          Une nouvelle version est en ligne.
        </strong>
        <span>
          {online
            ? "Recharge la page : ta saisie en cours sera conservée."
            : "Attends le retour du réseau pour recharger."}
        </span>
        <button
          type="button"
          // Offline, reloading would only lose the page.
          disabled={!online}
          onClick={() => window.location.reload()}
          className="min-h-7 cursor-pointer self-end rounded-lg bg-white px-4 py-1 font-semibold text-amber-800 disabled:cursor-default disabled:opacity-40"
        >
          Recharger
        </button>
      </span>
    </output>
  );
}
