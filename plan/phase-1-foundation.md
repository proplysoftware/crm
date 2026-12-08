# Phase 1 — Foundation, Core Platform & Agency App Shell

Detailed breakdown for **Wave 1A (`P1-FND-*`)** and **Wave 1B Shell (`P1-SHL-*`)**. Every item below is a concrete, independently testable task.

---

## Wave 1A — Platform, Tenancy, RBAC, RPC & Realtime (`P1-FND`)

### `P1-FND-01` Organisation, Branches, Portfolios & Legal Entities Schema

- **Packages:** `packages/db`
- **Tables & columns:**
  - `organisation_settings`: singleton config row (`company_name`, `registered_address`, `vat_registered`, `vat_number`, `default_vat_rate_bps`, `default_currency`, `invoice_prefix`, `next_invoice_number`, `statement_prefix`, `next_statement_number`, `timezone` default `Europe/London`).
  - `branches`: `id`, `name`, `code`, `address_line_1`, `address_line_2`, `town`, `county`, `postcode`, `phone`, `email`, `is_head_office`, `archived_at`, timestamps.
  - `portfolios`: `id`, `name`, `branch_id`, `description`, `archived_at`, timestamps.
  - `legal_entities`: `id`, `name`, `company_number`, `vat_number`, `bank_account_name`, `sort_code`, `account_number`, timestamps.
  - `memberships`: `id`, `user_id` (FK → Better Auth `user`), `role` (`admin | manager | negotiator | accounts | property_manager | readonly`), `default_branch_id`, `branch_scope_ids` (`uuid[]`), `portfolio_scope_ids` (`uuid[]`), `approval_limit_pence` (bigint nullable), `active` (boolean), timestamps.
- **Extensions & indexes:** enable `pg_trgm` in initial migration for fuzzy search across the app.
- **Acceptance:** `pnpm db:generate` produces clean SQL; `pnpm db:migrate` runs cleanly against fresh Postgres 17.

### `P1-FND-02` Audit Trail & Transactional Outbox Schema + Effect Services

- **Packages:** `packages/db`, `packages/core`
- **Tables:**
  - `audit_events`: `id`, `occurred_at`, `actor_user_id`, `branch_id`, `entity_type`, `entity_id`, `action`, `summary`, `before_json`, `after_json`, `ip_address`, `request_id`.
  - `outbox_events`: `id`, `topic`, `payload_json`, `created_at`, `published_at`, `attempts`, `last_error`.
- **Services:**
  - `AuditService`: `record(tx, entry)` helper callable inside any Drizzle transaction so business mutations and audit rows commit atomically.
  - `OutboxService`: `enqueue(tx, domainEvent)` + Postgres `pg_notify('proply_events', payload)` trigger/helper.
- **Acceptance:** Unit/integration tests verify atomic commit/rollback of audit + outbox records.

### `P1-FND-03` Effect v4 Policy Engine (RBAC, Branch Scope & Approval Limits)

- **Packages:** `packages/auth`, `packages/core`
- **Deliverables:**
  - Resolve Better Auth session → `Actor` (`userId`, `role`, `branchIds`, `portfolioIds`, `approvalLimitPence`).
  - Policy combinators: `requireSession`, `requireRole(roles)`, `requireBranchAccess(branchId)`, `requirePortfolioAccess(portfolioId)`, `requireApprovalLimit(amountPence)`.
  - Typed errors in `@proply/contracts`: `Unauthorized`, `Forbidden`, `NotFound`, `ValidationError`, `ConflictError`.
- **Acceptance:** Effect unit tests covering every role × branch × approval-limit boundary.

### `P1-FND-04` Effect v4 RPC Router & Better Auth Session Middleware in `apps/api`

- **Packages:** `packages/contracts`, `apps/api`
- **Deliverables:**
  - Mount typed Effect v4 RPC endpoint (`/rpc`) alongside Better Auth (`/api/auth/*`), health (`/health`), and SSE (`/events`).
  - CORS configuration reading `PROPLY_TRUSTED_ORIGINS` with `Access-Control-Allow-Credentials: true` so `apps/agency`, `apps/contractor`, and `apps/resident` call `apps/api` directly without any frontend proxy.
  - Session middleware extracting Better Auth cookies on every RPC call and `/events` stream connection.
  - `system.me` and `org.listBranches` initial RPC procedures for verifying auth + RPC end-to-end.
- **Acceptance:** Authenticated RPC call returns `Actor` + branches; unauthenticated call returns typed `Unauthorized`.

### `P1-FND-05` PostgreSQL `LISTEN/NOTIFY` Realtime Bridge

- **Packages:** `packages/core`, `apps/api`
- **Deliverables:**
  - Dedicated `pg` listener client in `apps/api` listening on `proply_events` channel and publishing validated `DomainEvent` payloads into `EventBus`.
  - Per-connection authorization filter on `/events` so clients only receive events for branches/entities their `Actor` is permitted to see.
  - Heartbeat keepalive every 25s + clean disconnect teardown.
- **Acceptance:** Inserting/updating a record via RPC emits an SSE event to subscribed browser tabs within <250ms.

### `P1-FND-06` Local Development Seed & Setup Script

- **Packages:** `packages/db`
- **Deliverables:**
  - Idempotent `pnpm db:seed` script creating default organisation settings, 2 branches (`Head Office`, `City Centre`), default property types (`Detached`, `Semi-Detached`, `Terraced`, `Flat / Apartment`, `Bungalow`, `Studio`, `HMO`, `Commercial`), default letting products, and dev staff accounts.

---

## Wave 1B — Agency App Shell, Auth UI & Shared UI Patterns (`P1-SHL`)

### `P1-SHL-01` Typed RPC Client & Auth Context (`packages/client`)

- **Packages:** `packages/client`
- **Deliverables:**
  - Typed `proplyClient` calling `VITE_API_ORIGIN/rpc` with `credentials: "include"`.
  - Auth hooks wrapping `@proply/auth/client` pointed at `VITE_API_ORIGIN`.
  - `ProplyProvider` combining `QueryClientProvider`, `useRealtimeInvalidation`, and `ToastProvider`.

### `P1-SHL-02` Sign-In, Sign-Up & First-Run Organisation Setup Screens

- **Apps:** `apps/agency`
- **Screens:**
  - `/sign-in`: Email + password form (`@tanstack/react-form`), validation errors, redirect to `returnUrl` or `/`.
  - `/sign-up`: Initial owner registration (gated when org already exists unless invited).
  - `/setup`: First-run wizard when `organisation_settings` is uninitialized (company name, head office branch address, VAT registration toggle, default currency).
  - Route `beforeLoad` auth guard redirecting unauthenticated visits to `/sign-in`.

### `P1-SHL-03` Agency Workspace Shell, Navigation Sidebar & Branch Switcher

- **Apps:** `apps/agency`, `packages/ui`
- **Deliverables:**
  - Persistent sidebar navigation grouped by domain: **Home / Today**, **Sales** (Properties, Applicants, Offers, Property Sales), **Lettings** (Properties, Applicants, Applications, Tenancies, Tenants, Landlords, Issues), **Contacts** (Customers, Business Contacts, Enquiries), **Diary** (Day, Week, Branch Day, Follow-Ups, Tasks), **Accounts** (Dashboard, Rent Demands, Unpaid Invoices, Statements, Bank), **Documents** (Templates, Vault, Envelopes), **Compliance**, **Reports**, **Admin / Settings**.
  - Top bar: Active Branch selector (`All Branches` or specific branch persisted in URL/local storage), Global Quick Search trigger (`Cmd+K`), Realtime connection indicator dot, Quick Create (`+`) menu (Add Customer, Add Property, Add Viewing, Add Task, Report Issue), User account menu + Sign out.

### `P1-SHL-04` Global Command Palette Search (`Cmd+K`)

- **Packages:** `packages/contracts`, `packages/core`, `apps/api`, `apps/agency`
- **Deliverables:**
  - Unified `search.global(term, includeArchived)` RPC querying Properties (address/postcode/ref), Customers (name/email/phone), Business Contacts, and Tenancies via `pg_trgm` similarity + prefix indexes.
  - Keyboard-navigable `Cmd+K` dialog jumping straight to record summary pages, with "Include archived" toggle.

### `P1-SHL-05` Shared Operational UI Patterns (`packages/ui`)

- **Packages:** `packages/ui`
- **Deliverables:**
  - Reusable `DataTable` built on `@tanstack/react-table` + `@proply/ui/components/table` (server-side sorting, pagination `"1–50 of N"`, row selection checkboxes, empty/loading/error states).
  - `RecordShell` (sticky record header, status badge, primary action buttons, tab bar).
  - `ActivityFeed` + `QuickNoteComposer` (shared across Property, Customer, Tenancy, Offer, Sale).
  - `MoneyInput` (pence integer conversion, strips `£` and `,`) and `UkDateInput` (`dd/mm/yyyy` with calendar popover).
  - `ConfirmDialog` for destructive / state-changing actions (Archive, Cancel, Terminate, Delete).
