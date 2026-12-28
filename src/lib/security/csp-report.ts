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

/** Items of a batch looked at, and violations kept from them. */
const MAX_ITEMS = 100;
const MAX_VIOLATIONS = 10;

/** Characters read from any one field, and kept from a blocked origin. */
const MAX_FIELD = 300;
const MAX_ORIGIN = 100;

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

/** One violation. A kind of violation is its directive and blocked origin. */
export interface CspViolation {
  readonly directive: string;
  /** An origin, one of the keywords above, or « autre ». */
  readonly blocked: string;
  /** Origin and path, identifiers taken out. */
  readonly page: string;
  /** The origin of the file that caused it, when it is another site's. */
  readonly source: string | null;
}

/** What makes two violations the same: neither the page nor the source. */
function kindOf({ directive, blocked }: CspViolation): string {
  return `${directive} ${blocked}`;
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

/**
 * `chrome-extension://…`, `moz-extension://…`, or the scheme alone; Safari
 * hides its extensions' addresses behind `webkit-masked-url://hidden/`.
 */
function fromExtension(address: string): boolean {
  return /^([^:]*extension|webkit-masked-url)(:|$)/.test(address);
}

/** The origin of a web address, or `null` for anything else. */
function webOrigin(address: string): string | null {
  if (!URL.canParse(address)) {
    return null;
  }

  const { protocol, host } = new URL(address);

  return WEB_SCHEMES.has(protocol)
    ? `${protocol}//${host}`.slice(0, MAX_ORIGIN)
    : null;
}

/**
 * The origin of what was blocked. Never its path, which anyone could vary at
 * will to pass one kind of violation off as many.
 */
function blockedOrigin(address: string): string {
  // A keyword stands alone; a scheme comes before a colon.
  const scheme = address.replace(/:.*/s, "");

  return webOrigin(address) ?? (KEYWORDS.has(scheme) ? scheme : "autre");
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
    fromExtension(raw.blocked) ||
    fromExtension(raw.source)
  ) {
    return null;
  }

  const source = webOrigin(raw.source);

  return {
    directive,
    blocked: blockedOrigin(raw.blocked),
    page,
    source: source === webOrigin(page) ? null : source,
  };
}

/**
 * The violations of a report body, in either of its two formats, on the pages
 * served by `host` (the request's own). Those a browser extension causes are
 * left out: the app can do nothing about them. One of each kind is kept, so
 * that a page full of blocked images does not hide a blocked script.
 */
export function cspViolations(
  raw: string,
  host: string | null,
): CspViolation[] {
  const kinds = new Set<string>();

  return [parseJson(raw)]
    .flat()
    .slice(0, MAX_ITEMS)
    .map(item => Report.safeParse(item).data)
    .map(found => (found ? violation(found, host) : null))
    .filter(found => found !== null)
    .filter(found => {
      const known = kinds.has(kindOf(found));
      kinds.add(kindOf(found));

      return !known;
    })
    .slice(0, MAX_VIOLATIONS);
}

/** Kinds of violation one server instance looks into, and over how long. */
const MAX_KINDS = 10;
const WINDOW_MS = 10 * 60_000;

/**
 * What stands between a flood of reports and the database: over ten minutes,
 * each kind passes once, and ten kinds at most. In memory, so per server
 * instance: the limits that must hold everywhere are the database's
 * (migration 0025).
 */
export function reportFilter(
  now: () => number = Date.now,
): (violation: CspViolation) => boolean {
  const seen = new Set<string>();
  let since = now();

  return violation => {
    if (now() - since >= WINDOW_MS) {
      seen.clear();
      since = now();
    }

    const kind = kindOf(violation);

    if (seen.has(kind) || seen.size >= MAX_KINDS) {
      return false;
    }

    seen.add(kind);

    if (seen.size === MAX_KINDS) {
      console.warn("[csp] trop de blocages différents : les suivants ignorés");
    }

    return true;
  };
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
