# Proply Architecture

Proply is a self-hosted UK property management platform built as a modular monorepo around strict primitives:

1. **PostgreSQL** — Authoritative relational data store (ACID transactions, double-entry financial ledger, `pg_trgm` + full-text search, `LISTEN/NOTIFY`, transactional outbox).
2. **Drizzle ORM** (`@proply/db`) — Typed relational schema, queries, and SQL migrations.
3. **Effect v4** (`@proply/core`, `@proply/contracts`) — All domain logic, typed errors, validation, RBAC/record policies, RPC/HttpApi contracts, and durable workflows.
4. **Standalone API & Worker** (`@proply/api`, `@proply/worker`) — Thin Node.js runtime adapters over `@proply/core` (including Better Auth and SSE/RPC realtime streams).
5. **Stakeholder Web Apps** (`@proply/agency`, `@proply/contractor`, `@proply/resident`) — Static React + Vite + TanStack Router SPAs sharing `@proply/ui` (`devl.dev` + Base UI + Tailwind v4) and `@proply/client`.
6. **Marketing & Docs** (`@proply/website`, `@proply/docs`) — Astro + Astro Starlight.

## Realtime Model

- Mutations commit to PostgreSQL inside Effect services and emit typed `DomainEvent` records (`@proply/contracts/events`).
- `@proply/api` streams authorized events to clients via Effect streams / SSE.
- Clients subscribe through `@proply/client/realtime` and invalidate/update TanStack Query caches automatically.

## Tenancy Model

- Single-organisation per installation.
- Supports multiple branches, portfolios, teams, and legal entities within an installation.

## License

Elastic License 2.0 (ELv2): anyone may use, modify, and self-host Proply for their own agency, but may not offer Proply as a hosted or managed service to third parties.
