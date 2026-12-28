import { after } from "next/server";
import { envoyerMail, portierSql } from "@/lib/auth/server";
import { readCappedText } from "@/lib/http/read-capped-text";
import { signalerBlocages } from "@/lib/security/csp-alert";
import {
  cspViolations,
  MAX_REPORT_BYTES,
  reportFilter,
  tooBigWarning,
} from "@/lib/security/csp-report";

const passes = reportFilter();
const warnTooBig = tooBigWarning();

/**
 * Where browsers post what the Content-Security-Policy blocked. They post
 * anonymously, so the proxy leaves this path out: no session check. The answer
 * is always an empty 204, sent before any log, database call or e-mail.
 */
export async function POST(request: Request): Promise<Response> {
  // A body cut short reads as an empty one.
  const raw = await readCappedText(request.body, MAX_REPORT_BYTES).catch(
    () => "",
  );

  if (raw === null) {
    warnTooBig();
  }

  const violations = cspViolations(
    raw ?? "",
    request.headers.get("host"),
  ).filter(passes);

  if (violations.length > 0) {
    const quand = new Date();
    after(() =>
      signalerBlocages(violations, quand, {
        destinataire: process.env.ALERT_TO,
        sql: portierSql,
        envoyer: envoyerMail,
      }),
    );
  }

  return new Response(null, { status: 204 });
}
