/**
 * Reading the Content-Security-Policy violation reports that browsers post to
 * {@link CSP_REPORT_PATH}. Anyone can post there, so a body is untrusted: what
 * does not look like a report on one of the app's own pages is dropped, and
 * every kept field is reduced to a short form that names nobody.
 */
import { z } from "zod";

/** Where browsers post the violations. */
export const CSP_REPORT_PATH = "/api/csp-report";

/**
 * Bytes read from a report body at most. One report is about 1 KB, but Chrome
 * may send several dozen in one batch.
 */
export const MAX_REPORT_BYTES = 65_536;

/**
 * Items of a batch looked at: far more than the browsers' reports a body of
 * that size can hold, so that none hides another.
 */
const MAX_ITEMS = 500;

/**
 * Characters read from any one field, and kept from a host: in the logs, as
 * many as a domain name may have; in an e-mail, what fits with its scheme in
 * the 100 characters of `alertes_csp.origine` (migration 0025).
 */
const MAX_FIELD = 300;
const MAX_HOST = 260;
const MAX_MAIL_HOST = 90;

/** Path segments kept from a page's address. */
const MAX_SEGMENTS = 4;

/** The directives a browser may name; anything else is not a report. */
const DIRECTIVES = new Set([
  "base-uri",
  "child-src",
  "connect-src",
  "default-src",
  "font-src",
  "form-action",
  "frame-ancestors",
  "frame-src",
  "img-src",
  "manifest-src",
  "media-src",
  "object-src",
  "script-src",
  "script-src-attr",
  "script-src-elem",
  "style-src",
  "style-src-attr",
  "style-src-elem",
  "worker-src",
]);

/**
 * The directives that matter most: they get a share of every limit, and are
 * alerted about first. Those about frames are left out: what they block is one
 * site shown inside another, where neither can read the other's data.
 */
const PRIORITY = new Set([
  "base-uri",
  "connect-src",
  "form-action",
  "object-src",
  "script-src",
  "script-src-attr",
  "script-src-elem",
  "worker-src",
]);

/** What a report names instead of an address: a kind of code, or a scheme. */
const KEYWORDS = new Set([
  "about",
  "blob",
  "data",
  "eval",
  "filesystem",
  "inline",
  "wasm-eval",
]);

const WEB_SCHEMES = new Set(["http:", "https:", "ws:", "wss:"]);

/** What browsers and extensions run by themselves, by scheme or by name. */
const BROWSER_CODE = new Set([
  "chrome",
  "chrome-error",
  "chrome-untrusted",
  "debugger eval code",
  "edge",
  "resource",
  "sandbox eval code",
  "user-script",
  "webkit-masked-url",
]);

/** The app's own host, in place of its address. */
const OWN_SITE = "app";

/** One violation, as the server logs show it. */
export interface CspViolation {
  readonly directive: string;
  /** An origin, « app », one of the keywords above, or « autre ». */
  readonly blocked: string;
  /** Origin and path, identifiers taken out. */
  readonly page: string;
  /** The origin of the file that caused it, when it is another site's. */
  readonly source: string | null;
}

/** What makes two violations the same for an alert: not the page. */
function alertKind({ directive, blocked }: CspViolation): string {
  return `${directive} ${blocked}`;
}

/** The same for the logs, which tell the pages apart. */
function logKind(found: CspViolation): string {
  return `${alertKind(found)} ${found.page}`;
}

/** A missing field, or one of another type, reads as empty. */
const field = z
  .string()
  .catch("")
  .transform(value => value.slice(0, MAX_FIELD));

/** The body sent for `report-uri`. */
const LegacyReport = z
  .object({
    "csp-report": z.object({
      "document-uri": field,
      "effective-directive": field,
      "violated-directive": field,
      "blocked-uri": field,
      "source-file": field,
    }),
  })
  .transform(({ "csp-report": body }) => ({
    page: body["document-uri"],
    directive: body["effective-directive"] || body["violated-directive"],
    blocked: body["blocked-uri"],
    source: body["source-file"],
  }));

/** One item of the array sent for `report-to` (Reporting API). */
const ApiReport = z
  .object({
    type: z.literal("csp-violation"),
    body: z.object({
      documentURL: field,
      effectiveDirective: field,
      blockedURL: field,
      sourceFile: field,
    }),
  })
  .transform(({ body }) => ({
    page: body.documentURL,
    directive: body.effectiveDirective,
    blocked: body.blockedURL,
    source: body.sourceFile,
  }));

const Report = z.union([LegacyReport, ApiReport]);

type RawViolation = z.infer<typeof Report>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** What comes before the first colon, or the whole text without one. */
function schemeOf(address: string): string {
  return address.replace(/:.*/s, "");
}

/**
 * `chrome-extension://…`, `moz-extension://…`, or the scheme alone; Safari
 * hides its extensions' addresses behind `webkit-masked-url://hidden/`.
 */
function fromBrowser(address: string): boolean {
  const scheme = schemeOf(address);

  return scheme.endsWith("extension") || BROWSER_CODE.has(scheme);
}

/** The end of a host is what tells whose it is. */
function shortHost(host: string, max: number): string {
  return host.length > max ? `…${host.slice(1 - max)}` : host;
}

/** A host and its port, without the dot a full domain name may end with. */
function hostOf({ hostname, port }: URL): string {
  const name = hostname.replace(/\.$/, "");

  return port ? `${name}:${port}` : name;
}

/**
 * The origin of a web address, « app » for the app's own host, or `null` for
 * anything else. From an encrypted page, an address of the app's that is not
 * encrypted keeps its origin, which shows it.
 */
function webOrigin(address: string, page: URL): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;

  if (!url || !WEB_SCHEMES.has(url.protocol)) {
    return null;
  }

  const host = hostOf(url);
  const asSafe =
    page.protocol === "http:" || /^(https|wss):$/.test(url.protocol);

  return asSafe && host === hostOf(page)
    ? OWN_SITE
    : `${url.protocol}//${shortHost(host, MAX_HOST)}`;
}

/**
 * The origin of what was blocked. Never its path, which anyone could vary at
 * will to pass one kind of violation off as many.
 */
function blockedOrigin(address: string, page: URL): string {
  // What older Firefox versions say of code written in the page.
  if (address === "self") {
    return "inline";
  }

  // A keyword stands alone; a scheme comes before a colon.
  const scheme = schemeOf(address);

  return webOrigin(address, page) ?? (KEYWORDS.has(scheme) ? scheme : "autre");
}

/** The app's own path segments are short words; the rest is an identifier. */
function withoutIdentifier(segment: string): string {
  return /^[a-z-]{1,20}$/.test(segment) ? segment : "[id]";
}

/** The page's origin and path, or `null` if it is not a page of `host`. */
function ownPage(address: string, host: string | null): string | null {
  if (!URL.canParse(address)) {
    return null;
  }

  const url = new URL(address);

  if (url.host !== host || !/^https?:$/.test(url.protocol)) {
    return null;
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const kept = segments.slice(0, MAX_SEGMENTS).map(withoutIdentifier);

  if (segments.length > MAX_SEGMENTS) {
    kept.push("…");
  }

  return `${url.origin}/${kept.join("/")}`;
}

function violation(
  raw: RawViolation,
  host: string | null,
): CspViolation | null {
  // An older browser gives the whole directive, its values included.
  const directive = raw.directive.replace(/ .*/s, "");
  const page = ownPage(raw.page, host);

  if (
    page === null ||
    !DIRECTIVES.has(directive) ||
    fromBrowser(raw.blocked) ||
    fromBrowser(raw.source)
  ) {
    return null;
  }

  const pageUrl = new URL(page);
  const source = webOrigin(raw.source, pageUrl);

  return {
    directive,
    // Browsers put the framed page here, or nothing: never the other site.
    blocked:
      directive === "frame-ancestors"
        ? OWN_SITE
        : blockedOrigin(raw.blocked, pageUrl),
    page,
    source: source === OWN_SITE ? null : source,
  };
}

/**
 * The violations of a report body, in either of its two formats, on the pages
 * served by `host` (the request's own). Those the browser or an extension
 * causes are left out: the app can do nothing about them. One of each kind is
 * kept for each page.
 */
export function cspViolations(
  raw: string,
  host: string | null,
): CspViolation[] {
  const kinds = new Map<string, CspViolation>();

  for (const item of [parseJson(raw)].flat().slice(0, MAX_ITEMS)) {
    const report = Report.safeParse(item).data;
    const found = report ? violation(report, host) : null;

    if (found && !kinds.has(logKind(found))) {
      kinds.set(logKind(found), found);
    }
  }

  return [...kinds.values()];
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}(?=:|$)/;
const DOMAIN = /^(?:[\w-]{1,63}\.)+(?:[a-z]{2,63}|xn--[\w-]{1,59})(?::\d+)?$/;
/** Seven digits or more, wherever the separators fall. */
const LONG_NUMBER = /\d(?:[.:_-]*\d){6,}/g;

/**
 * An origin as an e-mail shows it: an IPv4 address, or a domain name without
 * the labels up to its last long number (`https://….site.example`);
 * « inhabituel » when no domain name is left.
 */
function mailOrigin(origin: string): string {
  const [scheme, host] = origin.split("//");

  if (!host) {
    return origin;
  }

  const ip = IPV4.exec(host);

  if (ip) {
    return `${scheme}//${ip[0]}`;
  }

  let start = 0;

  for (const { 0: number, index } of host.matchAll(LONG_NUMBER)) {
    const dot = host.indexOf(".", index + number.length);
    start = dot === -1 ? host.length : dot + 1;
  }

  const end = host.slice(start);
  const shown = start > 0 ? `….${end}` : end;

  return DOMAIN.test(end)
    ? `${scheme}//${shortHost(shown, MAX_MAIL_HOST)}`
    : "inhabituel";
}

/** A violation as an e-mail tells it; the logs keep the whole host. */
function forAlert(found: CspViolation): CspViolation {
  return {
    ...found,
    blocked: mailOrigin(found.blocked),
    source: found.source && mailOrigin(found.source),
  };
}

const WINDOW_MS = 10 * 60_000;

/** How many kinds of violation pass per ten minutes. */
interface KindLimits {
  readonly kindOf: (violation: CspViolation) => string;
  readonly max: number;
  /** Those of `max` kept for {@link PRIORITY}. */
  readonly reserved: number;
  /** Logged once per ten minutes, when a kind is turned down. */
  readonly warning: string;
}

const LOG_LIMITS: KindLimits = {
  kindOf: logKind,
  max: 200,
  reserved: 50,
  warning: "[csp] trop de blocages différents : certains ne sont pas notés ici",
};

const ALERT_LIMITS: KindLimits = {
  kindOf: alertKind,
  max: 10,
  reserved: 4,
  warning: "[csp] trop de blocages différents : certains sont sans alerte",
};

/** Lets each kind of violation through once per ten minutes, within limits. */
function kindFilter(
  { kindOf, max, reserved, warning }: KindLimits,
  now: () => number,
): (violation: CspViolation) => boolean {
  const seen = new Set<string>();
  let others = 0;
  let warned = false;
  let since = now();

  return found => {
    if (now() - since >= WINDOW_MS) {
      seen.clear();
      others = 0;
      warned = false;
      since = now();
    }

    const kind = kindOf(found);

    if (seen.has(kind)) {
      return false;
    }

    const priority = PRIORITY.has(found.directive);

    if (seen.size >= max || (!priority && others >= max - reserved)) {
      if (!warned) {
        warned = true;
        console.warn(warning);
      }

      return false;
    }

    seen.add(kind);
    others += priority ? 0 : 1;

    return true;
  };
}

/** The violations of {@link PRIORITY} first, otherwise in the same order. */
function priorityFirst(violations: readonly CspViolation[]): CspViolation[] {
  const rank = ({ directive }: CspViolation) =>
    PRIORITY.has(directive) ? 0 : 1;

  return violations.toSorted((a, b) => rank(a) - rank(b));
}

/** What becomes of the violations of a report. */
export interface SortedViolations {
  /** To write to the server logs. */
  readonly logged: readonly CspViolation[];
  /** To ask the database about, for an e-mail, in this order. */
  readonly alerts: readonly CspViolation[];
}

/**
 * What stands between a flood of reports, and the server logs and the
 * database: a wide limit for the first, a narrow one for the second, neither
 * using up the other. In memory, so per server instance: the limits that must
 * hold everywhere are the database's (migration 0025).
 */
export function reportSorter(
  now: () => number = Date.now,
): (violations: readonly CspViolation[]) => SortedViolations {
  const mayLog = kindFilter(LOG_LIMITS, now);
  const mayAlert = kindFilter(ALERT_LIMITS, now);

  return violations => ({
    logged: violations.filter(mayLog),
    alerts: priorityFirst(violations).map(forAlert).filter(mayAlert),
  });
}

/**
 * The trace a report over {@link MAX_REPORT_BYTES} leaves: one line per ten
 * minutes, however many come.
 */
export function tooBigWarning(now: () => number = Date.now): () => void {
  let last = Number.NEGATIVE_INFINITY;

  return () => {
    if (now() - last >= WINDOW_MS) {
      last = now();
      console.warn("[csp] rapport trop volumineux, ignoré");
    }
  };
}
