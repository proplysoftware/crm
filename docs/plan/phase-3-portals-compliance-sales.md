# Phase 3 — Stakeholder Portals, UK Compliance & Sales Progression

Detailed breakdown for **Phase 3 (`P3-CTR-*`, `P3-RES-*`, `P3-CMP-*`, `P3-SLS-*`)**.

---

## Contractor Portal (`apps/contractor`, `P3-CTR-*`)

### `P3-CTR-01` Contractor Accounts, Invites, Team Members & Job Workspace Schema/RPC

- **Packages:** `packages/db`, `packages/auth`, `packages/contracts`, `packages/core`, `apps/api`
- **Tables:**
  - `contractor_users`: links Better Auth `user` → `business_contacts` (`category = 'contractor'`) with role (`owner | engineer | accounts`) and invite token lifecycle (`invited → active → revoked`).
  - `work_orders`: `id`, `issue_id`, `property_id`, `contractor_contact_id`, `assigned_engineer_user_id`, `status` (`requested | quoted | approved | scheduled | in_progress | no_access | handed_back | completed | invoiced`), `authorised_limit_pence`, `visit_window_start`, `visit_window_end`, `access_instructions`, `completion_notes`, `completed_at`, timestamps.
  - `contractor_quotes`: `id`, `work_order_id`, `issue_id`, `contractor_contact_id`, `status` (`requested | submitted | approved | rejected | expired`), `net_pence`, `vat_pence`, `gross_pence`, `breakdown_json`, `valid_until`, `notes`, `submitted_at`, `decided_at`, `decided_by_user_id`.
- **Policy:** Contractor users can strictly access only `work_orders`, `contractor_quotes`, and `contractor_invoices` belonging to their own `contractor_contact_id`.

### `P3-CTR-02` Contractor Onboarding, Invite Accept & Public Application Screens

- **Routes (`apps/contractor`):** `/sign-in`, `/accept/$token` (accept portal invite & set password), `/apply` (public contractor application form: company details, trades, coverage postcodes, insurance upload, bank details → enters agency onboarding queue).

### `P3-CTR-03` Contractor Jobs Dashboard & Individual Job Workspace Screens

- **Routes (`apps/contractor`):** `/`, `/jobs/$workOrderId`
- **Features:**
  - Jobs dashboard grouped by: `Quote Requests`, `Needs Scheduling`, `Scheduled Visits`, `In Progress`, `Completed / To Invoice`.
  - Job workspace screen:
    - Property address + map link + tenant contact/access instructions + authorised spend limit.
    - **Quote Submission form** (line items, net/VAT/gross, notes, submit).
    - **Visit Time Scheduler** (propose/confirm visit slot, "Can't make it / Rearrange" flow, "Record No-Access" with photo proof).
    - **Attachments & Evidence** (upload before/after photos, gas/electrical certificates via `@proply/storage`).
    - **Hand-Back Job** (return job with reason) & **Report Extra Works** (raise follow-up quote).
    - **File Contractor Invoice** directly against completed job (auto-populates `contractor_invoices` in Phase 2 Accounts).

### `P3-CTR-04` Contractor Team & Compliance Documents Screens

- **Routes (`apps/contractor`):** `/team`, `/company`
- **Features:** Invite/remove engineers, assign engineers to work orders, upload & maintain public liability insurance, Gas Safe / NICEIC certificates with expiry alerts.

---

## Resident & Landlord Portal + Tokenized Links (`apps/resident`, `P3-RES-*`)

### `P3-RES-01` Portal Account Invites, Auth & Tokenized Link Infrastructure

- **Packages:** `packages/db`, `packages/auth`, `packages/core`, `apps/api`
- **Tables:**
  - `portal_links`: `id`, `token` (32-char secure random), `kind` (`report_repair | track_repair | upload_photos | emergency_repair | landlord_quote_approval | landlord_repair_authority | contractor_quote | document_view`), `entity_id`, `expires_at`, `used_at`, `revoked_at`.
  - `chat_threads` & `chat_messages`: 3-way threaded conversations (`agency ↔ tenant ↔ contractor ↔ landlord`) persisted in Postgres and pushed live via Effect `EventBus` (`chat.message` events) — zero Socket.IO needed.
- **Agency screen:** Customer → "Manage Online Account" modal to invite/enable/disable/reset tenant or landlord portal access.

### `P3-RES-02` Tenant Portal Screens (`apps/resident`)

- **Routes:** `/tenant`, `/tenant/my-home`, `/tenant/repairs`, `/tenant/repairs/$reference`, `/tenant/repairs/new`, `/tenant/documents`, `/tenant/account`, `/tenant/accept/$token`
- **Features:**
  - **My Home:** Property details, active tenancy dates, rent amount & next due date, deposit protection certificate/TDP reference, compliance certificates (Gas Safety, EICR, EPC, How to Rent).
  - **Report Repair wizard:** Guided category/fault selector, description, photo/video upload, emergency guidance check, preferred access times.
  - **Repair Detail & Live 3-Way Chat:** Real-time status timeline, confirmed contractor visit slot, "Rearrange Visit" button, upload additional photos, live chat thread with agency & contractor.
  - **Documents:** Tenancy agreement, rent invoices, receipts, signed envelopes.

### `P3-RES-03` Landlord Portal Screens (`apps/resident`)

- **Routes:** `/landlord`, `/landlord/properties`, `/landlord/statements`, `/landlord/approvals`, `/landlord/compliance`, `/landlord/accept/$token`
- **Features:**
  - Portfolio summary (occupancy, rent collected, current landlord balance, open repairs).
  - Downloadable historical Landlord Statements (PDF) and contractor invoices.
  - Pending Quote / Maintenance Approvals queue with one-click Approve / Decline / Request Alternative Quote.
  - Compliance traffic-light dashboard across all owned properties.

### `P3-RES-04` Login-Free Tokenized Action Screens (`apps/resident`)

- **Routes:**
  - `/report` — Public tenant repair reporting form (no login required, matches by postcode + email/phone).
  - `/track/$token` — Track single repair, confirm/rebook contractor visit, view updates.
  - `/photos/$token` — Mobile-first photo upload screen for an open repair.
  - `/approve/$token` — One-click landlord quote/works approval screen with cost breakdown & photos.
  - `/confirm-limits/$token` — Landlord repair spending authority confirmation screen.
  - `/quote/$token` — Login-free contractor quote submission screen.

---

## UK Compliance & Routine Inspections (`P3-CMP-*`)

### `P3-CMP-01` Compliance Certificates, Safety Rules & Inspections Schema + Worker Alerts

- **Packages:** `packages/db`, `packages/core`, `apps/api`, `apps/worker`
- **Tables:**
  - `compliance_records`: `id`, `branch_id`, `property_id`, `certificate_type` (`gas_safety_cp12 | electrical_eicr | epc | fire_safety | hmo_licence | legionella | pat_testing | smoke_co_alarms | asbestos`), `status` (`valid | expiring_soon | expired | not_applicable | booked`), `issue_date`, `expiry_date`, `certificate_number`, `inspector_name`, `contractor_contact_id`, `remedial_actions_required` (boolean), `document_id`, `notes`, timestamps.
  - `property_inspections`: `id`, `branch_id`, `property_id`, `tenancy_id`, `inspector_user_id`, `inspection_type` (`move_in | routine | mid_term | check_out | void`), `status` (`scheduled | in_progress | report_ready | completed`), `scheduled_at`, `completed_at`, `diary_event_id`, `rooms_checklist_json`, `meter_readings_json`, `actions_raised_count`, `report_document_id`, timestamps.
- **Worker job (`apps/worker`):** Nightly compliance expiry scanner transitioning `valid → expiring_soon` (60/30/14 days) and `expired`, creating tasks and optional landlord/agency alerts.

### `P3-CMP-02` Compliance Hub & Per-Certificate Screens (`apps/agency`)

- **Routes:** `/compliance`, `/compliance/gas-safety`, `/compliance/electrical-eicr`, `/compliance/epc`, `/compliance/fire-safety`, `/compliance/hmo-licences`, `/compliance/legionella`, `/compliance/log`
- **Features:** Portfolio compliance matrix (Valid / Expiring / Expired / Missing counts), upload new certificate modal (stores PDF, updates dates, clears renewal task), one-click "Raise Renewal Work Order" to contractor, Compliance tab inside Property summary.

### `P3-CMP-03` Inspections Screens (`apps/agency`)

- **Routes:** `/inspections/upcoming`, `/inspections/routine`, `/inspections/actions-raised`, `/inspections/reports`, `/inspections/$inspectionId`
- **Features:** Room-by-room condition checklist with photo capture, meter readings capture, one-click "Raise Property Issue" directly from any failed checklist item, generate Inspection Report PDF.

---

## Sales Progression (`P3-SLS-*`)

### `P3-SLS-01` Offers, Property Sales, Solicitors & Chain Schema + Effect Services

- **Packages:** `packages/db`, `packages/contracts`, `packages/core`, `apps/api`
- **Tables:**
  - `offers`: `id`, `branch_id`, `property_id`, `listing_id`, `buyer_customer_id`, `amount_pence`, `status` (`pending | accepted | declined | withdrawn`), `funding_type` (`cash | mortgage | mortgage_dip | chain_dependent`), `conditions`, `vendor_solicitor_contact_id`, `buyer_solicitor_contact_id`, `offered_at`, `decided_at`, `converted_sale_id`, timestamps.
  - `property_sales`: `id`, `branch_id`, `property_id`, `offer_id`, `vendor_customer_id`, `buyer_customer_id`, `agreed_price_pence`, `fee_type`, `fee_value`, `estimated_fee_pence`, `status` (`under_offer | sst_contract | searches_ordered | mortgage_approved | enquiries_raised | exchanged | completed | fallen_through`), `vendor_solicitor_contact_id`, `buyer_solicitor_contact_id`, `memorandum_sent_at`, `target_exchange_date`, `actual_exchange_date`, `target_completion_date`, `actual_completion_date`, `fallen_through_reason`, timestamps.
  - `sale_chain_members`: `id`, `property_sale_id`, `position` (int, negative = below buyer, 0 = this sale, positive = above vendor), `address`, `agent_name`, `agent_phone`, `solicitor_name`, `solicitor_phone`, `status`, `notes`.
- **Workflows:**
  - **Record Offer** → logs on Property & Buyer activity.
  - **Accept Offer & Create Property Sale** → sets offer `accepted`, creates `property_sales` record, updates property listing status to `sold_stc`, copies solicitors, writes activity across Offer, Sale, Property, Vendor, and Buyer.
  - **Decline / Withdraw Offer** & **Fall Through Sale** (optionally re-markets property).

### `P3-SLS-02` Offers, Property Sales, Chain Builder & Sales Pipeline Screens (`apps/agency`)

- **Routes:** `/sales/offers`, `/sales/offers/new`, `/sales/offers/$offerId`, `/sales/property-sales`, `/sales/property-sales/$saleId`, `/sales/pipeline`
- **Features:**
  - Offers list & Offer detail (Accept → Confirm Create Property Sale modal, Decline, Withdraw, Solicitor panels, Notes, Tasks, Documents).
  - Property Sale detail: Milestone progress bar (`SSTC → Searches → Mortgage → Enquiries → Exchanged → Completed`), Solicitor cards (`Vendor Solicitor` & `Buyer Solicitor` pickers), **Visual Chain Builder tab** (add/reorder/edit upward & downward chain links), Tasks, Documents (Memorandum of Sale from template).
  - **Sales Pipeline Analytics:** Weighted pipeline value & estimated commission by milestone stage and branch.
