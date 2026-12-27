import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./src/lib/security/http-headers";

const nextConfig: NextConfig = {
  // `next dev` would otherwise rewrite AGENTS.md, which is ours to edit.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // No need to tell which framework answers.
  poweredByHeader: false,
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
