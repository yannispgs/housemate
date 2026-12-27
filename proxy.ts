import { type NextRequest, NextResponse } from "next/server";
import { authMode, neonAuth } from "@/lib/auth/server";
import {
  contentSecurityPolicy,
  NONCE_HEADER,
} from "@/lib/security/http-headers";

const POLICY_HEADER = "Content-Security-Policy";

/**
 * Every page requires a session (SPEC § 7.2); without one, back to
 * `/connexion`. An invalid configuration fails the request: never a free pass
 * by default (`src/lib/auth/mode.ts`).
 */
function sessionGate(
  request: NextRequest,
): NextResponse | Promise<NextResponse> {
  if (authMode().kind === "desactivee") {
    return NextResponse.next({ request: { headers: request.headers } });
  }

  return neonAuth().middleware({ loginUrl: "/connexion" })(request);
}

/**
 * The session check, and the Content-Security-Policy with a fresh nonce each
 * time. The policy goes on the request too: Next.js reads the nonce from it
 * while rendering and puts it on its scripts. The layout reads it from its own
 * header, for the one script it writes itself.
 */
export default async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy({
    nonce,
    filesEndpoint: process.env.R2_ENDPOINT,
    dev: process.env.NODE_ENV === "development",
  });
  request.headers.set(POLICY_HEADER, policy);
  request.headers.set(NONCE_HEADER, nonce);

  const response = await sessionGate(request);
  response.headers.set(POLICY_HEADER, policy);

  return response;
}

export const config = {
  // Valeur littérale, lue telle quelle par Next au build : `[.]` plutôt que
  // `\.` pour le point.
  matcher: [
    // Tout, sauf : le relais et les webhooks de Neon Auth, et l'envoi des
    // résumés (ils ont leurs propres contrôles), les fichiers de Next, et les fichiers statiques
    // (polices, manifeste), qui ne révèlent rien du foyer. Les icônes
    // générées (`/icon/<taille>`, `/apple-icon`) n'ont pas d'extension :
    // nommées ici, sans quoi l'onglet de la page de connexion et l'icône de
    // l'écran d'accueil de l'iPhone renverraient vers `/connexion`.
    "/((?!api/auth|api/neon-auth|api/resumes|_next/static|_next/image|manifest[.]webmanifest|icon/|apple-icon|.*[.][a-z0-9]+$).*)",
  ],
};
