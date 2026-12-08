# Proply — End-to-End Project Plan

This document is the canonical roadmap and execution plan for **Proply** from initial scaffold to full UK estate agency, letting agency, and property management platform.

Every issue is scoped as a clean vertical or foundational slice so work can be coordinated in parallel waves (one branch / PR per issue, verified by GitHub Actions CI).

---

## Core Design Principles (Non-Negotiable)

1. **PostgreSQL is the source of truth:** ACID transactions, foreign keys, `pg_trgm` + full-text search, exact integer minor-unit monetary arithmetic (pence), and a proper double-entry client accounting ledger.
2. **Effect v4 owns all business logic:** Typed domain services, state machines, validation (`Effect Schema`), RBAC/record/branch policies, RPC/HttpApi contracts, and durable workflows live in `packages/core` and `packages/contracts`.
3. **Separate `properties` from `listings`:** A property is a permanent physical asset; sale listings, letting listings, and tenancies attach to it independently so switching or running sales + lettings never destroys history.
4. **Realtime without extra sync servers:** Mutations commit to Postgres and emit typed `DomainEvent` records via `LISTEN/NOTIFY` / outbox → `@proply/api` streams them → `@proply/client` invalidates/patches TanStack Query caches.
5. **Single-org per installation:** Multi-branch, multi-portfolio, multi-team, and multi-legal-entity support built into the core schema from Phase 1.

---

## Phase 0 — Architecture Scaffold ✅ (PR #2)

- Monorepo with `@proply/*` scope, Turborepo, pnpm, Node 22.
- `apps/api`, `apps/worker`, `apps/agency`, `apps/contractor`, `apps/resident`, `apps/website`, `apps/docs`.
- `packages/core`, `packages/contracts`, `packages/db`, `packages/auth`, `packages/ui`, `packages/client`, `packages/storage`, `packages/observability`, `packages/typescript-config`.
- Oxlint, Oxfmt, Knip, GitHub Actions CI, Elastic License 2.0 (`LICENSE`), `ARCHITECTURE.md`, `AGENTS.md`.

---

## Phase 1 — Foundation & Core Lettings CRM

Goal: A working, realtime, multi-branch UK lettings & property CRM with full auth, contacts, properties, applicant matching, tenancies, repairs intake, and diary/tasks.

### Wave 1A — Sequential Base _(lands first)_

- **`P1-01` Org, Branches, Portfolios, RBAC & Audit Foundation**
  - **Scope:** `packages/db`, `packages/auth`, `packages/core`, `packages/contracts`, `apps/api`
  - **Deliverables:**
    - Tables & migrations: `organisation_settings` (VAT config, invoice/statement numbering sequences, defaults), `branches`, `portfolios`, `legal_entities`, `memberships` (roles + branch scopes + approval limits), `audit_events`, `outbox_events`.
    - Effect policy guards: `requireRole`, `requireBranchAccess`, `requireApprovalLimit`.
    - Audit trail writer + Postgres `LISTEN/NOTIFY` → `EventBus` bridge in `apps/api`.
    - Effect v4 RPC router + Better Auth session middleware + typed error mapping in `apps/api`.
    - Seed script for local dev (default org, 2 branches, admin/negotiator/accounts users).

### Wave 1B — Parallel Fan-out _(3 worktrees after `P1-01` merges)_

- **`P1-02` Contacts, Parties, Applicants & Matching Engine**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`, `apps/agency`
  - **Deliverables:**
    - Unified `parties` / `customers` table + separate business `contacts` (contractors, solicitors, insurers) + derived roles (landlord, vendor, tenant, guarantor, applicant).
    - Independent buying & renting requirement blocks (`areas`, `sources`, `match_options`).
    - Matching predicate & match lifecycle (`new`, `sent`, `viewed`, `dismissed`), active/inactive applicants, archive/restore, notes, activity timeline, `pg_trgm` global search.
    - Full UI in `apps/agency`: Customers list, Applicants list, Landlords/Vendors lists, Customer detail tabs (Summary, Activity, Matches, Notes).

- **`P1-03` Properties, Units, Listings & Media Vault**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `packages/storage`, `apps/api`, `apps/agency`
  - **Deliverables:**
    - Tables: `properties`, `units` / `rooms`, `property_types`, `listings` (sale/letting market state & status state machines), `property_media` (photos with drag-and-drop sort order, floorplans, PDF brochures via `@proply/storage` presigned URLs), `coordinates`, `notes`.
    - Archive/restore rules (archiving removes from market & matching without deleting history).
    - Full UI in `apps/agency`: Sales & Letting property lists, Property detail tabs (Summary, Activity, Rooms, Media, Notes), create/edit forms.

- **`P1-04` Agency App Shell, Auth UI & Realtime Provider**
  - **Scope:** `packages/client`, `packages/ui`, `apps/agency`
  - **Deliverables:**
    - Sign-in, sign-up, sign-out, session guard, and first-run org/branch setup wizard.
    - Responsive workspace shell in `apps/agency` (sidebar navigation, top bar, branch switcher, command palette search `Cmd+K`, toast notifications).
    - `useRealtimeInvalidation` mounted at app root with connection status indicator.
    - Shared table, filter bar, detail sheet, and form patterns in `packages/ui`.

### Wave 1C — Parallel Fan-out _(2 worktrees after Wave 1B merges)_

- **`P1-05` Lettings, Applications, Tenancies & Property Issues**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`, `apps/agency`
  - **Deliverables:**
    - Tables: `tenancy_applications`, `tenancies` (state machine: draft → pending → active → periodic → notice → ended/archived), `tenancy_parties` (tenants + guarantors), `deposits` (TDP scheme tracking), `letting_products` / fee rules, `property_issues` (repairs intake, priority/category, status lifecycle, contractor assignment).
    - Workflows: Application → Tenancy conversion, Direct tenancy creation, Renewal & Extension, Property Issue triage & resolution.
    - Full UI in `apps/agency`: Applications list, Tenancies list & detail tabs, Tenants directory, Property Issues queue.

- **`P1-06` Diary, Viewings, Valuations, Follow-ups & Tasks**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`, `apps/agency`
  - **Deliverables:**
    - Tables: `diary_events` (viewings, valuations, inspections, appointments; status, outcome, follow-up flag, attendees, linked property/party/tenancy) and `tasks` (due date, assignee, completion state, linked record).
    - Full UI in `apps/agency`: Personal Day/Week diary, Branch Day diary (multi-user columns), Follow-ups queue, Tasks list, Dashboard "Today" cards, and Diary/Tasks tabs on Property, Customer, and Tenancy records.

---

## Phase 2 — Client Accounting, Double-Entry Ledger & Documents

Goal: Production-grade UK client accounting (ARLA/Propertymark-aligned) + template-driven document generation & vault.

### Wave 2A — Core Ledger & Document Infrastructure

- **`P2-01` Double-Entry Client Accounting Ledger Core**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`
  - **Deliverables:**
    - Chart of accounts (Client Bank, Tenant Receivables, Landlord Payables, Agency Commission/Fees, VAT Control, Deposit Holding, Contractor Payables).
    - Immutable `journal_entries` & `journal_lines` (integer pence, balanced-entry DB constraint, idempotency keys, reversal-only corrections — never mutate posted entries).
    - VAT calculation engine (standard/exempt/zero-rated per fee/product).

- **`P2-02` Documents, Merge Templates & Hosted File Vault**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `packages/storage`, `apps/api`, `apps/agency`
  - **Deliverables:**
    - `template_groups`, `templates` (HTML/rich template editor with typed merge fields for Customer, Property, Tenancy, Offer, Sale), `documents` (generated + uploaded hosted PDFs/files), print preview & PDF rendering.
    - Encrypted tokenized public document view & PDF download links.
    - Documents tabs across Property, Customer, Tenancy, Offer, and Sale records.

### Wave 2B — Accounting Workflows _(parallel after `P2-01` merges)_

- **`P2-03` Tenant Billing: Rent Demands, Receipts, Allocations & Deposits**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`, `apps/worker`, `apps/agency`
  - **Deliverables:**
    - Rent demands due generation (single & bulk), tenant invoices & ad-hoc charges, void/credit-note reversals.
    - Receive tenant payment (single & bulk), multi-invoice payment allocation, arrears calculation.
    - Deposit invoices & "Deposits not paid to TDP scheme" queue + TDP payment recording.
    - Scheduled worker job (`apps/worker`) for recurring rent demand generation and overdue reminders.

- **`P2-04` Landlord Statements, Contractor Payouts & Bank Reconciliation**
  - **Scope:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`, `apps/agency`
  - **Deliverables:**
    - Landlord billing tab, management fee deductions, draft → finalized Landlord Statements, printable/emailed statements, Landlord Statements Due queue.
    - Contractor invoices (linked to Property Issues / properties) & Contractor bulk payment runs (BACS export).
    - Client Bank Account ledger, bank statement import (CSV/OFX), and bank reconciliation workflow.

---

## Phase 3 — Stakeholder Portals, Compliance & Sales Progression

Goal: Full 360-degree stakeholder experiences (`apps/contractor`, `apps/resident`), UK statutory compliance, and full estate agency sales progression.

### Wave 3A — Parallel Stakeholder & Domain Modules

- **`P3-01` Contractor Portal (`apps/contractor`)**
  - Contractor invite/onboarding, live job list & job workspace, quote submission, appointment scheduling, photo/certificate attachments, invoice filing, and team management.
- **`P3-02` Resident & Landlord Portal + Tokenized Links (`apps/resident`)**
  - Tenant portal (My Home, report & track repairs, rebook visits, documents, 3-way chat via Effect RPC streams).
  - Landlord portal (Portfolio overview, statements, compliance status, repair/quote approvals).
  - Login-free tokenized links (`/report`, `/track/:token`, `/photos/:token`, `/approve/:token`, `/quote/:token`, `/doc/:token`).
- **`P3-03` UK Compliance & Inspections**
  - Gas Safety (CP12), Electrical (EICR), EPC, Fire Safety, HMO Licences, Legionella, routine inspections, expiry alerts (`apps/worker`), and compliance register/exports.
- **`P3-04` Sales Progression**
  - Offers (record, accept → create Property Sale, decline/withdraw), Vendor & Buyer Solicitors, Chain Builder, Sales Pipeline analytics, Offer/Sale tasks & documents, exchange & completion milestones.

---

## Phase 4 — Admin, Analytics, Portals & External Integrations

- **`P4-01` Admin & Company Configuration UI**
  - Branches, teams, roles & granular permissions matrix, approval limits, VAT & numbering settings, letting products, email/SMS templates, audit log viewer, data retention.
- **`P4-02` Dashboards, Analytics & Exports**
  - Letting & Sales analytics (managed/let-only tenancies, applicants by month, enquiries by source, sales pipeline, arrears aging, compliance health, CSV/PDF exports).
- **`P4-03` Property Portal Feeds & Public Website API**
  - Branch × Portal configuration, PropertyType → portal mappings, realtime datafeed publisher (Rightmove, Zoopla, OnTheMarket) with feed logs, and public website API (listings + applicant/enquiry intake).
- **`P4-04` Communications, E-Signing & Third-Party Connectors**
  - Transactional email & SMS adapters, 3-way threaded inbox, e-signing envelopes, referencing/credit-check integrations, and webhook/API-key management.

---

## Phase 5 — Native Mobile, Desktop & Optional AI

- **`P5-01` OpenAPI Client Generation & Mobile Auth**
  - Export typed OpenAPI spec from `apps/api` (`Effect HttpApi`) + token/biometric auth support for native clients.
- **`P5-02` Native Mobile Apps (`apps/ios` SwiftUI & `apps/android` Kotlin Compose)**
  - Contractor field app (jobs, camera, offline notes, push) and Tenant app (repairs, photo/video, push, Live Activities).
- **`P5-03` Optional Desktop Wrapper (Tauri/Electron)**
  - Thin native shell over `apps/agency` for global shortcuts, desktop notifications, and live call controls.
- **`P5-04` Optional AI / MCP Layer**
  - `apps/mcp` & optional AI assistants invoking authorised, typed `@proply/core` Effect services (never required for core operation).

---

## How We Execute Phase 1 with T3 Code

1. **Merge PR #2** to `main` so every Phase 1 worktree branches from a clean scaffold.
2. **Create GitHub Issues `P1-01` through `P1-06`** on `proplysoftware/crm` with detailed acceptance criteria.
3. **Run Wave 1A (`P1-01`)** in an isolated worktree on `mac-mini` → PR → CI green → merge to `main`.
4. **Fan out Wave 1B (`P1-02`, `P1-03`, `P1-04`)** in 3 parallel isolated worktrees → PRs → CI green → merge to `main`.
5. **Fan out Wave 1C (`P1-05`, `P1-06`)** in 2 parallel isolated worktrees → PRs → CI green → merge to `main`.
