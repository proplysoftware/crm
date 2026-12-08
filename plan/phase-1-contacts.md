# Phase 1 — Contacts, Customers, Applicants & Matching Engine

Detailed breakdown for **Wave 1B (`P1-CON-*`)**.

---

## Data Model & Backend (`packages/db`, `packages/contracts`, `packages/core`, `apps/api`)

### `P1-CON-01` Customers, Business Contacts, Requirements, Areas, Sources & Matches Schema

- **Tables:**
  - `customers`: `id`, `branch_id`, `assigned_user_id`, `title`, `first_name`, `last_name`, `salutation`, `company_name`, `email`, `secondary_email`, `phone_home`, `phone_mobile`, `phone_work`, `address_line_1`, `address_line_2`, `town`, `county`, `postcode`, `country_code`, `source_id`, `do_not_email` (boolean), `do_not_sms` (boolean), `do_not_call` (boolean), `marketing_consent_at`, `notes`, `archived_at`, timestamps.
  - `customer_requirements`: `id`, `customer_id`, `kind` (`buying | renting`), `active` (boolean), `min_price_pence`, `max_price_pence`, `min_bedrooms`, `max_bedrooms`, `min_bathrooms`, `property_type_ids` (`uuid[]`), `area_ids` (`uuid[]`), `match_option_ids` (`uuid[]`), `furnishing` (`any | furnished | part_furnished | unfurnished`), `position` (e.g. `first_time_buyer | chain_free | cash | selling_to_buy | moving_soon`), `desired_move_date`, `max_tenants`, `has_pets`, `is_smoker`, `notes`, timestamps. Unique `(customer_id, kind)` so buying and renting requirements stay completely independent.
  - `business_contacts`: separate entity for third-party firms & contacts (`id`, `category`: `contractor | solicitor | surveyor | insurer | inventory_clerk | lender | other`, `company_name`, `contact_name`, `trade`, `email`, `phone`, `mobile`, `address`, `postcode`, `vat_number`, `bank_account_name`, `sort_code`, `account_number`, `payment_terms_days`, `insurance_expiry_date`, `notes`, `archived_at`, timestamps).
  - `areas`: `id`, `name`, `active`, `sort_order`.
  - `sources`: `id`, `name`, `active`, `sort_order`.
  - `match_options`: `id`, `name`, `active`, `sort_order` (e.g., Garden, Parking, Balcony, Pet Friendly, Lift).
  - `property_matches`: `id`, `customer_id`, `property_id`, `listing_id`, `kind` (`buying | renting`), `status` (`new | sent | viewed | dismissed`), `matched_at`, `sent_at`, `sent_channel` (`email | sms | portal`), `dismissed_at`, `dismissed_reason`.
  - `enquiries`: `id`, `branch_id`, `source` (`website | rightmove | zoopla | onthemarket | phone | walk_in | email`), `status` (`open | completed`), `customer_id` (nullable), `property_id` (nullable), `name`, `email`, `phone`, `message`, `received_at`, `completed_at`, `completed_by_user_id`.
- **Indexes:** GIN `pg_trgm` on customer name/email/phone/postcode and business contact company/name/trade.

### `P1-CON-02` Effect `CustomerService` & `BusinessContactService`

- **Deliverables:**
  - CRUD + Archive/Restore for Customers (with derived role calculation: `Applicant`, `Vendor`, `Landlord`, `Tenant`, `Guarantor` computed from active requirements, owned properties, and tenancies — never drifting out of sync).
  - Independent activation/deactivation of Buying vs Renting applicant requirement blocks + bulk "Make Inactive" action for stale applicants.
  - CRUD + Archive/Restore for Business Contacts (filtered by category: Contractors, Solicitors, etc.).
  - Notes & Activity logging on every customer create/update/archive/requirement change.
  - Enquiry intake, link-to-existing-or-new-customer conversion, and mark `open ↔ completed`.

### `P1-CON-03` Applicant ↔ Property Matching Engine Service

- **Deliverables:**
  - Pure Effect matching predicate comparing active `customer_requirements` against effectively on-market `property_listings`:
    - Matches `kind` (`buying` ↔ `sale`, `renting` ↔ `letting`), price within `[min, max]`, bedrooms `>= min_bedrooms`, property type in selected types (if specified), area match (if specified), furnishing match (lettings), and all required `match_options` present on the property.
    - Excludes archived properties, off-market listings, and archived/inactive applicants.
  - Four match views from both Customer side and Property side: **New Matches**, **All Matches**, **Match History (Sent)**, and **Deleted / Dismissed Matches**.
  - `matchAndSend(matchIds, channel, customMessage)` recording match status → `sent`, logging activity on both customer and property, and queueing outbound notification.

---

## Agency UI Screens (`apps/agency`)

### `P1-CON-04` Customers, Applicants, Landlords & Vendors List Screens

- **Routes:**
  - `/contacts/customers` (all customers + search + archived toggle)
  - `/sales/applicants` & `/lettings/applicants` (active applicants with price/beds/area/source/branch filters + bulk "Mark Inactive")
  - `/sales/vendors` & `/lettings/landlords` (filtered by derived ownership role)
- **Features:** Server-sorted `DataTable`, quick filters, "Add Customer", "Add Landlord & Property" / "Add Vendor & Property" chained creation shortcuts.

### `P1-CON-05` Create / Edit Customer & Requirement Blocks Screen

- **Routes:** `/contacts/customers/new`, `/contacts/customers/$customerId/edit`
- **Sections:**
  - Personal & contact details (title, name, email, phones, UK address + postcode lookup, source, branch, assigned negotiator, comms consent flags).
  - Collapsible **Buying Requirements** block (toggle active, min/max budget, min beds, property types, areas, match options, buying position).
  - Collapsible **Renting Requirements** block (toggle active, min/max rent, min beds, property types, areas, match options, furnishing, move-in date, pets/smoking).
  - Inline quick-add links for Areas, Sources, and Match Options.

### `P1-CON-06` Customer Summary Shell & Record Tabs

- **Route:** `/contacts/customers/$customerId`
- **Header:** Name, derived role chips (`Landlord`, `Sales Applicant`, etc.), contact buttons (click-to-call/email), Branch, Assigned User, Edit / Archive / Restore buttons.
- **Tabs:**
  - **Activity & Notes** (quick note box + chronological activity table)
  - **Matches** (sub-tabs: New / All / History / Dismissed + checkbox select + "Send Matches" modal)
  - **Properties** (owned properties + "Add Property for this Owner" CTA)
  - **Tenancies & Applications** (linked lettings records)
  - **Offers & Sales** (linked sales records)
  - **Diary & Tasks**
  - **Documents**

### `P1-CON-07` Business Contacts Directory (Contractors, Solicitors, Suppliers)

- **Routes:** `/contacts/directory`, `/contacts/directory/new`, `/contacts/directory/$contactId`
- **Features:** Category filter tabs (`Contractors`, `Solicitors`, `Surveyors`, `Other`), trade/area search, bank details & payment terms section (permission-gated), insurance expiry badge, linked jobs/invoices/sales tabs.

### `P1-CON-08` Enquiries Inbox Screen

- **Route:** `/contacts/enquiries`
- **Features:** Filter by `Open / Completed`, source, branch, date range; detail drawer with "Convert to Applicant / Customer", "Book Viewing", and "Mark Completed" actions.

### `P1-CON-09` Setup Screens: Areas, Lead Sources & Match Options

- **Routes:** `/settings/areas`, `/settings/sources`, `/settings/match-options`
- **Features:** Add, rename, reorder, and deactivate company lookup lists.
