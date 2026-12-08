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

## Hard Rules

1. **No Next.js, ESLint, Prettier, Socket.IO, ElectricSQL, or TanStack DB.** Use Vite + TanStack Router/Query/Form/Table, Oxlint + Oxfmt + Knip, and Effect v4 RPC/SSE streams.
2. **All domain logic lives in `packages/core` using Effect v4.** Web apps and HTTP handlers stay thin.
3. **Never duplicate UI primitives inside `apps/*`.** Shared UI belongs in `packages/ui`.
4. **Never commit private reference files** (`domus-re/`, `.private/`, `reference/`). They are gitignored and must never enter version control or public docs.
5. **Checks run on GitHub Actions PRs:** run `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm build` before pushing.
