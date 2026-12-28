import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "../../../proxy";

/**
 * Which paths the proxy (session check) covers. The end-to-end tests run
 * without authentication: they would not see a wrong path left out.
 */
const covered = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("the proxy's matcher", () => {
  it("leaves out the violation reports, posted without a session", () => {
    expect(covered("/api/csp-report")).toBe(false);
  });

  it.each([
    "/",
    "/inventaire",
    "/api/pieces-jointes",
    "/api/csp-reportx",
    "/api/csp-report/x",
  ])("covers %s", path => {
    expect(covered(path)).toBe(true);
  });
});
