import { type NextRequest, NextResponse } from "next/server";
import { authMode, neonAuth } from "@/lib/auth/server";
import {
  contentSecurityPolicy,
  NONCE_HEADER,
  REPORTING_ENDPOINTS,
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
  response.headers.set("Reporting-Endpoints", REPORTING_ENDPOINTS);

  return response;
}

export const config = {
  // A literal, read as is by Next at build time: `[.]` rather than `\.` for
  // the dot.
  matcher: [
    // Everything but: Neon Auth's relay and webhooks, and the sending of the
    // summaries (they have their own checks); the policy's violation reports,
    // which browsers post anonymously; the deployed commit (`/api/version`),
    // which every open page asks, signed in or not; Next's files, and the
    // static ones (fonts, manifest), which reveal nothing of the household. The
    // generated icons (`/icon/<size>`, `/apple-icon`) have no extension: named
    // here, otherwise the sign-in page's tab and the iPhone's home screen icon
    // would redirect to `/connexion`.
    "/((?!api/auth|api/neon-auth|api/resumes|api/csp-report$|api/version$|_next/static|_next/image|manifest[.]webmanifest|icon/|apple-icon|.*[.][a-z0-9]+$).*)",
  ],
};
