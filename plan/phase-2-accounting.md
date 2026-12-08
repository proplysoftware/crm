# Phase 2 — UK Client Accounting & Double-Entry Ledger

Detailed breakdown for **Phase 2 Accounting (`P2-ACC-*`)**. Built around strict integer-pence double-entry accounting (ARLA / Propertymark Client Money Protection aligned): every posted financial movement creates a balanced, immutable journal entry; corrections are reversals/credit notes, never silent row overwrites.

---

## Wave 2A — Double-Entry Ledger Core (`P2-ACC-01` .. `P2-ACC-03`)

### `P2-ACC-01` Chart of Accounts, Journal Entries & Client Bank Accounts Schema

- **Packages:** `packages/db`
- **Tables:**
  - `bank_accounts`: `id`, `legal_entity_id`, `name`, `account_type` (`client_account | deposit_account | office_account`), `bank_name`, `sort_code`, `account_number`, `currency_code`, `opening_balance_pence`, `is_default_client`, `active`, timestamps.
  - `ledger_accounts`: `id`, `code`, `name`, `category` (`asset | liability | income | expense`), `subledger_type` (`none | bank | tenant | landlord | contractor | deposit | vat | agency_fee`), `system_key` (unique enum key: `client_bank`, `tenant_receivable`, `landlord_payable`, `contractor_payable`, `deposit_held`, `agency_commission`, `vat_control`, `suspense`).
  - `journal_entries`: `id`, `entry_number` (sequential), `idempotency_key` (unique), `entry_date`, `posted_at`, `posted_by_user_id`, `branch_id`, `tenancy_id` (nullable), `description`, `source_type` (`invoice | payment | allocation | statement | contractor_payout | deposit_payout | reversal | adjustment`), `source_id`, `reverses_entry_id` (nullable).
  - `journal_lines`: `id`, `journal_entry_id`, `ledger_account_id`, `party_customer_id` (nullable), `contractor_contact_id` (nullable), `bank_account_id` (nullable), `debit_pence` (bigint >= 0), `credit_pence` (bigint >= 0), `memo`.
- **Database invariants:** Check constraint ensuring `(debit_pence > 0 AND credit_pence = 0) OR (credit_pence > 0 AND debit_pence = 0)`, plus Effect transaction guard enforcing `SUM(debit_pence) === SUM(credit_pence)` on every journal post.

### `P2-ACC-02` Effect `LedgerService`, Idempotent Posting & VAT Engine

- **Packages:** `packages/core`, `packages/contracts`
- **Deliverables:**
  - `LedgerService.postJournal(tx, input)`: verifies idempotency key (returns existing entry on replay), enforces debit === credit balance, inserts immutable `journal_entries` + `journal_lines`, updates cached balance snapshots if needed.
  - `LedgerService.reverseJournal(tx, entryId, reason)`: creates an exact mirrored reversal entry linked via `reverses_entry_id`.
  - **VAT Calculation Engine:** exact integer-pence rounding (half-up) supporting `vat_exclusive` (net + VAT = gross), `vat_inclusive` (gross back-calculated to net + VAT), `zero_rated`, and `exempt` based on `organisation_settings.vat_registered` and `letting_products.vat_applicable`.
  - Balance query functions: `getTenantBalance(tenancyId)`, `getLandlordBalance(tenancyId)`, `getLandlordAvailableToPay(tenancyId)` (respecting `letting_minimum_balance_pence`), `getDepositBalance(tenancyId)`, `getContractorBalance(contactId)`, `getBankBalance(bankAccountId)`.
  - Unit tests covering fractional-penny rounding, idempotent retries, reversal symmetry, and multi-party balances.

### `P2-ACC-03` Invoices, Charges, Bank Payments, Allocations & Statements Schema

- **Packages:** `packages/db`
- **Tables:**
  - `letting_invoices`: `id`, `invoice_number` (sequential), `branch_id`, `tenancy_id`, `property_id`, `invoice_type` (`rent_demand | tenant_invoice | landlord_invoice | deposit_invoice`), `status` (`unpaid | part_paid | paid | cancelled`), `issue_date`, `due_date`, `period_start_date`, `period_end_date`, `subtotal_pence`, `vat_pence`, `total_pence`, `paid_pence`, `balance_pence`, `notes`, `journal_entry_id`, `cancelled_at`, timestamps.
  - `letting_invoice_lines`: `id`, `invoice_id`, `letting_product_id` (nullable), `description`, `net_pence`, `vat_rate_bps`, `vat_pence`, `gross_pence`, `sort_order`.
  - `bank_payments`: `id`, `bank_account_id`, `branch_id`, `direction` (`in | out`), `payment_type` (`rent_receipt | tenant_invoice_receipt | deposit_receipt | deposit_to_tdp | landlord_payout | landlord_receipt | contractor_payout | agency_fee_transfer | refund | other`), `payment_method` (`bank_transfer | standing_order | card | cash | cheque | bacs`), `payment_date`, `amount_pence`, `allocated_pence`, `unallocated_pence`, `reference`, `payer_or_payee_name`, `tenancy_id` (nullable), `customer_id` (nullable), `contractor_contact_id` (nullable), `reconciliation_id` (nullable), `reconciled_at`, `journal_entry_id`, `deleted_at`, timestamps.
  - `payment_allocations`: `id`, `bank_payment_id`, `invoice_id` (nullable), `contractor_invoice_id` (nullable), `statement_id` (nullable), `amount_pence`, `allocated_at`, `allocated_by_user_id`.
  - `landlord_statements`: `id`, `statement_number` (sequential), `branch_id`, `tenancy_id`, `landlord_customer_id`, `status` (`draft | finalized | paid | deleted`), `period_start_date`, `period_end_date`, `opening_balance_pence`, `receipts_total_pence`, `fees_total_pence`, `vat_total_pence`, `expenses_total_pence`, `retention_pence`, `net_payable_pence`, `finalized_at`, `emailed_at`, `bank_payment_id` (nullable), timestamps.
  - `contractor_invoices`: `id`, `branch_id`, `contractor_contact_id`, `property_id`, `tenancy_id` (nullable), `issue_id` (nullable), `supplier_invoice_number`, `invoice_date`, `due_date`, `description`, `net_pence`, `vat_pence`, `gross_pence`, `paid_pence`, `status` (`unpaid | part_paid | paid | cancelled`), `charge_to` (`landlord | tenant | agency`), `linked_letting_invoice_id` (nullable), `storage_key` (uploaded PDF), `journal_entry_id`, timestamps.
  - `bank_reconciliations`: `id`, `bank_account_id`, `statement_date`, `statement_balance_pence`, `reconciled_total_pence`, `payment_count`, `reconciled_by_user_id`, `reconciled_at`, `notes`.

---

## Wave 2B — Tenant Billing, Rent Demands & Deposits (`P2-ACC-04` .. `P2-ACC-08`)

### `P2-ACC-04` Rent Demands Due Queue & Bulk Generation Workflow

- **Backend + Worker:** `RentBillingService` + scheduled daily job in `apps/worker` checking active tenancies where `next_rent_due_date <= horizon`.
- **UI Screens (`/accounts/rent-demands-due`, `/accounts/rent-demands-due/confirm`):**
  - Lists every active tenancy with rent due (shows Property, Tenant, Period, Rent £, paired Management Fee Landlord Invoice preview).
  - Select-all / per-row checkboxes → Confirmation screen → Atomic generation of `rent_demand` invoices (and paired management-fee `landlord_invoice` where configured), advances `tenancies.next_rent_due_date`, posts double-entry journals, logs tenancy activity.

### `P2-ACC-05` Tenant Invoices, Ad-Hoc Charges & Cancel/Void Flow

- **UI Screens:**
  - `/accounts/invoices` (filterable tabs: `Rent Demands`, `Tenant Invoices`, `Deposit Invoices`, `Landlord Invoices`; filter by status, branch, date range, search).
  - `/accounts/invoices/$invoiceId` (Invoice header + **Charges** tab to add/edit/remove lines + **Payments** tab showing allocations + Actions: `Add Payment`, `Send Email`, `Print / PDF`, `Cancel / Void Invoice`).
  - **Tenancy → Tenant Billing tab:** Live tenant balance, arrears indicator, buttons for `Add Rent Demand`, `Add Tenant Invoice`, `Add Deposit Invoice`, `Receive Payment` (buttons automatically hidden on Terminated/Cancelled tenancies).

### `P2-ACC-06` Receive Tenant Payment (4-Step Wizard & Bulk Rent Receipt)

- **Single 4-step workflow (`/accounts/receive-payment`):**
  1. **Payment details:** Bank account, date, amount £, method, reference.
  2. **Choose Tenancy:** Search active tenancies by address, tenant name, or `tenant_bank_reference`.
  3. **Allocate Tenant Payment:** Auto-suggest oldest unpaid invoices first (rent/deposit/tenant charges) with editable split allocation inputs and live remaining unallocated balance.
  4. **Confirm & Post:** Atomic DB commit posting `bank_payments`, `payment_allocations`, updating invoice statuses (`unpaid → part_paid → paid`), and posting balanced journals.
- **Bulk Receive Rent Payments (`/accounts/unpaid-invoices?type=rent_demand`):**
  - Tick multiple unpaid rent demands → Confirm bulk receipt screen → posts individual or grouped bank receipts in one pass.

### `P2-ACC-07` Unpaid Deposits & TDP Scheme Payout Workflow

- **UI Screens (`/accounts/unpaid-deposits`, `/accounts/unpaid-deposits/$tenancyId/pay`):**
  - Lists all deposits collected by agent (`deposit_held_by = 'agent'`) not yet remitted to a TDP scheme (`DPS`, `mydeposits`, `TDS`).
  - "Pay to TDP Scheme" form: amount, payment date, bank account, TDP scheme + scheme certificate reference → posts outbound bank payment + clears `deposit_held` liability + records `deposit_protected_at` on the tenancy.

### `P2-ACC-08` Printable/PDF Invoice, Email Delivery & Public Encrypted Invoice Link

- **Deliverables:**
  - Clean HTML print view + server-rendered PDF export for every invoice (`rent_demand`, `tenant_invoice`, `deposit_invoice`, `landlord_invoice`).
  - "Send Invoice by Email" modal with pre-filled recipient, subject, merge-filled body, and encrypted view/PDF link.
  - Public read-only invoice route in `apps/resident` (`/doc/invoice/$token`).

---

## Wave 2C — Landlord Statements, Contractor Payouts & Bank Reconciliation (`P2-ACC-09` .. `P2-ACC-13`)

### `P2-ACC-09` Landlord Billing Tab & Draft → Finalized Landlord Statements

- **UI Screens:**
  - **Tenancy → Landlord Billing tab:** Live landlord balance, minimum retention balance (`letting_minimum_balance_pence`), unpaid landlord invoices (management fees, deductions, recharged contractor invoices), unstated receipts.
  - **Tenancy → Landlord Statements tab** + **Draft Statement Editor (`/accounts/statements/new?tenancyId=`)**:
    - Pulls all cleared rent receipts, management fee deductions (+ VAT), and approved contractor deductions since last statement.
    - Respects `letting_minimum_balance_pence` retention.
    - Preview net payout to landlord → **Finalize Statement** (assigns sequential `statement_number`, locks included lines, advances `next_statement_due_date`) → **Pay Landlord** (records outbound bank payment + journal) → **Print / PDF** & **Email Statement**.
  - **Confirm Delete Draft Statement** (only permitted before payment; finalized paid statements require reversal).

### `P2-ACC-10` Landlord Statements Due & All Statements Screens

- **Routes:** `/accounts/statements-due`, `/accounts/statements`
- **Features:** Queue of all active tenancies with landlord funds ready to disburse (`available_to_pay > 0` or `next_statement_due_date <= today`), bulk generate/pay/email workflow, historical statements register with search & date filters.

### `P2-ACC-11` Contractor Invoices & Bulk Contractor Payment Run (BACS Export)

- **Routes:** `/accounts/contractor-invoices`, `/accounts/contractor-invoices/new`, `/accounts/contractor-payments`
- **Features:**
  - Add contractor invoice directly from a Property Issue (Maintenance tab) or from Accounts: select contractor (`business_contacts`), property, optional tenancy & issue, supplier invoice #, net/VAT/gross, upload supplier PDF via `@proply/storage`, and choose recharge target (`Landlord`, `Tenant`, or `Agency`).
  - When charged to Landlord, automatically makes it deductible on the next Landlord Statement (or creates a Landlord Invoice).
  - **Bulk Contractor Payment Run:** Select unpaid contractor invoices grouped by contractor (checking landlord has sufficient cleared funds!) → Confirm screen → Posts outbound bank payments + generates downloadable UK **BACS CSV payment file** + remittance advice emails.

### `P2-ACC-12` Client Bank Account Ledger & Payment Detail / Edit Screens

- **Routes:** `/accounts/bank`, `/accounts/bank/$paymentId`, `/accounts/payments`
- **Features:**
  - Running Client Bank Account ledger with date range, direction (`In / Out`), payment type filter, reconciled badge, running balance.
  - Bank Payment detail screen showing all linked `payment_allocations`, edit allocation split, or reverse/delete un-reconciled payment (with strict guard blocking deletion of reconciled or statement-locked payments).

### `P2-ACC-13` Bank Statement Reconciliation Workflow

- **Routes:** `/accounts/reconciliations`, `/accounts/reconciliations/unreconciled`, `/accounts/reconciliations/$reconciliationId`
- **Features:**
  - **Unreconciled Payments screen:** Lists every posted `bank_payments` row where `reconciliation_id IS NULL`, optional CSV/OFX bank statement upload with auto-match hints by amount/date/reference.
  - Tick cleared items + enter bank statement date & closing balance → live difference counter (`£0.00` required to finalize) → **Confirm Reconciled Payments** → creates immutable `bank_reconciliations` record and stamps `reconciled_at` on every ticked payment.
  - Historical Reconciliations list & detail view showing every payment included in each reconciliation run.

### `P2-ACC-14` Accounts Dashboard Screen (`/accounts`)

- **Features:** Live KPI tiles (Client Bank Balance, Unreconciled Items Count, Rent Demands Due, Total Tenant Arrears, Unpaid TDP Deposits, Landlord Statements Due, Unpaid Contractor Invoices) with direct jump links into every queue.
