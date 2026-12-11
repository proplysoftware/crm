# Proply — Agent Rules

Follow the repo boundaries strictly. Do not invent new top-level folders, frameworks, or parallel UI/data libraries.

## Workspace Layout

- `apps/agency` — Agency staff desk (React + Vite + TanStack Router)
- `apps/contractor` — Contractor portal (React + Vite + TanStack Router)
- `apps/resident` — Tenant & landlord portals + tokenized links (React + Vite + TanStack Router)
- `apps/api` — Standalone Effect v4 API + Better Auth + realtime event stream
- `apps/worker` — Effect v4 durable workflows, queues, and scheduled jobs
- `apps/website` — Astro marketing site
- `apps/docs` — Astro Starlight documentation
- `packages/core` — Effect v4 domain services, business rules, policies, EventBus
- `packages/contracts` — Shared Effect Schemas, RPC/HttpApi contracts, DomainEvents
- `packages/db` — Drizzle ORM schema, relations, migrations, and Effect `Database` layer
- `packages/auth` — Better Auth config, React client, and Effect `Auth` service
- `packages/ui` — Shared `devl.dev` + Base UI + Tailwind v4 components
- `packages/client` — Shared TanStack Query client, RPC client, and realtime invalidation hooks
- `packages/storage` — S3-compatible object storage adapter
- `packages/observability` — Opt-in OpenTelemetry helpers
- `tools/oxlint/anti-slop` — Custom Oxlint anti-slop JS plugin rules
- `docs/plan` — Phase-by-phase engineering plans

## Domain Reference

When you need to understand how UK estate agencies work (sales progression, lettings, tenancies, landlord and tenant accounts, diary, portals), read `docs/domus-re` before guessing.

- It is a behavioural study of another agency system. Start with `docs/domus-re/README.md`, then the module spec in `docs/domus-re/spec/` (e.g. `sales.md`, `letting.md`, `properties.md`).
- Coverage is uneven. The README lists which specs are complete or partial. Treat rules as observed once, not confirmed.
- Use it to learn the domain: stages, statuses, workflows, fields. Do not copy its branding, names, or UI text into Proply.
- It is local and gitignored. Never commit it, quote it in PRs or issues, or run its probe scripts.

## Hard Rules

1. **Stack boundaries.** No Next.js, ESLint, Prettier, Socket.IO, ElectricSQL, or TanStack DB. Use Vite + TanStack Router/Query/Form/Table, Oxlint + Oxfmt + Knip, Drizzle, and Effect v4.
2. **Domain logic lives in `packages/core`.** HTTP handlers, workers, and web apps stay thin.
3. **Web apps never import server packages.** `apps/agency`, `apps/contractor`, and `apps/resident` import only `@proply/ui`, `@proply/client`, `@proply/contracts`, and client auth — never `@proply/db`, `@proply/core`, or `@proply/storage`.
4. **`packages/ui` is the single source of truth for UI.** Use shared `devl.dev` + Base UI components only. No bespoke components in `apps/*`; implement new variants in `packages/ui`, not at the call site.
   Install devl items with the shadcn CLI and keep their source as published. Do not edit devl code unless explicitly asked; customise through props at the call site.
5. **No code comments.** Never add comments to new or edited code.
6. **No coauthoring commits.** Never add a `Co-Authored-By` trailer.
7. **One `.env` at the repo root.** Never add per-package `.env` files. Document every variable in `.env.example`.
8. **Optional self-hoster integrations never throw.** A missing key (S3, email, telemetry, etc.) disables that capability cleanly.
9. **Parse at the boundary.** Never pass `Record<string, unknown>` around. Decode untyped inputs (JSONB, webhooks, external APIs, RPC) once with Effect `Schema` in `packages/contracts`, derive types from the schema, and fail with typed errors.
10. **Centralize tunable constants.** Group timeouts, limits, and thresholds by concern in one `as const` config module per area using shared base units (`MINUTE_MS`). No inline magic numbers.
11. **Design boundaries first.** Before writing cross-package code, settle caller usage, types, and module shape first.
12. **Check blast radius.** Before changing shared code in `packages/*`, inspect all callers and prove safety by running checks or tests — never assert it.
13. **Test first for bug fixes.** When fixing a bug with a fast local test path, write the failing test first, then the fix.
14. **Enforce in code, not prose.** Fix recurring mistakes at the highest layer that works (architecture → types → lint → tests → docs last). Delete prose rules once types or lint enforce them.
15. **Less is more.** Keep UI copy, docs, PRs, and replies plain and concise. Remove filler, AI tells, and unnecessary subheadings.
16. **No inline bullet/middot separators.** Never concatenate fields or metadata with middot (`·`) or bullet (`•`) characters (e.g. `APP-3041 · email · phone`). Render distinct values with layout gaps, badges, labels, columns, or separate lines. Enforced by `anti-slop/no-bullet-separators`.
17. **Never commit private files** (`.private/`, `reference/`).
18. **Verify before pushing:** `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build`.

## Issue Reporting

End every work reply with `## Issues`. Do not bury problems in prose.

- Use short, active, present-tense sentences. State the effect, not just the cause. No hedging (`may`, `might`, `possibly`).
- Start each item with `BROKEN` (failing now), `RISK` (fails later), `NOT DONE` (unbuilt), or `UNKNOWN` (uninvestigated).
- One line for the problem, one line for `Fix:`. Add `I caused this.` on the fix line if you introduced it.
- For any `NOT DONE` item you cannot finish in the current run, open a GitHub issue (check for an existing duplicate first) with enough context for someone else to pick it up, and reference its issue ID (`#<number>`) on the `Fix:` line. If GitHub issue creation fails or is unavailable, state why on the `Fix:` line.
- If there are none, write `None.`

Example:

1. RISK — An abandoned sweep leaks its promise. Memory grows until restart.
   Fix: not done. Needs cancellation in `receive()`. I caused this.
2. NOT DONE — Properties list uses local in-memory state instead of Effect RPC.
   Fix: tracked in #42. Wire to `PropertyService` once `P1-PROP-01..02` land.
