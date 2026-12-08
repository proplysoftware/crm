# Phases 4 & 5 — Admin, Analytics, Integrations, Native Mobile & AI

Detailed breakdown for **Phase 4 (`P4-*`)** and **Phase 5 (`P5-*`)**.

---

## Phase 4 — Admin, Analytics, Portal Feeds & External Integrations

### `P4-ADM-01` Organisation, Branches, Portfolios, Legal Entities & Numbering Settings Screens

- **Routes (`apps/agency`):** `/settings/organisation`, `/settings/branches`, `/settings/portfolios`, `/settings/legal-entities`, `/settings/bank-accounts`, `/settings/accounting`
- **Features:** Edit company profile & brand logo, manage branches, portfolios, legal entities, client/deposit/office bank accounts, VAT registration & default rate, invoice/statement prefixes & next sequence numbers, default letting minimum balance.

### `P4-ADM-02` Users, Roles, Granular Permissions Matrix & Approval Limits Screens

- **Routes (`apps/agency`):** `/settings/members`, `/settings/roles`, `/settings/audit-log`, `/settings/data-retention`
- **Features:**
  - Invite staff, deactivate/reactivate accounts, assign default branch + multi-branch/portfolio scopes + per-user repair/spend approval limits.
  - Searchable, filterable immutable **Audit Log viewer** (`audit_events`: date range, actor, branch, entity type, action, before/after JSON diff drawer).
  - GDPR / UK data retention policies & anonymisation jobs (`apps/worker`).

### `P4-RPT-01` Operational & Financial Analytics Dashboards + CSV/PDF Exports

- **Routes (`apps/agency`):** `/reports`, `/reports/lettings`, `/reports/sales`, `/reports/accounts`, `/reports/applicants`, `/reports/enquiries`, `/reports/properties`
- **Reports:**
  - **Lettings:** Managed vs Let-Only active tenancies, Tenancies started/ended by month, Rent roll & recurring commission forecast, Arrears aging (0–30 / 31–60 / 60+ days).
  - **Sales:** Sales pipeline by milestone, Fall-through rate, Offers received vs accepted, Average days to SSTC & completion.
  - **Applicants & Enquiries:** Applicants by month, Enquiries by day/month, Customers & instructions by Lead Source, Property hits/views report.
  - **Accounts:** Trial balance, Client bank reconciliation summary, Landlord balances summary, VAT report, Unpaid contractor invoices aging.
  - One-click RFC-4180 **CSV export** on every report and list view.

### `P4-INT-01` Property Portal Feeds (Rightmove RTDF, Zoopla RTLS, OnTheMarket, BLM)

- **Packages:** `packages/db`, `packages/core`, `apps/worker`, `apps/agency`
- **Tables:** `portals` (catalogue), `branch_portals` (per-branch portal credentials, branch ref, enabled flag, feed mode: `realtime | nightly_blm`), `portal_feed_logs` (property, portal, action `send | remove`, HTTP status, request/response payload, error, sent_at).
- **Features:**
  - PropertyType → Rightmove / Zoopla code mapping & Price Qualifier mapping.
  - Automatic outbox-triggered realtime push (`apps/worker`) whenever an effectively on-market property is published, updated, or taken off market/archived.
  - Nightly BLM `.zip` feed generator for legacy portals.
  - Admin UI (`/settings/portals`, `/settings/portals/logs`): configure branch portals, inspect feed logs, trigger manual re-sync per property.

### `P4-INT-02` Public Website JSON/XML API & Portal Lead Importer

- **Packages:** `packages/contracts`, `apps/api`, `apps/worker`
- **Endpoints (`Effect HttpApi` with per-branch API key):**
  - `GET /v1/public/properties` & `GET /v1/public/properties/:id` (effectively on-market properties, rooms, ordered photos/floorplans, EPC, material info).
  - `POST /v1/public/registrations` (applicant registration from agency website → creates Customer + Requirement + Enquiry).
  - `POST /v1/public/enquiries` (property enquiry from website or portal webhooks: Rightmove, Zoopla, OnTheMarket → creates Enquiry + notifies branch negotiator).

### `P4-INT-03` Outbound Email (SMTP/Resend/SES + Bounce Handling) & SMS Adapter

- **Packages:** `packages/core`, `apps/worker`, `apps/agency`
- **Deliverables:**
  - Pluggable email provider (SMTP / Resend / AWS SES) with delivery/bounce webhooks automatically flagging `customers.do_not_email = true` on hard bounces.
  - Pluggable SMS provider (Twilio / Reach / Vonage) + "Send SMS" modal on Customer records + Sent SMS log screen (`/communications/sms`).
  - Unified agency Communications / Inbox screen (`/inbox`) aggregating email, SMS, and 3-way portal chat threads.

### `P4-INT-04` UK External Verification & Deposit APIs + Webhooks / API Keys

- **Deliverables:**
  - **UK Postcode & Address Lookup** adapter (GetAddress / Ideal Postcodes / OS Places) powering "Find Address" on Properties and Customers.
  - **Deposit Scheme APIs** (`mydeposits`, `TDS`, `DPS`) for automated deposit registration & certificate storage.
  - **HM Land Registry** Online Owner Verification (OOV) request & polling workflow (`property_reports` tab).
  - **AML / Identity & Referencing** check adapter (Equifax / Credas / Goodlord-style pluggable interface) storing verification outcomes & PDFs on Customer records.
  - **Webhooks & API Keys** management UI (`/settings/api-keys`, `/settings/webhooks`) with HMAC-signed outbound event delivery and retry log (`apps/worker`).

---

## Phase 5 — Native Mobile, Desktop & Optional AI

### `P5-MOB-01` OpenAPI Spec Export & Native Mobile Token Auth

- **Packages:** `packages/contracts`, `apps/api`, `packages/auth`
- **Deliverables:**
  - Export complete OpenAPI 3.1 spec from `Effect HttpApi` in `apps/api` (auto-checked in CI).
  - Token-based / refreshable session auth + APNs (iOS) / FCM (Android) push device registration table & worker dispatch.

### `P5-MOB-02` Native Contractor & Tenant Mobile Apps (`apps/ios` SwiftUI & `apps/android` Kotlin Compose)

- **Deliverables:**
  - Generated typed Swift & Kotlin API clients from `apps/api` OpenAPI spec.
  - **Contractor experience:** Live jobs, push alerts, turn-by-turn property address, offline-capable job notes & before/after photo capture, visit arrival/completion, invoice upload.
  - **Tenant experience:** Biometric login, guided repair reporting with camera/video, live 3-way chat, push notifications, and iOS Live Activities for active contractor visits.

### `P5-DSK-01` Optional Agency Desktop Shell (Tauri / Electron)

- **Deliverables:** Thin native wrapper around `apps/agency`'s static Vite build adding OS notifications, global command-search shortcut, and optional menu-bar call/handover controls without duplicating any UI code.

### `P5-AI-01` Optional MCP Server & Agent Extensions (`apps/mcp`)

- **Deliverables:**
  - Strictly optional — Proply operates 100% without any LLM.
  - Model Context Protocol server (`apps/mcp`) exposing authorised, typed `@proply/core` Effect actions (search properties/tenancies, triage issues, draft replies, check compliance, generate summaries) using the exact same RBAC/branch/approval policies as human users.
