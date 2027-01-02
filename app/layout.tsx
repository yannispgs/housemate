import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { DEMO_HOUSEHOLD } from "@/demo/data";
import { COMPTE_DEMO, demoEnabled } from "@/demo/mode";
import { contexteConnecte } from "@/lib/data/server";
import { NONCE_HEADER } from "@/lib/security/http-headers";
import { THEME_BOOT_SCRIPT } from "@/lib/ui/theme";
import "./globals.css";

/*
 * Fonts served by the app itself, from app/fonts/.
 *
 * ⚠️ Two reasons, the first being a product requirement:
 * 1. § 13 promises that consulting and completing work offline. A font loaded
 *    from a CDN at runtime would fall back in the cellar or the garage, and the
 *    whole layout would shift.
 * 2. A CDN would get the IP of each member of the household at every load,
 *    which § 7 precisely tries to avoid.
 *
 * Files in the repository rather than `next/font/google`: the latter downloads
 * the fonts from Google at every BUILD, and a failed download made the CI fail
 * at random. Latin subset (French included: é, ç, œ, «», €), as Google serves
 * it.
 *
 * Young Serif replaces Caprasimo for the titles in dark mode (design handoff):
 * loaded too, so that the switch makes nothing flash.
 *
 * Caprasimo, Figtree and Young Serif are under the SIL Open Font License:
 * redistribution allowed, licences next to the files (app/fonts/OFL-*.txt).
 */
const caprasimo = localFont({
  src: "./fonts/caprasimo-latin.woff2",
  weight: "400",
  variable: "--font-heading-loaded",
  display: "swap",
});

// Variable font: a single file covers weights 400 to 700.
const figtree = localFont({
  src: "./fonts/figtree-latin.woff2",
  weight: "400 700",
  variable: "--font-body-loaded",
  display: "swap",
});

const youngSerif = localFont({
  src: "./fonts/young-serif-latin.woff2",
  weight: "400",
  variable: "--font-heading-dark-loaded",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "HouseMate",
    template: "%s · HouseMate",
  },
  description:
    "Un registre de ce que le foyer possède, et de ce que chaque chose lui demandera.",
  applicationName: "HouseMate",
  appleWebApp: {
    capable: true,
    title: "HouseMate",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  // `viewportFit: cover` is needed for `env(safe-area-inset-*)` to answer
  // anything but zero on an iPhone.
  viewportFit: "cover",
  // The values of `--page` in both modes (Organic design system).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#d5d6d8" },
    { media: "(prefers-color-scheme: dark)", color: "#2a2b2e" },
  ],
};

/**
 * The household named in the header, and the account the phone's drafts are
 * kept under (`useFormDraft`): an opaque identifier, never the address. Those of
 * the session, or the demo's.
 */
async function contexte(): Promise<{ foyer: string; compte?: string }> {
  if (demoEnabled()) {
    return { foyer: DEMO_HOUSEHOLD, compte: COMPTE_DEMO };
  }

  // Read at each request: there is no session at build time, and a
  // pre-computed page (`/_not-found`) would otherwise start the authentication
  // without its configuration.
  await connection();

  return contexteConnecte();
}

export default async function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  // Reading it also renders every page per request, which the nonce needs: a
  // page built once would carry none.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const { foyer, compte } = await contexte();

  return (
    <html
      lang="fr"
      className={`${caprasimo.variable} ${figtree.variable} ${youngSerif.variable}`}
      // The script below sets `data-theme` before hydration.
      suppressHydrationWarning
    >
      <head>
        {/* Before the first render: without it, a CHOSEN dark mode would first
            show light. See `THEME_BOOT_SCRIPT`. */}
        <script
          nonce={nonce}
          // Browsers hide the nonce from the page once read.
          suppressHydrationWarning
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant script, written in the repository, with no outside data.
          dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }}
        />
      </head>
      <body data-account={compte}>
        <AppShell household={foyer}>{children}</AppShell>
      </body>
    </html>
  );
}
