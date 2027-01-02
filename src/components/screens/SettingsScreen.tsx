"use client";

/**
 * Réglages (design handoff, § G): the appearance, the notifications, and the
 * household's settings, whose detail screens are not designed yet.
 */
import Link from "next/link";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { forgetEveryDraft } from "@/hooks/use-form-draft";
import type { MarginView } from "@/lib/ui/frost";
import {
  dataThemeFor,
  parseThemeMode,
  THEME_LABELS,
  THEME_MODES,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from "@/lib/ui/theme";
import { AnniversairesPanel } from "../AnniversairesPanel";
import { ChevronRightIcon } from "../icons";
import { Panel, Screen } from "../Screen";
import { VeilleGelPanel } from "../VeilleGelPanel";

const PANEL_LABEL =
  "text-[11.5px] leading-none font-semibold uppercase tracking-[.11em] text-ink-muted";

/** The remembered mode, and what the system prefers right now. */
function useAppearance() {
  const [mode, setMode] = useState<ThemeMode>("auto");
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    try {
      setMode(parseThemeMode(localStorage.getItem(THEME_STORAGE_KEY)));
    } catch {
      // Storage unavailable (strict private browsing): stay in auto.
    }

    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(query.matches);
    update();
    query.addEventListener("change", update);

    return () => query.removeEventListener("change", update);
  }, []);

  const choose = (next: ThemeMode) => {
    setMode(next);
    const theme = dataThemeFor(next);

    if (theme === null) {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // The choice holds for this visit, without being remembered.
    }
  };

  return { mode, systemDark, choose };
}

/**
 * Sign out, after confirmation: a mistaken press would force asking for a new
 * code by e-mail.
 */
function SignOutPanel({ signOut }: Readonly<{ signOut: () => Promise<void> }>) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <Panel className="px-[18px] py-1.5">
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="flex min-h-14 cursor-pointer items-center bg-transparent p-0 text-left text-[15px] leading-[1.3] text-ink-critical"
        >
          Se déconnecter
        </button>
      </Panel>
    );
  }

  return (
    // Signing out leaves nothing of what was being typed on the phone.
    <form action={signOut} onSubmit={forgetEveryDraft}>
      <Panel className="gap-3 p-[18px]">
        <span className="text-[15px] leading-[1.3] text-ink">
          Se déconnecter de cet appareil ?
        </span>
        <span className="text-[12.5px] leading-normal text-ink-secondary">
          Pour revenir, il faudra un nouveau code reçu par e-mail.
        </span>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="min-h-11 flex-1 cursor-pointer rounded-full border border-border bg-transparent px-4 text-[15px] font-semibold text-ink"
          >
            Annuler
          </button>
          <button
            type="submit"
            className="min-h-11 flex-1 cursor-pointer rounded-full border border-transparent bg-ink-critical px-4 text-[15px] font-semibold text-on-critical"
          >
            Se déconnecter
          </button>
        </div>
      </Panel>
    </form>
  );
}

export interface SettingsRow {
  readonly title: string;
  readonly value: string;
  /** The row's page; without it, the row opens nothing yet. */
  readonly href?: string;
}

const ROW =
  "flex min-h-14 cursor-pointer items-center gap-3 border-t bg-transparent p-0 text-left no-underline";

export function SettingsScreen({
  rows,
  notifications,
  signOut,
  marge,
  appliquerMarge,
  anniversaires,
}: Readonly<{
  rows: readonly SettingsRow[];
  /** The Notifications section (`NotificationsPanel`). */
  notifications: ReactNode;
  /** The frost watch margin; absent outside a household. */
  marge?: MarginView | null;
  appliquerMarge?: (proposition: string) => Promise<string | null>;
  /** Their birthday delays; when absent, the section is not shown. */
  anniversaires?: ComponentProps<typeof AnniversairesPanel>;
  /** The sign-out server action. */
  signOut: () => Promise<void>;
}>) {
  const { mode, systemDark, choose } = useAppearance();
  const current = systemDark ? "sombre" : "clair";

  return (
    <Screen title="Réglages">
      <div className="flex flex-col gap-3.5">
        <Panel className="gap-3 p-[18px]">
          <span className={PANEL_LABEL} id="apparence">
            Apparence
          </span>
          <fieldset
            aria-labelledby="apparence"
            className="m-0 flex min-w-0 gap-0.5 rounded-full border-0 bg-grid p-[3px]"
          >
            {THEME_MODES.map(option => {
              const on = option === mode;

              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={on}
                  onClick={() => choose(option)}
                  className="h-[38px] flex-1 cursor-pointer rounded-full border text-[13.5px] leading-none font-semibold"
                  style={{
                    background: on ? "var(--surface)" : "transparent",
                    borderColor: on ? "var(--brand-border)" : "transparent",
                    color: on ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  {THEME_LABELS[option]}
                </button>
              );
            })}
          </fieldset>
          <span className="text-[12.5px] leading-normal text-ink-secondary">
            Auto suit le réglage de{" "}
            <span className="md:hidden">ton téléphone</span>
            <span className="max-md:hidden">l'ordinateur</span>, actuellement{" "}
            {current}.
          </span>
        </Panel>

        {notifications}

        {marge && <VeilleGelPanel marge={marge} appliquer={appliquerMarge} />}

        {anniversaires && <AnniversairesPanel {...anniversaires} />}

        <Panel className="px-[18px] py-1.5">
          {rows.map((row, index) => {
            const style = {
              borderColor: index === 0 ? "transparent" : "var(--border)",
            };
            const contenu = (
              <>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-[15px] leading-[1.3] text-ink">
                    {row.title}
                  </span>
                  {row.value && (
                    <span className="text-[12.5px] leading-[1.3] text-ink-secondary">
                      {row.value}
                    </span>
                  )}
                </span>
                <ChevronRightIcon
                  size={16}
                  color="var(--ink-muted)"
                  style={{ flex: "none" }}
                />
              </>
            );

            return row.href ? (
              <Link
                key={row.title}
                href={row.href}
                className={ROW}
                style={style}
              >
                {contenu}
              </Link>
            ) : (
              <button
                key={row.title}
                type="button"
                className={ROW}
                style={style}
              >
                {contenu}
              </button>
            );
          })}
        </Panel>

        {/* ⚠️ Temporary: signing out is not drawn yet in Claude Design
            (a-dessiner.md). Here while waiting for its mockup. */}
        <SignOutPanel signOut={signOut} />
      </div>
    </Screen>
  );
}
