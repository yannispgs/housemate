# Coding conventions — HouseMate

The rules alone, updated on every remark from the owner. The reasons behind
them and the decision log live in `docs/CONVENTIONS-HISTORY.md` (not loaded
into Claude's context: read it when a rule's purpose matters). Inherited from
Boardmate (same stack); ⚠️ marks where HouseMate differs. Sources of truth: the
official docs of each tool (Next.js in `node_modules/next/dist/docs/`).

## 0. Golden rules

- Follow each tool's official best practices; otherwise reputable sources.
- ⚠️ Next 16 breaks older knowledge: read `node_modules/next/dist/docs/` first.
- Small, typed, verified changes (`tsc --noEmit` + `next build` green).

## 1. TypeScript

- `strict`; no `any` (`unknown` + narrowing); `import type` for types.
- Discriminated unions and branded ids (`FicheId`…) over bare strings.
- `interface` for object shapes, `type` for unions/aliases. No unused code.

## 2. React 19 / Next.js 16 (App Router)

- Server Components by default; `"use client"` only for state, effects,
  handlers or browser APIs. `params` / `searchParams` are async.
- `app/` is routing only; shared code in `src/lib`, `src/components`,
  `src/hooks`; route-only files in private folders (`_components`, `_lib`).
- `next/link`, `next/image`, `next/font`; `metadata` / `viewport` exports;
  PWA via `app/manifest.ts`. Data only through repository interfaces (§6).

## 3. Tailwind CSS v4

- CSS-first config (`@import "tailwindcss"`); scale tokens over arbitrary
  values unless there is a real reason. Class order not enforced.

## 4. Neon, Neon Auth, Cloudflare R2 (⚠️ not Supabase)

- Two Neon projects: `housemate-prod`, and `housemate-previews` (`seed` + one
  branch per PR). Nothing from prod, data or credentials, reaches a preview.
- Security is RLS with `auth.user_id()` (`pg_session_jwt`). ⚠️ Roles are
  created in SQL, never via the Neon API/console (those get `bypassrls`).
- The app uses the pooled endpoint (transaction mode): set the user with
  `set_config(…, true)` inside the transaction, never per session. Migrations
  use the direct endpoint.
- Migrations: `db/migrations/NNNN_description.sql`, `yarn db:migrate`. Never
  edit an applied one (checksum refused): fix forward.
- Auth: Neon Auth, six-digit code. The allow-list is the blocking
  `user.before_create` webhook (fails closed); `send.otp` delivers codes via
  Brevo (household domain) to allow-listed addresses only. Verify every webhook signature
  (Ed25519).
- Files: R2, EU jurisdiction, one private bucket per environment, no `r2.dev`,
  no custom domain; short-lived signed URLs after an authorisation check;
  objects named `attachments/<sha256>`; app tokens scoped to one bucket.
  The server strips a photo's metadata (GPS, EXIF, XMP…) before storing it
  for good, without re-encoding (`src/lib/files/metadonnees.ts`): the
  browser's re-encoding is a first pass, not the guarantee.
- Scheduled jobs: Workers cron (`workers/`), hourly in UTC, deciding from the
  Paris hour in code; config as Worker secrets, local `.dev.vars` (ignored).

## 5. Zod

- Zod v4 at every trust boundary (config, forms, external input); `z.infer`.

## 6. Architecture

- `UI → hooks → repository interface → vendor adapter`. `src/lib/domain` is
  pure. DB driver and auth SDK only in the adapter.

## 7. Formatting, linting, naming

- Biome is the only linter and formatter (`yarn lint`, `yarn format`).
- ⚠️ The Biome `a11y` category stays **on**: never disable it. Colour-blind
  safe palette, a table view for every frieze, touch targets ≥ 44 px.
- 2 spaces, double quotes, semicolons, 80 columns; no error or warning left.
- Components `PascalCase.tsx`, other modules `kebab-case.ts`; identifiers
  follow the French domain vocabulary, comments are in English. In every file
  you modify, translate its remaining French comments in the same change;
  JSDoc on exported APIs.
- Owner's style rules:
  1. never an inline `return`: braces, newline, indent (Biome enforces);
  2. `x => …`, no parentheses around a single parameter (Biome enforces);
  3. by hand: a blank line before every `return`, and before and after each
     `if` / `for` / `try` block and each group of `expect(...)`, unless
     nothing else sits at that indentation level.

## 8. Git & pull requests

- Conventional Commits; feature branches; every change through a PR, never a
  push to `main`. Tooling swaps in their own `chore/` PR.
- ⚠️ Claude merges its own PRs and Dependabot's (unless the way the app is
  used changes), under the owner's autonomy rules: small and medium tasks alone; big tasks, user feedback and renders he asked to see
  need his go-ahead. He reviews only the paths in `.github/CODEOWNERS`
  (build, deploy and check configuration; not `.github/` workflows). His
  agreement, outside any review: destructive migrations, deleting production
  data, secrets and environment variables, the ruleset.
- Before each merge: every check green on an up-to-date branch, a read-only
  subagent review with its findings fixed, the full e2e suite green on the
  last commit, captures when the owner asked to see the change, nobody using
  production when it is a release. No approval, no bypass. One merge at a time.
- PR title in Conventional Commits, in English. Description in French, from
  the user's point of view by screen (« Aucun changement visible » if
  internal), ending with a « Plan de test » (manual scenarios, expected
  results, edge cases). A production migration carries its SQL down script.
- A PR touching CI/CD or tooling configuration (`.github/workflows/**`, `.github/actions/**`, `biome.json`,
  `tsconfig*`, `package.json` scripts/deps, test configs, release-please,
  Sonar/Codecov) starts with `⚠️ Touche la CI/CD — passe voir les fichiers
  modifiés` and gets the `configuration` label. Tests alone do not.

## 9. Package manager & dependencies

- Yarn 4 via Corepack, `nodeLinker: node-modules`; Node 24; commit
  `yarn.lock`; `yarn install --immutable` in CI.
- Ranges pin the full version with a caret (`^4.3.0`, never `^4`); exact pin
  for critical or non-semver deps (Next.js, TypeScript). Updates go to the
  latest version, newest major included.
- `resolutions` only force a fixed version where a parent pins a vulnerable one
  (today `@neondatabase/auth` and its UI kit), and keep its sibling packages at
  the matching version: all `better-auth` ones move together. At each parent
  update, drop the entries it no longer needs.

## 10. CI / CD

- CI (`ci.yml`) on every PR and push to `main`: Node 24, `yarn install
  --immutable`, `yarn lint`, `yarn tsc --noEmit`, `yarn build`, tests.
- Every `uses:` pinned to a full commit SHA with the version in a comment.
- `SonarCloud issues` job fails a PR carrying any unresolved Sonar issue.
- release-please owns `CHANGELOG.md` and the version (tags `vX.Y.Z`; pre-1.0,
  breaking bumps the minor); Claude merges its release PR, as soon as a visible
  change or a security fix is ready, and never while production is in use. Its
  required checks do not start by themselves on release-please's commits: close
  and reopen the PR, again after each rewrite of its branch.
- A revert is titled `fix: …` or `revert: …`: any other type cuts no release, and
  production would stay broken.
- Vercel deploys a preview per PR, and production **on releases only**;
  functions in `fra1`. `ignoreCommand` (`vercel.json`) skips every commit of
  `main` but the merge of the release PR, told by the change to
  `.release-please-manifest.json`: never edit that file by hand. A skipped
  build shows as « Canceled ». The weather collector follows the same file.
- ⚠️ After a release, merge nothing until production serves its commit: Vercel
  only builds the newest commit waiting on a branch, so a merge landing too
  early makes it skip the release, silently. To catch up: « Redeploy » in
  Vercel, « Use project's Ignore Build Step » unchecked.
- Production migrations follow the merge of the release PR, not of each PR:
  every file added under `db/migrations/` since the previous tag. One the
  running app cannot live with waits for the end of the deployment. Rolling the
  app back does not undo them: check first that the older app works with the
  current database.
- Production `www.house-mate.app` (apex 308 → www); never move it (PWA
  origin). Previews `pr-<n>.preview.house-mate.app`, DNS-only wildcard at
  Cloudflare, domain attached/removed by `pr-preview-domain.yml`.
- One Neon branch per PR from `seed`, deleted on close; additions merged into
  `seed` on merge. ⚠️ At most 9 remote branches besides `main`: count before
  pushing one; delete the remote branch of a PR closed unmerged (owner).
- The preview auth cookie is scoped to `.preview.house-mate.app` (Preview
  environment only); production and local keep host-only cookies; never
  `.house-mate.app`.

## 11. Testing

Test where the risk lives. Never a hosted project, never a mocked DB driver.

- **Unit (`yarn test`)**: Vitest, no DB, `src/**/*.test.ts`. The domain: the
  nine recurrence patterns, twelve-month masks, occurrence generation,
  retroactive completion **and its cascade** on the following occurrences,
  tolerance and overdue, damage/death thresholds, the véranda model.
- **Integration (`yarn test:integration`)**: Vitest against the local
  Neon-like Postgres (`yarn db:up`, `yarn db:migrate`, `yarn db:verify`),
  `tests/integration/**`, serial. Asserts: RLS denies `anon` on every table;
  authenticated CRUD; a fiche with data is never deletable, only archived,
  even when that data is hidden from the caller (23503), so every foreign key
  to `app.fiches` stays `NO ACTION`; échéances are never deletable (zero
  rows, not an error); completions are append-only; the attachments bucket is private.
  Users are simulated with JWT claims inside the transaction; writes use the
  least-privileged production role.
- **E2E (`yarn test:e2e`)**: a few Playwright journeys against the app built
  locally on the local DB, `tests/e2e/**`. ⚠️ WebKit is the reference engine.
  `@critical` journeys run per PR on WebKit and Chromium; the full suite
  (`yarn test:e2e:full`, `e2e-full.yml`) runs on every PR and push to `main`
  and gates merges. New scenarios are untagged; promote to `@critical` only
  when needed. Fixtures come from the fictional `seed.sql`, never real
  household data. Journeys to keep: login (happy, invalid code, anonymous
  redirect), the fiche lifecycle, and one full completion cycle including a
  retroactive completion whose consequence shows before validation.
- **Coverage (`yarn test:coverage`)**: unit + integration on `src/lib/**`,
  target 100 %. UI and request glue are excluded. Trigger a branch for real
  (constraint violation, not-found) when possible; `/* c8 ignore */`, with a
  one-line reason, only for channel glue, defensive DB-error guards and
  defensive `?? null` / `|| …` fallbacks; pure logic stuck in glue is
  extracted to its own module.
- No snapshot, per-component, perf or visual-regression tests.

## 12. Dates & times

- Store UTC (`timestamptz`, `new Date().toISOString()`); show in local time,
  `"fr-FR"`, never from `toISOString()` / `getUTC*()`.
- File under a day with `localDay(instant)` (`src/lib/domain/time.ts`);
  `<input type="date">` gives a local day, so compare local with local. A day
  read back is parsed as local midday (`"2026-07-28T12:00:00"`, no `Z`).
- Format client-side only (`"use client"` components fed by hooks), never in
  a Server Component.
