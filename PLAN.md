# Proply — Master Project Plan (Index)

This is the master execution plan for **Proply**, broken down into **91 granular, screen-by-screen and service-by-service engineering tasks** across 5 phases so nothing is left ambiguous and agents can execute in clean parallel waves.

## Architecture Invariants

1. **PostgreSQL + Drizzle ORM (`@proply/db`):** Authoritative source of truth — ACID transactions, integer-pence monetary arithmetic, double-entry ledger, `pg_trgm` fuzzy search, `LISTEN/NOTIFY` + transactional outbox.
2. **Effect v4 (`@proply/core`, `@proply/contracts`):** All domain logic, state machines, validation, RBAC/branch/approval policies, RPC/HttpApi contracts, and durable workflows.
3. **Separate `properties` from `listings`:** Physical properties persist independently of Sale/Letting listings and Tenancies so marketing changes never destroy history.
4. **Realtime without extra sync engines:** Effect commit → Postgres `LISTEN/NOTIFY` → `@proply/api` SSE/RPC stream → `@proply/client` TanStack Query invalidation.
5. **Single-org per installation:** Multi-branch, multi-portfolio, multi-team, and multi-legal-entity from Day 1.
6. **License:** Elastic License 2.0 (`LICENSE`).

---

## Plan Modules

| Phase       | Module File                                                                                            | Task IDs                                                                                | Tasks | Focus                                                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0**       | _(PR #2 — complete)_                                                                                   | —                                                                                       | —     | Monorepo scaffold, `@proply/*`, Vite apps, Effect v4 API/worker, Astro, Oxlint/Oxfmt/Knip, CI, ELv2                                                                                                                         |
| **1A / 1B** | [docs/plan/phase-1-foundation.md](./docs/plan/phase-1-foundation.md)                                   | `P1-FND-01..06`, `P1-SHL-01..05`                                                        | 11    | Org/Branches/Portfolios/Legal Entities, RBAC, Audit/Outbox, Effect RPC, `LISTEN/NOTIFY`, Seed, Agency Shell, Auth UI, `Cmd+K` Search, Shared UI Patterns                                                                    |
| **1B**      | [docs/plan/phase-1-contacts.md](./docs/plan/phase-1-contacts.md)                                       | `P1-CON-01..09`                                                                         | 9     | Customers, Business Contacts (Contractors/Solicitors), Buying/Renting Requirements, Matching Engine & Send, Enquiries Inbox, Areas/Sources/Match Options                                                                    |
| **1B**      | [docs/plan/phase-1-properties.md](./docs/plan/phase-1-properties.md)                                   | `P1-PROP-01..10`                                                                        | 10    | Properties & Listings schema, UK Address & Material Info screen, Rooms by Floor, Photo Multi-Upload & Drag-and-Drop Reorder, Floorplans/Brochures/EPC Graph, Map Pin Override, Board Status, Lists, Change History          |
| **1C**      | [docs/plan/phase-1-lettings.md](./docs/plan/phase-1-lettings.md)                                       | `P1-LET-01..09`                                                                         | 9     | Tenancy Applications & Conversion, Direct Tenancies, Activate/Cancel/Terminate Guards, Tenants & Guarantors, Renewals, Deposits/TDP, Property Issues Queue & Detail, Letting Reminders & Products                           |
| **1C**      | [docs/plan/phase-1-diary.md](./docs/plan/phase-1-diary.md)                                             | `P1-DRY-01..08`                                                                         | 8     | Diary Events & Pickers, Confirmation & Outcomes, Personal Day/Week & Branch Day Calendars, `.ics` Feed, Follow-Ups Queue, Tasks across All Records, Home "Today" Dashboard                                                  |
| **2**       | [docs/plan/phase-2-accounting.md](./docs/plan/phase-2-accounting.md)                                   | `P2-ACC-01..14`                                                                         | 14    | Double-Entry Ledger Core, VAT Engine, Rent Demands Due & Bulk Confirm, Tenant Invoices & 4-Step Payment Allocation, TDP Payouts, Landlord Statements, Contractor Invoices & BACS Run, Client Bank & Reconciliation          |
| **2**       | [docs/plan/phase-2-documents.md](./docs/plan/phase-2-documents.md)                                     | `P2-DOC-01..06`                                                                         | 6     | Template Groups, Rich Merge-Field Editor & Print Preview, Document Generation, Hosted PDF Vault, Encrypted Public Links, In-House E-Signing Envelopes                                                                       |
| **3**       | [docs/plan/phase-3-portals-compliance-sales.md](./docs/plan/phase-3-portals-compliance-sales.md)       | `P3-CTR-01..04`, `P3-RES-01..04`, `P3-CMP-01..03`, `P3-SLS-01..02`                      | 13    | Contractor Portal (`apps/contractor`), Tenant & Landlord Portals + Tokenized Links + 3-Way Chat (`apps/resident`), UK Compliance & Inspections, Sales Progression (Offers, Solicitors, Chain, Pipeline)                     |
| **4 & 5**   | [docs/plan/phase-4-5-admin-integrations-mobile.md](./docs/plan/phase-4-5-admin-integrations-mobile.md) | `P4-ADM-01..02`, `P4-RPT-01`, `P4-INT-01..04`, `P5-MOB-01..02`, `P5-DSK-01`, `P5-AI-01` | 11    | Admin Settings/Permissions/Audit/Retention, Analytics & CSV Exports, Rightmove/Zoopla/OTM Feeds & Website API, Email/SMS/Bounce, Land Registry/AML/TDP APIs, Webhooks, Native iOS/Android, Desktop Wrapper, Optional MCP/AI |

---

## Execution Waves & Parallel Coordination Protocol

Each wave runs in **isolated git worktrees** branched from `main` (one PR per workstream/task group, green GitHub Actions CI required before merge):

```text
Phase 0 (PR #2 merged to main)
  └─▶ Wave 1A: P1-FND-01..06 (1 worktree — Foundation DB, RBAC, Audit, RPC, Realtime)
        └─▶ Wave 1B (4 parallel worktrees):
              ├── P1-SHL-01..05 (Agency App Shell, Auth UI, Cmd+K, Shared UI)
              ├── P1-CON-01..09 (Contacts, Applicants & Matching)
              └── P1-PROP-01..10 (Properties, Address, Rooms, Photos/Media, Map)
                    └─▶ Wave 1C (2 parallel worktrees):
                          ├── P1-LET-01..09 (Applications, Tenancies, Deposits, Issues)
                          └── P1-DRY-01..08 (Diary, Follow-Ups, Tasks, Today Dashboard)
                                └─▶ Phase 2 → Phase 3 → Phase 4 → Phase 5
```

### Guardrails for Agents Executing Tasks

1. Read `AGENTS.md`, `ARCHITECTURE.md`, and the specific `docs/plan/phase-*.md` section for your task IDs before writing code.
2. Never add unapproved dependencies (no Next.js, ESLint, Prettier, Socket.IO, ElectricSQL, TanStack DB).
3. Every DB schema change must include a Drizzle migration (`pnpm db:generate`) and Effect service integration tests.
4. Every PR must pass `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm build` in GitHub Actions CI.
