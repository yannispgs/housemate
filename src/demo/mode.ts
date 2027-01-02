/** The account the drafts are kept under without authentication. */
export const COMPTE_DEMO = "demo";

/**
 * The demonstration data only shows WITHOUT authentication
 * (`HOUSEMATE_AUTH=desactivee`: e2e journeys, local development). Everywhere
 * else, previews as production, the screens read the database in the name of the
 * signed-in person. Switching it off being refused on Vercel
 * (`src/lib/auth/mode.ts`), no preview nor production ever shows the demo.
 */
export function demoEnabled(): boolean {
  return process.env.HOUSEMATE_AUTH === "desactivee";
}
