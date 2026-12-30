# Conventions — rationale and history

Not loaded into Claude's context, unlike `CONVENTIONS.md`, which holds
the rules alone. This file keeps the *why*: the full text of the
conventions as of 2026-12-15, with every justification, Boardmate's
inherited reasoning and the decision log. Add new changelog entries at the
end; the rule itself goes in `CONVENTIONS.md`.

---

## Full text as of 2026-12-15

Living document. It records the coding practices followed on this project, based
on the **official** guidance of each tool when it exists, and reputable sources
otherwise. **Updated on every remark from the project owner.**

> **Inherited from Boardmate**, the sibling project on the same stack (Next 16 +
> Vercel). Same toolchain, same habits, one mental model for both — except the
> backend: ⚠️ **HouseMate runs on Neon, not Supabase** (§4).
> Divergences are marked ⚠️ **HouseMate** and explain themselves. The *visual*
> identity, by contrast, is deliberately unrelated (design brief, kept out of
> the repository with the spec — see `AGENTS.md`).

> Sources of truth: Next.js docs (bundled in `node_modules/next/dist/docs/`),
> React docs (react.dev), TypeScript handbook, Tailwind CSS docs, Neon docs,
> Cloudflare docs,
> Zod docs.

## 0. Golden rules

- Follow the official best practices of the tool in use. Prefer official docs;
  fall back to reputable, authoritative sources.
- ⚠️ **Next 16 has breaking changes vs. older knowledge** (see `AGENTS.md`).
  Consult `node_modules/next/dist/docs/` before writing Next-specific code.
- Keep changes small, typed, and verified (`tsc --noEmit` + `next build` green).

## 1. TypeScript

- `strict` mode is on. No `any` — use `unknown` + narrowing, or precise types.
- Use **type-only imports**: `import type { Foo } from "..."`.
- Model invariants with **discriminated unions** and **branded types**
  (e.g. `FicheId`, `OccurrenceId`) rather than bare strings.
- Prefer `interface` for object shapes, `type` for unions/aliases.
- No unused exports/vars (Biome enforces).

## 2. React 19 / Next.js 16 (App Router)

- **Server Components by default.** Add `"use client"` only when the file needs
  state, effects, event handlers, or browser-only APIs.
- `params` and `searchParams` are **async** — `await` them.
- `app/` is for **routing only** (`page`, `layout`, `route`, `loading`,
  `error`, `manifest`, metadata files). Shared code lives outside `app/` under
  `src/lib`, `src/components`, `src/hooks`. Colocate route-only files in a
  private folder (`_components`, `_lib`).
- Use the framework primitives: `next/link`, `next/image`, `next/font`.
- Metadata via `export const metadata` / `viewport`; PWA via `app/manifest.ts`.
- Data access goes through the **repository interfaces**, never a vendor SDK in
  UI/hooks (see §6).

## 3. Tailwind CSS v4

- Utility-first, CSS-first config (`@import "tailwindcss"` in `globals.css`).
- Prefer design tokens/scale over arbitrary values (`p-4` over `p-[17px]`)
  unless there is a real reason.
- Tailwind class sorting is not auto-enforced yet (Biome's `useSortedClasses`
  is a nursery rule we may enable later).

## 4. Database, auth and files — Neon, Neon Auth, Cloudflare R2

⚠️ **HouseMate — not Supabase.** Supabase's free plan allows two active
projects, both taken by Boardmate, and the household's budget for all its tools
is 5–10 € a month. HouseMate runs on **Neon** (Postgres 18, Frankfurt, 100 free
projects) and **Cloudflare R2**. The layering (§6) is what made the switch cheap:
only the adapter changes.

- **Two Neon projects, never one**: `housemate-prod`, and `housemate-previews`
  holding a `seed` branch plus one branch per PR (§10). Nothing from prod —
  neither data nor credentials — ever reaches a preview: previews run unreviewed
  code.
- **Security is RLS**, with `auth.user_id()` from the `pg_session_jwt` extension.
  ⚠️ **Database roles are created in SQL, never through the Neon API or console**:
  those inherit `neon_superuser`, which has `bypassrls` and reads and writes
  everything. Measured, not assumed.
- **Pooled vs direct**: the app connects through Neon's pooled endpoint (PgBouncer,
  transaction mode). Session state does not survive a transaction there — set
  the user with `set_config(…, true)` inside the transaction, never per
  session (`docker/verify.sh` reproduces the leak). Migrations use the **direct**
  endpoint.
- **Schema changes are versioned SQL migrations** under `db/migrations/`
  (`NNNN_description.sql`), applied by `yarn db:migrate`. An applied migration is
  never edited — the runner refuses a changed checksum; fix forward with a new one.
- **Auth: Neon Auth** (managed Better Auth), sign-in by six-digit code. ⚠️
  Disabling sign-up does **not** stop code sign-in from creating accounts: the
  allow-list lives in the blocking **`user.before_create`** webhook (fails closed),
  and the **`send.otp`** webhook hands code delivery to us (Brevo, household
  domain, allow-listed addresses only). Verify every webhook signature (Ed25519).
- **Files: Cloudflare R2**, buckets in the **EU jurisdiction** (a location hint is
  not a guarantee), one bucket per environment, private, no `r2.dev`, no custom
  domain. Access only through **short-lived signed URLs** issued after an
  authorisation check. Objects are named by their SHA-256 (`attachments/<hash>`).
  The app's R2 tokens are scoped to **one** bucket.
- **Scheduled jobs: Cloudflare Workers cron triggers** (`workers/`). Each runs on
  the hour in UTC and decides what to do from the **Paris** hour, in code. All
  configuration is Worker secrets (`wrangler secret put`); local runs read an
  ignored `.dev.vars`.

## 5. Zod

- Single source of truth for runtime validation at trust boundaries (config
  values, forms, external input). Derive TS types with `z.infer` where useful.
- Zod **v4** API.

## 6. Architecture (anti-lock-in)

- Layered: `UI → hooks → repository interface → vendor adapter`.
- `src/lib/domain` is **pure** (no vendor imports).
- The database driver and the auth SDK are confined to the repository adapter.
  Swapping the backend should mean rewriting only the adapter.

## 7. Formatting, linting, naming

- **Biome** (Rust) is the single linter **and** formatter — it replaces ESLint
  and Prettier (chosen for speed + stability). Config: `biome.json`. Run
  `yarn lint` (check) and `yarn format` (autofix). Tailwind v4 directives
  are enabled in the CSS parser (`tailwindDirectives`).
- ⚠️ **HouseMate — accessibility is IN scope**, unlike Boardmate where the Biome
  `a11y` category is disabled. Here it stays **on**. This is not box-ticking: the
  spec and the design brief commit to it for concrete reasons — reading a
  twelve-month frieze in full sun in the garden, telling an *action* period from
  an *observation* one without relying on hue, knowing whether a datum is
  verified without seeing colour. The palette is validated by measurement
  against colour-blindness, every frieze has an equivalent table view, and touch
  targets are at least 44 px. Do not disable the category. The paragraph below
  is Boardmate's rationale, kept for the record — it does **not** apply here:

  > Accessibility / WCAG is out of scope (owner decision): the whole Biome
  `a11y` rule category is off (`linter.rules.a11y: "off"`). Don't add ARIA
  roles/labels, keyboard handlers, etc. just to satisfy those rules — it's a
  small private app for a known audience. Add such attributes only when they're
  genuinely useful (e.g. a test hook), not for compliance.
- Format: 2-space indent, double quotes, semicolons, 80-col width; imports are
  organized by Biome. No errors/warnings left in.
- **Naming**: React component files `PascalCase.tsx`; other modules
  `kebab-case.ts` / lowercase; identifiers and comments in **English**; JSDoc on
  exported APIs.
- **Style conventions (owner, 2026-06-24):**
  1. **Never an inline `return`** — control-flow bodies always use braces +
     newline + indentation, even for a lone `return`. _Enforced by Biome
     (`style/useBlockStatements`)._
  2. **No parentheses around a single arrow-function parameter** (`x => …`, not
     `(x) => …`). _Enforced by Biome (`arrowParentheses: "asNeeded"`)._
  3. **Blank lines** (Biome can't enforce — apply by hand): one blank line
     **before every `return`**, and **before & after each `if` / `for` / `try`
     block** and each **group of `expect(...)`** in tests — _except_ when there
     is no other statement before/after at that indentation level.

## 8. Git & pull requests

- **Conventional Commits** (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`…).
- Work on feature branches; the default branch is `main`.
- **Always ship through a Pull Request.** Never push/merge straight to `main`.
- ⚠️ **HouseMate — Claude merges, under the owner's autonomy rules
  (2026-12-06).** Small and medium tasks go from implementation to merge
  without him; big tasks, user feedback and renders he asked to see need his
  go-ahead first. **He reviews CI/CD only** (2026-12-08; since 2026-12-29,
  nothing under `.github/` but `CODEOWNERS`): the scripts the CI runs,
  deployment and the configuration of what the CI checks —
  **`.github/CODEOWNERS`** lists those paths, and the ruleset requires a code
  owner's review on them. Migrations, rights and authentication are merged by
  Claude once checked: the CI is the gate, and since 2026-12-29 the review
  before the merge is the only guard on its workflows. His
  agreement is still asked, outside any review, before what cannot be undone
  or lives outside the repository: a destructive migration, deleting
  production data, secrets and environment variables, the ruleset. Before each merge: every
  check green on an up-to-date branch (no approval, no bypass), a read-only
  review by a subagent with its findings fixed, the full e2e suite green on
  the branch's last commit, captures of any visible change, and nobody using
  production at that moment. One merge at a time, waiting for the production
  deploy. Claude only merges pull requests it opened itself, and Dependabot's
  (owner, 2026-12-29) unless they change how the app is used.
- ⚠️ **HouseMate — the spec and scaffolding phase did not go through PRs, and
  that is settled.** Nine branches had accumulated as bookmarks along a single
  linear chain: nothing diverged, nothing merged, so each contained all the
  previous ones. Opening them would have meant nine stacked reviews of one
  straight line. The owner decided instead to fold the base configuration into
  the initial commit and land the rest on `master` directly. **PRs start from
  the implementation work onward**, where review actually helps.
- **PR title** in Conventional Commits form, **in English**.
- **PR description** must recap the change from the **user's point of view**,
  grouped by view (« Aucun changement visible » for a purely internal PR), and
  end with a **« Plan de test »**: manual scenarios on the preview, expected
  results, edge cases — not the list of automated tests. A PR carrying a
  production migration also carries its SQL **down script**.
- **CI/CD flag (first line) + `configuration` label.** When a PR touches
  **CI/CD configuration or CI tooling configuration**, start the description with
  `⚠️ Touche la CI/CD — passe voir les fichiers modifiés` **and add the
  `configuration` label** to the PR, so the owner
  knows to review the file diff himself (he otherwise trusts the conventions +
  Sonar and does **not** read application code). This covers changes to
  `.github/workflows/**`, `.github/actions/**`, `biome.json`, `tsconfig*`,
  `package.json` scripts/deps, `vitest*.config.ts`, `playwright.config.ts`,
  release-please, Sonar/Codecov config, etc. It does **not** cover merely adding
  or editing tests (`tests/**`, `*.test.ts`) — those are source code and need
  neither the flag nor the label.
- **Tooling / dependency swaps go in their own `chore/` branch + PR** (e.g.
  changing the linter/formatter), kept separate from feature work, with a
  `chore` commit type.

## 9. Package manager & dependencies

- **Package manager: Yarn 4** (Berry), pinned via the `packageManager` field and
  run through **Corepack** (`corepack enable`). `nodeLinker: node-modules` (in
  `.yarnrc.yml`) for maximum compatibility with Next.js — no Plug'n'Play.
- **Node 24** is the supported runtime (`engines.node`, `.nvmrc`). Use it locally
  and in CI.
- Install/update with `yarn install` (use `yarn install --immutable` in CI).
  Keep `package.json` and **`yarn.lock`** in sync and commit the lockfile.
- **No "major-only" ranges** in `package.json` (never `^4`). Pin the **full
  current version** with a caret for non-critical deps (e.g. `^4.3.0`).
- **No caret at all** (exact pin) for **critical deps and/or deps known not to
  follow semver** — e.g. **Next.js** (can break in patch releases) and
  **TypeScript** (a minor can break type-checking).
- When **updating** a dependency or tool, move to the **latest available
  version** (newest major included), not just the latest patch of the current
  major.

## 10. CI / CD

- **CI** (GitHub Actions, `.github/workflows/ci.yml`): every PR and every push
  to `main` enables Corepack, sets up **Node 24**, runs `yarn install
  --immutable`, then Biome (`yarn lint`), `yarn tsc --noEmit`, and `yarn build`.
- **GitHub Actions security**: every `uses:` is pinned to a **full commit SHA**,
  with the human-readable version in a trailing comment
  (e.g. `actions/checkout@<sha> # v6.0.3`). Never reference an action by a
  mutable tag (`@v6`, `@main`) — a tag can be repointed to malicious code, a
  commit digest is immutable. When bumping, take the latest version (see §9).
- **SonarCloud issue gate**: a `SonarCloud issues` job (PR-only) runs
  `.github/scripts/sonar-pr-issues.sh`, which waits for SonarCloud's
  **asynchronous** Automatic Analysis of the PR's head commit, then **fails the
  build if the PR carries any unresolved issue** (one GitHub annotation per
  issue). It exists because our SonarCloud plan **cannot associate a custom
  Quality Gate** — the built-in « Sonar way » only grades ratings, coverage and
  duplication, never the issue count, so smells were always green. The script
  reads the **public** API (no token). If no analysis is published within 10
  minutes it **warns and passes** — a PR touching only files Sonar has no
  analyser for (Markdown, images) never gets one.
- **Releases & CHANGELOG**: automated with **release-please**
  (`.github/workflows/release-please.yml` + `release-please-config.json` +
  `.release-please-manifest.json`). It reads Conventional Commits on `main`,
  keeps an open **release PR** that bumps the SemVer version + regenerates
  `CHANGELOG.md`, and on merge tags the commit and publishes a GitHub Release.
  The release PR touches `.release-please-manifest.json`, so it waits for
  the owner's code-owner approval; he merges it. Pre-1.0: breaking changes
  bump the **minor** (`bump-minor-pre-major`). Never hand-edit `CHANGELOG.md` or the
  version in `package.json` — release-please owns them. **Tag format**: plain
  `vX.Y.Z` (e.g. `v1.0.0`) with no component prefix — `include-v-in-tag: true` +
  `include-component-in-tag: false`; the GitHub Release is named after that tag.
- **CD**: deployment on **Vercel** via its native Git integration (preview
  deploy per PR, production on `main`).
- **Functions region**: `fra1` (Frankfurt), next to Neon — set in `vercel.json`,
  versioned. The default `iad1` would cost a transatlantic round trip per query.
- **Domain**: ⚠️ **HouseMate — `house-mate.app`**, for its first year (a shared
  household domain for every tool is to be decided at renewal). Production is
  **`www.house-mate.app`**; the apex redirects to it (308, set in Vercel). Do
  not move it once the web app is installed: a PWA is bound to its exact origin.
  `.app` makes browsers enforce HTTPS on every subdomain.
- **Per-PR preview**: `https://pr-<number>.preview.house-mate.app`. Previews
  get **their own sub-level** so the shared cookie below never reaches
  production. DNS stays at Cloudflare in **DNS-only** mode (grey cloud): `www`
  and the apex point to Vercel, plus **one wildcard CNAME** (`*.preview` →
  Vercel).
  Cloudflare's free proxy certificate covers a single level, so proxied previews
  would fail TLS; Vercel issues one certificate per preview.
  The domain is attached to the PR branch when the PR opens and removed when it
  closes, as in Boardmate (`pr-preview-domain.yml`, `VERCEL_API_TOKEN` secret).
- **Per-PR database**: the Neon GitHub integration (repo secret `NEON_API_KEY`,
  variable `NEON_PROJECT_ID` = `housemate-previews`) lets a workflow create a
  branch from `seed` when the PR opens and delete it when the PR closes — no
  expiry. On merge, rows added in the PR's branch are merged into `seed`
  (additions only, sessions included, never for a PR closed unmerged).
  ⚠️ **At most 9 remote branches besides `main`**: Vercel deploys every pushed
  branch, each preview consumes a Neon branch, and the free plan allows 10
  (`seed` + 9). Count before pushing a new branch; delete the branch of a PR
  closed unmerged. release-please's branch is not built (`vercel.json`
  `ignoreCommand`).
- **Shared preview session**: the auth cookie is scoped to
  `.preview.house-mate.app` on the **Preview** environment only, so one login
  serves every preview. Production and local keep host-only cookies. ⚠️ Never
  `.house-mate.app`, which `www` would receive too: Neon Auth uses the same
  cookie name in production and in previews, so a preview session would
  overwrite the production one.

## 11. Testing

Test at the layer where the risk lives, not "everything". Two suites, kept
separate so the fast one never needs a database:

- **Unit (`yarn test`)** — **Vitest**, `node` env, **no DB**. Covers `src/lib/
  domain`, which is pure by construction: the **nine recurrence patterns**, the
  **twelve-month masks** (year-crossing and discontinuous cases), occurrence
  generation, **retroactive completion and its cascade** onto the following
  occurrences, tolerance and overdue transitions, the damage/death thresholds
  with their safety margins, and the véranda `r` model. Config:
  `vitest.config.ts` (`src/**/*.test.ts`). Runs in the `Unit tests` CI job with
  no services.

  ⚠️ This is where the expensive bugs live. A wrong completion date does not
  produce one wrong row — it **shifts the whole future series** (SPEC §3.3), and
  nobody notices. Test the cascade, not just the single value.
- **Integration / RLS (`yarn test:integration`)** — **Vitest** against the
  **local Neon-like Postgres** (`yarn db:up`, then `yarn db:migrate`; see
  `compose.yaml`), **never a hosted project**. ⚠️ **HouseMate** — it reproduces the
  four Neon traits whose absence hides real bugs: Postgres 18, `pg_session_jwt`,
  Neon's roles with **no superuser for the app** (a superuser bypasses RLS), and
  PgBouncer in transaction mode; `yarn db:verify` proves it. Config:
  `vitest.integration.config.ts` (`tests/integration/**/*.test.ts`, serial). These
  assert the real security model: **RLS denies the `anon` role on every table**
  (OWASP **A01**), authenticated CRUD works, and two invariants of our own:
  **a fiche with data is never deletable, only archived** — only an empty
  one can be deleted (migration 0020): every foreign key to `app.fiches` is
  `NO ACTION`, so deleting a fiche that anything hangs from fails (23503)
  and the row survives, even when that data is hidden from the caller
  (SPEC §4.5). Keep any new key to `app.fiches` `NO ACTION`. Échéances are
  never deletable at all (no DELETE policy → zero rows, _not_ an error). And
  **completions are append-only** — correcting one adds a version, it never
  overwrites (SPEC §3.3), which is also what makes offline sync trivial (§13).

  ⚠️ **HouseMate — the attachments bucket is private**, unlike Boardmate's
  public-read `logos`. It holds photographed invoices, serial numbers and
  warranty papers: authenticated read **and** write, never public. Assert it. Real
  users are simulated by setting the JWT claims inside the transaction, as
  Neon's Data API does — **no inbox needed**. The local database uses fixed
  development credentials bound to 127.0.0.1, so **no secrets** are required
  (`tests/integration/env.ts`). Writes are tested **with the least-privileged
  role that performs them in production**, to test its grants too.
- **E2E (`yarn test:e2e`)** — a **few** **Playwright** journeys only, run in a
  real browser against the app **built and served locally** and wired to the
  local database — never the production project. ⚠️ **HouseMate — open
  question**: Neon Auth is a managed service with no local equivalent, so the
  login journey cannot run fully offline; decide when auth lands between a
  preview Neon branch for e2e and a local auth stand-in.
  Config: `playwright.config.ts` (`tests/e2e/**`, one worker). A `setup` project
  performs **one real OTP login via the mail catcher** (the local stack catches
  email in **Mailpit**, exposed as `INBUCKET_URL`) and saves the session
  (`storageState`); the browser project reuses it so the other journeys stay
  fast. Covered paths: login (happy via mail catcher + invalid-code + the proxy
  redirecting anonymous visitors to `/login`, OWASP **A01/A07**), the **fiche
  lifecycle** (create → attach a photo → archive → still searchable), and **one
  full completion cycle** (an occurrence falls due → tick it → the next one is
  recomputed → tick it retroactively and check the consequence is shown *before*
  validation). Fixtures come from the repository's fictional `seed.sql`.
  - **Two tiers.** The **critical** journeys are tagged `@critical` (login
    happy/invalid/anon-redirect, player lifecycle, one full game). They run
    **per-PR** on **both WebKit and Chromium**, as **parallel matrix jobs**

    ⚠️ **HouseMate — WebKit is the reference engine, not the bonus one.** The
    stated primary use is an installed PWA on an iPhone (SPEC §10, design brief
    §3): Safari's engine *is* the target platform. Boardmate runs WebKit to
    catch what Chromium hides; here a WebKit failure is a production failure. (`E2E critical
    (chromium)` / `(webkit)`) so the second engine adds coverage at **no extra
    wall-clock**; each runs `playwright test --project=<engine> --grep
    @critical`. These gate merges. On top, the **full** suite
    (`yarn test:e2e:full`) runs **every** scenario on both engines in a
    **separate** workflow (`e2e-full.yml`), on **every PR**, on **push to
    `main`** and on `workflow_dispatch`. Public repo → free Actions minutes.
    ⚠️ **HouseMate — it gates merges too** (2026-12-06): Claude merges on its
    own, and the autonomy rules require the full suite green on the branch's
    last commit. A run started by hand never counts as a PR check, so the
    workflow runs on `pull_request` and the ruleset requires it.
  - Scripts: `yarn test:e2e` (Chromium, all tests — local default),
    `yarn test:e2e:full` (all projects, CI), `yarn test:e2e:ui`. New exhaustive
    scenarios are added **untagged** so they run only in the full suite (which
    gates merges too); promote one to `@critical` when it must also run on
    every push, in the faster per-engine jobs.
- **Coverage (`yarn test:coverage`)** — Vitest v8, **unit + integration merged**,
  scoped to `src/lib/**` (`vitest.coverage.config.ts`), uploaded to Codecov. The
  UI (`src/app`) and request-scoped glue (React hooks, SDK client/server
  factories, proxy, env loader, composition root, auth Server Actions/session)
  are **excluded** — they're covered by e2e + Vercel previews, not the
  unit/integration suites. **Target: 100%** on what remains. Genuinely
  untestable-without-fault-injection code is marked, not faked:
  **`/* c8 ignore … */`** on (a) the Realtime `subscribe()` channel glue, (b)
  defensive DB-error guards (`if (error) throw …` on healthy selects/updates),
  and (c) defensive `?? null` / `|| …` fallbacks — each with a one-line reason.
  Never mock the database driver to hit a branch; either trigger it for real
  (constraint violations, not-found) or `c8 ignore` it with justification. Pure
  logic buried in a glue file is **extracted** to its own module so it can be
  unit-tested and measured (e.g. `auth/retry-delay.ts` out of `rate-limit.ts`).
- **Skip**: per-component/snapshot tests, mocking the database driver,
  perf/load, visual-regression (Vercel preview + occasional screenshot suffices).

## 12. Dates & times

**Stored in UTC, always shown in the reader's local time.** An instant is one
point on the timeline; the calendar it is read on is the reader's, not the
server's.

- **Storing**: `timestamptz` columns, written as `new Date().toISOString()`.
  Never store a wall-clock string, never store a local offset.
- **Showing**: format in the browser — `toLocaleString`/`toLocaleDateString` or
  an `Intl.DateTimeFormat`, in `"fr-FR"`. **Never** derive a displayed date from
  `toISOString()` or `getUTC*()`: that prints the UTC day, so a task completed at
  1 a.m. in Paris shows up as the day before.
- **Filing under a day** (date filters, per-day counts, chart buckets):
  `localDay(instant)` in `src/lib/domain/time.ts`, which reads the local
  calendar. `<input type="date">` gives a **local** day, so both sides of a
  comparison must be local ones.
- **Reading a day back into an instant**: parse it as local (`new
  Date("2026-07-28T12:00:00")`, no `Z`) and store the ISO string. Midday, not
  midnight — an offset can then never push it onto the neighbouring day.
- **Formatting stays client-side.** The server runs in UTC (Vercel), so a date
  formatted during SSR would be the UTC one for one paint, then flip on
  hydration. Timestamps therefore live in `"use client"` components fed by the
  hooks, never rendered from a Server Component.

---

### Changelog of conventions

> Boardmate's own decision log is **not** reproduced here: those were taken for
> that project. Only the conventions above are inherited. HouseMate's log starts
> fresh below.

- _2026-09-14_ — Initial version, inherited from Boardmate (same stack, same
  toolchain) so that both projects share one mental model.
- _2026-09-14_ — ⚠️ **Accessibility is in scope** here, reversing Boardmate's
  call (§7). Driven by the spec and the design brief: measured colour-blind
  validation, table view for every frieze, 44 px touch targets.
- _2026-09-14_ — Everything ships through PRs (§8). No GitHub remote yet, so
  branches accumulate unmerged until it exists; only the initial commit is on
  `main`.
- _2026-09-14_ — ⚠️ **WebKit is the reference e2e engine** (§11), reversing
  Boardmate's ordering: the primary platform is an iPhone PWA.
- _2026-09-14_ — ⚠️ **The attachments bucket is private** (§11), unlike
  Boardmate's public-read `logos`: it holds invoices and serial numbers.
- _2026-09-14_ — `src/lib/domain` is **pure** and holds the recurrence engine,
  which runs both in the browser (offline completion recomputes its own series)
  and on the server. Written once, tested once — this is what forced a single
  language across the stack.
- _2026-09-27_ — ⚠️ **Neon + Cloudflare R2 + Workers instead of Supabase** (§4):
  Supabase's two free projects are Boardmate's, and the budget is 5–10 €/month
  for every tool. Decided after a measured trial (RLS, code sign-in, allow-list
  webhook failing closed, sessions across branches, EU-jurisdiction R2).
- _2026-09-27_ — Previews: one Neon branch per PR from `seed`, at most **9
  remote branches** besides `main`, functions in `fra1` (§10).
- _2026-09-28_ — Domain: `house-mate.app` for the first year, production on
  `www`; previews at
  `pr-<n>.preview.house-mate.app`, cookie scoped to that sub-level only (§10).
- _2026-12-06_ — ⚠️ **Claude merges** under the owner's autonomy rules (§8):
  the ruleset needs no approval, but `.github/CODEOWNERS` keeps his review on
  what always needs his agreement (schema and rights, auth, attachments,
  CI/CD, configuration). PR titles in English, descriptions end with a « Plan
  de test ». The **full e2e suite** now runs on every PR and gates merges
  (§11).
- _2026-12-07_ — ⚠️ **An empty fiche can be deleted** (§11, owner decision):
  one button on the fiche — « Supprimer » when nothing hangs from it,
  « Archiver » otherwise. The foreign keys, not the app, decide what
  « empty » means.
- _2026-12-08_ — ⚠️ **The owner reviews CI/CD only** (§8): `CODEOWNERS`
  drops migrations, rights, auth and data access; Claude merges them once
  checked. Destructive migrations, production data deletion, secrets and the
  ruleset still need his agreement.
- _2026-12-15_ — `CONVENTIONS.md` keeps the rules alone; the reasons and
  this log move here, out of Claude's context (owner, to save tokens).
  Captures before a merge only when the owner asked to see the change.
- _2026-12-15_ — Comments are written in **English** (owner), even though
  identifiers are French. Existing French comments are not rewritten in bulk.
  Review: one pass; if it leads to fixes, a second pass limited to the
  surface those fixes touched.
- _2026-12-15_ — Comments rule refined (owner): every file a change touches
  gets all its French comments translated in that change; the untouched rest
  is translated in one sweep around 2027-01-15.
- _2026-12-28_ — ⚠️ **The server removes a photo's metadata** (§4, owner):
  the browser's canvas re-encoding was the only cleaning, so a direct call to
  the API stored the GPS position of the home. `confirmerEnvoi` now reads the
  received photo, rewrites its container without GPS, EXIF, XMP, IPTC,
  comments, thumbnails or trailing data (no re-encoding, no dependency, no
  loss) and stores only the cleaned bytes; a photo it cannot read is refused.
  The EXIF orientation is written back alone so the photo is not displayed
  sideways. A PDF keeps its storage-side copy and its metadata.
- _2026-12-29_ — ⚠️ **`.github/` leaves `CODEOWNERS`** (§8, owner):
  workflows and composite actions no longer wait for his review, so that
  action updates merge without him. The list itself stays guarded.
- _2026-12-30_ — ⚠️ **Production deploys on releases only** (§10, owner), no
  longer on every merge: fewer pages left open on an old version. The weather
  collector and the migrations follow, Dependabot's production updates become
  `fix(deps)` so that they cut a release, and Claude merges the release PR
  (`.release-please-manifest.json` leaves `CODEOWNERS`).
