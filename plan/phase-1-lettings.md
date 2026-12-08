# Phase 1 — Lettings, Applications, Tenancies, Deposits & Property Issues

Detailed breakdown for **Wave 1C (`P1-LET-*`)**.

---

## Data Model & Backend (`packages/db`, `packages/contracts`, `packages/core`, `apps/api`)

### `P1-LET-01` Applications, Tenancies, Tenancy Parties, Deposits, Letting Products & Property Issues Schema

- **Tables:**
  - `letting_products`: `id`, `name`, `code`, `category` (`management_fee | setup_fee | renewal_fee | inventory_fee | tenant_charge | landlord_charge`), `default_amount_pence`, `default_percentage`, `vat_applicable` (boolean), `active`, timestamps.
  - `tenancy_applications`: `id`, `branch_id`, `property_id`, `listing_id`, `status` (`created | pending | accepted | declined | withdrawn`), `proposed_start_date`, `proposed_term_months`, `proposed_rent_pence`, `proposed_deposit_pence`, `holding_deposit_pence`, `holding_deposit_paid_at`, `referencing_status` (`not_started | in_progress | passed | failed | passed_with_guarantor`), `notes`, `converted_tenancy_id` (nullable), timestamps.
  - `tenancy_application_applicants`: `id`, `application_id`, `customer_id`, `role` (`lead_tenant | tenant | guarantor`), `employment_status`, `annual_income_pence`, `referencing_notes`.
  - `tenancies`:
    - Core: `id`, `branch_id`, `property_id`, `landlord_customer_id`, `application_id` (nullable), `reference`, `service_level` (`full_management | rent_collection | let_only`), `status` (`open | active | terminated | cancelled`), `start_date`, `end_date` (nullable for periodic), `term_months`, `is_periodic` (boolean), `break_clause_date`, `notice_served_date`, `vacate_date`.
    - Rent & billing config: `rent_pence` (bigint, required >= 0), `rent_frequency_count` (int default 1), `rent_frequency_unit` (`monthly | weekly`), `first_rent_due_date`, `next_rent_due_date`, `tenant_bank_reference` (varchar 40), `management_fee_type` (`percentage | fixed`), `management_fee_value` (numeric), `landlord_statement_frequency` (`monthly | quarterly | on_receipt`), `next_statement_due_date`, `next_pay_landlord_due_date`, `letting_minimum_balance_pence` (bigint default 0).
    - Deposit & TDP: `deposit_pence` (bigint, required >= 0), `deposit_held_by` (`landlord | agent`), `tdp_scheme` (`none | dps | mydeposits | tds`), `tdp_reference` (varchar 40), `deposit_protected_at`, `prescribed_info_served_at`.
    - Reminders: `next_inspection_date`, `section_21_or_notice_due_date`, `renewal_reminder_date`.
    - Lifecycle timestamps: `activated_at`, `terminated_at`, `cancelled_at`, `archived_at`, timestamps.
  - `tenancy_parties`: `id`, `tenancy_id`, `customer_id`, `role` (`lead_tenant | tenant | guarantor | permitted_occupier`), `moved_in_date`, `moved_out_date`, `share_percentage` (nullable).
  - `property_issues`: `id`, `branch_id`, `property_id`, `tenancy_id` (nullable), `reported_by_customer_id` (nullable), `assigned_user_id`, `contractor_contact_id` (nullable), `reference`, `title`, `description`, `category` (`plumbing | heating | electrical | damp_mould | structural | appliance | security | garden | other`), `priority` (`emergency | urgent | routine | planned`), `status` (`pending | in_progress | awaiting_approval | scheduled | completed | closed`), `reported_at`, `target_completion_at`, `completed_at`, `estimated_cost_pence`, `approved_limit_pence`, timestamps.

### `P1-LET-02` Effect `LettingApplicationService` & Conversion Workflow

- **Deliverables:**
  - Application state machine (`created → pending → accepted | declined | withdrawn`).
  - **Convert Application → Tenancy** atomic transaction:
    - Creates `tenancies` row in `open` status pre-populated with property, landlord, rent, deposit, start date, term, and default due dates.
    - Copies all application tenants & guarantors into `tenancy_parties`.
    - Links `converted_tenancy_id`, updates property listing status to `let_stc`, writes audit + activity entries on application, tenancy, property, and tenants.

### `P1-LET-03` Effect `TenancyService` — Strict Lifecycle State Machine & Guards

- **Deliverables:**
  - Direct tenancy creation (`open` status, validates rent >= 0, deposit >= 0, due dates >= start date, at least one tenant before activation).
  - **Activate Tenancy (`open → active`):**
    - Guard: must be `open` and have at least one tenant assigned.
    - Sets `activated_at`, updates property listing status → `let` and takes listing off market, optionally queues welcome notifications, writes audit + activity log.
  - **Cancel Tenancy (`open → cancelled`):**
    - Guard: must be `open` AND have zero posted financial balances/invoices.
    - Re-opens property availability (optional flag), logs audit.
  - **Terminate Tenancy (`active → terminated`):**
    - Guard: must be `active` AND tenant & landlord ledger balances must be zero (or require explicit manager override with reason once Phase 2 ledger is wired).
    - Records `terminated_at` + `vacate_date`, logs audit.
  - **Renew / Extend Tenancy workflow:**
    - Supports fixed-term renewal (updates end date, optional new rent effective date, optional renewal fee trigger) or transition to statutory periodic (`is_periodic = true`).
  - Add/remove Tenants & Guarantors on tenancy with validation.

### `P1-LET-04` Effect `PropertyIssueService` (Repairs & Maintenance Intake)

- **Deliverables:**
  - Create/update/assign Property Issues linked to property + active tenancy.
  - Status transitions (`pending ↔ in_progress ↔ awaiting_approval ↔ scheduled ↔ completed ↔ closed`) with automatic timestamp updates (`completed_at`) and immutable status-change activity entries.
  - Assign contractor (`business_contacts` where `category = 'contractor'`), link attachments/photos via `@proply/storage`, hook point for contractor invoices (Phase 2).

---

## Agency UI Screens (`apps/agency`)

### `P1-LET-05` Tenancy Applications List, Detail & Conversion Screens

- **Routes:** `/lettings/applications`, `/lettings/applications/new`, `/lettings/applications/$applicationId`
- **Features:** Filter by status/branch/property; applicant & guarantor cards with referencing status badges; Accept → "Confirm Create Tenancy" modal, Decline, and Withdraw actions.

### `P1-LET-06` Tenancies List, Create/Edit Tenancy & Lifecycle Action Modals

- **Routes:** `/lettings/tenancies`, `/lettings/tenancies/new`, `/lettings/tenancies/$tenancyId/edit`
- **Features:**
  - List filters: Status (`Open`, `Active`, `Terminated`, `Cancelled`), Service Level (`Full Management`, `Rent Collection`, `Let Only`), Branch, Search (address/tenant/landlord/reference).
  - Create/Edit Tenancy form grouped into: Property & Service Level, Dates & Renewal/Periodic settings, Rent & Billing schedule, Management Fee & Landlord Statement settings, Deposit & TDP Scheme (`DPS`, `mydeposits`, `TDS` + reference + protection date), Compliance/Inspection reminders.
  - Confirmation modals showing server-side guard checks before **Activate**, **Cancel**, **Terminate**, and **Renew / Extend**.

### `P1-LET-07` Tenancy Summary Shell & Record Tabs

- **Route:** `/lettings/tenancies/$tenancyId`
- **Header:** Property address link, Landlord link, Service level chip, Status chip, Rent & Next Due Date summary, Context-sensitive actions (Open: `Edit`, `Activate`, `Cancel`; Active: `Edit`, `Renew / Extend`, `Terminate`; Terminated/Cancelled: `Edit` read-mostly).
- **Tabs:** `Activity & Notes`, `Tenants & Guarantors`, `Issues / Maintenance`, `Tenant Billing` (Phase 2), `Landlord Billing & Statements` (Phase 2), `Diary & Tasks`, `Documents`.

### `P1-LET-08` Property Issues / Repairs Queue & Issue Detail Workspace

- **Routes:** `/lettings/issues`, `/lettings/issues/new`, `/lettings/issues/$issueId`
- **Features:**
  - Filterable queue by Priority (`Emergency`, `Urgent`, `Routine`, `Planned`), Status, Branch, Assigned Staff, Contractor, Property.
  - Issue detail screen: status switcher, priority/category editor, property/tenancy/landlord context card, contractor assignment picker, photo upload & gallery, chronological notes/activity log.

### `P1-LET-09` Letting Reminders Dashboard & Letting Products Setup

- **Routes:** `/lettings/reminders`, `/settings/letting-products`
- **Features:**
  - Letting Reminders queue: upcoming tenancy renewals/expiries, scheduled property inspections, notice due dates, unprotected deposits (deposit held by agent with no TDP ref).
  - Letting Products CRUD screen (fee templates & VAT flags used by Phase 2 billing).
