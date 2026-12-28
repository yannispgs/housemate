import type { Sql } from "@/lib/auth/store";
import type { CspViolation } from "./csp-report";

/** What makes a kind of violation: everything but the page. */
export type CspKind = Pick<CspViolation, "directive" | "blocked">;

/**
 * Asks for the right to send one e-mail about this kind of violation. The
 * database decides, atomically (migration 0025); `null` means no. The number
 * returned is the attempt's, for {@link confirmerAlerte}.
 */
export async function reserverAlerte(
  sql: Sql,
  { directive, blocked }: CspKind,
): Promise<number | null> {
  const [row] = await sql`
    select app.reserver_alerte_csp(${directive}, ${blocked}) as id`;

  return row?.id as number | null;
}

/**
 * The e-mail left: its kind stays silent for 30 days. Without this, it may be
 * tried again in an hour.
 */
export async function confirmerAlerte(sql: Sql, id: number): Promise<void> {
  await sql`select app.confirmer_alerte_csp(${id})`;
}
