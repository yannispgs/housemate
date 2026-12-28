import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import proxy from "../../../proxy";

/**
 * With the authentication on, which the e2e runs switch off: Neon Auth's
 * middleware must hand the page the nonce the policy announces, or every
 * script is blocked, the sign-in's included. `/connexion` never calls Neon.
 */
describe("proxy, authentication on", () => {
  beforeEach(() => {
    vi.stubEnv("HOUSEMATE_AUTH", undefined);
    vi.stubEnv("NEON_AUTH_BASE_URL", "https://neon-auth.invalid/auth");
    vi.stubEnv("NEON_AUTH_COOKIE_SECRET", "x".repeat(32));
    vi.stubEnv("NEON_AUTH_COOKIE_DOMAIN", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("hands the page the nonce of the response's policy", async () => {
    const response = await proxy(
      new NextRequest("https://house-mate.app/connexion"),
    );
    const policy = response.headers.get("Content-Security-Policy");
    const nonce = /'nonce-([^']+)'/.exec(policy ?? "")?.[1];

    expect(nonce).toBeDefined();
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(
      response.headers.get("x-middleware-request-content-security-policy"),
    ).toBe(policy);
  });
});
