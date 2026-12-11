# Proply

Self-hosted UK property management platform for estate agents, letting agents, and property managers.

## Stack

- **Data:** PostgreSQL + Drizzle ORM (`@proply/db`)
- **Domain & API:** Effect v4 + Better Auth (`@proply/core`, `@proply/contracts`, `@proply/api`, `@proply/worker`)
- **Frontend:** React + Vite + TanStack Router / Query / Form / Table + `devl.dev` / Base UI + Tailwind v4 (`@proply/agency`, `@proply/contractor`, `@proply/resident`)
- **Realtime:** Effect v4 streams + PostgreSQL `LISTEN/NOTIFY` + TanStack Query
- **Tooling:** Turborepo, pnpm, Oxlint, Oxfmt, Knip, GitHub Actions

## Quick Start

```sh
pnpm install
cp .env.example .env      # set BETTER_AUTH_SECRET (openssl rand -base64 32)
docker compose up -d      # Postgres on localhost:5433
pnpm db:migrate
pnpm dev
```

For optional viewing lockbox storage, set `VIEWING_LOCKBOX_KEY` in the root `.env` to a separate value from `openssl rand -base64 32`. Keep this key with your deployment secrets. Losing it makes stored codes unreadable.

## License

Licensed under the **Elastic License 2.0 (ELv2)** — see [LICENSE](./LICENSE).
