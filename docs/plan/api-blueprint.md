# Proply API — Single Source of Truth Blueprint

Canonical architectural and domain reference for the Proply UK estate agency CRM, lettings, maintenance, compliance, and client accounting API.

This document defines the unified resource model, dual API surface (internal Effect v4 RPC and external OpenAPI 3.1 REST), authentication and tenancy boundaries, state machines, hard business invariants, webhook/event catalogue, and package mapping across `packages/contracts`, `packages/core`, `packages/db`, `apps/api`, and `apps/worker`.

---

## 1. Architecture & API Surfaces

Proply exposes **three surfaces** backed by **one domain layer** (`packages/core`) and **one schema registry** (`packages/contracts`). HTTP handlers and RPC handlers stay thin and share the exact same Effect `Schema` definitions, policy checks, and typed errors.

```mermaid
flowchart LR
  Agency["apps/agency (Staff Desk)"] --> Rpc["POST /rpc + GET /events (Effect RPC & SSE)"]
  Contractor["apps/contractor (Supplier Portal)"] --> Rpc
  Resident["apps/resident (Tenant & Landlord Portal)"] --> Rpc
  Public["Tokenized Links & Website"] --> PubApi["/public/v1/* (Scoped Action & Feed API)"]
  Partners["External Integrations & Mobile"] --> RestApi["/api/v1/* (OpenAPI 3.1 REST API)"]

  Rpc --> Core["packages/core (Effect Services & Policies)"]
  PubApi --> Core
  RestApi --> Core

  Core --> Db["packages/db (PostgreSQL 17 + Drizzle)"]
  Core --> Storage["packages/storage (S3 Vault)"]
  Db --> Outbox["outbox_events + LISTEN/NOTIFY"]
  Outbox --> Sse["apps/api SSE Fanout"]
  Outbox --> Worker["apps/worker (Webhooks, Schedules, PDFs, Portals)"]
```

| Surface                | Base Path      | Audience                                                      | Transport & Contract                                       | Auth                                               |
| ---------------------- | -------------- | ------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| **Internal RPC**       | `POST /rpc`    | `apps/agency`, `apps/contractor`, `apps/resident`             | Effect v4 RPC sharing `@proply/contracts` schemas & errors | Better Auth HTTP-only session cookie               |
| **Realtime Stream**    | `GET /events`  | First-party web/mobile clients                                | Server-Sent Events (SSE), branch- & actor-filtered         | Better Auth session cookie                         |
| **External REST API**  | `/api/v1/*`    | Partners, accounting connectors, BI, native mobile            | REST/JSON + auto-generated OpenAPI 3.1 spec                | OAuth 2.0 `client_credentials` JWT Bearer + scopes |
| **Public & Tokenized** | `/public/v1/*` | Repair reporters, e-signers, quote approvers, agency websites | REST/JSON + iCal `.ics`                                    | Scoped revocable action token or branch feed key   |

---

## 2. Cross-Cutting Platform Conventions

### 2.1 Authentication, Scopes & Multi-Tenant Scoping

- **First-party sessions (`Better Auth`):** Cookie-authenticated sessions resolve to a typed `Actor`:
  - `userId`, `actorKind` (`staff | contractor | resident`), `role`, `defaultBranchId`, `branchScopeIds[]`, `portfolioScopeIds[]`, `contractorContactId?`, `partyId?`, `approvalLimitPence?`.
- **Partner API (`OAuth 2.0 client_credentials`):**
  - `POST /oauth/token` exchanges `client_id` + `client_secret` for short-lived JWT Bearer tokens.
  - Fine-grained scopes separate read, write, admin, and sensitive financial/PII data (e.g. `read:properties`, `write:maintenance`, `read:contact_bank_accounts`, `write:accounts_charges`, `manage:webhooks`).
  - Required scoping headers: `X-Agency-Ref` (multi-agency partner tokens) and optional `X-Branch-Id` (branch-scoped writes/queries).
- **Policy Enforcement (`packages/core`):**
  - Combinators: `requireSession`, `requireRole(roles)`, `requireBranchAccess(branchId)`, `requirePortfolioAccess(portfolioId)`, `requireApprovalLimit(amountPence)`, `requireContractorScope(contractorId)`, `requireResidentScope(partyId)`.
  - Contractor accounts can access only work orders, quotes, appointments, completions, and invoices bound to their `contractorContactId`.
  - Resident accounts can access only properties, tenancies, repairs, compliance certificates, statements, and documents linked to their `partyId`.

### 2.2 Pagination, Filtering, Expansion & Sync Windows

- **Opaque cursor pagination** on all collection endpoints:
  - Query params: `cursor`, `maxResults` (`1..100`, default `50`), `sortBy`, `sortOrder` (`asc | desc`).
  - Envelope: `{ meta: { nextCursor, previousCursor, count, total? }, items: [...] }`.
- **Incremental sync windows:** All primary resources support `createdFrom`, `createdTo`, `updatedFrom`, `updatedTo` (UTC ISO-8601) plus `includeArchived` (`boolean`, default `false`).
- **Bounded expansion & sparse fields:**
  - `?include=owners,listings,keys` expands direct relations (max depth 2) to avoid N+1 waterfalls.
  - `?fields=id,reference,displayAddress,status` returns compact projections.
  - Batch lookup: `POST /api/v1/{resource}/batch` accepts up to `100` IDs.

### 2.3 Mutations, Partial Updates, Idempotency & Conflicts

- **Partial updates (`PATCH`):** Standardize on typed partial JSON Merge Patch schemas across all resources (explicit `null` clears nullable fields; omitted keys remain unchanged). Never accept untyped `Record<string, unknown>`.
- **Idempotency:** `Idempotency-Key` header is **mandatory** on all financial `POST` endpoints (journals, charges, receipts, allocations, statements, payment runs) and recommended on all mutating `POST`s. Replays within 24 hours return the original response.
- **Duplicate conflict handling:** Duplicate creates (e.g. duplicate email/address/invoice ref) return `409 Conflict` with a `Location` header pointing to the existing resource URI.
- **Soft-archive vs GDPR erasure:** Business records soft-archive (`archivedAt`) and remain queryable with `includeArchived=true`; GDPR erasure runs explicit PII anonymisation that scrubs personal identifiers while preserving immutable accounting journals and audit rows.

### 2.4 Money, Dates, Timezones & Errors

- **Money:** Every monetary amount across DB, core, RPC, and REST is an **integer in minor currency units (`*_pence`, `bigint`)** paired with ISO-4217 `currencyCode` (default `GBP`). Percentage fees store full decimal precision or basis points (`*_bps`). Never use floating-point currency math.
- **Timestamps vs Local Diary Time:**
  - Audit, lifecycle, and sync timestamps (`createdAt`, `updatedAt`, `occurredAt`, `signedAt`) are UTC ISO-8601 (`Z`).
  - Calendar dates (`startDate`, `endDate`, `expiryDate`, `dueDate`) are ISO `YYYY-MM-DD` with strict calendar validation (reject invalid dates like `2026-02-31` without rollover).
  - Diary appointments and maintenance attendance windows store timezone-aware timestamps explicitly rendered in `Europe/London` (handling GMT/BST transitions cleanly).
- **Error Envelope (`RFC 9457 ProblemDetails`):**
  - Typed `@proply/contracts` errors map 1:1 to HTTP statuses: `Unauthorized (401)`, `Forbidden (403)`, `NotFound (404)`, `ConflictError (409)`, `PreconditionFailed (412)`, `ValidationError (422)`, `RateLimited (429)`, `InternalError (500)`.
- **Rate Limits:** Per-client token bucket (`600 req/min` reads, `120 req/min` writes by default) returning `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After` on `429`.
- **Optional Integrations Never Throw:** Missing credentials (S3, SMTP/Resend, SMS, AML, e-sign, portals, OTel) disable only that capability cleanly and report status on `GET /api/v1/system/capabilities`.

---

## 3. Canonical Domain Entity Map

Because a full UK estate agency spans six distinct bounded contexts with 50+ entities, the domain model is broken into a context map followed by five focused ER diagrams with exact real-world cardinalities (`||` mandatory one, `|o` optional zero-or-one, `o{` zero-or-many, `|{` one-or-many).

### 3.0 Bounded Context Map

```mermaid
flowchart LR
  Org["1. Organisation & Spatial Assets"] --> Demand["2. People, Verification & Demand"]
  Org --> Pipeline["3. Appraisals, Instructions, Listings & Progression"]
  Demand --> Pipeline
  Pipeline --> Ops["4. Maintenance, Suppliers & Compliance"]
  Org --> Ops
  Pipeline --> Finance["5. Client Accounting, Docs & Governance"]
  Ops --> Finance
  Demand --> Finance
```

### 3.1 Organisation, Spatial Hierarchy, Properties & Instructions

```mermaid
erDiagram
  ORGANISATION ||--o{ LEGAL_ENTITY : accounts_under
  ORGANISATION ||--o{ BRAND : markets_under
  ORGANISATION ||--o{ BRANCH : operates
  BRANCH ||--o{ PORTFOLIO : partitions
  BRANCH ||--o{ USER_MEMBERSHIP : staffs
  LEGAL_ENTITY ||--o{ BANK_ACCOUNT : holds

  ESTATE |o--o{ BLOCK : groups
  BLOCK |o--o{ PROPERTY : contains
  BRANCH ||--o{ PROPERTY : manages
  PORTFOLIO |o--o{ PROPERTY : groups

  PROPERTY ||--|{ PROPERTY_ADDRESS : canonical_and_aliases
  PROPERTY ||--o{ PROPERTY_ROOM : has
  PROPERTY ||--o{ PROPERTY_MEDIA : stores
  PROPERTY ||--o{ MARKETING_ORDER : commissions_media
  PROPERTY ||--o{ KEY_SET : tracks
  PROPERTY ||--o{ PROPERTY_OWNER : owned_by
  PROPERTY ||--o{ ASSET : installs
  BLOCK |o--o{ ASSET : communal_plant
  PROPERTY |o--o{ WARRANTY : covered_by
  BLOCK |o--o{ WARRANTY : communal_warranty
  ASSET |o--o{ WARRANTY : appliance_warranty

  PROPERTY ||--o{ INSTRUCTION : contracted_under
  BRAND ||--o{ INSTRUCTION : marketed_as
  INSTRUCTION ||--o{ LISTING : publishes
  KEY_SET |o--o{ LISTING : default_viewing_keys
```

### 3.2 People, Companies, Verification, Demand & Matching

```mermaid
erDiagram
  PARTY ||--o| PERSON : is_individual
  PARTY ||--o| COMPANY : is_organisation
  PARTY ||--o{ PARTY_RELATIONSHIP : linked_as
  PARTY ||--o{ CONSENT : configures
  PARTY ||--o{ PROPERTY_OWNER : owns

  PERSON ||--o{ VERIFICATION : aml_id_credit_rtr
  BRANCH ||--o{ ENQUIRY : receives
  PARTY |o--o{ ENQUIRY : submits
  PROPERTY |o--o{ ENQUIRY : about_property
  LISTING |o--o{ ENQUIRY : about_listing

  PARTY ||--o{ REQUIREMENT : searches_buying_or_renting
  REQUIREMENT ||--o{ PROPERTY_MATCH : matches
  LISTING ||--o{ PROPERTY_MATCH : matched_against
  PARTY ||--o{ INTERESTED_APPLICANT : shortlists
  LISTING ||--o{ INTERESTED_APPLICANT : tracked_on

  BUSINESS_CONTACT ||--o| CONTRACTOR : trade_supplier
  BUSINESS_CONTACT ||--o| SOLICITOR_FIRM : conveyancer
```

### 3.3 Appraisals, Viewings, Sales & Lettings Progression

```mermaid
erDiagram
  PROPERTY ||--o{ VALUATION : appraised_by
  ENQUIRY |o--o| VALUATION : converts_to
  VALUATION ||--|{ VALUATION_LEG : sales_and_or_lettings
  VALUATION_LEG ||--o{ COMPARABLE_EVIDENCE : evidences
  VALUATION_LEG |o--o| INSTRUCTION : converts_to
  VALUATION ||--o| DIARY_EVENT : scheduled_in

  INSTRUCTION ||--o{ LISTING : markets_as
  LISTING ||--o{ VIEWING : books
  PARTY ||--o{ VIEWING : applicant_attends
  PROPERTY_MATCH |o--o{ VIEWING : progresses_from
  VIEWING ||--o| DIARY_EVENT : scheduled_in
  VIEWING }o--o| KEY_SET : checks_out
  VIEWING }o--o| TENANCY : notice_to_sitting_tenant
  VIEWING |o--o{ VIEWING : follow_on_viewing

  LISTING ||--o{ SALES_OFFER : receives_sale_offers
  PARTY ||--o{ SALES_OFFER : buyer_makes
  VIEWING |o--o{ SALES_OFFER : leads_to
  SALES_OFFER |o--o{ SALES_OFFER : counter_offers
  SALES_OFFER |o--o| PROPERTY_SALE : accepted_as
  PROPERTY_SALE ||--|{ SALE_CHAIN_MEMBER : ordered_chain
  SOLICITOR_FIRM |o--o{ PROPERTY_SALE : vendor_and_buyer_solicitors

  LISTING ||--o{ LETTINGS_OFFER : receives_let_offers
  PARTY ||--o{ LETTINGS_OFFER : applicant_makes
  VIEWING |o--o{ LETTINGS_OFFER : leads_to
  LETTINGS_OFFER |o--o| TENANCY_APPLICATION : accepted_as
  TENANCY_APPLICATION ||--|{ APPLICATION_PARTY : tenants_guarantors_occupiers
  PARTY ||--o{ APPLICATION_PARTY : applies_as
  TENANCY_APPLICATION |o--o| HOLDING_DEPOSIT : takes_1wk_cap
  APPLICATION_PARTY ||--o{ REFERENCING_CHECK : verified_by
  TENANCY_APPLICATION |o--o| TENANCY : converts_to

  PROPERTY ||--o{ TENANCY : let_under
  INSTRUCTION |o--o{ TENANCY : governed_by
  TENANCY ||--|{ TENANCY_TERM : fixed_and_renewal_terms
  TENANCY ||--|{ TENANCY_PARTY : tenants_guarantors_occupiers
  PARTY ||--o{ TENANCY_PARTY : occupies_or_guarantees
  TENANCY ||--o| DEPOSIT : protects_5_or_6wk_cap
  TENANCY ||--o| DEPOSIT_REPLACEMENT_POLICY : optional_no_deposit_cover
  TENANCY ||--o{ METER_READING : records
  TENANCY ||--o{ INSPECTION : schedules
  INSPECTION ||--o| DIARY_EVENT : scheduled_in
  TENANCY ||--o{ RENT_INCREASE_CASE : section13_form4a
  RENT_INCREASE_CASE ||--o{ COMPARABLE_EVIDENCE : ftt_market_evidence
  TENANCY ||--o{ ARREARS_CASE : monthly_credit_control
  ARREARS_CASE |o--o{ PAYMENT_PLAN : structured_repayment
  TENANCY ||--o{ DECANT_CASE : temporary_or_permanent_relocation
  TENANCY ||--o| MOVE_OUT : ends_via
```

### 3.4 Reactive Maintenance, Suppliers & Cyclical Compliance

```mermaid
erDiagram
  PROPERTY |o--o{ MAINTENANCE_ISSUE : unit_issue
  BLOCK |o--o{ MAINTENANCE_ISSUE : communal_issue
  TENANCY |o--o{ MAINTENANCE_ISSUE : occupied_tenancy
  MAINTENANCE_ISSUE |o--o{ DECANT_CASE : triggers_relocation
  COMPLIANCE_EVENT |o--o{ DECANT_CASE : unsafe_relocation
  DECANT_CASE |o--o{ WORK_ORDER : major_remedial_works
  TENANCY_PARTY |o--o{ MAINTENANCE_ISSUE : reported_by_occupier
  INSPECTION |o--o{ MAINTENANCE_ISSUE : spawns_from_check
  COMPLIANCE_EVENT |o--o{ MAINTENANCE_ISSUE : spawns_remedial
  MAINTENANCE_ISSUE |o--o{ MAINTENANCE_ISSUE : further_works_or_merged

  MAINTENANCE_ISSUE ||--o{ QUOTE : requests
  CONTRACTOR ||--o{ QUOTE : submits
  QUOTE ||--o{ QUOTE_APPROVAL : landlord_or_manager_signoff
  QUOTE |o--o| WORK_ORDER : instructs_from_quote
  MAINTENANCE_ISSUE ||--o{ WORK_ORDER : instructs

  CONTRACTOR ||--o{ WORK_ORDER : assigned_to
  CONTRACTOR ||--o{ CONTRACTOR_USER : portal_staff
  CONTRACTOR ||--o{ CONTRACTOR_CERTIFICATION : pli_gassafe_niceic
  CONTRACTOR |o--o{ WARRANTY : warranty_provider
  WORK_ORDER ||--o{ WORK_ORDER_APPOINTMENT : schedules
  WORK_ORDER_APPOINTMENT ||--o| DIARY_EVENT : projected_in
  WORK_ORDER_APPOINTMENT }o--o| KEY_SET : contractor_key_checkout

  COMPLIANCE_PROGRAMME_DEF ||--o{ COMPLIANCE_PROGRAMME : defines_cycle
  PROPERTY |o--o{ COMPLIANCE_PROGRAMME : unit_compliance
  BLOCK |o--o{ COMPLIANCE_PROGRAMME : communal_compliance
  COMPLIANCE_PROGRAMME ||--o{ COMPLIANCE_EVENT : schedules_occurrence
  COMPLIANCE_EVENT ||--o{ DOCUMENT : stores_certificate
```

### 3.5 Client Accounting, Documents, E-Sign & Governance

```mermaid
erDiagram
  LEGAL_ENTITY ||--o{ BANK_ACCOUNT : owns
  BANK_ACCOUNT ||--o{ BANK_PAYMENT : receives_or_disburses
  BANK_ACCOUNT ||--o{ BANK_RECONCILIATION : locks_closing_balance

  PARTY ||--o{ CHARGE : billed_or_payable_party
  TENANCY |o--o{ CHARGE : rent_deposit_and_recharges
  PROPERTY_SALE |o--o{ CHARGE : sales_completion_fee
  WORK_ORDER |o--o{ CHARGE : contractor_payable_and_landlord_receivable
  CONTRACTOR |o--o{ CHARGE : supplier_invoice

  CHARGE ||--o{ PAYMENT_ALLOCATION : settled_by
  BANK_PAYMENT ||--o{ PAYMENT_ALLOCATION : allocates_to

  PARTY ||--o{ LANDLORD_STATEMENT : issued_to_landlord
  PROPERTY ||--o{ LANDLORD_STATEMENT : summarises_property
  PAYMENT_RUN ||--o{ BANK_PAYMENT : bacs_batch_disburses
  DECANT_CASE |o--o{ CHARGE : accommodation_and_abatement

  LEDGER_ACCOUNT ||--o{ JOURNAL_LINE : categorises
  JOURNAL_ENTRY ||--|{ JOURNAL_LINE : balanced_debits_eq_credits
  JOURNAL_ENTRY |o--o| JOURNAL_ENTRY : reverses_entry
  CHARGE |o--o{ JOURNAL_ENTRY : posts_accrual
  BANK_PAYMENT |o--o{ JOURNAL_ENTRY : posts_cash
  LANDLORD_STATEMENT |o--o{ JOURNAL_ENTRY : posts_statement
  DEPOSIT |o--o{ JOURNAL_ENTRY : posts_deposit_custody

  DOCUMENT ||--o{ ESIGN_ENVELOPE : sent_for_signing
  ESIGN_ENVELOPE ||--|{ ESIGN_RECIPIENT : signed_by
  PARTY ||--o{ ESIGN_RECIPIENT : signs_as

  BRANCH ||--o{ COMPLAINT : handles_tpo_prs_sla
  PARTY ||--o{ COMPLAINT : complainant
  PROPERTY |o--o{ COMPLAINT : relates_to
  TENANCY |o--o{ COMPLAINT : relates_to
  USER_MEMBERSHIP ||--o{ TASK : assigned_to
  USER_MEMBERSHIP ||--o{ AUDIT_EVENT : acts_in
  PARTY |o--o{ CALL_RECORD : inbound_or_outbound_call
  PARTY ||--o{ REFERRAL : consented_referral
  REFERRAL |o--o| CHARGE : office_commission_fee
  ORGANISATION ||--o{ INTEGRATION_CONNECTION : configures_adapters
```

### 3.6 Key Real-World Cardinality & Ownership Invariants

| Relationship                                                | Cardinality / Rule                                                           | Why It Matters in UK Estate Agency                                                                                                                                                                        |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ESTATE -> BLOCK -> PROPERTY`                               | Strictly optional parents (`\|o--o{`)                                        | Most UK homes are standalone houses (`estateId = null`, `blockId = null`), while flats/HMOs inherit communal block compliance, assets, and service-charge cost codes.                                     |
| `PERSON -> VERIFICATION`                                    | Attached to `PERSON`, never `COMPANY` or `HOUSEHOLD`                         | UK AML/ID checks verify individual beneficial owners/buyers/vendors, and Right to Rent checks verify each adult occupier individually.                                                                    |
| `VALUATION_LEG -> INSTRUCTION -> LISTING`                   | Contract (`Instruction`) separates from marketing (`Listing`)                | A signed sole-agency or management contract exists before public marketing (discreet sales, pre-marketing photo/EPC prep) and governs fee/service-level authority independently of portal visibility.     |
| `PROPERTY -> INSTRUCTION / LISTING`                         | One-to-many (`\|\|--o{`) across `sale` and `letting`                         | Supports dual-marketed (`For Sale & To Let`) properties and multi-year re-instructions/re-lets without overwriting historic sales, viewings, or tenancies.                                                |
| `LISTING -> VIEWING -> DIARY_EVENT`                         | `Viewing` owns marketing/feedback; `DiaryEvent` owns time slot               | Keeps viewing-to-offer conversion, access rules, key checkout, and vendor feedback bound to the exact sale or letting campaign.                                                                           |
| `LETTINGS_OFFER -> TENANCY_APPLICATION -> TENANCY`          | Explicit offer & 1-week holding deposit before tenancy                       | Mirrors Tenant Fees Act 2019 (1-week holding deposit cap, 15-day agreement deadline) and referencing/guarantor collection prior to creating an `open` tenancy.                                            |
| `TENANCY -> TENANCY_TERM`                                   | One-to-many terms under one tenancy                                          | Preserves immutable `originalTermStartDate` across fixed-term renewals, Section 13 rent reviews, and statutory periodic rollovers.                                                                        |
| `PROPERTY / BLOCK / TENANCY -> MAINTENANCE_ISSUE`           | Exclusive target (`Property` XOR `Block`); optional `Tenancy`                | Occupied unit repairs bind `tenancyId` (inheriting `let_only` vs `fully_managed` authority, co-tenant comms, 24h access notice, and tenant recharges); voids and communal repairs set `tenancyId = null`. |
| `MAINTENANCE_ISSUE -> QUOTE -> WORK_ORDER`                  | One issue -> 0..N quotes -> 0..N work orders                                 | Allows competing quotes, landlord WAL sign-off, and multi-trade repairs (e.g. plumber + plasterer) under a single reported issue.                                                                         |
| `ALL FINANCIAL SOURCES -> JOURNAL_ENTRY`                    | Every charge, receipt, deposit, statement & BACS run posts balanced journals | Guarantees ARLA / Client Money Protection integrity (`SUM(debitPence) === SUM(creditPence)`), immutable audit trails, and zero-balance tenancy termination checks.                                        |
| `ENQUIRY -> PROPERTY / LISTING / PARTY`                     | All three links optional on intake                                           | Portal/website/walk-in enquiries frequently arrive as general buyer registrations or valuation requests before a property or party record exists.                                                         |
| `DOCUMENT / NOTE / TASK / AUDIT_EVENT`                      | Polymorphic parent (`entityType`, `entityId`)                                | Avoids duplicating document vaults, file notes, tasks, and before/after audit trails across 19 modules while keeping strict branch/actor access policies.                                                 |
| `COMPARABLE_EVIDENCE -> VALUATION_LEG / RENT_INCREASE_CASE` | Shared market evidence entity                                                | Reuses verified sold/let comparables across both appraisal proposals (WF-01) and First-tier Tribunal rent-review evidence packs (WF-09) without duplicating market records.                               |
| `REFERRAL -> CONSENT & OFFICE_ACCOUNT`                      | Explicit `referral_partners` GDPR gate + office-only commission posting      | Blocks third-party lead sharing without recorded opt-in consent and ensures earned referral commissions post strictly to `office_account`, never commingled with ARLA client funds.                       |

---

## 4. Complete Module & Endpoint Map (19 Modules)

Each module below states its **UX/Operational Pattern** (`Directory`, `Register`, `Queue`, `Milestone Workflow`, `Ledger`, `Library`, `Engine`) so API contracts and UI screens stay aligned.

### Module 1 — Organisation, Structure, Staff & Parameters

**Pattern:** Configuration Directory

- **Entities:** `OrganisationSettings`, `Brand`, `Branch`, `Portfolio`, `LegalEntity`, `UserMembership`, `Parameter` (org-scoped `{ group, code, name, portalCode?, colour?, active, sortOrder }`).
- **Parameter groups:** `areas`, `lead_sources`, `property_types`, `match_options`, `appointment_subtypes`, `task_types`, `client_positions`, `client_intentions`, `valuation_statuses`, `lost_valuation_reasons`, `close_reasons`.
- **Roles:** `admin | manager | negotiator | accounts | property_manager | readonly`.

| REST Endpoint                                                                    | RPC Procedure                                               | Purpose                                                     |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| `GET /api/v1/system/me`                                                          | `system.me`                                                 | Current `Actor`, scopes, permissions, and capabilities      |
| `GET, PATCH /api/v1/organisation`                                                | `org.get`, `org.update`                                     | Company details, VAT registration/rate, prefixes, sequences |
| `GET, POST /api/v1/brands` / `PATCH /api/v1/brands/{id}`                         | `org.listBrands`, `org.upsertBrand`                         | Multi-brand marketing identities                            |
| `GET, POST /api/v1/branches` / `GET, PATCH, DELETE /api/v1/branches/{id}`        | `org.listBranches`, `org.upsertBranch`, `org.archiveBranch` | Branches (soft-archive only)                                |
| `GET, POST /api/v1/portfolios` / `PATCH /api/v1/portfolios/{id}`                 | `org.listPortfolios`, `org.upsertPortfolio`                 | Branch-scoped property portfolios                           |
| `GET, POST /api/v1/legal-entities` / `PATCH /api/v1/legal-entities/{id}`         | `org.listLegalEntities`, `org.upsertLegalEntity`            | Accounting legal entities and VAT numbers                   |
| `GET, POST /api/v1/users` / `PATCH /api/v1/users/{id}`                           | `org.listUsers`, `org.inviteUser`, `org.updateMembership`   | Staff roles, branch/portfolio scopes, spend limits          |
| `GET, POST /api/v1/parameters/{group}` / `PATCH /api/v1/parameters/{group}/{id}` | `org.listParameters`, `org.upsertParameter`                 | Configurable lookup vocabularies                            |

---

### Module 2 — Spatial Hierarchy, Properties, Material Information, Media, Keys & Boards

**Pattern:** Core Asset Directory + Custody Register (`Keys`, `Boards`)

- **Physical Property vs Instructions vs Listings:** `Property` is permanent (address, UPRN/UDPRN, lat/lng, rooms, media, keys, owners, assets, change log). An `Instruction` (Modules 7–8) is the signed commercial contract (fee %, agency type, service level, brand), and each `Instruction` publishes one or more `Listing` records (`kind: sale | letting`) for marketing and portals—so dual-marketed (`For Sale & To Let`), discreet/off-market, or re-let properties preserve full history.
- **Spatial Hierarchy:** `Estate -> Block -> Property` (standalone units have `blockId = null`); `Estate` and `Block` carry optional `CostCode`s for communal service-charge allocation.
- **Canonical Address Aliasing:** `PropertyAddress` tracks canonical address plus merged/historical aliases (`merge`, `split`, `updateAddress`).
- **UK NTS Material Information:** Structured sub-objects on `Property` / `Listing`:
  - **Part A (required before marketing):** price/rent, `priceQualifier` (`none | asking_price | poa | guide_price | fixed_price | oieo | oiro | from | sale_by_tender | shared_ownership`), `councilTaxBand` (`A..I | tbc | exempt`), `tenure` (`freehold | leasehold | share_of_freehold | leasehold_with_share_of_freehold | flying_freehold | commonhold`), leasehold terms (start/expiry/unexpired years, ground rent + review/uplift, service charge), shared ownership, letting deposit/frequency/let type.
  - **Part B:** construction, heating, utilities (water/electric/sewerage), broadband (`adsl | cable | fttc | fttp` + speed), mobile coverage, parking, outside space + orientation, EPC (`currentRating`, `potentialRating`, `band A..G`, certificate number, `expiryDate`).
  - **Part C:** building safety, restrictions/covenants (listed, conservation, TPO, pets/subletting), rights & easements, flood risk, coastal erosion, mining, planning, accessibility adaptations.
- **Listing Status vs Market State (Hard Invariant):**
  - Sales `listingStatus`: `appraisal | valuation_completed | instructed | not_instructed | available | under_offer | under_offer_marketing | sold_stc | reserved | exchanged | completed | suspended | withdrawn | externally_sold`.
  - Lettings `listingStatus`: `appraisal | instructed | available | under_offer | let_agreed | let | let_marketing | suspended | withdrawn | externally_let`.
  - `effectivelyOnMarket = !archivedAt && onMarket && (today >= marketFromDate) && (!marketToDate || today <= marketToDate)`.
  - Archiving immediately sets `onMarket = false` and removes from portals/matching; restoring keeps the listing off-market until explicitly relisted.
  - Every price, status, board, and market-state mutation appends to immutable `property_change_log`.
- **Listing Viewing Arrangements:** Each `Listing` stores default viewing rules inherited by every booking: `viewingArrangements` (`accompanied | unaccompanied | owner_conducts | tenant_present | key_holder`), `accessMethod` (`office_keys | lockbox | meet_owner | meet_tenant`), `defaultKeySetId`, `occupantType` (`owner | tenants | vacant | unknown`), `occupantNoticeRequiredHours` (defaults to `24` for occupied tenanted properties), and `viewingInstructions`.
- **Marketing Media Orders & Verified Material Info Sync:** `MarketingOrder` (`ordered -> booked -> shot -> delivered -> approved`) tracks commissioned photography, floorplans, 360° virtual tours, drone imagery, and pre-marketing EPC packs from external media suppliers directly into `PropertyMedia`. Verified Material Information Parts A/B/C packs can also be ingested via external questionnaire/data-enrichment adapters with provenance timestamps.

| REST Endpoint                                                                                 | RPC Procedure                                                         | Purpose                                                  |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------- |
| `GET, POST /api/v1/estates` / `GET, PATCH /api/v1/estates/{id}`                               | `property.listEstates`, `property.upsertEstate`                       | Managed estates & cost codes                             |
| `GET, POST /api/v1/blocks` / `GET, PATCH /api/v1/blocks/{id}`                                 | `property.listBlocks`, `property.upsertBlock`                         | Managed blocks & communal details                        |
| `GET, POST /api/v1/properties` / `GET, PATCH /api/v1/properties/{id}`                         | `property.list`, `property.get`, `property.create`, `property.update` | Property CRUD, Material Info Parts A/B/C                 |
| `POST /api/v1/properties/{id}/archive` / `.../restore`                                        | `property.archive`, `property.restore`                                | Soft-archive (forces off-market) & restore               |
| `POST /api/v1/properties/{id}/address/merge` / `.../split`                                    | `property.mergeAddress`, `property.splitAddress`                      | Canonical address aliasing & unit split                  |
| `GET, POST /api/v1/properties/{id}/listings` / `PATCH /api/v1/listings/{id}`                  | `property.upsertListing`, `property.setMarketState`                   | Independent sale & letting listings + market window      |
| `GET, PUT /api/v1/properties/{id}/owners`                                                     | `property.setOwners`                                                  | Joint/corporate vendor & landlord ownership %            |
| `POST /api/v1/properties/{id}/ownership-checks`                                               | `property.runOwnershipCheck`                                          | HM Land Registry title/ownership verification log        |
| `GET, POST /api/v1/properties/{id}/rooms` / `PATCH, DELETE /api/v1/rooms/{id}`                | `property.upsertRoom`, `property.reorderRooms`                        | Floor-grouped rooms with metric/imperial dims            |
| `GET, POST /api/v1/properties/{id}/media` / `PUT .../media/reorder`                           | `property.uploadMedia`, `property.reorderMedia`                       | Photos, floorplans, EPC graph, brochures, tours          |
| `GET, POST /api/v1/properties/{id}/marketing-orders` / `PATCH .../marketing-orders/{orderId}` | `property.createMarketingOrder`, `property.updateMarketingOrder`      | Commission & track photography, floorplans & 360° tours  |
| `POST /api/v1/properties/{id}/material-info/sync`                                             | `property.syncMaterialInfo`                                           | Ingest verified Material Information Parts A/B/C pack    |
| `GET, POST /api/v1/properties/{id}/keys` / `POST /api/v1/keys/{id}/checkout` / `.../checkin`  | `keys.list`, `keys.checkout`, `keys.checkin`, `keys.markLost`         | Key sets & custody audit log                             |
| `GET /api/v1/boards` / `PATCH /api/v1/properties/{id}/board`                                  | `property.listBoardQueue`, `property.setBoardStatus`                  | Board install/update/remove queue                        |
| `GET, POST /api/v1/assets` / `GET, POST /api/v1/warranties`                                   | `asset.upsert`, `warranty.upsert`                                     | Appliances/plant bound to Property or Block + warranties |
| `GET /api/v1/properties/{id}/history`                                                         | `property.listChangeHistory`                                          | Immutable price/status/board/market audit                |

---

### Module 3 — Unified People, Companies, Requirements, Matching & Verification

**Pattern:** Unified CRM Directory + Matching Engine

- **Unified Party Model:** `Party` (`person | company`) eliminates duplicate contacts. Individuals belong to households or companies via typed links (`joint_party`, `director`, `power_of_attorney`, `next_of_kin`, `forwarding_address`).
- **Derived Multi-Roles (Never Drift):** Computed live from linked records: `vendor`, `landlord`, `buyer`, `tenant`, `guarantor`, `sales_applicant`, `lettings_applicant` (each `current | previous | null`).
- **Independent Requirements:** Unique `(partyId, kind: buying | renting)` profiles with `active`, `leadRating` (`hot | warm | cold`), price/rent range, beds/baths, types, areas, required match options, buying/financial position (sales), furnishing/pets/sharers/students (lettings).
- **Matching Predicate:** Pure deterministic matcher comparing active `buying` requirements against `effectivelyOnMarket` sale listings and active `renting` requirements against `effectivelyOnMarket` letting listings; excludes archived records, off-market listings, and `doNotEmail` contacts for automated email blasts.
- **Individual Verification:** `Verification` (`aml_id | credit | right_to_rent`) attaches to individual `person` records (beneficial owners, vendors, buyers, adult occupiers), tracking `status` (`pending | passed | failed | expired | manual_override`), `expiresAt` (time-limited visa follow-up), share code, and evidence.
- **Granular GDPR Consents:** Per channel (`email | sms | whatsapp | phone | post`) and purpose (`property_matching | general_marketing | financial_services | conveyancing_services | referral_partners`) with tri-state `granted | denied | unknown`, WhatsApp template opt-in status, and `updatedAt`.

| REST Endpoint                                                                      | RPC Procedure                                                 | Purpose                                                                 |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `GET, POST /api/v1/people` / `GET, PATCH /api/v1/people/{id}`                      | `people.list`, `people.get`, `people.create`, `people.update` | Unified person directory + duplicate detection (`409`)                  |
| `GET, POST /api/v1/companies` / `GET, PATCH /api/v1/companies/{id}`                | `people.listCompanies`, `people.upsertCompany`                | Corporate landlords, buyers, trusts, tenants                            |
| `POST /api/v1/people/{id}/archive` / `.../restore`                                 | `people.archive`, `people.restore`                            | Soft-archive & restore                                                  |
| `GET, PUT /api/v1/people/{id}/requirements/{kind}`                                 | `people.upsertRequirement`, `people.setRequirementActive`     | Independent buying & renting search criteria                            |
| `GET /api/v1/people/{id}/matches` / `GET /api/v1/properties/{id}/matches`          | `matching.forApplicant`, `matching.forProperty`               | Bi-directional property matching (`new`, `sent`, `viewed`, `dismissed`) |
| `POST /api/v1/matches/send` / `POST /api/v1/matches/{id}/dismiss`                  | `matching.send`, `matching.dismiss`, `matching.restore`       | Dispatch matches by email/print & track match history                   |
| `GET, POST /api/v1/people/{id}/verifications` / `PATCH /api/v1/verifications/{id}` | `verification.request`, `verification.recordOutcome`          | AML/ID, credit & Right to Rent checks                                   |
| `GET, PUT /api/v1/people/{id}/consents`                                            | `people.updateConsents`                                       | Channel & purpose GDPR consent matrix + hard-bounce flag                |
| `GET, PUT /api/v1/people/{id}/bank-accounts`                                       | `people.upsertBankAccount`                                    | Landlord/refund payout bank details (privileged scope)                  |
| `POST /api/v1/people/{id}/portal-invite` / `POST .../portal-revoke`                | `portal.inviteResident`, `portal.revokeAccess`                | Resident & landlord portal access lifecycle                             |

---

### Module 4 — Enquiries & Lead Intake

**Pattern:** Triage Queue

- **Status:** `unprocessed | open | qualified | converted | rejected | closed`.
- **Rules:** Requires `message` + at least one of `email` or `phone`. Deduplicates against existing `people` by normalized email or E.164 phone before converting into a `Party`, `Requirement`, `Valuation`, or `Viewing`.

| REST Endpoint                                                       | RPC Procedure                                                     | Purpose                                                          |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `GET, POST /api/v1/enquiries` / `GET, PATCH /api/v1/enquiries/{id}` | `enquiry.list`, `enquiry.get`, `enquiry.create`, `enquiry.update` | Multi-channel enquiry intake & triage                            |
| `POST /api/v1/enquiries/{id}/convert`                               | `enquiry.convert`                                                 | Atomically create/link Party + Requirement / Viewing / Valuation |
| `POST /public/v1/enquiries`                                         | —                                                                 | Public website & portal lead ingestion (branch key)              |

---

### Module 5 — Valuations, Market Appraisals & Competitor Signals

**Pattern:** Multi-Leg Milestone Workflow (Appraisal -> Sales, Lettings, or Dual Instruction)

A valuation is a first-class **property-level** appraisal that can assess **Sales**, **Lettings**, or **Both (`sales_and_lettings`)** in one visit, with independent commercial proposals, valuers, reports, and conversion outcomes per leg.

- **Scope & Upgradeability:**
  - `valuationType`: `sales | lettings | sales_and_lettings`.
  - A single-leg valuation (`sales` or `lettings`) can be upgraded mid-conversation to `sales_and_lettings` via `add-leg` (e.g. a vendor asking during a sales appraisal what the property would achieve to let) without losing history or creating a duplicate appointment.
- **Appointment vs. Outcome Separation:**
  - `appointmentStatus`: `provisional | booked | completed | not_attended | cancelled` (provisional bookings suppress external owner notifications until confirmed).
  - Derived `overallOutcome`: `open | awaiting_response | instructed_sales | instructed_lettings | instructed_both | partially_instructed | lost | cancelled`.
  - Shared owner context: `propertyId`, `branchId`, `ownerPartyIds[]`, `leadSource`, `startAt`/`endAt` (`Europe/London`), `yearsOwned`, `workDone[]`, `desiredMoveTimeframe`, `moveReasonKey` (`inherited | probate | repossession | relocating | upsizing | downsizing | lifestyle | investor | separation | moving_with_partner | self_managed | other_agent | new_rental | other`), `customStatusId`.
- **Sales Appraisal Leg (`salesAppraisal`, present when `sales | sales_and_lettings`):**
  - `valuerUserId` (can differ from lettings valuer on a joint visit), `legStatus` (`pending | completed | awaiting_response | instructed | lost | deferred | cancelled`).
  - Pricing: `lowAmountPence`, `highAmountPence`, `recommendedAmountPence`, `ownerExpectationPence`, `priceQualifier`, `tenureAssumptions`.
  - Commercial terms: `agencyType` (`sole | joint_sole | multi_agency | auction`), `feeType` (`percentage | fixed`), `feeValue`, `vatType` (`exc_vat | inc_vat`), `upfrontFeePence`, `contractLengthWeeks`.
  - Output & tracking: `salesReport` (`introMessage`, `comparableEvidence[]`, `publishedAt`, `sentToOwnerAt`, `publicReportToken`), `convertedInstructionId` (`SalesInstruction`), and `lostDetail` (`lostReason`, `competitorAgency`, `competitorValuationPence`, `competitorFeeType`, `competitorFeeValue`, `competitorContractLengthWeeks`, `marketedAgain`).
- **Lettings Appraisal Leg (`lettingsAppraisal`, present when `lettings | sales_and_lettings`):**
  - `valuerUserId`, `legStatus` (`pending | completed | awaiting_response | instructed | lost | deferred | cancelled`).
  - Pricing & yield: `lowRentPence`, `highRentPence`, `recommendedRentPence`, `ownerExpectationPence`, `rentFrequency` (`monthly | weekly | four_weekly`), `recommendedFurnishing`, `estimatedAnnualRentPence`, and derived `estimatedGrossYieldBps` when `salesAppraisal.recommendedAmountPence` is also present.
  - Commercial terms: `proposedServiceLevel` (`let_only | rent_collection | fully_managed`), `managementFeeType` (`percentage | fixed`), `managementFeeValue`, `setupFeePence`, `renewalFeePence`, `inventoryFeePence`, `vatType` (`exc_vat | inc_vat`), `complianceReadinessNotes` (EPC MEES minimum E, CP12, EICR, HMO/selective licensing gaps).
  - Output & tracking: `lettingsReport` (`introMessage`, `comparableRentals[]`, `publishedAt`, `sentToOwnerAt`, `publicReportToken`), `convertedInstructionId` (`LettingsInstruction`), and `lostDetail` (`lostReason`, `competitorAgency`, `competitorRentPence`, `competitorManagementFee`, `competitorUpfrontFeePence`, `marketedAgain`).
- **Dual-Leg Hard Invariants:**
  - **Independent leg conversion:** `instruct` accepts `legs: ("sales" | "lettings")[]`. Converting `["sales", "lettings"]` atomically creates **both** a `SalesInstruction` (Module 7) and a `LettingsInstruction` (Module 8) attached to the same permanent `Property` without overwriting each other.
  - **Partial outcomes:** Marking the sales leg `lost` or `deferred` never blocks instructing the lettings leg (and vice versa).
  - **Combined Sell-vs-Let Report & Engagement Tracking:** When `valuationType === "sales_and_lettings"`, report publishing can issue separate per-leg reports or one unified Sell-vs-Let comparison showing net sale proceeds against projected annual net rental income and gross yield. Every published proposal tracks interactive owner engagement (`proposalOpenedAt`, `viewCount`, `lastViewedAt`) to trigger timely valuer follow-ups.
- **Shared Market Comparables (`ComparableEvidence`) & CRM Prospecting:** `ComparableEvidence` stores structured sold/let evidence (address, postcode, property type, bedrooms, achieved price/rent, date, source, distance) linked to both `ValuationLeg` (WF-01) and `RentIncreaseCase` (WF-09 FTT tribunal packs). Prospecting queries surface past uninstructed valuations, withdrawn listings, expiring tenancies, and ownership tenure signals for structured re-approach campaigns.

| REST Endpoint                                                                            | RPC Procedure                                                           | Purpose                                                                              |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET, POST /api/v1/valuations` / `GET, PATCH /api/v1/valuations/{id}`                    | `valuation.list`, `valuation.get`, `valuation.book`, `valuation.update` | Book & filter appraisals (`valuationType`, `appointmentStatus`, `outcome`)           |
| `POST /api/v1/valuations/{id}/add-leg`                                                   | `valuation.addLeg`                                                      | Upgrade a single-leg valuation (`sales` or `lettings`) to `sales_and_lettings`       |
| `PATCH /api/v1/valuations/{id}/sales-leg` / `PATCH /api/v1/valuations/{id}/lettings-leg` | `valuation.updateSalesLeg`, `valuation.updateLettingsLeg`               | Record/update pricing, yield, service level, fees & comparables per leg              |
| `POST /api/v1/valuations/{id}/reports/publish`                                           | `valuation.publishReport`                                               | Publish sales, lettings, or combined Sell-vs-Let comparison report & send            |
| `GET /api/v1/valuations/{id}/reports/engagement`                                         | `valuation.getReportEngagement`                                         | Proposal open timestamps, view counts & owner engagement alerts                      |
| `POST /api/v1/valuations/{id}/instruct`                                                  | `valuation.convertToInstructions`                                       | Convert `sales`, `lettings`, or both legs atomically into Instructions               |
| `POST /api/v1/valuations/{id}/mark-lost` / `POST /api/v1/valuations/{id}/defer-leg`      | `valuation.markLegLost`, `valuation.deferLeg`                           | Record per-leg loss + competitor terms or defer one leg on a dual appraisal          |
| `GET /api/v1/valuations/competitor-signals` / `PUT /api/v1/valuations/{id}/competitors`  | `valuation.listCompetitorSignals`, `valuation.upsertCompetitorListing`  | Track withdrawn, price-reduced & long-on-market re-approach leads (sale/let)         |
| `GET /api/v1/valuations/prospects`                                                       | `valuation.listProspects`                                               | CRM prospecting queue from past appraisals, withdrawn listings & tenure signals      |
| `GET, POST /api/v1/comparables` / `PATCH /api/v1/comparables/{id}`                       | `valuation.listComparables`, `valuation.upsertComparable`               | Shared sold/let `ComparableEvidence` for appraisals (WF-01) & FTT rent packs (WF-09) |

---

### Module 6A — Listing Viewings, Access, Feedback & Conversion

**Pattern:** Listing-Bound Milestone Workflow (Booked -> Confirmed -> Attended -> Feedback & Owner Report -> Offer / Application)

A `Viewing` is a first-class **listing marketing record**, not a generic calendar block. Its time slot projects onto a `DiaryEvent` in Module 6B, while the viewing itself remains bound to a specific `listingId` (`sale` or `letting`), applicant demand, access/keys, owner feedback, and downstream offer conversion.

- **Strict Listing Binding:**
  - Every viewing requires both `listingId` and `propertyId` (derived from the listing) plus `listingKind` (`sale | letting`), so dual-marketed or re-listed properties never mix sales and lettings viewing history or conversion metrics.
  - **Booking guard:** Rejects bookings on archived or completed/terminated listings; warns (requiring explicit override) on off-market, `sold_stc`, `let_agreed`, or `withdrawn` listings.
- **Viewing Modes & Multi-Viewing Chains:**
  - `viewingMode`: `individual | block_slot | open_house` (block/open-house links multiple applicant slots to one negotiator site visit).
  - `parentViewingId`: links 2nd/3rd viewings, partner visits, or surveyor visits into one applicant-on-listing journey.
- **Access, Keys & Statutory Occupant Notice:**
  - Inherits `viewingArrangements`, `accessMethod`, `defaultKeySetId`, and `occupantNoticeRequiredHours` from the `Listing`.
  - When `accessMethod === "office_keys"`, binds `keySetId` and prompts/tracks checkout via Module 2 (`KeySet`).
  - When `occupantType === "tenants"`, auto-links the active `tenancyId` so sitting tenants receive statutory 24-hour entry notice (`occupantNoticeSentAt`) and confirm access before the slot locks.
- **3-Party Confirmation & Lifecycle:**
  - `status`: `provisional | awaiting_confirmation | confirmed | attended | no_show | cancelled`.
  - Independent confirmation flags: `agentConfirmed`, `occupantConfirmed` (vendor on a sale; sitting tenant or landlord on a let), and `applicantConfirmed`, each confirmable via staff UI or revocable tokenized links (`/public/v1/viewings/{token}`).
  - Cancellation records `cancelledBy` (`office | owner | tenant | applicant`) and `cancellationReason` without deleting history.
- **Applicant Demand & Shortlist Sync:**
  - Links `applicantPartyId`, `requirementId` (`buying` for sale listings, `renting` for letting listings), and optional `matchId`. Booking automatically advances the linked `PropertyMatch` status to `viewed` and adds the applicant to the listing's `InterestedApplicant` shortlist.
- **Follow-Up, Feedback & Vendor/Landlord Loop:**
  - `followUpEnabled` + `followUpDays >= 0` computes `followUpDueAt = startDate + followUpDays` (recomputed on reschedule).
  - Fixed 11-value outcome vocabulary: `awaiting_follow_up | not_known | further_viewing | made_offer | not_interested | no_show | requested_more_info | under_consideration | consulting_with_partner | shortlisted | left_message`.
  - Structured `ViewingFeedback`: `overallRating` (`poor | okay | good | great`), `pricePerception` (`underpriced | fair | overpriced`), `conditionRating`, `positives[]`, `objections[]`, `applicantComments`, `internalNotes`, plus explicit **Owner Sharing** (`vendorSafeSummary`, `sharedWithOwnerAt`, `ownerViewedAt` — internal negotiator notes are strictly excluded from owner/landlord views).
- **Downstream Conversion:**
  - `convert-to-offer` branches by `listingKind`: creates a `SalesOffer` (Module 7) for `sale` listings or a `LettingsOffer` / `TenancyApplication` (Module 8) for `letting` listings, sets `convertedOfferId`, and transitions follow-up outcome to `made_offer`.

| REST Endpoint                                                                | RPC Procedure                                              | Purpose                                                                             |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET, POST /api/v1/listings/{listingId}/viewings`                            | `viewing.listForListing`, `viewing.book`                   | List & book viewings directly on a Sale or Letting listing (incl. block slots)      |
| `GET /api/v1/listings/{listingId}/available-slots`                           | `viewing.getAvailableSlots`                                | Compute bookable viewing slots (negotiator diary, travel buffer, keys & 24h notice) |
| `GET /api/v1/listings/{listingId}/viewing-summary`                           | `viewing.getListingSummary`                                | Listing rollup: viewings, unique applicants, no-shows, price perception & offers    |
| `GET, PATCH /api/v1/viewings/{id}` / `POST /api/v1/viewings/{id}/reschedule` | `viewing.get`, `viewing.update`, `viewing.reschedule`      | Manage viewing details, keys/access & slot rescheduling (recomputes follow-up)      |
| `POST /api/v1/viewings/{id}/confirm` / `POST /api/v1/viewings/{id}/cancel`   | `viewing.confirmParty`, `viewing.cancel`                   | Record agent/occupant/applicant confirmations, tenant notice & cancellations        |
| `POST /api/v1/viewings/{id}/attend` / `POST /api/v1/viewings/{id}/no-show`   | `viewing.markAttended`, `viewing.markNoShow`               | Attendance tracking & automated follow-up queue activation                          |
| `POST /api/v1/viewings/{id}/feedback` / `POST .../feedback/share-with-owner` | `viewing.recordFeedback`, `viewing.shareFeedbackWithOwner` | Record 11-value outcome, structured feedback & vendor-safe marketing report share   |
| `POST /api/v1/viewings/{id}/book-second-viewing`                             | `viewing.bookFollowOn`                                     | Chain a 2nd/3rd viewing (`parentViewingId`) on the same listing                     |
| `POST /api/v1/viewings/{id}/convert-to-offer`                                | `viewing.convertToOffer`                                   | Create linked `SalesOffer` or `LettingsOffer` based on `listingKind`                |
| `GET, POST /public/v1/viewings/{token}`                                      | —                                                          | Login-free applicant/occupant confirmation, reschedule request & feedback form      |

---

### Module 6B — Diary Calendar, Appointments & Tasks

**Pattern:** Calendar + Operational Action Queue

- **Diary Events:** Unified `diary_events` (`viewing | valuation | photo_and_measure | inspection | appointment | other`) with `Europe/London` local slots, soft negotiator overlap detection (`busy`), and linked domain pointers (`viewingId`, `valuationId`, `inspectionId`, `workOrderAppointmentId`).
- **Outstanding Follow-Ups Queue:** Aggregates pending viewing, valuation, and appointment follow-ups ordered by `followUpDueAt` ascending; moving off `awaiting_follow_up` or cancelling clears the queue item.
- **Tasks:** `subject`, `description`, `category`, `priority` (`low | normal | high | urgent`), `dueDate`, `status` (`open | completed`), `assigneeUserId`, optional polymorphic entity link.

| REST Endpoint                                                   | RPC Procedure                                                             | Purpose                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------- |
| `GET, POST /api/v1/events` / `GET, PATCH /api/v1/events/{id}`   | `diary.listEvents`, `diary.createEvent`, `diary.updateEvent`              | Day, week & branch diary calendar (all event types) |
| `GET /api/v1/follow-ups` / `POST /api/v1/events/{id}/follow-up` | `diary.listFollowUps`, `diary.recordFollowUp`                             | Cross-module outstanding follow-ups queue           |
| `GET, POST /api/v1/tasks` / `PATCH, DELETE /api/v1/tasks/{id}`  | `task.list`, `task.create`, `task.update`, `task.complete`, `task.reopen` | Action queue, snooze & bulk reassign                |
| `GET /public/v1/ical/{token}.ics`                               | `diary.rotateIcalToken`                                                   | Per-user revocable read-only iCal feed              |

---

### Module 7 — Sales Instructions, Offers, Sales Progression & Chains

**Pattern:** Milestone Workflow (Instruction -> Offer -> 6-Milestone Conveyancing -> Completion)

- **Sales Instructions:** `agencyType` (`sole | joint_sole | multi_agency | auction`), `marketingPricePence`, fee packages (`upfront | completion`, `percentage | fixed`, `exc_vat | inc_vat`), `instructedAt`, `revokedAt`.
- **Offers:** `status`: `pending | relayed_to_vendor | countered | revised | accepted | declined | withdrawn | contracts_exchanged`; supports `parentOfferId` counter-offer threads, `fundingType` (`cash | mortgage | mortgage_dip | chain_dependent`), AIP/proof-of-funds links.
- **Sales Progression (`PropertySale`):**
  - `status`: `in_progress | exchanged | completed | fallen_through`.
  - **6 Fixed Core Milestones** (`progress = completedCount / 6`): `draftContractIssuedAt`, `surveyCompletedAt`, `mortgageOfferReceivedAt`, `localSearchesCompletedAt`, `contractsExchangedAt`, `completedAt`.
  - **Ordered Chain (`SaleChainMember`):** Auto-seeded immutable anchor at `position = 0` for the subject sale; negative positions = lower chain (below buyer), positive = upper chain (above vendor); atomic reorder preserves anchor integrity. Supports `externalChainId` for automated ingestion from external chain-intelligence feeds, raising `chain_broken` and `delay_detected` risk alerts when upstream/downstream conveyancing stalls.
  - **Hard Invariants:** Only open offers can be accepted; accepting atomically creates one `PropertySale` copying price/solicitors/fee defaults; later edits on `PropertySale` never overwrite the original `Offer`; direct `completed -> fallen_through` is blocked without an audited `reopen` (which clears `completedAt` / `fallenThroughDate`).

| REST Endpoint                                                                      | RPC Procedure                                                                   | Purpose                                                                  |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET, POST /api/v1/sales/instructions` / `PATCH .../instructions/{id}`             | `sales.createInstruction`, `sales.updateInstruction`, `sales.revokeInstruction` | Sales terms, fee schedule & marketing authority                          |
| `GET, POST /api/v1/sales/offers` / `GET, PATCH .../offers/{id}`                    | `sales.listOffers`, `sales.createOffer`, `sales.counterOffer`                   | Offer & counter-offer negotiation                                        |
| `POST /api/v1/sales/offers/{id}/accept` / `.../decline` / `.../withdraw`           | `sales.acceptOffer`, `sales.declineOffer`, `sales.withdrawOffer`                | Atomic offer acceptance creating `PropertySale`                          |
| `GET /api/v1/sales/progression` / `GET, PATCH .../progression/{id}`                | `sales.listProgression`, `sales.getProgression`, `sales.updateMilestones`       | 6-milestone tracker, solicitors & commercials                            |
| `POST /api/v1/sales/progression/{id}/memorandum`                                   | `sales.issueMemorandumOfSale`                                                   | Generate & dispatch 4-party Memorandum of Sale                           |
| `POST /api/v1/sales/progression/{id}/complete` / `.../fall-through` / `.../reopen` | `sales.completeSale`, `sales.markFallenThrough`, `sales.reopenSale`             | Terminal states, fee invoice trigger & audited reopen                    |
| `GET, POST /api/v1/sales/progression/{id}/chain` / `PUT .../chain/reorder`         | `sales.upsertChainMember`, `sales.reorderChain`, `sales.removeChainMember`      | Ordered upper/lower chain management                                     |
| `POST /api/v1/sales/progression/{id}/chain/sync`                                   | `sales.ingestChainUpdate`                                                       | Ingest automated chain-intelligence milestones & delay/break risk alerts |
| `GET, POST /api/v1/solicitors` / `PATCH /api/v1/solicitors/{id}`                   | `solicitor.list`, `solicitor.upsert`                                            | Shared solicitor firms & conveyancers directory                          |

---

### Module 8 — Lettings Instructions, Offers, Holding Deposits, Applications & Referencing

**Pattern:** Milestone Workflow (Instruction -> Offer -> Application -> Referencing -> Move-In)

- **Holding Deposit (Tenant Fees Act 2019):** Server enforces statutory max = **1 week's rent** (`floor(annualRentPence / 52)`), tracks 15-day `agreementDeadlineAt`, and final `disposition` (`applied_to_rent | applied_to_deposit | refunded | retained_for_default`).
- **Tenancy Applications:** `status`: `created | pending | in_progress | accepted | declined | withdrawn | cancelled`. Binds `lead_tenant`, `tenant`, `guarantor`, and non-liable `permitted_occupier` / under-18 records (needed for Right to Rent and HMO headcount).
- **Referencing & Affordability:** Computes rent share per tenant, monthly income, and affordability multiple; tracks ID/Right to Rent, credit, employer, landlord, and guarantor checks (`not_started | in_progress | passed | failed | passed_with_guarantor`).
- **Atomic Conversion:** Accepting an application creates an `open` `Tenancy`, transfers all parties & guarantors, marks listing `let_agreed`, and blocks duplicate conversion.

| REST Endpoint                                                                            | RPC Procedure                                                                           | Purpose                                                      |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `GET, POST /api/v1/lettings/instructions` / `PATCH .../instructions/{id}`                | `lettings.createInstruction`, `lettings.updateInstruction`                              | Lettings terms, service level & fee templates                |
| `GET, POST /api/v1/lettings/offers` / `POST .../offers/{id}/decide`                      | `lettings.createOffer`, `lettings.decideOffer`                                          | Rent offer, move-in date, pets/smokers, conditions           |
| `GET, POST /api/v1/lettings/applications` / `GET, PATCH .../applications/{id}`           | `lettings.listApplications`, `lettings.createApplication`, `lettings.updateApplication` | Pre-tenancy application & party roster                       |
| `POST /api/v1/lettings/applications/{id}/holding-deposit`                                | `lettings.recordHoldingDeposit`                                                         | Statutory 1-week capped holding deposit + disposition        |
| `POST /api/v1/lettings/applications/{id}/referencing` / `PATCH /api/v1/referencing/{id}` | `lettings.startReferencing`, `lettings.updateReferencing`                               | Affordability, credit, employer, landlord & guarantor checks |
| `POST /api/v1/lettings/applications/{id}/accept`                                         | `lettings.acceptApplication`                                                            | Atomically convert application to `open` Tenancy             |

---

### Module 9 — Tenancies, Deposits, Meter Readings, Inspections, Renewals & Move-Outs

**Pattern:** Milestone Workflow (`Open -> Active` and `Ending -> Terminated`) + Active Management Record

- **Tenancy Types:** `assured_shorthold | assured_periodic | assured | non_assured | excluded | regulated | company_let | hmo | licence`.
- **Service Levels:** `let_only | rent_collection | fully_managed | other`.
- **Status:** `open | active | expiring | renewing | renewed | ending | terminated | cancelled`.
- **Deposit Protection & Deposit Replacement Schemes (England Statutory Rules):**
  - Max cash cap: **5 weeks' rent** if annual rent `< £50,000`, **6 weeks' rent** if `>= £50,000`.
  - Schemes: `dps_custodial | dps_insured | tds_custodial | tds_insured | mydeposits_custodial | mydeposits_insured | safedeposits_scotland | lps_scotland | mydeposits_scotland | deposit_replacement_scheme | none`.
  - Tracks `tdpReference`, `depositProtectedAt`, and `prescribedInfoServedAt` (30-day statutory deadline).
  - **Deposit Replacement Policy (`DepositReplacementPolicy`):** Optional no-deposit alternative recording `provider`, `policyNumber`, `coverWeeks`, `tenantFeePence`, `status` (`quoted | active | claimed | settled | cancelled`), and end-of-tenancy claim/dispute workflows (must always remain an optional tenant choice alongside a cash deposit option).
- **Structured Inspections & External Inventory Clerks:** `Inspection` supports both internal staff and assigned external inventory clerks (`externalClerkContactId`), structured room-by-room condition and cleanliness items with timestamped photos, smoke/CO alarm test proof, meter reading capture, webhook ingestion from external inspection apps, and a **tenant 7-day check-in sign-off and comment window** (`tenantSignedOffAt`, `tenantComments[]`) before locking the baseline inventory.
- **Hard Lifecycle Guards:**
  - `open -> active`: requires `>= 1` lead tenant, valid dates; for `rent_collection` / `fully_managed`, atomically raises initial rent, deposit, and landlord setup fee invoices and advances `nextRentDueDate`.
  - Cannot remove the `lead_tenant` until reassigned; supports mid-tenancy sharer swaps (`movedInDate`, `movedOutDate`, `sharePercentage`).
  - **Section 21 Validity Check:** Warns/blocks notice generation if deposit is unprotected past 30 days, PI/CP12/EPC/How to Rent are unserved, or required HMO/selective licence is missing.
  - **Zero-Balance Termination Guard:** Blocks `active -> terminated` (and `open -> cancelled`) while tenant arrears, unallocated credits, agent-held deposits, or unsettled landlord balances remain non-zero (unless explicit manager override + settlement journal).

| REST Endpoint                                                                     | RPC Procedure                                                                     | Purpose                                                                       |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `GET, POST /api/v1/tenancies` / `GET, PATCH /api/v1/tenancies/{id}`               | `tenancy.list`, `tenancy.get`, `tenancy.create`, `tenancy.update`                 | Tenancy terms, rent schedule, fees & move-in checklist                        |
| `POST /api/v1/tenancies/{id}/activate`                                            | `tenancy.activate`                                                                | Activate tenancy & raise initial ledger charges                               |
| `PUT /api/v1/tenancies/{id}/parties`                                              | `tenancy.updateParties`                                                           | Manage lead tenant, co-tenants, sharer swaps & guarantors                     |
| `GET, PATCH /api/v1/tenancies/{id}/deposit` / `POST .../deposit/serve-pi`         | `tenancy.updateDeposit`, `tenancy.markPiServed`                                   | TDP scheme protection, cap check & Prescribed Info                            |
| `GET, POST /api/v1/tenancies/{id}/deposit-replacement` / `POST .../claims`        | `tenancy.upsertDepositReplacement`, `tenancy.submitDepositReplacementClaim`       | Optional deposit replacement policy & end-of-tenancy claims                   |
| `POST /api/v1/tenancies/{id}/renew` / `POST .../roll-periodic`                    | `tenancy.renew`, `tenancy.rollPeriodic`                                           | Fixed-term renewal or periodic rollover                                       |
| `GET, POST /api/v1/tenancies/{id}/rent-increases` / `POST .../tribunal`           | `rentIncrease.propose`, `rentIncrease.serveForm4a`, `rentIncrease.recordTribunal` | Renters' Rights Act Section 13 (Form 4A, 12m cap, 2m notice & FTT)            |
| `GET, POST /api/v1/tenancies/{id}/decants` / `POST /api/v1/decants/{id}/return`   | `decant.create`, `decant.authorise`, `decant.place`, `decant.completeReturn`      | Emergency/planned temporary & permanent decants + rent abatement              |
| `POST /api/v1/tenancies/{id}/notice` / `POST .../terminate` / `POST .../cancel`   | `tenancy.serveNotice`, `tenancy.terminate`, `tenancy.cancel`                      | Sec 8 / Sec 21 (transitional) / Tenant notice, check-out & zero-balance guard |
| `GET, POST /api/v1/tenancies/{id}/meter-readings`                                 | `tenancy.recordMeterReading`                                                      | Move-in, inspection & move-out gas/electric/water readings                    |
| `GET, POST /api/v1/tenancies/{id}/maintenance`                                    | `maintenance.listForTenancy`, `maintenance.createForTenancy`                      | Tenancy-scoped repair history, open issues & tenant recharges                 |
| `GET, POST /api/v1/inspections` / `GET, PATCH /api/v1/inspections/{id}`           | `inspection.list`, `inspection.schedule`, `inspection.complete`                   | Move-in, routine, mid-term, check-out & void inspections                      |
| `POST /api/v1/inspections/{id}/ingest` / `POST /api/v1/inspections/{id}/sign-off` | `inspection.ingestExternalReport`, `inspection.recordTenantSignOff`               | External clerk room-by-room report ingest & 7-day tenant check-in sign-off    |

---

### Module 10 — Reactive Maintenance: Tenant Intake, Quotes, WAL, Access & Works Orders

**Pattern:** Milestone Workflow (Tenant/Property Issue Intake -> Management Authority & Self-Help -> Quote / WAL Approval -> Tenant Access & Works Order -> Tenant Sign-Off -> Dual-Sided Invoice / Recharge)

Separates **Issues** (what is wrong at a tenanted unit, void property, or communal block) from **Quotes** (contractor estimates) and **Works Orders** (authorised contractor instructions, tenant-agreed appointments, completions, and invoices), while keeping the **Tenant & active Tenancy** first-class at every step.

- **Active Tenancy, Co-Tenant & Service-Level Binding:**
  - Every occupied-unit issue auto-resolves and binds `tenancyId` (the active `Tenancy`), `reportedByPartyId` (verified `TenancyParty` — lead tenant, co-tenant, or permitted occupier), and `affectedOccupierPartyIds[]` (all adult tenants on that tenancy so co-tenants in joint ASTs/HMOs share status updates and appointment confirmations). Void or block communal issues set `tenancyId = null` (`locationScope: private | communal`).
  - **Management Authority Gate:** Inherits `tenancy.serviceLevel` (`let_only | rent_collection | fully_managed`). On `let_only` tenancies, the API stamps `managementAuthority = landlord_self_managed`, blocks agency contractor instruction by default, notifies the landlord, and routes the issue to `landlord_to_fix` unless the landlord grants explicit one-off authority.
- **2-Stage External Intake, Fault Tree & Tenant Self-Help:**
  - `IssueDraft` stages `faultId` (hierarchical `FaultTree` leaf), self-help guidance acknowledgement (e.g. tripped RCD, boiler pressure, radiator bleed, condensation ventilation — deflecting tenant-fixable faults before logging a works order), tenant-uploaded photos/video, `Asset` links, and initial `accessPreference` + `availabilityWindows[]`, then atomically commits to a live `MaintenanceIssue`.
- **Issue Types, Priority & Statutory Hazards (HHSRS / Awaab's Law):**
  - `issueType`: `reactive | general_enquiry | planned | remedial | further_works`.
  - `priority`: `emergency` (24h), `urgent` (3–5d), `routine_high` (7d), `routine_normal` (14d), `routine_low` (28d) + `vulnerableOccupier` flag.
  - `hazardCategory`: `none | damp_and_mould | gas_leak | electrical_hazard | no_heating_hot_water | structural_security` — enforces statutory investigation & repair SLA clocks (`investigationDueAt`, `remediationDueAt`).
- **Tenant Access Consent, Statutory 24h Entry Notice & Keys:**
  - Captures `accessPreference` (`tenant_present | permission_to_use_keys | call_to_arrange`), `availabilityWindows[]`, and `accessNotes` (pets, alarm code, parking, vulnerability).
  - Booking a `WorkOrderAppointment` on an occupied tenancy enforces quiet-enjoyment rules: requires either explicit **tenant slot confirmation** (`tenantConfirmedAt`), pre-granted `permission_to_use_keys` (binding a `KeySet` from Module 2 for contractor checkout), or **statutory 24-hour written entry notice** (`entryNoticeSentAt`; emergency overrides require `emergencyAccessReason`).
  - `recordNoAccess` attaches timestamped photo proof, notifies tenant and negotiator, and optionally queues a missed-appointment tenant recharge.
- **Works Authorisation Limit (WAL) Cascade:** `agencyDefault -> landlordWal -> blockDefault -> issueOverride` bounded by staff `approvalLimitPence`. Direct instruction is allowed up to WAL; over WAL requires `Quote -> QuoteApprovalRequest -> Approval` (or contractor `quoteInstead` when a direct job exceeds WAL).
- **Tenant Completion Sign-Off:** When a contractor marks a `WorkOrder` completed, affected tenants receive completion confirmation and can record `tenantSignOffStatus` (`confirmed_resolved | still_unresolved | follow_up_needed`) + satisfaction rating; marking `still_unresolved` flags the issue for agency review before final invoice sign-off.
- **Dual-Sided Job Financials & Tenant Recharges:**
  - Every `Quote` and `WorkOrder` stores **Payable (Agency -> Contractor)** (`payableNet/Tax/GrossPence`) and **Receivable (Landlord -> Agency)** (`receivableNet/Tax/GrossPence`, supporting commission/markup), plus explicit `costAllocation` (`landlord | tenant_recharge | split | agency | block_cost_code`).
  - When `costAllocation` includes `tenant_recharge` (tenant-caused damage or no-access fee), invoice approval posts a linked `tenant_invoice` `Charge` directly onto `tenancyId` in Module 13 (with photo evidence, tenant notice, and dispute/deposit-deduction flag).
- **Scoped 3-Way Comms & Resident Portal:**
  - Thread messages carry explicit audience (`internal | tenant_visible | landlord_visible | contractor_visible`) so private landlord WAL/margin notes never leak to tenants or contractors.
  - Resident portal endpoints strictly expose issues on the resident's `tenancyId` (plus communal issues on their `blockId` with private financials redacted).

| REST Endpoint                                                                                                   | RPC Procedure                                                                                          | Purpose                                                                              |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `GET /api/v1/maintenance/fault-tree`                                                                            | `maintenance.getFaultTree`                                                                             | Hierarchical fault categories, self-help deflections, warnings & Q&A prompts         |
| `POST /api/v1/maintenance/drafts` / `POST .../drafts/{id}/commit`                                               | `maintenance.createDraft`, `maintenance.commitDraft`                                                   | 2-stage tenant/portal issue staging (media, access prefs) + atomic commit            |
| `GET, POST /api/v1/maintenance/issues` / `GET, PATCH .../issues/{id}`                                           | `maintenance.listIssues`, `maintenance.getIssue`, `maintenance.createIssue`, `maintenance.updateIssue` | Issue triage, tenancy/hazard binding, WAL & SLA management                           |
| `POST /api/v1/maintenance/issues/merge`                                                                         | `maintenance.mergeIssues`                                                                              | Close duplicate issues & spawn merged issue                                          |
| `POST /api/v1/maintenance/issues/{id}/further-works`                                                            | `maintenance.createFurtherWorks`                                                                       | Spawn linked child issue from active repair                                          |
| `GET, POST /api/v1/maintenance/issues/{id}/quotes` / `PATCH .../quotes/{id}`                                    | `maintenance.requestQuotes`, `maintenance.submitQuote`, `maintenance.amendQuote`                       | Itemised contractor quotes & amendments                                              |
| `POST /api/v1/maintenance/quotes/{id}/request-approval` / `.../decide`                                          | `maintenance.requestQuoteApproval`, `maintenance.decideQuote`                                          | Landlord / manager WAL sign-off (portal or tokenized link)                           |
| `GET, POST /api/v1/maintenance/work-orders` / `GET, PATCH .../work-orders/{id}`                                 | `maintenance.instructWorkOrder`, `maintenance.listWorkOrders`, `maintenance.updateWorkOrder`           | Direct or quote-backed works orders, PO refs & hand-back                             |
| `POST /api/v1/maintenance/work-orders/{id}/quote-instead`                                                       | `maintenance.quoteInstead`                                                                             | Contractor declines direct WAL job and submits quote                                 |
| `POST /api/v1/maintenance/work-orders/{id}/appointments` / `.../no-access`                                      | `maintenance.bookAppointment`, `maintenance.serveEntryNotice`, `maintenance.recordNoAccess`            | Tenant-confirmed attendance slots, 24h entry notice, key binding & no-access proof   |
| `POST /api/v1/maintenance/work-orders/{id}/complete` / `.../submit-invoice`                                     | `maintenance.completeWorkOrder`, `maintenance.submitInvoice`, `maintenance.createTenantRecharge`       | Completion certs + dual-sided invoice & tenant recharge posting to Module 13         |
| `GET, POST /api/v1/resident-portal/maintenance` / `POST .../appointments/{id}/confirm` / `POST .../sign-off`    | `residentPortal.listIssues`, `residentPortal.confirmAppointment`, `residentPortal.signOffRepair`       | Tenant-isolated repair reporting, slot confirmation, messaging & resolution sign-off |
| `POST /public/v1/repairs/report` / `GET, POST /public/v1/repairs/{token}` / `POST /public/v1/approvals/{token}` | —                                                                                                      | Login-free tenant repair report/tracking/access-confirm & landlord quote approval    |

---

### Module 11 — Planned Maintenance & UK Statutory Compliance Register

**Pattern:** Cyclical Register (Valid -> Expiring -> Renewed) + Remedial Spawning

- **3-Tier Cyclical Engine:**
  1. `ComplianceProgrammeDef` (Template): `certificateType`, `isStatutory`, `frequencyValue/Unit`, `instructionOffsetValue/Unit`, `costCode`, `requiresReview`.
  2. `ComplianceProgramme` (Property/Block Binding): tracks `complianceState` (`valid | expiring_soon | expired | remedial_required | missing | booked | not_applicable`), `mostRecentEventId`, `mostRecentCompliantEventId`. Explicit `not_applicable` distinguishes all-electric properties (no gas) from `missing`.
  3. `ComplianceEvent` (Scheduled Cycle): `pending -> instruction_requested -> awaiting_approval -> in_progress -> awaiting_review -> (complete | remedials_raised | completed_remedials_raised)`.
- **UK Statutory Certificate Taxonomy (45+ typed keys):**
  - Core statutory: `gas_safety_cp12` (12m, 2-month early-renewal MOT anniversary preservation), `electrical_eicr` (5y, 28d C1/C2 remedial SLA), `electrical_eic`, `pat_testing`, `epc` (10y, MEES min E), `smoke_alarm`, `carbon_monoxide`, `legionella`, `right_to_rent`, `deposit_prescribed_info`, `how_to_rent`.
  - Licensing: `hmo_licence`, `additional_licensing`, `selective_licensing`, `landlord_registration`, `rent_smart_wales`.
  - Fire & block: `fire_risk_assessment`, `fire_alarm_grade_a`, `fire_alarm_grade_d`, `fire_door_assessment`, `fire_equipment`, `smoke_ventilation_aov`, `sprinkler_system`, `emergency_lighting_safety`, `asbestos_check`.
  - Plant & insurance: `boiler_service`, `oil_safety_check`, `hetas_solid_fuel`, `chimney_sweep`, `air_source_heat_pump`, `hiu_service`, `unvented_hot_water_cylinder`, `heat_recovery_system`, `piv_servicing`, `building_insurance`, `rent_guarantee_insurance`.
- **Nightly Worker Sweep (`apps/worker`):** Recalculates expiry states (`60/30/14` day alerts), creates staff tasks, and triggers `instructionDate` planned work orders.

| REST Endpoint                                                           | RPC Procedure                                                                           | Purpose                                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET, POST /api/v1/compliance/definitions`                              | `compliance.listDefs`, `compliance.upsertDef`                                           | Recurring statutory programme templates                                        |
| `GET, POST /api/v1/compliance/programmes` / `PATCH .../programmes/{id}` | `compliance.listProgrammes`, `compliance.bindProgramme`, `compliance.markNotApplicable` | Property/block compliance register & status                                    |
| `GET, POST /api/v1/compliance/events` / `POST .../events/{id}/complete` | `compliance.listEvents`, `compliance.recordRenewal`, `compliance.reviewEvent`           | Certificate upload, verification gate & next-cycle scheduling                  |
| `POST /api/v1/compliance/events/{id}/serve-tenant`                      | `compliance.markServedToTenant`                                                         | Record tenant delivery date & proof                                            |
| `POST /api/v1/compliance/events/{id}/remedial`                          | `compliance.createRemedialIssue`                                                        | Spawn linked `remedial` issue in Module 10                                     |
| `POST /api/v1/compliance/events/{id}/external-order`                    | `compliance.dispatchExternalOrder`, `compliance.ingestExternalCertificate`              | Dispatch CP12/EICR/EPC order to national fulfilment partner & auto-ingest cert |

---

### Module 12 — Suppliers, Contractors & Contractor Portal

**Pattern:** Supplier Directory + Compliance Ledger

- **Supplier Profile:** Company/contact details, canonical `trades[]` (with search synonyms), coverage postcodes, out-of-hours flag, call-out & hourly rates, VAT registration, payment terms (`Net 14/30`, `On Completion`), bank details, visibility (`public | private`), preferred links per property/block/landlord.
- **Certifications & Insurance:** Unique per certification name per contractor (`pli`, `employers_liability`, `gas_safe`, `niceic`, `napit`, `hetas`, `fgas`, `safecontractor`) with registration #, document, and `expiryDate` (optional hard dispatch block on expired PLI/Gas Safe).
- **Contractor Portal Accounts (`apps/contractor`):** Multi-user team (`owner | engineer | accounts`), invite token flow, and public contractor onboarding application queue.

| REST Endpoint                                                                      | RPC Procedure                                            | Purpose                                                 |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| `GET, POST /api/v1/contractors` / `GET, PATCH /api/v1/contractors/{id}`            | `contractor.list`, `contractor.get`, `contractor.upsert` | Approved trades & business contacts directory           |
| `GET /api/v1/contractors/trades`                                                   | `contractor.listTrades`                                  | Canonical trade taxonomy with search synonyms           |
| `GET, PUT /api/v1/contractors/{id}/certifications`                                 | `contractor.upsertCertification`                         | PLI, Gas Safe, NICEIC & expiry compliance               |
| `GET, PUT /api/v1/properties/{id}/preferred-contractors`                           | `contractor.setPropertyPreferred`                        | Property/block preferred & warranty supplier precedence |
| `POST /api/v1/contractors/{id}/users/invite` / `POST /public/v1/contractors/apply` | `contractor.inviteUser`, `contractor.reviewApplication`  | Contractor portal team management & public applications |
| `GET /api/v1/contractor-portal/work-orders`                                        | `contractorPortal.listWorkOrders`                        | Strictly isolated supplier-scoped job & invoice desk    |

---

### Module 13 — UK Client Accounting & Double-Entry Ledger (ARLA / CMP)

**Pattern:** Immutable Double-Entry Financial Ledger + Periodic Billing Cycles

Built around strict **ARLA / Propertymark Client Money Protection** invariants: every posted financial event creates an immutable, balanced journal (`SUM(debitPence) === SUM(creditPence)`). Corrections post mirrored reversals (`reversesEntryId`) or credit notes—never silent row edits.

- **Segregated Bank Accounts:** `client_account`, `deposit_account`, `office_account` bound to `LegalEntity`.
- **System Ledger Control Accounts:** `client_bank`, `tenant_receivable`, `landlord_payable`, `contractor_payable`, `deposit_held`, `agency_commission`, `vat_control`, `suspense`.
- **VAT Engine:** Half-up integer-pence computation supporting `vat_exclusive`, `vat_inclusive`, `standard`, `reduced`, `zero_rated`, `exempt`.
- **Charges / Unified Invoices:** `invoiceType` (`rent_demand | tenant_invoice | landlord_invoice | deposit_invoice | contractor_invoice`), 34 nominal charge categories (Maintenance, Deposit, Fees, Utilities, Gas/EICR/EPC, Insurance, Service Charge, Ground Rent, Keys, Inventory, etc.), `rechargeTarget` (`landlord | tenant | agency`), arrears controls (`excludeFromArrears`, `showInArrearsAfterDays`).
- **Receipts & Allocations:** Methods (`bacs | standing_order | direct_debit | bank_transfer | card | cash | cheque | journal | receipt_import`), split allocations (oldest-first suggestion), linked reversals (`originalReceiptId` / `reversalReceiptId`), edit/delete lock once reconciled or statement-finalized.
- **Landlord Statements & Minimum Float:** `draft -> finalized -> paid` with sequential `statementNumber`, automatic rent/fee/VAT/expense aggregation, configurable `minimumBalancePence` float retention, and lock on finalization.
- **BACS Runs, Open Banking, Virtual IBANs, Bank Reconciliation & HMRC NRL:** Bulk landlord/contractor BACS payout CSV generation (verifying sufficient cleared landlord funds per property); live Open Banking (AISP) statement feeds, optional Open Banking (PISP) rent payment initiation, and per-tenancy Virtual IBAN routing for instant automated rent matching (feeding WF-11 freshness checks); CSV/OFX/live bank reconciliation requiring `£0.00` variance; Non-Resident Landlord (NRL) automatic basic-rate tax withholding, quarterly returns, and annual HMRC EOY reports.

| REST Endpoint                                                                 | RPC Procedure                                                                                                     | Purpose                                                                |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `GET, POST /api/v1/accounts/bank-accounts`                                    | `accounts.listBankAccounts`, `accounts.upsertBankAccount`                                                         | Client, deposit & office bank accounts                                 |
| `GET /api/v1/accounts/ledger/accounts` / `GET, POST .../journals`             | `accounts.listLedger`, `accounts.postJournal`, `accounts.reverseJournal`                                          | Chart of accounts, trial balance & balanced journals                   |
| `GET, POST /api/v1/accounts/charges` / `GET, PATCH .../charges/{id}`          | `accounts.listCharges`, `accounts.createCharge`, `accounts.cancelCharge`                                          | Rent demands, fees, contractor invoices (incl. PDF upload)             |
| `POST /api/v1/accounts/rent-demands/generate`                                 | `accounts.generateRentDemands`                                                                                    | Bulk scheduled rent demands + paired management fees                   |
| `GET, POST /api/v1/accounts/receipts` / `POST .../receipts/{id}/reverse`      | `accounts.recordReceipt`, `accounts.bulkReceiptRent`, `accounts.reverseReceipt`                                   | Inbound receipts, standing order matching & reversals                  |
| `POST /api/v1/accounts/allocations`                                           | `accounts.allocatePayment`                                                                                        | Split/auto-allocate receipts against unpaid charges                    |
| `GET /api/v1/accounts/deposits/unremitted` / `POST .../deposits/remit`        | `accounts.listUnremittedDeposits`, `accounts.remitDeposit`                                                        | Agent-held deposit queue & TDP scheme payout                           |
| `GET, POST /api/v1/accounts/statements` / `POST .../statements/{id}/finalize` | `accounts.generateStatement`, `accounts.finalizeStatement`                                                        | Monthly landlord statements, float retentions, NRL & fraud holds       |
| `GET, POST /api/v1/accounts/payment-runs` / `GET .../payment-runs/{id}/bacs`  | `accounts.createPaymentRun`, `accounts.approvePaymentRun`, `accounts.exportBacsFile`, `accounts.handleBacsReturn` | Dual-approved landlord & contractor BACS runs + bounce recovery        |
| `GET, POST /api/v1/accounts/arrears` / `POST .../arrears/{id}/payment-plans`  | `arrears.list`, `arrears.runDailyChase`, `arrears.createPaymentPlan`, `arrears.notifyRgi`                         | Monthly rent chasing ladder, guarantor/RGI alerts & payment plans      |
| `GET, POST /api/v1/accounts/reconciliations`                                  | `accounts.importBankFeed`, `accounts.reconcileStatement`                                                          | Bank statement matching & £0.00-variance lock                          |
| `POST /api/v1/accounts/bank-feeds/webhook` / `POST .../open-banking/pay`      | `accounts.ingestBankFeedWebhook`, `accounts.initiateOpenBankingPayment`                                           | Live Open Banking (AISP/PISP) & per-tenancy Virtual IBAN rent matching |
| `GET /api/v1/accounts/transactions`                                           | `accounts.listTransactions`                                                                                       | Property, landlord, tenant & contractor subledger statements           |
| `GET /api/v1/accounts/hmrc/nrl` / `GET .../hmrc/eoy` / `GET .../vat-return`   | `accounts.nrlReport`, `accounts.hmrcEoyReport`, `accounts.vatReturn`                                              | UK NRL tax withholding, HMRC EOY & VAT summaries                       |

---

### Module 14 — Documents, Merge Templates, File Vault, E-Signing & Questionnaires

**Pattern:** Document Library + E-Sign 3-Step Workflow

- **Merge Templates:** Grouped (`customer | property | tenancy | offer | property_sale | accounts | email_notification`) with typed merge-field validation, sanitized HTML, page setup, and server-side PDF rendering (`apps/worker`).
- **File Vault:** Polymorphic entity linkage, presigned S3 upload/download (enforced MIME allowlist, 30 MB max), portal visibility controls, and revocable time-limited public share links.
- **E-Sign Envelopes:** `created -> in_progress -> completed | voided | declined`; sequential or parallel multi-role signers, per-signer tokens, IP/User-Agent capture, SHA-256 hash, stamped PDF + audit certificate.
- **Questionnaires:** Schema-validated digital forms (Material Information, referencing, landlord onboarding, inspection checklists) that map verified answers back to core records.

| REST Endpoint                                                            | RPC Procedure                                                        | Purpose                                             |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | --------------------------------------------------- |
| `GET, POST /api/v1/templates` / `PATCH /api/v1/templates/{id}`           | `docs.listTemplates`, `docs.upsertTemplate`                          | Merge template library & field registry             |
| `POST /api/v1/documents/merge` / `POST /api/v1/documents/upload-url`     | `docs.mergeTemplate`, `docs.requestUploadUrl`, `docs.finalizeUpload` | Generated PDFs & presigned vault uploads            |
| `GET, DELETE /api/v1/documents/{id}` / `GET .../documents/{id}/download` | `docs.list`, `docs.getDownloadUrl`, `docs.createShareLink`           | Polymorphic document vault & revocable public links |
| `GET, POST /api/v1/envelopes` / `POST .../envelopes/{id}/void`           | `esign.createEnvelope`, `esign.listEnvelopes`, `esign.voidEnvelope`  | Multi-party e-sign envelopes                        |
| `GET, POST /public/v1/sign/{token}`                                      | —                                                                    | Login-free signer view & signature capture          |
| `GET, POST /api/v1/questionnaires` / `POST /public/v1/forms/{token}`     | `forms.sendQuestionnaire`, `forms.applyResponses`                    | Digital questionnaires & verified field sync        |

---

### Module 15 — Notes, Activity Timeline, Communications & Complaints (TPO / PRS)

**Pattern:** Audit Log + Inbox + Statutory SLA Workflow (`Complaints`)

- **Layered Records:**
  - `AuditEvent`: immutable append-only log with before/after JSON diffs across every mutation.
  - `FileNote`: editable staff notes (`file_note | phone_call | email | sms | vendor_update`) with optional `updateLastContactedAt` and attachments.
  - `StickyNote`: short plain-text banner alerts pinned to a record.
- **Complaints (UK Redress Scheme SLA):** `logged -> acknowledged (3 working days) -> investigating -> stage_1_issued (15 working days) -> stage_2_review -> final_viewpoint (8 weeks) -> ombudsman_referred -> resolved`. Tracks SLA deadlines, breach alerts, root cause, redress (apology/goodwill/fee waiver/remedial), and ombudsman case ID.
- **Communications, Telephony (VoIP) & WhatsApp Business:** Unified email, SMS, official WhatsApp Business shared inbox (enforcing approved templates and 24-hour customer service windows), and portal messaging with delivery and hard-bounce webhooks (auto-setting `doNotEmail` on permanent bounces). First-class `CallRecord` entities ingest inbound/outbound VoIP call metadata (`direction`, `durationSec`, `recordingUrl`, `transcript`, `aiSummary`, `missedCall`), power instant caller screen-pop against `Party` records, and automatically convert unanswered inbound calls into Module 4 enquiries.

| REST Endpoint                                                         | RPC Procedure                                                                | Purpose                                                                     |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `GET, POST /api/v1/notes` / `PATCH, DELETE /api/v1/notes/{id}`        | `notes.list`, `notes.create`, `notes.update`                                 | Polymorphic staff file notes & call logs                                    |
| `GET, POST /api/v1/sticky-notes` / `DELETE /api/v1/sticky-notes/{id}` | `notes.upsertSticky`, `notes.deleteSticky`                                   | Pinned plain-text record alerts                                             |
| `GET /api/v1/activity` / `GET /api/v1/audit-events`                   | `audit.listActivity`, `audit.listEvents`                                     | Unified timeline & immutable compliance audit diff log                      |
| `GET, POST /api/v1/messages`                                          | `comms.sendEmail`, `comms.sendSms`, `comms.postPortalMessage`                | Scoped 3-way messaging & outbound comms log                                 |
| `GET, POST /api/v1/calls` / `GET /api/v1/calls/screen-pop`            | `comms.logCall`, `comms.screenPop`, `comms.sendWhatsApp`                     | VoIP call logs/recordings/transcripts, screen-pop & WhatsApp Business inbox |
| `GET, POST /api/v1/complaints` / `GET, PATCH /api/v1/complaints/{id}` | `complaint.list`, `complaint.get`, `complaint.log`, `complaint.advanceStage` | TPO/PRS complaints register & statutory SLA tracker                         |

---

### Module 16 — Portals, Website Property Feed & Syndication

**Pattern:** Feed & Outbox Sync Engine

- **Portal Syndication:** Per-branch channel configuration supporting real-time JSON/REST push and scheduled batch export, canonical property-type/qualifier mapping, per-property opt-out flags, full request/response logs, and manual re-sync triggers.
- **Public Website Feed:** High-throughput cached JSON/XML feed serving `effectivelyOnMarket` listings with ordered media, floorplans, rooms, EPC, and UK NTS Material Information Parts A/B/C.

| REST Endpoint                                                              | RPC Procedure                                                      | Purpose                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| `GET, PUT /api/v1/portals` / `POST /api/v1/properties/{id}/portals/sync`   | `portals.listConfigs`, `portals.upsertConfig`, `portals.forceSync` | Portal channel setup & manual property re-sync           |
| `GET /api/v1/portals/logs`                                                 | `portals.listSyncLogs`                                             | Outbound payload & portal response audit                 |
| `GET /public/v1/feeds/properties` / `GET /public/v1/feeds/properties/{id}` | —                                                                  | Public branch-keyed website search & listing detail feed |

---

### Module 17 — Reports, Analytics & Exports

**Pattern:** Read-Only Analytics & Export Engine

| REST Endpoint                                       | RPC Procedure                | Purpose                                                                                                                                    |
| --------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/reports/sales`                         | `reports.salesPipeline`      | Valuations by month, instruction conversion, SSTC velocity, fall-through rate, projected fees                                              |
| `GET /api/v1/reports/lettings`                      | `reports.lettingsOverview`   | Lettings valuations & instruction conversion, managed vs let-only portfolio, rent roll, renewals due, arrears aging (`0–30 / 31–60 / 60+`) |
| `GET /api/v1/reports/activity`                      | `reports.negotiatorActivity` | Viewings by month, viewing outcome distribution, lead source attribution                                                                   |
| `GET /api/v1/reports/accounts`                      | `reports.accountsSummary`    | Trial balance, bank recon status, landlord balances, contractor aging, VAT summary                                                         |
| `POST /api/v1/exports` / `GET /api/v1/exports/{id}` | `reports.createExport`       | Async RFC-4180 CSV & PDF report generation                                                                                                 |

---

### Module 18 — Webhooks, Realtime Streams & GDPR Governance

**Pattern:** Event Bus & Compliance Engine

| REST Endpoint                                                                     | RPC Procedure                                         | Purpose                                                 |
| --------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| `GET, POST /api/v1/webhooks` / `PATCH, DELETE /api/v1/webhooks/{id}`              | `webhooks.list`, `webhooks.upsert`, `webhooks.delete` | Self-service webhook subscriptions & event filters      |
| `GET /api/v1/webhooks/{id}/deliveries` / `POST .../deliveries/{deliveryId}/retry` | `webhooks.listDeliveries`, `webhooks.retryDelivery`   | Delivery logs, status codes & DLQ replay                |
| `GET /events`                                                                     | —                                                     | Authenticated SSE realtime cache-invalidation stream    |
| `POST /api/v1/gdpr/sar` / `POST /api/v1/gdpr/anonymise`                           | `gdpr.exportSar`, `gdpr.anonymiseParty`               | Subject Access Request export & ledger-safe PII erasure |

---

### Module 19 — Integration Marketplace, Pluggable Adapters & Referral Network

**Pattern:** Adapter Registry + Verified Inbound Ingress + Consented Referral Ledger

Provides a clean pluggable boundary for optional third-party ecosystem services and referral revenue streams without coupling core domain modules to any single vendor.

- **Pluggable Adapter Catalogue (`IntegrationConnection`):**
  - Scoped to `Organisation` or `Branch` across 10 typed adapter categories: `telephony_voip`, `whatsapp_business`, `open_banking_payments`, `referencing_and_aml`, `esign_and_material_info`, `inspections_and_inventories`, `media_and_floorplans`, `chain_intelligence`, `compliance_fulfilment`, `referral_network`.
  - **Graceful Degradation Invariant:** Every integration is strictly opt-in. Missing credentials or a disabled connection never throws in core workflows; `GET /api/v1/system/capabilities` exposes live enabled/disabled status so UI and workers fall back to manual flows cleanly.
  - **Verified Inbound Ingress:** Partner webhooks hit `POST /api/v1/integrations/inbound/{providerKey}`, verify provider HMAC/signatures, deduplicate via idempotency keys, decode payloads once through `@proply/contracts` schemas, and dispatch typed domain commands to the owning module.
- **Referral Revenue & Commission Network (`Referral`):**
  - Categories: `rics_survey | removals | mortgage_broker | conveyancing | landlord_or_tenant_insurance | utility_void_switch | deposit_replacement | out_of_area_agent`.
  - Lifecycle: `consent_requested -> consented -> sent_to_partner -> partner_accepted -> completed -> commission_due -> commission_paid` (or `declined | cancelled`).
  - **Hard Guards:** Blocks partner dispatch unless the `Party` holds active GDPR `referral_partners` consent (Module 3). Earned referral commission posts strictly as an agency receivable to `office_account` in Module 13 and is never commingled with `client_account` or `deposit_account` balances.

| REST Endpoint                                                                       | RPC Procedure                                                   | Purpose                                                                        |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /api/v1/integrations/catalogue`                                                | `integrations.listCatalogue`                                    | Supported adapter categories, capabilities & configuration schemas             |
| `GET, POST /api/v1/integrations/connections` / `PATCH, DELETE .../connections/{id}` | `integrations.listConnections`, `integrations.upsertConnection` | Org/branch adapter credentials, branch routing & health status                 |
| `POST /api/v1/integrations/connections/{id}/test`                                   | `integrations.testConnection`                                   | Non-destructive connectivity & credential health check                         |
| `POST /api/v1/integrations/inbound/{providerKey}`                                   | —                                                               | Signature-verified, idempotent inbound webhook ingress for ecosystem partners  |
| `GET, POST /api/v1/referrals` / `GET, PATCH /api/v1/referrals/{id}`                 | `referrals.list`, `referrals.create`, `referrals.updateStatus`  | Consented ancillary referrals (surveys, mortgages, utilities, insurance, etc.) |
| `POST /api/v1/referrals/{id}/dispatch` / `POST /api/v1/referrals/{id}/commission`   | `referrals.dispatchToPartner`, `referrals.recordCommission`     | GDPR-gated partner handoff & office-account commission invoice posting         |

---

## 5. Master Event & Webhook Catalogue

Every committed domain mutation writes an entry to PostgreSQL `outbox_events` inside the **same transaction** as the business mutation and emits `pg_notify('proply_events', ...)`:

- **Internal SSE (`GET /events`)** streams thin branch-filtered invalidation envelopes (`{ kind: "entity.changed", entity, id, branchId, at }`) within `< 250ms` for TanStack Query cache invalidation.
- **External Webhooks (`apps/worker`)** deliver **CloudEvents 1.0** HTTPS `POST` requests signed with `X-Proply-Signature` (HMAC-SHA256 over `timestamp.payload`) and `X-Proply-Timestamp` (5-minute replay window):
  - **Thin mode (default):** `{ specversion: "1.0", id, source, type, time, subject: "/api/v1/...", data: { entityId, branchId, changedFields? } }` (claim-check fetch).
  - **Enriched mode (optional per subscription):** includes full entity snapshot.
  - **Delivery policy:** At-least-once, fast `2xx` ack (`< 5s`), deduplicate on `id`, exponential retry (10 attempts over ~6 hours), then Dead-Letter Queue with manual replay.

### Canonical Event Taxonomy

| Domain                            | Event Types                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Properties & Listings**         | `property.created`, `property.updated`, `property.archived`, `property.restored`, `listing.status_changed`, `listing.price_changed`, `listing.market_state_changed`, `marketing_order.delivered`, `board.status_changed`, `key.checked_out`, `key.checked_in`, `key.marked_lost`                                                                                                                                                                                                                                                                                                                                                                      |
| **People & Demand**               | `person.created`, `person.updated`, `person.archived`, `person.anonymised`, `requirement.updated`, `match.sent`, `verification.completed`, `consent.updated`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Enquiries, Valuations & Diary** | `enquiry.created`, `enquiry.converted`, `valuation.booked`, `valuation.leg_added`, `valuation.report_published`, `valuation.report_viewed`, `valuation.sales.instructed`, `valuation.lettings.instructed`, `valuation.sales.lost`, `valuation.lettings.lost`, `viewing.booked`, `viewing.occupant_notice_sent`, `viewing.confirmed`, `viewing.rescheduled`, `viewing.attended`, `viewing.no_show`, `viewing.cancelled`, `viewing.feedback_recorded`, `viewing.feedback_shared_with_owner`, `viewing.converted_to_offer`, `followup.completed`, `task.created`, `task.completed`                                                                       |
| **Sales**                         | `sales.instruction.created`, `sales.offer.created`, `sales.offer.countered`, `sales.offer.accepted`, `sales.offer.declined`, `sales.offer.withdrawn`, `sales.progression.milestone_updated`, `sales.memorandum.sent`, `sales.chain.updated`, `sales.chain.delay_detected`, `sales.exchanged`, `sales.completed`, `sales.fallen_through`, `sales.reopened`                                                                                                                                                                                                                                                                                             |
| **Lettings & Tenancies**          | `lettings.offer.created`, `lettings.offer.accepted`, `lettings.application.created`, `lettings.application.accepted`, `referencing.completed`, `tenancy.created`, `tenancy.activated`, `tenancy.renewed`, `tenancy.rent_increase.served`, `tenancy.rent_increase.challenged`, `tenancy.rent_increase.effective`, `tenancy.decant.opened`, `tenancy.decant.placed`, `tenancy.decant.extended`, `tenancy.decant.returned`, `tenancy.notice_served`, `tenancy.terminated`, `deposit.protected`, `deposit.pi_served`, `deposit_replacement.claim_submitted`, `inspection.completed`, `inspection.tenant_signed_off`                                       |
| **Maintenance & Compliance**      | `maintenance.issue.created`, `maintenance.issue.status_changed`, `maintenance.issue.merged`, `maintenance.issue.closed`, `maintenance.quote.submitted`, `maintenance.quote.approved`, `maintenance.quote.rejected`, `maintenance.work_order.instructed`, `maintenance.appointment.entry_notice_sent`, `maintenance.appointment.tenant_confirmed`, `maintenance.appointment.no_access`, `maintenance.work_order.completed`, `maintenance.work_order.tenant_signed_off`, `maintenance.work_order.invoiced`, `maintenance.tenant_recharge.created`, `compliance.expiring_soon`, `compliance.expired`, `compliance.renewed`, `compliance.remedial_raised` |
| **Client Accounts**               | `accounts.charge.created`, `accounts.receipt.recorded`, `accounts.receipt.reversed`, `accounts.arrears.stage_escalated`, `accounts.arrears.rgi_notified`, `accounts.arrears.payment_plan_breached`, `accounts.arrears.cleared`, `accounts.statement.finalized`, `accounts.payout.held`, `accounts.payment_run.approved`, `accounts.payment_run.completed`, `accounts.payout.bacs_returned`, `accounts.bank.reconciled`                                                                                                                                                                                                                                |
| **Docs, Comms & Complaints**      | `document.uploaded`, `esign.envelope.sent`, `esign.recipient.signed`, `esign.envelope.completed`, `comms.call.logged`, `comms.whatsapp.received`, `complaint.logged`, `complaint.stage_changed`, `complaint.sla_at_risk`, `complaint.resolved`                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Integrations & Referrals**      | `integration.connection.degraded`, `referral.created`, `referral.completed`, `referral.commission_paid`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

---

## 6. Core Workflow State Machines

Each stateful lifecycle in Proply has its own dedicated specification under [workflows/](./workflows/) containing branching matrices (e.g. `Let Only` vs `Rent Collection` vs `Fully Managed`, `Sole` vs `Multi` vs `Auction`, `Cash` vs `Mortgaged` vs `Leasehold`), detailed `stateDiagram-v2` and `flowchart TD` diagrams, exact REST/RPC state transition tables, contract/e-sign triggers, hard guards, and rollback rules.

```mermaid
flowchart LR
  WF01["WF-01 Appraisal -> Instruction"] --> WF02["WF-02 Viewing -> Offer"]
  WF02 --> WF03["WF-03 Sales Offer -> Completion"]
  WF02 --> WF04["WF-04 Lettings App -> Move-In"]
  WF04 --> WF05["WF-05 Tenancy Lifecycle & Check-Out"]
  WF04 --> WF06["WF-06 Maintenance & Work Orders"]
  WF04 --> WF07["WF-07 Cyclical Compliance"]
  WF04 --> WF09["WF-09 Rent Increase (RRA Sec 13)"]
  WF04 --> WF11["WF-11 Monthly Rent Chasing"]
  WF06 --> WF12["WF-12 Decants & Relocation"]
  WF07 --> WF12
  WF12 --> WF11
  WF11 --> WF05
  WF09 --> WF10["WF-10 Monthly Landlord Payouts"]
  WF11 --> WF10
  WF06 --> WF10
  WF07 --> WF06
  WF03 --> WF08["WF-08 Ledger, E-Sign & Complaints"]
  WF10 --> WF08
  WF12 --> WF08
```

| Workflow  | Specification                                                                                          | Key Branching Dimensions & Hard Gates                                                                                                                                                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WF-01** | [01-appraisal-to-instruction.md](./workflows/01-appraisal-to-instruction.md)                           | `Sales` (`Sole`, `Joint`, `Multi`, `Auction`) vs `Lettings` (`Let Only`, `Rent Collection`, `Fully Managed`, `HMO`, `Company Let`) vs `Dual`; distinct TOB contracts + 14-day cooling-off waiver, UBO AML, Land Registry, Material Info Part A, EPC MEES E+ gate, Discreet vs On-Market launch                                          |
| **WF-02** | [02-listing-viewing-to-offer.md](./workflows/02-listing-viewing-to-offer.md)                           | Sale vs Letting listing binding (`listingId`); `Vacant` keys vs `Owner` vs `Occupied Tenanted` (24h statutory notice + access consent); `Individual`, `Block Slot`, `Open House`; 3-party confirmation; 11-value follow-up outcomes & owner-safe feedback redaction; 2nd viewing & offer conversion                                     |
| **WF-03** | [03-sales-offer-to-completion.md](./workflows/03-sales-offer-to-completion.md)                         | `Cash` vs `Mortgaged` vs `Chain-Dependent` vs `Leasehold` (`LPE1`) vs `Auction`; counter-offer threads (`parentOfferId`); atomic `PropertySale` & 4-party Memorandum of Sale; 6 core milestones & protected `pos=0` chain anchor; exchange fee invoice; fall-through & audited reopen                                                   |
| **WF-04** | [04-lettings-application-to-move-in.md](./workflows/04-lettings-application-to-move-in.md)             | TFA 2019 1-week holding deposit (15-day clock & 4 dispositions); Referencing + guarantor fallback + Right to Rent; 5/6-week deposit cap; **service-level activation branch** (`Let Only` setup fee handover vs `Rent Collection` billing/NRL vs `Fully Managed` full compliance, WAL & inspection bindings)                             |
| **WF-05** | [05-tenancy-renewal-notice-checkout.md](./workflows/05-tenancy-renewal-notice-checkout.md)             | Periodic & transitional fixed renewals, mid-tenancy Change of Sharer (lead tenant guard + PI re-service), possession notices (reformed Section 8 & transitional Section 21 blocker gate), check-out, deposit ADR & 10-day release, **£0.00 zero-balance termination guard**                                                             |
| **WF-06** | [06-reactive-maintenance-and-work-orders.md](./workflows/06-reactive-maintenance-and-work-orders.md)   | Occupied Managed vs `Let Only` (`landlord_self_managed`) vs Void vs Communal Block vs Warranty vs HHSRS/Awaab's Law hazards; fault-tree self-help deflection; WAL cascade & multi-quote approval; quiet-enjoyment access (tenant confirm / keys / 24h notice); tenant sign-off; dual-sided payable/receivable/tenant-recharge invoicing |
| **WF-07** | [07-cyclical-compliance-and-remedials.md](./workflows/07-cyclical-compliance-and-remedials.md)         | Continuous cyclical register (`NotApplicable` vs `Missing` vs `Valid` -> `ExpiringSoon` -> `Booked` -> `Valid`); CP12 2-month MOT rule & 3-attempt HSE access defence; 5y EICR 28-day C1/C2 remedial loop; EPC MEES; Block fire safety; `RequiresReview` gate; Section 21/notice readiness rollup                                       |
| **WF-08** | [08-client-accounting-esign-complaints.md](./workflows/08-client-accounting-esign-complaints.md)       | ARLA/CMP double-entry ledger core (`SUM(debit) === SUM(credit)`), charges, allocations, mirrored reversals, deposit TDP custody, £0.00 bank reconciliation; sequential/parallel E-Sign envelopes; TPO/PRS 3d/15d/8w complaints SLA                                                                                                      |
| **WF-09** | [09-rent-increase-renters-rights.md](./workflows/09-rent-increase-renters-rights.md)                   | **Renters' Rights Act 2025 Section 13 (Form 4A)**: blocks contractual review clauses, 12-month cap, 2-month period-aligned notice, First-tier Tribunal (no-higher cap, zero backdating, up to 2m hardship deferral), deemed service & Standing Order / Direct Debit billing sync                                                        |
| **WF-10** | [10-monthly-landlord-payouts.md](./workflows/10-monthly-landlord-payouts.md)                           | Monthly landlord disbursement run: 7-step cleared-funds waterfall, joint-owner mixed-residency splits, 20% NRL withholding, float/dispute retentions, 48h BEC bank-change fraud lock, maker-checker BACS sign-off, post-finalization commission sweep & BACS bounce recovery                                                            |
| **WF-11** | [11-monthly-rent-chasing-and-arrears.md](./workflows/11-monthly-rent-chasing-and-arrears.md)           | Monthly credit-control engine: zero-false-chase bank-feed freshness gate, UK bank-holiday grace buffer, Day 3/7/14/21 escalation ladder, Guarantor & RGI 14–30d claim alerts, TFA 2019 BoE+3% interest cap, payment plans, Universal Credit APA holds, RRA Section 8 Ground 8 (3-month threshold)                                       |
| **WF-12** | [12-decants-and-alternative-accommodation.md](./workflows/12-decants-and-alternative-accommodation.md) | `EmergencyTemporary`, `PlannedTemporary` & `Permanent` relocation: vulnerability/suitability assessment, insurer approval, 3 rent treatment models (zero double-charging + automatic WF-11 arrears suppression), overrun extensions, vacant-unit insurance watch, post-works habitability sign-off & insurer cost reconciliation        |

---

## 7. Implementation Phasing & Repo Mapping

All contracts live in `packages/contracts`, database tables in `packages/db`, business logic & policies in `packages/core`, HTTP/RPC/SSE handlers in `apps/api`, and background jobs in `apps/worker`.

| Build Phase                                                            | Existing Plan Doc                                                                                                                                                                                                                      | API Modules Delivered                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 1 — Core Platform & Agency MVP**                               | [phase-1-foundation.md](./phase-1-foundation.md), [phase-1-properties.md](./phase-1-properties.md), [phase-1-contacts.md](./phase-1-contacts.md), [phase-1-lettings.md](./phase-1-lettings.md), [phase-1-diary.md](./phase-1-diary.md) | Modules 1 (Org/RBAC), 2 (Properties/Listings/Keys/Boards), 3 (People/Requirements/Matching), 4 (Enquiries), 5 (Valuations), 6 (Diary/Viewings/Tasks), 8–9 (Lettings/Tenancies core), Internal `/rpc` + `/events` SSE                                            |
| **Phase 2 — Client Accounting & Documents**                            | [phase-2-accounting.md](./phase-2-accounting.md), [phase-2-documents.md](./phase-2-documents.md)                                                                                                                                       | Modules 13 (Double-Entry Ledger, Charges, Receipts, Statements, BACS, Recon, HMRC NRL) & 14 (Merge Templates, Vault, E-Sign)                                                                                                                                    |
| **Phase 3 — Portals, Maintenance, Compliance & Sales**                 | [phase-3-portals-compliance-sales.md](./phase-3-portals-compliance-sales.md)                                                                                                                                                           | Modules 7 (Sales Offers/Progression/Chain), 10 (Issues/Quotes/WAL/Work Orders), 11 (3-Tier Cyclical Compliance), 12 (Contractors & Portal), 15 (Complaints TPO/PRS), `/public/v1/*` tokenized links                                                             |
| **Phase 4 & 5 — External API, Portals, Analytics, Marketplace & GDPR** | [phase-4-5-admin-integrations-mobile.md](./phase-4-5-admin-integrations-mobile.md)                                                                                                                                                     | `/api/v1/*` OpenAPI 3.1 REST + OAuth2, Modules 16 (Portal Syndication & Website Feeds), 17 (Reports & CSV/PDF Exports), 18 (CloudEvents Webhooks, DLQ, GDPR SAR & Anonymisation), 19 (Integration Marketplace, Pluggable Adapters & Consented Referral Network) |
