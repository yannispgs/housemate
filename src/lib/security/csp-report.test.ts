import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cspViolations,
  MAX_REPORT_BYTES,
  reportSorter,
  tooBigWarning,
} from "./csp-report";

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

  it("finds a script after as many images as a body can hold", () => {
    const images = Array.from({ length: 350 }, (_, n) =>
      report({ blockedURL: `https://n${n}.example/` }),
    );
    const script = report({
      effectiveDirective: "script-src-elem",
      blockedURL: "inline",
    });
    const body = JSON.stringify([...images, script]);

    expect(body.length).toBeLessThan(MAX_REPORT_BYTES);
    expect(cspViolations(body, HOST).at(-1)).toEqual({
      ...EXPECTED,
      directive: "script-src-elem",
      blocked: "inline",
    });
  });

  it("looks at five hundred items at most", () => {
    const batch = [...Array.from({ length: 500 }, () => 0), report()];

    expect(cspViolations(JSON.stringify(batch), HOST)).toEqual([]);
    expect(cspViolations(JSON.stringify(batch.slice(1)), HOST)).toEqual([
      EXPECTED,
    ]);
  });

  it("tells two pages apart", () => {
    const batch = ["/inventaire", "/reglages", "/inventaire"].map(path =>
      report({ documentURL: `https://${HOST}${path}` }),
    );

    expect(cspViolations(JSON.stringify(batch), HOST)).toEqual([
      EXPECTED,
      { ...EXPECTED, page: `https://${HOST}/reglages` },
    ]);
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
    "user-script:1:https://x.example/a.user.js",
    "resource://gre/modules/a.js",
    "chrome://global/content/a.js",
    "chrome",
    "chrome-untrusted://terminal/a.js",
    "chrome-error://chromewebdata/",
    "edge://settings/a.js",
    "sandbox eval code",
    "debugger eval code",
  ])("ignores what the browser or an extension causes (%s)", address => {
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
    ["self", "inline"],
    ["eval", "eval"],
    ["data", "data"],
    ["data:image/png;base64,AAAA", "data"],
    ["blob:https://www.house-mate.app/1234", "blob"],
    ["wss://temps-reel.example:8443/a?b", "wss://temps-reel.example:8443"],
    ["", "autre"],
    ["n'importe quoi", "autre"],
    ["maison:porte", "autre"],
    [7, "autre"],
    [`https://${HOST}/_next/a.js`, "app"],
    [`https://${HOST}./_next/a.js`, "app"],
    [`wss://${HOST}/flux`, "app"],
    [`http://${HOST}/a.png`, `http://${HOST}`],
    [`ws://${HOST}/flux`, `ws://${HOST}`],
    ["https://cdn.example./a.png", "https://cdn.example"],
    ["https://cdn.example.:8443/a.png", "https://cdn.example:8443"],
    ["https://n12345678.cdn.example/", "https://n12345678.cdn.example"],
    ["https://[2001:db8::1]/", "https://[2001:db8::1]"],
  ])("reduces %j to %j", (address, expected) => {
    expect(blocked(address)).toBe(expected);
  });

  it.each(["http", "https", "ws", "wss"])(
    "names the app itself for %s on its host, from a page in http",
    scheme => {
      const body = legacy({
        "document-uri": "http://localhost:3000/inventaire",
        "blocked-uri": `${scheme}://localhost:3000/a`,
      });

      expect(cspViolations(body, "localhost:3000")[0]?.blocked).toBe("app");
    },
  );

  it("bounds the length of a host, and keeps its end", () => {
    const origin = blocked(`wss://${"a.".repeat(140)}example/x`);

    expect(origin).toMatch(/^wss:\/\/….+\.a\.example$/);
    expect(origin).toHaveLength(266);
  });

  it.each([
    `https://${HOST}/inventaire`,
    `http://${HOST}/inventaire`,
    "",
    "self",
    "https://ailleurs.example/",
  ])(
    "names the app itself for frame-ancestors, whatever is given (%j)",
    address => {
      const body = legacy({
        "effective-directive": "frame-ancestors",
        "blocked-uri": address,
      });

      expect(cspViolations(body, HOST)[0]?.blocked).toBe("app");
    },
  );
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

  it("shows that a file of the app's own came unencrypted", () => {
    expect(source(`http://${HOST}/a.js`)).toBe(`http://${HOST}`);
  });

  it.each([
    `https://${HOST}/_next/a.js`,
    `https://${HOST}./_next/a.js`,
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

describe("reportSorter — what passes", () => {
  const TEN_MINUTES = 10 * 60_000;
  const violation = (n: number, directive = "img-src") => ({
    ...EXPECTED,
    directive,
    blocked: `https://n${n}.example`,
  });
  const many = (directive: string) =>
    Array.from({ length: 1000 }, (_, n) => violation(n, directive));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lets each kind through once per window", () => {
    let clock = 0;
    const sort = reportSorter(() => clock);
    const once = { logged: [violation(1)], alerts: [violation(1)] };
    const nothing = { logged: [], alerts: [] };

    expect(sort([violation(1)])).toEqual(once);
    expect(sort([{ ...violation(1), source: "autre" }])).toEqual(nothing);
    expect(sort([violation(1, "font-src")]).alerts).toHaveLength(1);

    clock = TEN_MINUTES - 1;
    expect(sort([violation(1)])).toEqual(nothing);

    clock = TEN_MINUTES;
    expect(sort([violation(1)])).toEqual(once);
  });

  it("tells the pages apart for the logs only", () => {
    const pages = ["/a", "/b", "/a"].map(page => ({ ...EXPECTED, page }));
    const { logged, alerts } = reportSorter()(pages);

    expect(logged).toEqual(pages.slice(0, 2));
    expect(alerts).toEqual(pages.slice(0, 1));
  });

  it("bounds both, with a share for the directives that matter most", () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    let clock = 0;
    const sort = reportSorter(() => clock);
    const images = sort(many("img-src"));
    const scripts = sort(many("script-src-elem"));

    expect(images.logged).toHaveLength(150);
    expect(images.alerts).toHaveLength(6);
    expect(scripts.logged).toHaveLength(50);
    expect(scripts.alerts).toHaveLength(4);
    // Once for the logs and once for the alerts, however many were refused.
    expect(warn.mock.calls).toEqual([
      ["[csp] trop de blocages différents : certains ne sont pas notés ici"],
      ["[csp] trop de blocages différents : certains sont sans alerte"],
    ]);

    clock = TEN_MINUTES;
    const next = sort(many("script-src-elem"));
    expect(next.logged).toHaveLength(200);
    expect(next.alerts).toHaveLength(10);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it.each([
    "base-uri",
    "connect-src",
    "form-action",
    "object-src",
    "script-src",
    "script-src-attr",
    "script-src-elem",
    "worker-src",
  ])("keeps room for %s after many images", directive => {
    vi.spyOn(console, "warn").mockReturnValue();
    const sort = reportSorter();
    sort(many("img-src"));
    const found = violation(1, directive);

    expect(sort([found])).toEqual({ logged: [found], alerts: [found] });
  });

  it("alerts about the directives that matter most first", () => {
    const batch = [
      violation(1),
      violation(2, "script-src-elem"),
      violation(3, "font-src"),
      violation(4, "form-action"),
    ];
    const { logged, alerts } = reportSorter()(batch);

    expect(logged).toEqual(batch);
    expect(alerts).toEqual([batch[1], batch[3], batch[0], batch[2]]);
  });

  it("counts them first too, when a report holds more than may pass", () => {
    vi.spyOn(console, "warn").mockReturnValue();
    const images = many("img-src");
    const scripts = many("script-src-elem").slice(0, 7);
    const { alerts } = reportSorter()([...images, ...scripts]);

    expect(alerts).toEqual([...scripts, ...images.slice(0, 3)]);
  });

  it("still alerts once the logs are full", () => {
    vi.spyOn(console, "warn").mockReturnValue();
    const sort = reportSorter();
    const pages = Array.from({ length: 200 }, (_, n) => ({
      ...EXPECTED,
      page: `/${n}`,
    }));
    sort(pages);

    expect(sort([violation(1)])).toEqual({
      logged: [],
      alerts: [violation(1)],
    });
  });
});

describe("reportSorter — a host in the logs, and in an alert", () => {
  const sortOne = (host: string) => {
    const origin = `https://${host}`;
    const found = { ...EXPECTED, blocked: origin, source: origin };
    const { logged, alerts } = reportSorter()([found]);

    expect(logged).toEqual([found]);

    return alerts[0];
  };

  it.each([
    // Told in full.
    ["cdn.example", "cdn.example"],
    ["flux.example:8443", "flux.example:8443"],
    ["d111111abcdef8.cdn.example", "d111111abcdef8.cdn.example"],
    ["site.xn--p1ai", "site.xn--p1ai"],
    ["203.0.113.7:8443", "203.0.113.7"],
    // Without the labels up to the last long number.
    ["a.cdn12345678.tiers.example", "….tiers.example"],
    ["ec2-203-0-113-77.compute-1.amazonaws.com", "….compute-1.amazonaws.com"],
    ["06.12.34.56.78.tiers.example", "….tiers.example"],
    ["a06.12-34.56_78b.tiers.example:81", "….tiers.example:81"],
    ["12345678.a.12345678.tiers.example", "….tiers.example"],
    ["555-1234.site.example", "….site.example"],
    ["555-123.site.example", "555-123.site.example"],
  ])("tells https://%s as https://%s in an alert", (host, mailed) => {
    expect(sortOne(host)).toEqual({
      ...EXPECTED,
      blocked: `https://${mailed}`,
      source: `https://${mailed}`,
    });
  });

  it.each([
    "06-12-34-56-78.example",
    "site.a12345678",
    "+33612345678",
    "mot",
    "[2001:db8::1]",
  ])("names %s in the logs only", host => {
    expect(sortOne(host)).toEqual({
      ...EXPECTED,
      blocked: "inhabituel",
      source: "inhabituel",
    });
  });

  it("makes one kind of alert of hosts that differ by a long number", () => {
    const found = [12345678, 23456789].map(n => ({
      ...EXPECTED,
      blocked: `https://n${n}.tiers.example`,
    }));
    const { logged, alerts } = reportSorter()(found);

    expect(logged).toEqual(found);
    expect(alerts).toEqual([
      { ...EXPECTED, blocked: "https://….tiers.example" },
    ]);
  });

  it("keeps the end of a long host, within what the database accepts", () => {
    const host = `${"a".repeat(60)}.${"b".repeat(60)}.tiers.example`;
    const blocked = sortOne(host)?.blocked;

    expect(blocked).toMatch(/^https:\/\/…a+\.b{60}\.tiers\.example$/);
    // `alertes_csp.origine` takes 100 characters (migration 0025).
    expect(blocked?.length).toBe(98);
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
