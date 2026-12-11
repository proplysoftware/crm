# Workflow 08 — UK Client Accounting Cycle (ARLA / CMP), Multi-Party E-Sign Envelopes & TPO / PRS Complaints

Canonical end-to-end operational and technical specification for **Modules 13, 14, and 15** of [api-blueprint.md](../api-blueprint.md), uniting:

- **Part A:** UK Client Accounting & Double-Entry Money Flow (ARLA / Propertymark Client Money Protection aligned, extending [phase-2-accounting.md](../phase-2-accounting.md))
- **Part B:** Multi-Party E-Sign Envelopes Lifecycle & Downstream Workflow Triggers (extending [phase-2-documents.md](../phase-2-documents.md))
- **Part C:** UK Statutory Redress Scheme Complaints Workflow (The Property Ombudsman / Property Redress Scheme)
- **Part D:** Hard Invariants, Edge Cases, Concurrency Controls & Rollback Rules

---

## 0. Cross-Cutting Architecture & Platform Guards

All three workflows run through the shared Effect v4 domain layer (`packages/core`), typed schemas (`packages/contracts`), PostgreSQL 17 + Drizzle persistence (`packages/db`), S3-compatible document vault (`packages/storage`), thin RPC/REST/Public handlers (`apps/api`), and scheduled/async jobs (`apps/worker`).

| Concern                      | Hard Platform Rule                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Monetary Representation**  | Integer minor units (`*_pence`, `bigint`) + ISO-4217 `currencyCode` (default `GBP`). Rates use basis points (`*_bps`, e.g. `2000` = 20.00% VAT, `1000` = 10.00% fee). Floating-point currency arithmetic is prohibited.                                                                                                                                 |
| **VAT Rounding**             | Deterministic half-up integer-pence calculation (`Math.round` equivalent on exact integer numerators) computed at invoice-line and invoice-total boundaries; supports `vat_exclusive`, `vat_inclusive`, `standard`, `reduced`, `zero_rated`, and `exempt`.                                                                                              |
| **Idempotency**              | `Idempotency-Key` header is mandatory on every mutating financial `POST` (journals, charges, receipts, allocations, statements, payment runs, reconciliations) and e-sign completion callback. Replays within 24 hours return the persisted result without re-posting.                                                                                  |
| **Date Integrity**           | Financial and calendar dates (`issueDate`, `dueDate`, `paymentDate`, `statementDate`) use strict `YYYY-MM-DD` validation; invalid calendar dates (such as `2026-02-31` or `2026-11-31`) fail with `422 ValidationError` and never roll over. Audit and signing timestamps use UTC ISO-8601 (`Z`).                                                       |
| **Transactional Outbox**     | Every committed state change writes to `outbox_events` and emits `pg_notify('proply_events', ...)` in the same database transaction as the state write, driving internal SSE invalidation (`GET /events`) and signed CloudEvents webhooks (`apps/worker`).                                                                                              |
| **RBAC & Approval Policies** | Enforced inside `packages/core` via `requireSession`, `requireRole`, `requireBranchAccess`, `requireApprovalLimit`, `requireContractorScope`, and `requireResidentScope`. Financial postings require `accounts`, `manager`, or `admin` roles; voiding/reversing reconciled-adjacent items or approving goodwill payments requires `manager` or `admin`. |

---

## Part A — UK Client Accounting & Double-Entry Money Flow (ARLA / CMP)

Proply enforces strict **ARLA / Propertymark Client Money Protection (CMP)** segregation: client funds are held in dedicated ring-fenced client and deposit bank accounts, never co-mingled with agency office funds. Every posted financial event writes an immutable, balanced double-entry journal (`SUM(debit_pence) === SUM(credit_pence)`). Errors are corrected exclusively via mirrored reversal entries (`reverses_entry_id`) or credit notes, never by silent row edits or deletes.

### A.1 Segregated Bank Accounts & Chart of Accounts

Each `LegalEntity` maintains segregated `bank_accounts`:

| Bank Account Type | Purpose & Ring-Fencing Rule                                                                                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client_account`  | Designated UK client money account holding rent receipts, landlord floats, pending contractor payouts, and pending HMRC NRL tax retentions. Must reconcile daily/monthly to total client liabilities (`variance === £0.00`).                         |
| `deposit_account` | Dedicated client deposit bank account for tenant security deposits prior to custodial TDP remittance or throughout an insured TDP tenancy. Deposit cash is strictly ring-fenced and excluded from landlord/contractor available-to-pay calculations. |
| `office_account`  | Agency operating account receiving swept earned commission and output VAT transfers (`agency_fee_transfer`) and funding agency-borne expenses (such as complaint goodwill payouts).                                                                  |

Core system control `ledger_accounts` (`system_key`):

| System Key           | Category  | Normal Balance | Subledger Scope                                                                       | Purpose                                                                                                                                                                        |
| -------------------- | --------- | -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `client_bank`        | Asset     | Debit          | `bank_account_id` (`client_account`, `deposit_account`, `office_account`)             | Cash held across segregated bank accounts. Client-account cash proof filters strictly on `client_account` and `deposit_account`.                                               |
| `tenant_receivable`  | Asset     | Debit          | `tenancy_id` + `party_id`                                                             | Amounts demanded from tenants (rent, security deposit, permitted tenant recharges) awaiting collection.                                                                        |
| `landlord_payable`   | Liability | Credit         | `tenancy_id` + `property_id` + `party_id`                                             | Client funds and accrued rents owed to landlords, net of fees, approved property expenses, and NRL tax deductions.                                                             |
| `contractor_payable` | Liability | Credit         | `contractor_contact_id` + `property_id`                                               | Approved supplier invoices awaiting disbursement via BACS payment run.                                                                                                         |
| `deposit_held`       | Liability | Credit         | `tenancy_id` + `party_id`                                                             | Security deposit custody liability held on behalf of tenant/landlord prior to custodial TDP remittance or end-of-tenancy release.                                              |
| `agency_commission`  | Income    | Credit         | `branch_id` + `tenancy_id`                                                            | Earned letting setup fees, recurring management fees, renewal fees, and authorised maintenance arrangement fees (net of VAT).                                                  |
| `vat_control`        | Liability | Credit         | `legal_entity_id`                                                                     | Output VAT collected on VAT-applicable agency fees (`organisation_settings.vat_registered = true`), reported on periodic VAT returns.                                          |
| `suspense`           | Liability | Credit         | `branch_id` + `subledger_tag` (`unallocated_receipt`, `hmrc_nrl_payable`, `clearing`) | Temporary clearing control for unallocated inbound cash receipts awaiting invoice matching and ring-fenced HMRC NRL basic-rate tax withholdings awaiting quarterly remittance. |

Database-level invariants on `journal_lines` and `journal_entries`:

1. Row check constraint: `(debit_pence > 0 AND credit_pence = 0) OR (credit_pence > 0 AND debit_pence = 0)`.
2. Transaction guard in `LedgerService.postJournal`: asserts `lines.length >= 2` and `SUM(debit_pence) === SUM(credit_pence)`, throwing `ValidationError` and rolling back the transaction on any mismatch.
3. Immutability trigger / policy: `UPDATE` and `DELETE` on `journal_entries` and `journal_lines` are rejected at both service and database permission layers.

---

### A.2 Balanced Double-Entry Accounting Posting Matrix

Worked baseline figures used across the matrix below to prove end-to-end zero-variance CMP reconciliation:

- Monthly residential rent: `£1,200.00` (`120000p`, exempt/zero-rated)
- Management fee (10% + 20% VAT): `£120.00` net + `£24.00` VAT = `£144.00` gross (`14400p`)
- Contractor repair invoice (20% VAT): `£150.00` net + `£30.00` VAT = `£180.00` gross (`18000p`)
- Security deposit (5-week statutory cap): `£1,384.00` (`138400p`)
- Non-Resident Landlord (NRL) basic-rate tax (20% on net taxable rent `£1,200.00 - £144.00 - £180.00 = £876.00`): `£175.20` (`17520p`)
- Property minimum balance float retention: `£200.00` (`20000p`)
- Resulting net Landlord BACS payout: `£1,200.00 - £144.00 - £180.00 - £175.20 - £200.00 = £500.80` (`50080p`)

| #      | Business Event                            | Trigger / Source                                                                                                  | Debit Leg(s)                                   | Credit Leg(s)                                            | Subledger & CMP Effect                                                                                                                                                                                                                                                                                                                                          |
| ------ | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1**  | **Rent Demand Raised**                    | `accounts.generateRentDemands` or `tenancy.activate` (`rent_demand`)                                              | `tenant_receivable` `£1,200.00`                | `landlord_payable` `£1,200.00`                           | Recognises rent due from tenant and accrued entitlement to landlord. Does NOT increase landlord **cleared** available-to-pay cash until cash is received.                                                                                                                                                                                                       |
| **2a** | **Tenant Receipt (Unallocated Arrival)**  | `accounts.recordReceipt` or bank feed import (`bank_payments` direction `in`)                                     | `client_bank` (`client_account`) `£1,200.00`   | `suspense` (`unallocated_receipt`) `£1,200.00`           | Records cleared cash in Client Bank pending allocation; `unallocated_pence = 120000`.                                                                                                                                                                                                                                                                           |
| **2b** | **Tenant Receipt Allocation**             | `accounts.allocatePayment` (or combined atomically with 2a in 4-step wizard)                                      | `suspense` (`unallocated_receipt`) `£1,200.00` | `tenant_receivable` `£1,200.00`                          | Settles `rent_demand` (`unpaid -> paid`), moves landlord property cleared cash to `+£1,200.00`, and clears `suspense`. (Direct atomic receipt posts Dr `client_bank` / Cr `tenant_receivable` + Cr `suspense` for any unallocated surplus.)                                                                                                                     |
| **3a** | **Management Fee + VAT Raised**           | Paired with rent demand or statement (`landlord_invoice`, standard 20% VAT)                                       | `landlord_payable` `£144.00`                   | `agency_commission` `£120.00` and `vat_control` `£24.00` | Deducts gross fee from landlord payable; records net agency fee income and output VAT liability.                                                                                                                                                                                                                                                                |
| **3b** | **Agency Fee Sweep to Office Bank**       | `agency_fee_transfer` once cleared funds cover invoice                                                            | `client_bank` (`office_account`) `£144.00`     | `client_bank` (`client_account`) `£144.00`               | Transfers earned fee + VAT out of ring-fenced Client Bank into Office Bank. Preserves `agency_commission` and `vat_control` period balances for P&L and VAT Returns while keeping Client Bank equal to Client Liabilities.                                                                                                                                      |
| **4a** | **Contractor Invoice (Landlord Expense)** | `maintenance.submitInvoice` / `accounts.createCharge` (`charge_to = landlord`)                                    | `landlord_payable` `£180.00`                   | `contractor_payable` `£180.00`                           | Disclosed-agent treatment: landlord absorbs contractor's gross VAT-inclusive bill; agency does not reclaim supplier VAT. (If agency adds an authorised markup, e.g. `£15 + £3 VAT`, post Dr `landlord_payable` `£18` / Cr `agency_commission` `£15` + Cr `vat_control` `£3`.)                                                                                   |
| **4b** | **Contractor Invoice (Tenant Recharge)**  | `maintenance.createTenantRecharge` (`charge_to = tenant`)                                                         | `tenant_receivable` `£180.00`                  | `contractor_payable` `£180.00`                           | Creates linked `tenant_invoice` recharge alongside supplier liability. When tenant pays, Dr `client_bank` / Cr `tenant_receivable` funds the contractor payout. (For landlord-funded upfront repairs later recharged to tenant: post 4a for the repair, plus Dr `tenant_receivable` / Cr `landlord_payable` so tenant reimbursement credits the landlord back.) |
| **5a** | **Deposit Invoice Raised**                | `tenancy.activate` (`deposit_invoice`)                                                                            | `tenant_receivable` `£1,384.00`                | `deposit_held` `£1,384.00`                               | Recognises statutory-capped deposit due (5 weeks if annual rent `< £50,000`, 6 weeks if `>= £50,000`).                                                                                                                                                                                                                                                          |
| **5b** | **Deposit Collected from Tenant**         | `accounts.recordReceipt` (`deposit_receipt`)                                                                      | `client_bank` (`deposit_account`) `£1,384.00`  | `tenant_receivable` `£1,384.00`                          | Holds ring-fenced deposit cash in `deposit_account`; enters `/accounts/unpaid-deposits` queue if `deposit_held_by = agent`.                                                                                                                                                                                                                                     |
| **5c** | **Deposit Remitted to Custodial TDP**     | `accounts.remitDeposit` (`deposit_to_tdp`, within 30 days)                                                        | `deposit_held` `£1,384.00`                     | `client_bank` (`deposit_account`) `£1,384.00`            | Discharges agency custody liability to DPS / TDS / mydeposits and stamps `deposit_protected_at` + `tdp_reference`. (For insured TDP schemes, cash remains in `deposit_account` against `deposit_held` until move-out; for landlord-held deposits, Dr `deposit_held` / Cr `landlord_payable` transfers custody on statement.)                                    |
| **6a** | **NRL Basic-Rate Tax Withholding (20%)**  | `accounts.finalizeStatement` (non-exempt overseas landlord)                                                       | `landlord_payable` `£175.20`                   | `suspense` (`hmrc_nrl_payable`) `£175.20`                | Withholds 20% of `(clearedRent - allowableExpenses)` from landlord payout and ring-fences liability in Client Bank for HMRC quarterly return.                                                                                                                                                                                                                   |
| **6b** | **Quarterly HMRC NRL Tax Remittance**     | Quarterly HMRC NRL payment run (within 30 days of quarter end)                                                    | `suspense` (`hmrc_nrl_payable`) `£175.20`      | `client_bank` (`client_account`) `£175.20`               | Disburses accumulated NRL tax to HMRC and clears NRL liability subledger.                                                                                                                                                                                                                                                                                       |
| **7**  | **Landlord BACS Payout**                  | `accounts.createPaymentRun` -> `landlord_payout`                                                                  | `landlord_payable` `£500.80`                   | `client_bank` (`client_account`) `£500.80`               | Disburses net cleared payable after fees, expenses, NRL withholding, and `£200.00` minimum float retention. The `£200.00` float remains undisturbed as `client_bank` Dr `£200.00` === `landlord_payable` Cr `£200.00`.                                                                                                                                          |
| **8**  | **Contractor BACS Payout**                | `accounts.createPaymentRun` -> `contractor_payout`                                                                | `contractor_payable` `£180.00`                 | `client_bank` (`client_account`) `£180.00`               | Settles contractor invoice after passing property cleared-funds guard; marks contractor invoice `paid`.                                                                                                                                                                                                                                                         |
| **9**  | **Mirrored Reversal**                     | `accounts.reverseReceipt` / `LedgerService.reverseJournal` (e.g. dishonoured DD or bounced cheque of `£1,200.00`) | `tenant_receivable` `£1,200.00`                | `client_bank` (`client_account`) `£1,200.00`             | Posts exact inverted legs with `source_type = reversal` and `reverses_entry_id = original_entry_id`. Re-opens tenant invoice (`paid -> unpaid`), restores arrears, and creates a linked contra `bank_payments` row without altering original records.                                                                                                           |

**End-of-Cycle Client Money Proof (from worked figures above):**

- `client_bank` (`client_account`): `+£1,200.00` (rent) `- £144.00` (fee sweep) `- £180.00` (contractor BACS) `- £175.20` (HMRC NRL) `- £500.80` (landlord BACS) = **`£200.00` Dr**
- `client_bank` (`deposit_account`): `+£1,384.00` (deposit in) `- £1,384.00` (TDP out) = **`£0.00`**
- Total Client Liabilities (`landlord_payable` float retention `£200.00` + `contractor_payable` `£0.00` + `deposit_held` `£0.00` + `suspense` `£0.00`) = **`£200.00` Cr**
- **ARLA / CMP Client Money Variance = `£0.00`**

---

### A.3 End-to-End Money Lifecycle Diagram

```mermaid
flowchart TD
  Trigger["Scheduled Billing & Source Events (Tenancy Activation / Rent Due / Mgmt Fee / Work Order Invoice / Deposit)"] --> ChargeUnpaid["Charge: Unpaid (Balanced Accrual Journal Posted)"]

  ChargeUnpaid -->|"Partial Allocation"| ChargePartPaid["Charge: PartPaid (balance_pence > 0)"]
  ChargeUnpaid -->|"Full Allocation"| ChargePaid["Charge: Paid (balance_pence = 0)"]
  ChargePartPaid -->|"Remaining Allocation"| ChargePaid
  ChargeUnpaid -->|"Void / Cancel (Zero Allocations Only)"| ChargeCancelled["Charge: Cancelled (Mirrored Reversal Journal)"]

  ChargeUnpaid -->|"Past Due Date (Arrears Sweep)"| Arrears["Arrears Aging Buckets (0-30 / 31-60 / 60+ Days)"]
  ChargePartPaid -->|"Past Due Date (Arrears Sweep)"| Arrears

  Receipt["Inbound BankPayment (Standing Order / BACS / Card / Bank Feed)"] --> Suspense["Unallocated / Suspense Pool (unallocated_pence > 0)"]
  Suspense -->|"Allocate (Oldest-First Default or Split Override)"| Alloc["PaymentAllocation (Atomic Ledger Posting)"]
  Alloc -->|"Settles Invoice"| ChargePartPaid
  Alloc -->|"Settles Invoice"| ChargePaid
  Alloc -->|"Bounced / Dishonoured / Error"| Reversal["Mirrored Reversal (reverses_entry_id + Contra BankPayment)"]
  Reversal -->|"Re-opens Charge Balance"| ChargeUnpaid

  Alloc -->|"Deposit Cash (Agent Held)"| DepositQueue["Unremitted Deposits Queue (30-Day Statutory Clock)"]
  DepositQueue -->|"Remit to DPS / TDS / mydeposits"| TdpPaid["TDP Protected (deposit_held Cleared + PI Served)"]

  Alloc -->|"Cleared Property Receipts & Deductions"| StmtDraft["LandlordStatement: Draft (Aggregates Receipts, Fees, VAT, Expenses)"]
  StmtDraft -->|"Apply Float Retention & Non-Exempt 20% NRL Tax"| StmtGuard{"Finalization & Deduction Checks"}
  StmtGuard -->|"Delete Draft (Before Finalization)"| StmtDeleted["LandlordStatement: Deleted (Lines Released to Next Draft)"]
  StmtGuard -->|"Finalize (Assign Sequential Number)"| StmtFinal["LandlordStatement: Finalized / Locked (Immutable Snapshot)"]

  StmtFinal -->|"Net Payable > 0"| RunDraft["BACS PaymentRun: Draft (Landlord & Contractor Payables)"]
  ChargeUnpaid -->|"Approved Contractor Payable"| RunDraft
  RunDraft --> FundsGate{"Sufficient Cleared Property Funds Guard (Excludes Deposits & Uncollected Rent)"}
  FundsGate -->|"Insufficient Cleared Cash"| RunBlocked["Item Held / Blocked (412 PreconditionFailed + Alert)"]
  FundsGate -->|"Cleared Funds Verified (Row-Locked)"| RunExport["BACS PaymentRun: Exported (UK BACS CSV + Remittance Advice Emails)"]
  RunExport -->|"Confirm Bank Submission"| RunPaid["BACS PaymentRun: Paid (Outbound BankPayments & Journals Posted)"]
  RunPaid -->|"Marks Statement Settled"| StmtPaid["LandlordStatement: Paid"]

  Receipt --> ReconQueue["Unreconciled BankPayments Queue"]
  RunPaid --> ReconQueue
  TdpPaid --> ReconQueue
  Reversal --> ReconQueue

  ReconQueue --> ReconMatch["BankReconciliation: InProgress (CSV / OFX Statement Import & Auto-Match)"]
  ReconMatch --> VarianceGate{"Statement Closing Balance Variance === £0.00?"}
  VarianceGate -->|"Non-Zero Variance"| ReconBlocked["Finalization Blocked (Investigate Missing / Unmatched Items)"]
  VarianceGate -->|"Variance === £0.00"| ReconLocked["BankReconciliation: Locked (Permanent Immutability Seal on Included Payments)"]
```

---

### A.4 Complete Accounting State Transition & Immutability Table

Every state change below executes inside a single PostgreSQL transaction with optimistic/row-level locking and appends an immutable `audit_events` diff plus an `outbox_events` entry.

| Aggregate                                               | Current State                  | Allowed Next State(s)                             | Trigger / Endpoint                                                                     | Guards & Invariants                                                                                                                                                                                                           | Lock & Immutability Rules                                                                                                                                                                                            |
| ------------------------------------------------------- | ------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Charge** (`letting_invoices` / `contractor_invoices`) | `unpaid`                       | `part_paid`, `paid`, `cancelled`                  | `accounts.allocatePayment`, `accounts.cancelCharge`                                    | `cancelCharge` requires `paid_pence === 0` and zero active `payment_allocations`. `allocatePayment` requires `0 < amount <= balance_pence`.                                                                                   | While `unpaid`, line edits are permitted only before external dispatch or via full reversal+repost; cancelling posts a mirrored reversal journal and retains sequential `invoice_number` permanently.                |
| **Charge**                                              | `part_paid`                    | `paid`, `unpaid` (via reversal only)              | `accounts.allocatePayment`, `accounts.reverseReceipt`                                  | Cannot cancel or delete lines once any allocation exists (`409 Conflict`).                                                                                                                                                    | Financial header/lines are locked once allocated. Additional charges require a separate invoice; reductions require a credit note.                                                                                   |
| **Charge**                                              | `paid`                         | `part_paid`, `unpaid` (via reversal only)         | `accounts.reverseReceipt`                                                              | Re-opening happens exclusively when a linked receipt allocation is reversed.                                                                                                                                                  | Fully immutable; `balance_pence === 0`.                                                                                                                                                                              |
| **Charge**                                              | `cancelled`                    | _(terminal)_                                      | —                                                                                      | Rejects all allocations, line additions, and payments (`412 PreconditionFailed`).                                                                                                                                             | Permanently immutable; `balance_pence` forced to `0`, excluded from arrears and unpaid queues.                                                                                                                       |
| **BankPayment** (`bank_payments`)                       | `unallocated`                  | `part_allocated`, `allocated`, `reversed`         | `accounts.allocatePayment`, `accounts.reverseReceipt`                                  | `SUM(allocations) <= amount_pence`.                                                                                                                                                                                           | Amount, date, direction, and bank account are immutable once posted (`journal_entry_id` set). Only unallocated reference metadata may be corrected via audited note; financial changes require reversal.             |
| **BankPayment**                                         | `part_allocated` / `allocated` | `statement_locked`, `reconciled`, `reversed`      | `accounts.finalizeStatement`, `accounts.reconcileStatement`, `accounts.reverseReceipt` | Reallocation allowed ONLY while `reconciliation_id IS NULL` AND none of its allocations belong to a `finalized`/`paid` `LandlordStatement`.                                                                                   | Cannot be deleted (`409 Conflict`). Reversal allowed prior to statement lock (and after statement/recon lock ONLY as a new contra `BankPayment` + mirrored reversal journal that leaves the original row untouched). |
| **BankPayment**                                         | `statement_locked`             | `reconciled`, `reversed` (contra only)            | `accounts.reconcileStatement`, `accounts.reverseReceipt`                               | Allocation edits and direct deletion strictly blocked (`409 Conflict`).                                                                                                                                                       | Any correction posts a new contra `BankPayment` and reversal journal which flows onto the **next** landlord statement.                                                                                               |
| **BankPayment**                                         | `reconciled`                   | `reversed` (contra only)                          | `accounts.reverseReceipt`                                                              | `reconciliation_id IS NOT NULL`. Direct edit, un-reconcile, or delete is **strictly prohibited** (`409 Conflict`).                                                                                                            | Permanently sealed inside its `BankReconciliation`. Even reference/memo edits are rejected so reconciliation audit trails never drift.                                                                               |
| **LandlordStatement** (`landlord_statements`)           | `draft`                        | `finalized`, `deleted`                            | `accounts.finalizeStatement`, `accounts.deleteDraftStatement`                          | Computes `openingBalance + receipts - fees - vat - expenses - nrlTax - retention`. Warns if unpaid landlord or contractor invoices exist on the property.                                                                     | Mutable preview only; no sequential `statement_number` consumed until finalization. Deleting a draft releases unstated allocations cleanly.                                                                          |
| **LandlordStatement**                                   | `finalized`                    | `paid`                                            | `accounts.createPaymentRun` / payout confirmation                                      | Assigns gap-free sequential `statement_number`, locks all included allocations (`statement_id`), posts NRL withholding journal if applicable, advances `tenancy.next_statement_due_date`, generates immutable PDF.            | **Permanently locked.** Figures never change after finalization. If `net_payable_pence === 0`, transitions immediately to `paid` (settled with £0 payout). Corrections carry forward onto the subsequent statement.  |
| **LandlordStatement**                                   | `paid`                         | _(terminal)_                                      | —                                                                                      | Bound to `bank_payment_id` (from `PaymentRun`) or zero-payout settlement timestamp.                                                                                                                                           | Permanently immutable; archived for HMRC / ARLA 6-year retention.                                                                                                                                                    |
| **PaymentRun** (`payment_runs`)                         | `draft`                        | `validated`, `cancelled`                          | `accounts.createPaymentRun`, `accounts.validatePaymentRun`                             | Verifies payee bank details (sort code + account number), non-archived payee status, and **per-property cleared cash >= disbursement total** using row locks.                                                                 | Can be edited or cancelled freely while `draft`.                                                                                                                                                                     |
| **PaymentRun**                                          | `validated`                    | `exported`, `cancelled`                           | `accounts.exportBacsFile`                                                              | Locks included statements and contractor invoices against concurrent inclusion in another run (`payment_run_id` claim).                                                                                                       | Line amounts locked; generates downloadable UK BACS Standard 18 / CSV payment file and records file SHA-256 hash.                                                                                                    |
| **PaymentRun**                                          | `exported`                     | `paid`, `cancelled` (only before bank submission) | `accounts.confirmPaymentRun`                                                           | Requires explicit confirmation (`accounts` / `manager` role) that the BACS batch was accepted by the bank.                                                                                                                    | Cancelling before bank upload releases statement/invoice claims.                                                                                                                                                     |
| **PaymentRun**                                          | `paid`                         | _(terminal)_                                      | —                                                                                      | Atomically posts outbound `bank_payments`, balanced journals (Dr `landlord_payable` / `contractor_payable`, Cr `client_bank`), transitions statements and contractor invoices to `paid`, and queues remittance advice emails. | Permanently immutable. Any bank bounce/rejection of an individual item is recorded as an inbound return receipt + mirrored reversal journal.                                                                         |
| **BankReconciliation** (`bank_reconciliations`)         | `in_progress`                  | `locked`                                          | `accounts.importBankFeed`, `accounts.reconcileStatement`                               | Requires `statement_date <= today`, at least one matched payment (or explicit zero-movement confirmation), and **`(previousClosingBalance + sumMatchedIn - sumMatchedOut) - statementBalancePence === 0`**.                   | Draft workspace may be adjusted until locked.                                                                                                                                                                        |
| **BankReconciliation**                                  | `locked`                       | _(terminal)_                                      | —                                                                                      | Stamps `reconciliation_id` and `reconciled_at` on every included `bank_payments` row atomically.                                                                                                                              | **Permanently immutable.** No undo, no delete, no editing of included payments. Reconciliation snapshot totals and payment membership are sealed forever for ARLA CMP audit.                                         |

### A.5 Scheduled Jobs & Events (Part A)

- **Daily Rent Demands Sweep (`apps/worker`):** Scans active `rent_collection` and `fully_managed` tenancies where `next_rent_due_date <= today + billingHorizonDays` (configurable constant, never inline magic number) and populates `/accounts/rent-demands-due` (or auto-raises where branch policy permits).
- **Daily Arrears Aging & Escalation Sweep (`apps/worker`):** Computes `0-30`, `31-60`, and `60+` day buckets excluding `excludeFromArrears = true` and respecting `showInArrearsAfterDays`; generates negotiator follow-up tasks and optional automated tenant reminder notices.
- **TDP 30-Day Statutory Countdown (`apps/worker`):** Alerts branch managers at Day 14, Day 21, and Day 28 for any collected agent-held deposit not yet remitted and protected with Prescribed Information served.
- **Domain Events Emitted:** `accounts.charge.created`, `accounts.receipt.recorded`, `accounts.receipt.reversed`, `accounts.statement.finalized`, `accounts.payment_run.completed`, `accounts.bank.reconciled`.

---

## Part B — Multi-Party E-Sign Envelopes Lifecycle

Proply provides a native, tamper-evident e-signing engine (`Module 14`) supporting single and multi-party UK agency contracts (Terms of Business / Instructions, Assured Shorthold Tenancies, Guarantor Deeds, Renewal Addenda, Memoranda of Sale, and Works Authorisation Confirmations) without requiring third-party signing accounts.

### B.1 E-Sign Envelope State Machine

```mermaid
stateDiagram-v2
  [*] --> Created: Create envelope from merged PDF, signers and routing mode
  Created --> Voided: Staff voids before sending
  Created --> InProgress: Send invites (lock source document PDF and compute pre-sign SHA-256)

  state InProgress {
    [*] --> RoutingCheck
    state "Routing Check (Sequential vs Parallel)" as RoutingCheck
    RoutingCheck --> ParallelDispatch: Parallel mode (notify all signers immediately)
    RoutingCheck --> SequentialStep: Sequential mode (notify lowest pending sign_order)
    ParallelDispatch --> SignerAction
    SequentialStep --> SignerAction

    state "Signer Action (Tenant / Guarantor / Landlord / Vendor / Buyer / Agency)" as SignerAction
    SignerAction --> SequentialStep: Signer signs and higher sign_order pending
    SignerAction --> AllSigned: Final required signer signs
    AllSigned --> [*]
  }

  InProgress --> Completed: Stamp signatures, generate Audit Cert and post-sign SHA-256
  InProgress --> Declined: Any required signer declines with reason
  InProgress --> Voided: Staff voids active envelope (revokes all signer tokens)
  InProgress --> Expired: Expiry TTL reached (nightly worker sweep)

  state "Downstream Trigger: WF-01 Instruction Active" as TriggerWF01
  state "Downstream Trigger: WF-04 Tenancy Ready to Activate" as TriggerWF04
  Completed --> TriggerWF01: Instruction signed (grants marketing authority)
  Completed --> TriggerWF04: AST and Guarantor Deed signed (unlocks move-in activation)
  TriggerWF01 --> [*]
  TriggerWF04 --> [*]
  Completed --> [*]
  Declined --> [*]
  Voided --> [*]
  Expired --> [*]
```

### B.2 Routing Modes, Signer Roles & Evidential Security

- **Supported Signer Roles:** `tenant`, `guarantor`, `landlord`, `vendor`, `buyer`, `agency` (internal staff counter-signatory).
- **Routing Semantics:**
  - **Parallel (`routingMode = parallel`):** All signers receive their unique secret signing link (`/sign/{token}`) simultaneously when the envelope enters `in_progress`. Ideal for co-tenants signing an AST together before landlord counter-signature.
  - **Sequential (`routingMode = sequential`):** Signers are grouped by `sign_order` (`1, 2, 3...`). Group `N+1` receives signing invitations only after every signer in group `N` has reached `signed`. Supports hybrid workflows (e.g. `sign_order = 1`: all Tenants + Guarantor in parallel; `sign_order = 2`: Landlord; `sign_order = 3`: Agency counter-signatory).
- **Per-Signer Lifecycle:** `pending -> notified -> viewed -> signed | declined | revoked`.
  - Opening `/public/v1/sign/{token}` records `viewed_at`, `viewed_ip`, and `viewed_user_agent` once.
  - Submitting a signature requires explicit legal consent attestation checkbox, drawn canvas or typed signature capture, and idempotent submission lock.
  - Captured evidence per signer: `signed_at` (UTC), `signed_ip`, `signed_user_agent`, `consent_text_version`, `signature_data_url` (stored privately in `@proply/storage`), and `pre_sign_document_sha256`.
- **Tamper-Evident Completion Pipeline (`apps/worker`):**
  1. When the final pending signer commits `signed`, the transaction acquires a row lock (`SELECT ... FOR UPDATE`) on `esign_envelopes` to prevent race conditions under concurrent parallel signing.
  2. Transitions envelope to `completed` (idempotently once) and enqueues PDF stamping in `apps/worker`.
  3. Worker flattens all captured signature blocks onto designated anchor coordinates of the frozen PDF, appends a multi-page **Tamper-Evident Audit Certificate** (Envelope ID, Document Title, Pre-Sign SHA-256, chronological event log of creation/delivery/views/signatures with UTC timestamps and IP addresses, and Post-Sign SHA-256), and persists both `signed_pdf_storage_key` and `audit_certificate_storage_key` in `@proply/storage`.
  4. Sends completed copy links to all signers and branch staff, and emits `esign.envelope.completed`.

### B.3 Downstream Workflow Triggers

Completion of typed envelopes automatically drives cross-module workflow transitions via transactional outbox handlers in `packages/core`:

| Envelope `documentCategory`                                       | Linked Entity                | Automated Downstream Action                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sales_instruction_agreement` or `lettings_instruction_agreement` | `Instruction` (`WF-01`)      | Stamps `instruction.termsSignedAt`, attaches signed PDF to the `Instruction` vault, clears the Terms Signed pre-marketing gate, and notifies the valuer/negotiator that the listing may be set `effectivelyOnMarket`.                                                                                                                  |
| `tenancy_agreement_ast`                                           | `Tenancy` (`WF-04`)          | Marks AST execution milestone complete on the `open` tenancy. If a `guarantor` exists on `tenancy_parties`, checks whether the paired `guarantor_deed` envelope is also `completed`. Once AST (+ Guarantor Deed if required) is complete, unlocks tenancy activation (`open -> active`) and raises initial move-in billing per Part A. |
| `guarantor_deed`                                                  | `Tenancy` (`WF-04`)          | Satisfies guarantor execution prerequisite on the `open` tenancy and re-evaluates activation readiness alongside `tenancy_agreement_ast`.                                                                                                                                                                                              |
| `tenancy_renewal_addendum`                                        | `Tenancy` (`WF-04`)          | Finalises the pending `TenancyTerm`, updates rent schedule / fixed end date, and transitions `renewing -> active`.                                                                                                                                                                                                                     |
| `landlord_works_authority`                                        | `MaintenanceIssue` / `Quote` | Records signed WAL override and permits immediate `WorkOrder` instruction.                                                                                                                                                                                                                                                             |

### B.4 Envelope State Transition & Immutability Table

| Current State                     | Allowed Next State(s)                        | Trigger / Endpoint                                                        | Guards & Invariants                                                                                                                                                                                                                          |
| --------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `created`                         | `in_progress`, `voided`                      | `esign.sendEnvelope`, `esign.voidEnvelope`                                | Requires `>= 1` signer with valid email and a rendered, non-empty PDF snapshot (`pre_sign_sha256` computed at send).                                                                                                                         |
| `in_progress`                     | `completed`, `declined`, `voided`, `expired` | `POST /public/v1/sign/{token}`, `esign.voidEnvelope`, worker expiry sweep | Source `Document` is locked against edits while `in_progress`. Declining requires a non-empty `declineReason` and immediately revokes all remaining pending signer tokens. Voiding requires `voidReason` and revokes all tokens immediately. |
| `completed`                       | _(terminal)_                                 | —                                                                         | Signed PDF, Audit Certificate, and SHA-256 hashes are permanently immutable. Cannot be voided or re-opened.                                                                                                                                  |
| `declined` / `voided` / `expired` | _(terminal)_                                 | —                                                                         | All signing tokens permanently return `410 Gone`. Staff must issue a fresh envelope (optionally cloning signers from the prior envelope).                                                                                                    |

- **Domain Events Emitted:** `esign.envelope.sent`, `esign.recipient.viewed`, `esign.recipient.signed`, `esign.envelope.declined`, `esign.envelope.voided`, `esign.envelope.expired`, `esign.envelope.completed`.

---

## Part C — UK Redress Scheme Complaints Workflow (TPO / PRS)

UK estate and letting agents are legally required under the **Enterprise and Regulatory Reform Act 2013** and **Redress Schemes for Lettings Agency Work and Property Management Work Order 2014** to belong to an approved redress scheme — **The Property Ombudsman (TPO)** or **The Property Redress Scheme (PRS)** — and operate a formal, auditable two-stage internal complaints procedure with strict statutory clocks.

### C.1 Statutory Complaints Lifecycle State Machine

```mermaid
stateDiagram-v2
  [*] --> Logged: Complainant submits written or verbal complaint
  Logged --> Acknowledged: Written acknowledgement sent (3 Working Days SLA)
  Acknowledged --> Investigating: Branch Manager or Investigator assigned + evidence gathered
  Investigating --> Stage1Issued: Stage 1 formal written response issued (15 Working Days SLA)

  Stage1Issued --> Resolved: Complainant accepts outcome or resolution confirmed
  Stage1Issued --> EscalatedStage2: Complainant requests Stage 2 senior review

  EscalatedStage2 --> FinalViewpoint: Senior Director issues Final Viewpoint / Deadlock Letter (8 Weeks Statutory Deadline)
  Investigating --> OmbudsmanReferred: 8-Week statutory limit breached without Final Viewpoint
  EscalatedStage2 --> OmbudsmanReferred: 8-Week statutory limit breached without Final Viewpoint

  FinalViewpoint --> Resolved: Complainant accepts Final Viewpoint or 12-month referral window closes
  FinalViewpoint --> OmbudsmanReferred: Complainant escalates to TPO or PRS (Ombudsman Case ID logged)
  OmbudsmanReferred --> AdjudicatedClosed: Ombudsman decision, award or directions fulfilled and archived

  Resolved --> [*]
  AdjudicatedClosed --> [*]
```

### C.2 UK Working-Day SLA Clocks, Alerts & Statutory Deadlines

All SLA thresholds are centralised in `packages/core` accounting/governance config constants using UK regional bank holiday calendars (`england_wales` default; `scotland` and `northern_ireland` branch-configurable).

| Milestone                                       | Statutory / Scheme Deadline                                                 | Calculation Basis                                                          | Risk Alert (`complaint.sla_at_risk`)   | Breach Action (`complaint.sla_breached`)                                                                                             |
| ----------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Acknowledgement**                             | **3 Working Days** from `loggedAt`                                          | Excludes weekends & regional UK bank holidays                              | Working Day 2 (09:00 `Europe/London`)  | Urgent task + email alert to Branch Manager & Compliance Officer                                                                     |
| **Stage 1 Formal Response**                     | **15 Working Days** from `acknowledgedAt` (or `loggedAt` per branch policy) | Excludes weekends & regional UK bank holidays                              | Working Day 12 (09:00 `Europe/London`) | Escalation alert to Regional Manager / Director                                                                                      |
| **Stage 2 / Final Viewpoint (Deadlock Letter)** | **8 Calendar Weeks (56 Calendar Days)** from original `loggedAt`            | Strict statutory calendar countdown (does NOT reset on Stage 2 escalation) | Day 42 (Week 6) and Day 49 (Week 7)    | Critical compliance breach banner; notifies Managing Director; confirms complainant's statutory right to refer directly to TPO / PRS |
| **Ombudsman Referral Window**                   | **12 Months** from `finalViewpointIssuedAt`                                 | Calendar months                                                            | —                                      | Keeps case dossier readily exportable for TPO / PRS evidence request                                                                 |

### C.3 Complaints State Transition, Redress & Audit Rules

| Current State                     | Allowed Next State(s)                                      | Required Fields & Guards                                                                                                                                                           | Side Effects & Audit                                                                      |
| --------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `logged`                          | `acknowledged`                                             | Requires `complainantPartyId` (or external contact details), `branchId`, `category` (`sales                                                                                        | lettings                                                                                  | maintenance                                                                                                                        | client_accounting                                                                        | staff_conduct                                              | compliance | data_protection`), `summary`, `receivedChannel`, and `receivedAt`. | Auto-computes `acknowledgeDueAt` (3 working days), `stage1DueAt` (15 working days), and `finalViewpointDueAt` (8 weeks). Creates high-priority task for Branch Manager. |
| `acknowledged`                    | `investigating`                                            | Requires `acknowledgedAt`, `acknowledgementDocumentId` (or sent email message ID), and `investigatorUserId`.                                                                       | Clears acknowledgement SLA clock; logs immutable `audit_events` entry.                    |
| `investigating`                   | `stage_1_issued`, `ombudsman_referred` (if 8-week breach)  | Requires `rootCauseCategory`, `findingsSummary`, `stage1ResponseDocumentId`, and optional `redressOffers[]`.                                                                       | Clears Stage 1 SLA clock; records delivery timestamp to complainant.                      |
| `stage_1_issued`                  | `resolved`, `escalated_stage_2`                            | Escalation requires `escalatedAt`, `escalationReason`, and reassignment to a senior `reviewerUserId` strictly distinct from the Stage 1 `investigatorUserId` (independence guard). | Preserves original 8-week `finalViewpointDueAt` clock; notifies senior reviewer.          |
| `escalated_stage_2`               | `final_viewpoint`, `ombudsman_referred` (if 8-week breach) | Requires `finalViewpointDocumentId` containing statutory TPO/PRS contact details and 12-month referral notice, plus final `redressOffers[]`.                                       | Stamps `finalViewpointIssuedAt`; stops 8-week breach timer; generates exportable dossier. |
| `final_viewpoint`                 | `resolved`, `ombudsman_referred`                           | Referral requires `redressScheme` (`tpo                                                                                                                                            | prs`), `ombudsmanCaseId`, and `referredAt`.                                               | Locks investigation notes as read-only evidence; enables Ombudsman submission pack export (PDF + timeline + emails + audit diffs). |
| `ombudsman_referred`              | `adjudicated_closed`                                       | Requires `adjudicationOutcome` (`not_upheld                                                                                                                                        | partially_upheld                                                                          | upheld                                                                                                                             | settled`), `ombudsmanAwardPence`, `directionsSummary`, and `awardPaidAt` (if award > 0). | Records fulfilment evidence; closes complaint permanently. |
| `resolved` / `adjudicated_closed` | _(terminal)_                                               | Cannot be edited or deleted. Re-opening on new facts creates a linked follow-up complaint (`parentComplaintId`).                                                                   | Retained permanently under statutory governance retention policy.                         |

### C.4 Structured Redress Offers & ARLA CMP Financial Isolation

Every complaint supports zero or more structured `redressOffers`:

- `apology`: Formal written apology document linked to the complaint.
- `goodwill_payment`: Monetary gesture (`amountPence`) requiring `requireApprovalLimit(amountPence)` by `manager` or `admin`. **Critical ARLA CMP Rule:** Goodwill payments and Ombudsman awards are **strictly agency expenses** and MUST be disbursed exclusively from `office_account` — never from `client_account` or `deposit_account`.
- `fee_waiver`: Partial or full waiver of agency commission/fees. Links directly to Part A by issuing an audited credit note / mirrored reversal against `agency_commission` + `vat_control` (and crediting `landlord_payable` if already deducted from client funds, funded by a transfer from `office_account` back into `client_account`).
- `remedial_work`: Spawns a linked `MaintenanceIssue` (Module 10) with `costAllocation = 'agency'` (or agreed split) tracked through to completion.

All complaint transitions, document dispatches, redress approvals, and SLA alerts emit immutable `audit_events` diffs and domain events (`complaint.logged`, `complaint.stage_changed`, `complaint.sla_at_risk`, `complaint.sla_breached`, `complaint.resolved`).

---

## Part D — Edge Cases, Concurrency Controls & Rollback Rules

### D.1 Editing or Deleting a Reconciled or Statement-Finalized Payment

- **Scenario:** Staff attempts to edit the amount, date, allocations, or delete a `BankPayment` that has already been stamped into a `locked` `BankReconciliation` (`reconciliation_id IS NOT NULL`) or included on a `finalized` / `paid` `LandlordStatement`.
- **Hard Guard:** Proply **strictly rejects** `PATCH` and `DELETE` with `409 Conflict` (`errorCode: PAYMENT_LOCKED_RECONCILED` or `PAYMENT_LOCKED_STATEMENT`). Proply never silently un-reconciles a payment, never mutates locked reconciliation totals, and never deletes posted cash rows.
- **Required Rollback / Correction Path:**
  1. Staff invokes `POST /api/v1/accounts/receipts/{id}/reverse` with a mandatory `reason` and `Idempotency-Key`.
  2. `LedgerService.reverseJournal` posts a brand-new immutable `journal_entry` (`source_type = 'reversal'`, `reverses_entry_id = original_entry_id`) inverting every debit/credit line.
  3. System inserts a linked contra `bank_payments` row (`original_receipt_id` <-> `reversal_receipt_id`, opposite direction, `reconciliation_id = NULL`).
  4. Affected invoices re-open (`paid -> unpaid` or `part_paid`), the contra movement appears in the next `Unreconciled Payments` queue (matching the bank's bounce/correction line), and the adjustment flows cleanly onto the **next** `LandlordStatement` as a transparent audit line.

### D.2 Insufficient Cleared Landlord Funds Blocking Contractor & Landlord BACS Payouts

- **Scenario:** A landlord has `£1,200.00` in **unpaid** rent demands (accrued `landlord_payable`), `£1,384.00` in agent-held tenant deposit cash (`deposit_account`), and only `£150.00` in cleared rent cash in `client_account`. Staff attempts to pay a `£180.00` contractor invoice or include the landlord in a BACS `PaymentRun`.
- **Hard Guard (`requireSufficientClearedFunds`):**
  - Available cleared funds are computed strictly from **cleared cash receipts in `client_account`** for that property minus all posted client outflows (payouts, settled fees, paid contractor invoices, NRL tax retentions) — explicitly **excluding**:
    1. Unpaid / accrued `rent_demand` balances where cash has not arrived.
    2. Ring-fenced security deposits in `deposit_account` / `deposit_held`.
  - Applied uniformly across **both** single-invoice disbursements AND bulk BACS `PaymentRun` validation and execution (eliminating bulk-run bypasses).
  - For **Landlord Payouts**, the maximum disbursable amount is additionally capped by `max(0, clearedPropertyBalance - lettingMinimumBalancePence)` (float retention).
  - For **Contractor Payouts**, the minimum float retention may be drawn down to `£0.00` if configured by branch policy, but the property's cleared client cash may **never** go negative (`< £0.00`). If cleared funds are insufficient, the payout is blocked (`412 PreconditionFailed`, `errorCode: INSUFFICIENT_CLEARED_FUNDS`), notifying the property manager to request landlord funds on account (`landlord_receipt`) before re-running.
- **Concurrency Lock:** `PaymentRun` validation and execution acquire a transaction-scoped advisory/row lock on the target `property_id` (`SELECT ... FOR UPDATE`), preventing two concurrent BACS runs or simultaneous contractor + landlord payouts from double-spending the same cleared cash balance.

### D.3 Non-Resident Landlord (NRL) Tax Withholding & Quarterly HMRC Return

- **Scenario:** A landlord resides overseas (`party.isNonResidentLandlord = true`). They either lack an HMRC NRL approval certificate (`nrlExemptionNumber = null`) or receive HMRC approval mid-tax-year.
- **Rules & Edge Cases:**
  1. **Non-Exempt NRL:** Every `LandlordStatement` finalization computes `taxableNetPence = max(0, clearedRentReceiptsPence - allowableDeductibleExpensesPence)` (where allowable expenses include VAT-inclusive management fees, letting fees, repairs, insurance, and statutory compliance certificates paid in the period; security deposits are excluded). Proply withholds `20%` (`2000 bps`, rounded half-up) via Dr `landlord_payable` / Cr `suspense (hmrc_nrl_payable)`.
  2. **Loss Carry-Forward within Tax Year:** If allowable expenses exceed rent in a statement period (e.g. boiler replacement causing negative taxable net), NRL tax for that period is `£0.00` and the unrelieved allowable expense deficit carries forward within the same UK HMRC tax year (6 April to 5 April) to offset subsequent quarters' taxable rent before withholding 20%.
  3. **Quarterly HMRC Return & Remittance:** `accounts.nrlReport` aggregates withheld tax per HMRC quarter (quarters ending `30 Jun`, `30 Sep`, `31 Dec`, `31 Mar`, due within 30 days). Remitting to HMRC posts Dr `suspense (hmrc_nrl_payable)` / Cr `client_bank (client_account)`.
  4. **Annual Certificates:** Generates HMRC annual NRLY return summary and per-landlord NRL6 tax deduction certificates after 5 April.
  5. **Mid-Year Exemption Approval:** Recording a verified HMRC exemption number with `nrlExemptFromDate` stops withholding prospectively for statements finalized on or after `nrlExemptFromDate`. Finalized prior statements are never retroactively mutated; any tax already withheld in an unremitted quarter can be explicitly refunded to `landlord_payable` only via an audited HMRC-compliant adjustment journal (`Dr suspense [hmrc_nrl_payable] / Cr landlord_payable`).
  6. **Joint Ownership Split:** Where a property has joint owners (`property_owners` ownership percentages, e.g. 50% UK-resident, 50% non-exempt NRL), NRL 20% withholding applies strictly to the non-exempt owner's ownership share of taxable net rent.

### D.4 Partial Payment Allocation Across Rent + Tenant Recharge (and Overpayments)

- **Scenario:** A tenant owes `£1,200.00` Rent Demand (due 1st of month) plus `£180.00` Tenant Recharge (due 10th of month, missed contractor appointment / damage) and pays `£1,000.00` or `£1,500.00` in one transfer without stating how to split it.
- **Rules:**
  1. **Strict Custody Separation:** Payments explicitly tagged as `deposit_receipt` may only allocate to `deposit_invoice` charges and never silently offset rent or recharges.
  2. **Deterministic Priority Default:** The 4-step Receive Tenant Payment wizard suggests allocation in strict priority order: (a) oldest unpaid `rent_demand` first, then (b) oldest unpaid `tenant_invoice` recharge, sorted by `due_date ASC`, tie-broken by `invoice_number ASC`. Staff may override allocation splits manually (e.g. to comply with a tenant's explicit payment appropriation instruction under UK common law).
  3. **Partial Payment (`£1,000.00` paid against `£1,200.00` rent + `£180.00` recharge):** Allocates `£1,000.00` to the Rent Demand (`unpaid -> part_paid`, `balance_pence = 20000`), leaving the `£180.00` recharge `unpaid`. Both remaining balances continue aging independently in arrears reports.
  4. **Overpayment (`£1,500.00` paid against `£1,380.00` total due):** Allocates `£1,200.00` to Rent (`paid`) and `£180.00` to Recharge (`paid`). The remaining `£120.00` stays on the `BankPayment` with `unallocated_pence = 12000` credited in `suspense (unallocated_receipt)` — visible on the Tenant Billing tab as credit on account to auto-apply against the next Rent Demand or refund via audited outbound `refund` payment. Never forces a negative invoice balance (`balance_pence < 0` is prohibited).

### D.5 GDPR Erasure / Anonymisation Preserving Balanced Accounting Journals

- **Scenario:** A former tenant, landlord, applicant, or complainant submits a UK GDPR Article 17 erasure request. Under UK HMRC tax law, the Companies Act 2006, and ARLA CMP rules, the agency has a statutory legal obligation (Article 17(3)(b)) to retain complete financial ledgers, statements, reconciliations, and complaint/ombudsman records for at least 6 years (plus current tax year).
- **Rules (`gdpr.anonymiseParty`):**
  1. **Active-Relationship Guard:** Blocks anonymisation (`412 PreconditionFailed`) if the party has any `open`/`active`/`ending` tenancy, non-zero tenant/landlord/deposit balance, open complaint, or `in_progress` e-sign envelope.
  2. **PII Scrubbing Only:** Replaces direct personal identifiers on `parties`, `people`, `party_bank_accounts`, and expired/archived `esign_signers` (`fullName -> "Anonymised Party <short-hash>"`, sets `email`, `phone`, `mobile`, `dateOfBirth`, `nationalInsurance`, `sortCode`, `accountNumber`, `signedIp`, `signedUserAgent` to `NULL`, purges ID verification scans and signature images from `@proply/storage`).
  3. **Zero Ledger Mutation:** Never deletes or modifies `journal_entries`, `journal_lines`, `letting_invoices`, `bank_payments`, `payment_allocations`, `landlord_statements`, `payment_runs`, or `bank_reconciliations`. Foreign keys to `party_id` remain intact, every historical trial balance continues to satisfy `SUM(debit_pence) === SUM(credit_pence)`, bank reconciliations keep exact `£0.00` variance, and HMRC historical tax year totals remain reproducible.
  4. **Immutable Anonymisation Proof:** Writes a single non-PII `audit_events` record (`person.anonymised`) recording the anonymised `party_id`, actor, legal basis, and timestamp.

### D.6 Additional High-Impact Operational Edge Cases

- **Multi-Tenancy Shared Property (HMO / Room-by-Room) Contractor Claim Race:** When two active tenancies share a `property_id`, an unstated property-level contractor expense could appear on both draft statements. Finalizing Statement A acquires a row lock on the `contractor_invoice` / `payment_allocation` and claims `statement_id = A`; Statement B's finalization transaction automatically excludes any line already claimed, preventing double deduction.
- **Zero-Balance Tenancy Termination Guard:** Transitioning a tenancy `active -> terminated` (or `open -> cancelled`) queries `getTenantBalance`, `getLandlordBalance`, `getDepositBalance`, and `getUnallocatedSuspenseBalance`. Any non-zero balance blocks termination (`412 PreconditionFailed`) until settled, refunded, remitted to TDP, or formally written off via manager-approved bad-debt/adjustment journal.
- **E-Sign Document Immutability & Concurrent Signer Race:** Editing a `Document`'s HTML or uploading a replacement PDF is blocked (`409 Conflict`) while any linked `esign_envelope` is `in_progress`. When two parallel signers submit their signatures within milliseconds of each other, the `SELECT ... FOR UPDATE` row lock on `esign_envelopes` serialises completion detection so the final PDF stamp, Audit Certificate, and downstream `WF-01`/`WF-04` triggers execute **exactly once**.
