/**
 * The HTTP security headers HouseMate sends. Pure: the values are built from
 * what the caller passes, never read from the environment here, so
 * `next.config.ts` and the proxy can both use them and the tests can pin them.
 */
import { CSP_REPORT_PATH } from "./csp-report";

/** The header the proxy hands the layout the request's nonce in. */
export const NONCE_HEADER = "x-nonce";

/** The name `report-to` knows the address below by. */
const REPORT_GROUP = "csp-endpoint";

/**
 * `Reporting-Endpoints`: where the browser posts what the policy blocks. A
 * relative address, so previews report to themselves.
 */
export const REPORTING_ENDPOINTS = `${REPORT_GROUP}="${CSP_REPORT_PATH}"`;

/** Two years, in seconds. */
const HSTS_MAX_AGE = 63_072_000;

/**
 * Browser features the app never uses, refused to its own pages too. Push
 * notifications are not a policy-controlled feature. Only names Chromium
 * knows: it warns in the console about any other.
 */
const DISABLED_FEATURES = [
  "accelerometer",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "serial",
  "usb",
];

interface HttpHeader {
  key: string;
  value: string;
}

/** The headers that are the same on every response, static files included. */
export function staticSecurityHeaders(): HttpHeader[] {
  return [
    // For the answers the policy below does not reach (see `proxy.ts`).
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // A private app: search engines must not list it, sign-in page included.
    // No robots.txt ban on top: a crawler kept out would never read this.
    { key: "X-Robots-Tag", value: "noindex" },
    {
      key: "Strict-Transport-Security",
      value: `max-age=${HSTS_MAX_AGE}; includeSubDomains`,
    },
    {
      key: "Permissions-Policy",
      value: DISABLED_FEATURES.map(feature => `${feature}=()`).join(", "),
    },
  ];
}

interface PolicyOptions {
  /** This request's nonce, which every script of the page carries. */
  readonly nonce: string;
  /** `R2_ENDPOINT`: attachments go straight from the browser to storage. */
  readonly filesEndpoint: string | undefined;
  /** `next dev`: React rebuilds server error stacks with `eval`. */
  readonly dev: boolean;
}

/**
 * The Content-Security-Policy, enforced.
 *
 * - Scripts: only those carrying the request's nonce (Next.js adds it to its
 *   own) and what they load (`'strict-dynamic'`).
 * - Styles: `'unsafe-inline'`, for the `style` attributes React renders — a
 *   nonce cannot cover an attribute, and alongside one it would void
 *   `'unsafe-inline'`.
 * - Connections: the app, and the attachments storage.
 * - No page may be framed (clickjacking).
 * - Violations are reported, for the e-mail alert: `report-to` where the
 *   browser knows it, `report-uri` elsewhere.
 */
export function contentSecurityPolicy({
  nonce,
  filesEndpoint,
  dev,
}: PolicyOptions): string {
  // A malformed address costs the attachments, never every page.
  const files =
    filesEndpoint && URL.canParse(filesEndpoint)
      ? ` ${new URL(filesEndpoint).origin}`
      : "";

  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `connect-src 'self'${files}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `report-uri ${CSP_REPORT_PATH}`,
    `report-to ${REPORT_GROUP}`,
  ].join("; ");
}
