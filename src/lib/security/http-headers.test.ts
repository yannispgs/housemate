import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicy,
  REPORTING_ENDPOINTS,
  staticSecurityHeaders,
} from "./http-headers";

const BASE = { nonce: "abc", filesEndpoint: undefined, dev: false };

describe("staticSecurityHeaders", () => {
  it("refuses framing and type sniffing", () => {
    const headers = Object.fromEntries(
      staticSecurityHeaders().map(({ key, value }) => [key, value]),
    );

    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Permissions-Policy"]).toContain("camera=(), ");
  });

  it("keeps the app out of search engines", () => {
    expect(staticSecurityHeaders()).toContainEqual({
      key: "X-Robots-Tag",
      value: "noindex",
    });
  });
});

describe("contentSecurityPolicy", () => {
  it("allows only the scripts carrying the nonce", () => {
    expect(contentSecurityPolicy(BASE)).toContain(
      "script-src 'self' 'nonce-abc' 'strict-dynamic';",
    );
  });

  it("reports what it blocks, in both ways browsers know", () => {
    expect(contentSecurityPolicy(BASE)).toMatch(
      /; report-uri \/api\/csp-report; report-to csp-endpoint$/,
    );
    expect(REPORTING_ENDPOINTS).toBe('csp-endpoint="/api/csp-report"');
  });

  it("allows eval in development only", () => {
    expect(contentSecurityPolicy({ ...BASE, dev: true })).toContain(
      "'strict-dynamic' 'unsafe-eval';",
    );
    expect(contentSecurityPolicy(BASE)).not.toContain("unsafe-eval");
  });

  it("lets the browser reach the attachments storage, and nothing else", () => {
    const filesEndpoint = "https://compte.eu.r2.cloudflarestorage.com/";

    expect(contentSecurityPolicy({ ...BASE, filesEndpoint })).toContain(
      "connect-src 'self' https://compte.eu.r2.cloudflarestorage.com;",
    );
    expect(contentSecurityPolicy(BASE)).toContain("connect-src 'self';");
  });

  it("leaves out a malformed storage address instead of failing the page", () => {
    expect(
      contentSecurityPolicy({ ...BASE, filesEndpoint: "compte.r2" }),
    ).toContain("connect-src 'self';");
  });
});
