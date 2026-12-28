import { afterEach, describe, expect, it, vi } from "vitest";
import { cspViolations, reportFilter, tooBigWarning } from "./csp-report";

const HOST = "www.house-mate.app";
const PAGE = `https://${HOST}/inventaire`;

/** A `report-uri` body, as Firefox sends it. */
function legacy(fields: Record<string, unknown>): string {
  return JSON.stringify({
    "csp-report": {
      "document-uri": PAGE,
      "effective-directive": "img-src",
      "blocked-uri": "https://cdn.example/logo.png",
      ...fields,
    },
  });
}

/** One item of a Reporting API batch, as Chrome sends it. */
function report(fields: Record<string, unknown> = {}) {
  return {
    type: "csp-violation",
    body: {
      documentURL: PAGE,
      effectiveDirective: "img-src",
      blockedURL: "https://cdn.example/logo.png",
      ...fields,
    },
  };
}

const EXPECTED = {
  directive: "img-src",
  blocked: "https://cdn.example",
  page: PAGE,
  source: null,
};

describe("cspViolations", () => {
  it("reads a report-uri body, without paths, queries or fragments", () => {
    const body = legacy({
      "document-uri": `${PAGE}?q=secret#ancre`,
      "blocked-uri": "https://moi:cle@cdn.example/logo.png?token=t",
    });

    expect(cspViolations(body, HOST)).toEqual([EXPECTED]);
  });

  it("reads the directive's name in an older browser's report", () => {
    const body = legacy({
      "effective-directive": undefined,
      "violated-directive": "img-src 'self' data:",
    });

    expect(cspViolations(body, HOST)).toEqual([EXPECTED]);
  });

  it("reads a Reporting API batch and skips other reports", () => {
    const body = JSON.stringify([
      { type: "deprecation", body: { effectiveDirective: "img-src" } },
      report(),
      { type: "csp-violation", body: "not an object" },
      null,
    ]);

    expect(cspViolations(body, HOST)).toEqual([EXPECTED]);
  });

  it("caps a batch at ten kinds of violation", () => {
    const batch = Array.from({ length: 50 }, (_, n) =>
      report({ blockedURL: `https://n${n}.example/` }),
    );

    expect(cspViolations(JSON.stringify(batch), HOST)).toHaveLength(10);
  });

  it("keeps one of each kind, so that many of one hide no other", () => {
    const images = Array.from({ length: 12 }, (_, n) =>
      report({ blockedURL: `https://cdn.example/${n}.png` }),
    );
    const script = report({
      effectiveDirective: "script-src-elem",
      blockedURL: "https://evil.example/x.js",
    });

    expect(cspViolations(JSON.stringify([...images, script]), HOST)).toEqual([
      EXPECTED,
      {
        ...EXPECTED,
        directive: "script-src-elem",
        blocked: "https://evil.example",
      },
    ]);
  });

  it("finds nothing in what is not a report", () => {
    for (const body of ["", "{not json", '"text"', "{}", "[1]", "null"]) {
      expect(cspViolations(body, HOST)).toEqual([]);
    }
  });

  it("drops an unknown directive, or a field of the wrong type", () => {
    expect(
      cspViolations(legacy({ "effective-directive": "a-moi" }), HOST),
    ).toEqual([]);
    expect(cspViolations(legacy({ "effective-directive": 7 }), HOST)).toEqual(
      [],
    );
  });

  it("keeps the app's own pages only", () => {
    for (const page of [
      "https://ailleurs.example/inventaire",
      `ftp://${HOST}/inventaire`,
      "about:srcdoc",
      7,
    ]) {
      expect(cspViolations(legacy({ "document-uri": page }), HOST)).toEqual([]);
    }

    expect(cspViolations(legacy({}), null)).toEqual([]);
  });

  it.each([
    "chrome-extension://abcdef/script.js",
    "moz-extension://abcdef/script.js",
    "safari-web-extension://abcdef/script.js",
    "chrome-extension",
    "webkit-masked-url://hidden/",
  ])("ignores what a browser extension causes (%s)", address => {
    expect(cspViolations(legacy({ "blocked-uri": address }), HOST)).toEqual([]);
    expect(cspViolations(legacy({ "source-file": address }), HOST)).toEqual([]);
    expect(
      cspViolations(JSON.stringify([report({ sourceFile: address })]), HOST),
    ).toEqual([]);
  });
});

describe("cspViolations — what was blocked", () => {
  const blocked = (address: unknown) =>
    cspViolations(legacy({ "blocked-uri": address }), HOST)[0]?.blocked;

  it.each([
    ["inline", "inline"],
    ["eval", "eval"],
    ["data", "data"],
    ["data:image/png;base64,AAAA", "data"],
    ["blob:https://www.house-mate.app/1234", "blob"],
    ["wss://temps-reel.example:8443/a?b", "wss://temps-reel.example:8443"],
    ["", "autre"],
    ["n'importe quoi", "autre"],
    ["maison:porte", "autre"],
    [7, "autre"],
  ])("reduces %j to %j", (address, expected) => {
    expect(blocked(address)).toBe(expected);
  });

  it("cuts a very long host", () => {
    expect(blocked(`https://${"a".repeat(200)}.example/`)).toHaveLength(100);
  });
});

describe("cspViolations — where the code came from", () => {
  const source = (address: unknown) =>
    cspViolations(
      legacy({ "blocked-uri": "inline", "source-file": address }),
      HOST,
    )[0]?.source;

  it("gives the origin of another site's file, never its path", () => {
    expect(source("https://moi:cle@tiers.example/a/b.js?token=t")).toBe(
      "https://tiers.example",
    );
  });

  it.each([
    `https://${HOST}/_next/a.js`,
    "",
    "inline",
    "data:x",
    7,
  ])("gives nothing for %j", address => {
    expect(source(address)).toBeNull();
  });
});

describe("cspViolations — the page", () => {
  const page = (path: string) =>
    cspViolations(
      legacy({ "document-uri": `https://${HOST}${path}` }),
      HOST,
    )[0]?.page.replace(`https://${HOST}`, "");

  it.each([
    ["/", "/"],
    ["/a-venir", "/a-venir"],
    ["/reglages/appareils/", "/reglages/appareils"],
    ["/fiches/0b9c1d2e-1111-4222-8333-444455556666", "/fiches/[id]"],
    ["/fiches/chaudi%C3%A8re", "/fiches/[id]"],
    [`/fiches/${"a".repeat(40)}`, "/fiches/[id]"],
    ["/a/b/c/d/e/f", "/a/b/c/d/…"],
  ])("reduces %s to %s", (path, expected) => {
    expect(page(path)).toBe(expected);
  });
});

describe("reportFilter", () => {
  const violation = (n: number) => ({
    directive: "img-src",
    blocked: `https://n${n}.example`,
    page: PAGE,
    source: null,
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lets each kind through once per window", () => {
    let clock = 0;
    const passes = reportFilter(() => clock);

    expect(passes(violation(1))).toBe(true);
    expect(passes({ ...violation(1), page: "autre" })).toBe(false);
    expect(passes({ ...violation(1), source: "autre" })).toBe(false);
    expect(passes({ ...violation(1), directive: "font-src" })).toBe(true);

    clock = 10 * 60_000 - 1;
    expect(passes(violation(1))).toBe(false);

    clock = 10 * 60_000;
    expect(passes(violation(1))).toBe(true);
  });

  it("lets ten kinds through per window, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    const passes = reportFilter();
    const passed = Array.from({ length: 1000 }, (_, n) =>
      passes(violation(n)),
    ).filter(Boolean);

    expect(passed).toHaveLength(10);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("tooBigWarning", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("leaves a trace, once per window however many reports come", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    let clock = 0;
    const tooBig = tooBigWarning(() => clock);

    tooBig();
    clock = 10 * 60_000 - 1;
    tooBig();
    expect(warn).toHaveBeenCalledTimes(1);

    clock = 10 * 60_000;
    tooBig();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
