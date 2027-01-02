/**
 * The commit this deployment was built from, or null when it has none (a local
 * build). Public and never cached: an open page asks it whether it has fallen
 * behind (src/lib/ui/app-version.ts). The repository is public, so it gives
 * nothing away.
 */
export function GET(): Response {
  return Response.json(
    { version: process.env.NEXT_PUBLIC_BUILD_ID || null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
