import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./src/lib/security/http-headers";

const nextConfig: NextConfig = {
  // `next dev` would otherwise rewrite AGENTS.md, which is ours to edit.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // No need to tell which framework answers.
  poweredByHeader: false,
  // The commit the app is built from, baked into its code: an open page
  // compares it with what `/api/version` answers. Vercel names it; the e2e,
  // which have no Vercel, set it themselves. Unknown, nothing is compared.
  env: {
    NEXT_PUBLIC_BUILD_ID:
      process.env.NEXT_PUBLIC_BUILD_ID ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      "",
  },
  headers: () =>
    Promise.resolve([
      // On every response. The Content-Security-Policy carries a per-request
      // nonce, so the proxy sets it instead (proxy.ts).
      { source: "/:path*", headers: staticSecurityHeaders() },
      // The push notifications' service worker: always read again, so that a
      // new version installs without waiting for a cache.
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
        ],
      },
    ]),
};

export default nextConfig;
