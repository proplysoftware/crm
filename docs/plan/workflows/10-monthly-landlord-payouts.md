# Workflow 10 — Monthly Landlord Payouts & Statement Disbursement Cycle

Canonical operational and technical specification for the UK **Monthly Landlord Payouts, Statement Finalization, Fraud-Controlled BACS / Faster Payments Disbursement, and Agency Commission Sweep Cycle**, extending Modules 1, 3, 9, 10, 12, 13, and 14 of [api-blueprint.md](../api-blueprint.md) and **Part A** of [08-client-accounting-esign-complaints.md](./08-client-accounting-esign-complaints.md).

---

## 0. Architectural & ARLA CMP Alignment

All payout calculations, fraud holds, double-entry postings, BACS exports, and reconciliation seals execute inside `packages/core` using schemas in `packages/contracts`, PostgreSQL 17 + Drizzle persistence in `packages/db`, S3 vault storage in `packages/storage`, thin RPC/REST handlers in `apps/api`, and scheduled/async workers in `apps/worker`.

| Cross-Cutting Invariant                  | Rule & Enforcement Boundary                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ARLA / Propertymark CMP Ring-Fencing** | Client cash sits strictly in `bank_accounts` of type `client_account`. Tenant deposits sit in `deposit_account` (`deposit_held`) and are excluded from every payout calculation. Earned agency fees move to `office_account` solely via audited `agency_fee_transfer` sweeps after statement finalization.                                                           |
| **Chart of Accounts Consistency**        | Uses the 8 canonical Module 13 system ledger keys: `client_bank`, `tenant_receivable`, `landlord_payable`, `contractor_payable`, `deposit_held`, `agency_commission`, `vat_control`, and `suspense` (partitioned by `subledger_tag`: `unallocated_receipt`, `hmrc_nrl_payable` [exposed in NRL views as `nrl_tax_payable`], `bacs_return_suspense`, and `clearing`). |
| **Integer-Pence Math (`bigint`)**        | Every monetary figure is stored and computed in minor units (`*_pence`, `bigint`, `GBP`). Percentages use basis points (`*_bps`, where `10000n = 100%`, `2000n = 20%`). Floating-point arithmetic is prohibited.                                                                                                                                                     |
| **Half-Up Rounding & Largest Remainder** | Fee/VAT/NRL calculations use deterministic integer half-up rounding: `(numerator * rateBps + 5000n) / 10000n`. Joint-owner splits use largest-remainder penny distribution so `SUM(ownerShares) === propertyTotal` with zero penny drift.                                                                                                                            |
| **Idempotency & Row Locking**            | Every mutating financial `POST` requires `Idempotency-Key` (24-hour replay window). Statement finalization, payment-run validation, and BACS confirmation acquire `SELECT ... FOR UPDATE` locks on target `property_id` and `landlord_statement` rows.                                                                                                               |
| **Strict Dates & Timezone**              | Statement dates, cutoff dates, value dates, and HMRC quarters use strict `YYYY-MM-DD` validation (`422 ValidationError` on invalid calendar dates). Scheduled runs and UK bank-holiday cutoffs evaluate in `Europe/London`.                                                                                                                                          |
| **Transactional Outbox**                 | Every state transition commits its ledger journals, state update, `audit_events` diff, and `outbox_events` row (`pg_notify('proply_events', ...)`) in one database transaction.                                                                                                                                                                                      |

---

## 1. Scope, Payout Cadence & Service-Level Matrix

### 1.1 Service-Level Payout Behaviour Matrix

Payout eligibility, recurring scheduling, and deductible item categories are governed by `tenancy.serviceLevel` (Module 9) inherited from the signed `LettingsInstruction` (Module 8).

| Service Level         | Statement & Payout Scope                                                                                                                                                                                                                                       | Recurring Management Fee                                                                                                                      | Maintenance / Compliance Deductions                                                                                                                            | Float Retention (`minimumBalancePence`)                                         | HMRC NRL Withholding                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **`fully_managed`**   | Full recurring statement and payout cycle from tenancy activation until zero-balance termination                                                                                                                                                               | Deducted on every cleared rent receipt (`managementFeeBps` + VAT) plus contracted setup, renewal, inspection, and authorised arrangement fees | All approved landlord-allocated `contractor_invoices` (`charge_to = 'landlord'`) and cyclical compliance renewals (Module 11)                                  | Enforced per property (default configurable float, e.g. `£200.00`)              | Applied per non-exempt overseas beneficial owner on net taxable rent                                |
| **`rent_collection`** | Full recurring statement and payout cycle for rent collection and arrears chasing                                                                                                                                                                              | Deducted on every cleared rent receipt (`rentCollectionFeeBps` + VAT) plus contracted setup or renewal fees                                   | Disabled by default (`landlord_self_managed` in Module 10); permitted only when landlord grants explicit one-off maintenance or compliance deduction authority | Defaults to `£0.00` unless landlord opts into a compliance or contingency float | Applied per non-exempt overseas beneficial owner on net taxable rent                                |
| **`let_only`**        | **Initial Move-In-Only Settlement:** One-off move-in statement covering initial rent collected (if collected by agency), letting setup fee + VAT, inventory/check-in fees, and deposit custody transfer; no recurring schedule (`nextStatementDueDate = null`) | Setup / introduction fee + VAT deducted once from move-in funds (or invoiced directly if landlord collected rent directly)                    | None (all ongoing repairs self-managed by landlord)                                                                                                            | `£0.00` (no ongoing retention)                                                  | Applied on initial move-in rent if agency collects rent on behalf of a non-exempt overseas landlord |

### 1.2 Payout Cadence Matrix

Each managed property or portfolio selects a `payoutCadence` configured on the `LettingsInstruction` or `Portfolio` (overridable per landlord agreement). All scheduled cutoffs adjust automatically to the **preceding UK working day** when falling on a weekend or regional UK bank holiday (`england_wales` default; `scotland` and `northern_ireland` branch-configurable).

| Cadence                        | Schedule & Cutoff Rule                                                                                                                | Typical Use Case                                                                                          | Payment Rail                                              | Aggregation & Sweep Behaviour                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`monthly_eom`**              | Fixed monthly cutoff day (day `1..28` or last UK working day at `15:00 Europe/London`)                                                | Standard residential portfolios and single-let landlords                                                  | Bulk BACS (3-working-day cycle) or batch Faster Payments  | Aggregates all cleared receipts, fees, and approved landlord bills in the statement period into one monthly statement and batch run                 |
| **`weekly` / `twice_monthly`** | Weekly (e.g. every Friday cutoff `14:00`) or Twice-Monthly (`1st` and `15th` UK working days)                                         | High-volume landlords or staggered rent-due dates wanting faster cashflow                                 | Bulk BACS or Faster Payments                              | Runs full waterfall per cycle; emits statement only when movement occurred or `availableToPayPence > 0` (configurable `emitZeroMovementStatement`)  |
| **`on_receipt`**               | Event-driven trigger (`accounts.receipt.allocated` with `clearingStatus = 'cleared'`) evaluated every 15 minutes or T+1 morning sweep | Premium landlords expecting same-day or next-day rent disbursement                                        | Faster Payments (FPS)                                     | Executes full waterfall immediately upon rent clearing; still enforces open approved bills, management fees, NRL 20%, AML, and 48h bank-change lock |
| **`quarterly`**                | UK Quarter Days (`25 Mar`, `24 Jun`, `29 Sep`, `25 Dec`) or calendar quarters (`31 Mar`, `30 Jun`, `30 Sep`, `31 Dec`)                | Commercial leases, overseas investors minimising international wire fees, or annual/quarterly rent payers | BACS, Faster Payments, or International Wire (SWIFT/SEPA) | Consolidates quarterly receipts and aligns cleanly with HMRC NRL quarterly returns (`30 Jun`, `30 Sep`, `31 Dec`, `31 Mar`)                         |
| **`move_in_only`**             | Triggered once after initial move-in funds clear and deposit custody is resolved                                                      | `let_only` tenancies                                                                                      | Faster Payments or BACS                                   | Generates single Move-In Settlement Statement and marks tenancy payout schedule `completed`                                                         |

### 1.3 Single-Property vs. Portfolio-Consolidated Statements & Joint Ownership Splits

| Dimension                                                             | Configuration                                                                                                                                                                          | Statement Generation & Ring-Fencing Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Single-Property Statement** (`statementScope = 'property'`)         | One statement per `(propertyId, ownerPartyId)`                                                                                                                                         | Default mode. For single-unit ASTs, covers the active tenancy. For multi-tenancy HMOs (`room-by-room`), consolidates all active rooms at `propertyId` onto one property statement with per-room rent subtotals and shared property expenses. Cleared cash is strictly ring-fenced to that single `propertyId`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Portfolio-Consolidated Statement** (`statementScope = 'portfolio'`) | One master statement per `(ownerPartyId, legalEntityId)` with per-property sub-schedules                                                                                               | Groups multiple properties owned by the same landlord into one PDF statement and one consolidated bank transfer. **Strict ARLA Cross-Property Offset Guard:** A negative balance on Property B may offset surplus cleared rent on Property A **only** when: (1) both properties share the **exact same beneficial ownership set and ownership percentages** (`property_owners` hash equality), (2) both belong to the same `legalEntityId`, and (3) `allowCrossPropertyOffset = true` is explicitly signed in the landlord's Terms of Business. Otherwise, each property's waterfall floors at `£0.00` independently so sole-owned funds never subsidise a jointly owned property.                                                                                                                                                                               |
| **Joint Ownership Splits** (`property_owners` count `> 1`)            | Ownership shares stored in basis points (`ownershipShareBps`, e.g. `5000 / 5000` for 50/50 spouses or `7000 / 3000` for co-investors; DB invariant `SUM(ownershipShareBps) === 10000`) | (1) Property-level cleared income, agency fees + VAT, approved maintenance/compliance expenses, and float retention are calculated at `100%` first. (2) Each line category is apportioned deterministically by `ownershipShareBps` using **largest-remainder penny allocation** (tie-broken by `ownerPartyId ASC`), guaranteeing exact penny sum integrity. (3) **Independent Per-Owner Gates & Payouts:** Each co-owner receives an individual `LandlordStatement` (referencing the shared `propertyRunId`), undergoes independent **NRL residency & exemption evaluation** (e.g. Owner A UK-resident `0%` vs Owner B non-exempt overseas `20%`), independent **AML verification**, independent **bank-account 48h cooldown verification**, and a separate outbound payment to their own bank account. A hold on Owner B never freezes Owner A's cleared share. |

---

## 2. Exact Net Available-to-Pay Waterfall Formula (Integer Pence `bigint`)

Every draft and finalized statement computes its figures from immutable Module 13 ledger and allocation rows inside a single deterministic function `computeLandlordPayoutWaterfall(...)` in `packages/core`.

### 2.1 Step-by-Step Deterministic Waterfall (Per Property, Then Per Beneficial Owner)

#### Stage 1 — Property-Level Cleared Pool (`100%` Property Totals)

```text
1.  + clearedRentReceiptsPence
      SUM(payment_allocations.amount_pence)
      WHERE charge.invoice_type = 'rent_demand'
        AND bank_payment.bank_account_type = 'client_account'
        AND bank_payment.clearing_status = 'cleared'
        AND bank_payment.cleared_at <= runCutoffAt
        AND payment_allocation.statement_id IS NULL
      (Strictly excludes unpaid rent demands, uncleared cheques, pending card/DD settlements,
       unallocated suspense, and all deposit_account / deposit_held balances.)

2.  + clearedOtherIncomePence
      SUM(cleared receipts allocated to landlord-credited items)
        - Collected tenant recharges reimbursing landlord repairs
        - Adjudicated deposit deduction awards transferred from TDP into client_account
        - Landlord top-up funds received (landlord_receipt)
        - Insurance claim credits or compensation due to landlord
        - Prior-period carried-forward surplus (openingUnretainedSurplusPence)

3.  - agencyFeesGrossPence
      SUM(due landlord_invoice lines for this property, statement_id IS NULL)
        - Management commission net + half-up output VAT (calculated strictly on collected rent)
        - Earned setup, renewal, inspection, check-in/out, and authorised works arrangement fees + VAT
      (Split tracked explicitly as agencyFeesNetPence + agencyFeesVatPence = agencyFeesGrossPence.)

4.  - approvedLandlordExpensesPence
      SUM(contractor_invoices.gross_pence)
      WHERE charge_to = 'landlord'
        AND approval_status = 'approved'
        AND statement_id IS NULL
        AND (paid_pence > 0 OR queued_for_paired_contractor_run = true)
      (Disclosed-agent treatment: landlord absorbs gross VAT-inclusive contractor bill.
       Unapproved or disputed invoices do NOT auto-deduct; they route to the Exception Gate.)

--------------------------------------------------------------------------------
    propertyPreTaxNetPence
      = clearedRentReceiptsPence
      + clearedOtherIncomePence
      - agencyFeesGrossPence
      - approvedLandlordExpensesPence
```

#### Stage 2 — Beneficial Owner Split, Per-Owner NRL Tax & Retentions

For each `owner` in `property_owners` (ordered deterministically for largest-remainder penny distribution):

```text
    ownerRentSharePence            = splitBps(clearedRentReceiptsPence, owner.ownershipShareBps)
    ownerOtherIncomeSharePence     = splitBps(clearedOtherIncomePence, owner.ownershipShareBps)
    ownerAgencyFeesGrossSharePence = splitBps(agencyFeesGrossPence, owner.ownershipShareBps)
    ownerExpensesSharePence        = splitBps(approvedLandlordExpensesPence, owner.ownershipShareBps)
    ownerPreTaxNetPence
      = ownerRentSharePence
      + ownerOtherIncomeSharePence
      - ownerAgencyFeesGrossSharePence
      - ownerExpensesSharePence

5.  - nrlTaxWithheldPence  (Evaluated independently per owner)
      IF owner.isNonResidentLandlord === true
         AND (owner.nrlExemptionNumber IS NULL OR statementDate < owner.nrlExemptFromDate):
        taxableIncomePence      = ownerRentSharePence + ownerTaxableOtherIncomeSharePence
        allowableExpensesPence  = ownerAgencyFeesGrossSharePence
                                + ownerAllowableExpensesSharePence
        netTaxableBasePence     = taxableIncomePence
                                - allowableExpensesPence
                                - ownerPriorTaxYearLossCarryForwardPence
        IF netTaxableBasePence > 0n:
          nrlTaxWithheldPence   = (netTaxableBasePence * 2000n + 5000n) / 10000n
          newLossCarryForward   = 0n
        ELSE:
          nrlTaxWithheldPence   = 0n
          newLossCarryForward   = -netTaxableBasePence
      ELSE:
        nrlTaxWithheldPence     = 0n
      (Withheld tax posts Dr landlord_payable / Cr suspense [hmrc_nrl_payable] on finalization.
       Tax-year loss carry-forward resets automatically on 6 April each UK tax year.)

6.  - totalRetentionDeltaPence
      = floatTopUpDeltaPence + activeDisputeRetentionsDeltaPence
      WHERE:
        targetFloatSharePence = splitBps(property.minimumBalancePence, owner.ownershipShareBps)
        floatTopUpDeltaPence  = max(0n, targetFloatSharePence - ownerCurrentlyHeldFloatPence)
          (Note: If property.minimumBalancePence was lowered, floatReleasePence < 0n releases
           excess previously held float back into availableToPayPence.)
        activeDisputeRetentionsDeltaPence
          = SUM(active legal holds, disputed contractor invoice ring-fences,
                Section 20 major-works reserves, or court/HMRC attachments not yet funded)

7.  = availableToPayPence
      = ownerPreTaxNetPence
      - nrlTaxWithheldPence
      - totalRetentionDeltaPence
```

#### Stage 3 — Deterministic Outcome Branching & Hard CMP Cash Ceiling

```text
OUTCOME BRANCH:
  IF availableToPayPence > 0n:
    IF availableToPayPence < branchConfig.minPayoutThresholdPence:
      outcome = 'BelowThresholdCarryForward'   (statement finalizes at £0 payout; balance carries forward)
    ELSE:
      outcome = 'PayoutEligible'               (enters PaymentRun)
  ELSE IF availableToPayPence === 0n:
    outcome = 'ZeroHold'                       (statement finalizes and auto-settles at £0.00)
  ELSE (availableToPayPence < 0n):
    outcome = 'Deficit_TopUpRequired'          (enters OnHold_NegativeBalance; payout strictly blocked)

HARD ARLA CMP CASH CEILING ASSERTION (checked inside transaction under property row lock):
  SUM(ownerPayoutsInRun)
  + pairedContractorPayoutsPence
  + agencyFeeSweepPence
  + nrlTaxWithheldTotalPence
  + targetFloatTotalPence
  + activeDisputeRetentionsTotalPence
  <= actualClearedPropertyClientCashPence
```

If the Hard CMP Cash Ceiling Assertion ever fails (for example, due to an unexpected bank reversal between draft preview and finalization), the transaction aborts immediately with `412 PreconditionFailed` (`errorCode: INSUFFICIENT_CLEARED_FUNDS`).

### 2.2 Worked Integer-Pence Verification Examples

#### Example A — Single Non-Exempt Overseas Landlord (Aligned 1:1 with Workflow 08 Part A)

- Cleared rent receipt: `+120000n` (`£1,200.00`)
- Cleared other income: `+0n` (`£0.00`)
- Management commission (`10%` net `12000n` + `20%` VAT `2400n`): `-14400n` (`-£144.00`)
- Approved contractor repair invoice (`£150.00` net + `£30.00` VAT): `-18000n` (`-£180.00`)
- Pre-tax net: `120000n - 14400n - 18000n = 87600n` (`£876.00`)
- NRL 20% withholding (`(87600n * 2000n + 5000n) / 10000n`): `-17520n` (`-£175.20`)
- Float top-up (`minimumBalancePence = 20000n`, previously held `0n`): `-20000n` (`-£200.00`)
- **`availableToPayPence`**: `87600n - 17520n - 20000n = 50080n` (**`£500.80` -> `PayoutEligible`**)
- **Next Month (Month 2, same rent, no repair):** `ownerCurrentlyHeldFloatPence` is already `20000n`, so `floatTopUpDeltaPence = 0n` — the float is preserved without re-deducting `£200.00`.

#### Example B — Joint 70/30 Ownership with Mixed Tax Residency

- Property cleared rent: `200000n` (`£2,000.00`)
- Management fee (`10%` + `20%` VAT): `24000n` (`£240.00` = `£200.00` net + `£40.00` VAT)
- Approved boiler repair (landlord expense): `30000n` (`£300.00`)
- Float already funded (`held = £200.00`, `min = £200.00`): `floatTopUpDeltaPence = 0n`
- Property pre-tax net: `200000n - 24000n - 30000n = 146000n` (`£1,460.00`)

| Waterfall Line           | 100% Property               | Owner A (`7000 bps`, UK Resident)             | Owner B (`3000 bps`, Non-Exempt Overseas NRL) |
| ------------------------ | --------------------------- | --------------------------------------------- | --------------------------------------------- |
| Cleared Rent Receipts    | `+£2,000.00` (`200000n`)    | `+£1,400.00` (`140000n`)                      | `+£600.00` (`60000n`)                         |
| Management Fee + VAT     | `-£240.00` (`-24000n`)      | `-£168.00` (`-16800n`)                        | `-£72.00` (`-7200n`)                          |
| Approved Repair Expense  | `-£300.00` (`-30000n`)      | `-£210.00` (`-21000n`)                        | `-£90.00` (`-9000n`)                          |
| Pre-Tax Net Income       | `£1,460.00` (`146000n`)     | `£1,022.00` (`102200n`)                       | `£438.00` (`43800n`)                          |
| NRL 20% Tax Withholding  | `-£87.60` (`-8760n`)        | `£0.00` (`0n`, UK resident)                   | `-£87.60` (`-8760n` -> `hmrc_nrl_payable`)    |
| Float Top-Up Delta       | `£0.00` (`0n`)              | `£0.00` (`0n`)                                | `£0.00` (`0n`)                                |
| **Net Available To Pay** | **`£1,372.40` (`137240n`)** | **`£1,022.00` (`102200n`) -> Bank Account A** | **`£350.40` (`35040n`) -> Bank Account B**    |

Client Money Proof: `£2,000.00` cleared rent = `£240.00` (office fee sweep) + `£300.00` (contractor BACS) + `£87.60` (HMRC NRL reserve) + `£1,022.00` (Owner A BACS) + `£350.40` (Owner B BACS) -> **Variance `£0.00`**.

---

## 3. Detailed Lifecycle & Flow Diagrams

### 3.1 Diagram A — End-to-End Monthly Payout Cycle (`flowchart TD`)

```mermaid
flowchart TD
  Start["Scheduled Statement Run (Monthly EOM / Weekly / Twice-Monthly / On-Receipt / Quarterly)"] --> CutoffGate{"Cleared-Funds and Bank-Recon Cutoff Gate"}

  CutoffGate -->|"Bank Feed Stale or Uncleared Cheques / Pending Cards"| ExcludeUncleared["Exclude Uncleared Items and Alert Accounts Team"]
  ExcludeUncleared --> CutoffGate
  CutoffGate -->|"Cleared Client Cash Snapshot Locked"| Waterfall["Waterfall Calculation per Property and Joint Owner (Integer Pence)"]

  Waterfall --> ComplianceGate{"Pre-Payout Exception and Compliance Gate"}

  ComplianceGate -->|"AML / UBO Verification Missing or Expired"| HoldAml["OnHold_AmlMissing (Block Payout and Assign Compliance Task)"]
  ComplianceGate -->|"Bank Details Unverified or Within 48h Fraud Lock"| HoldBank["OnHold_BankChangeCooldown (Require Out-of-Band Callback and Dual Approval)"]
  ComplianceGate -->|"Unapproved or Disputed Maintenance Bills Present"| HoldDispute["OnHold_DisputeRetention (Flag Bill and Apply Retention or Hold Statement)"]
  ComplianceGate -->|"Negative Balance (Net Available Below Zero)"| HoldDeficit["OnHold_NegativeBalance (Carry Debit Forward or Issue Landlord Top-Up Invoice)"]
  ComplianceGate -->|"High-Value Payout Above Dual Sign-Off Threshold"| FlagDual["Flag High-Value Senior Dual Sign-Off Required"]
  ComplianceGate -->|"All Compliance and Cash Checks Passed"| DraftReview["Draft Statements Review (Accounts Desk Queue)"]

  FlagDual --> DraftReview
  HoldAml -->|"AML Passed"| DraftReview
  HoldBank -->|"48h Elapsed + Out-of-Band + 2nd Staff Verified"| DraftReview
  HoldDispute -->|"Bill Approved or Retention Agreed"| DraftReview
  HoldDeficit -->|"Top-Up Cleared or Carry-Forward Confirmed"| DraftReview

  DraftReview -->|"Draft Rejected or Deleted"| DraftDeleted["Draft Deleted (Allocations Released Cleanly)"]
  DraftReview -->|"Approve and Finalize"| FinalizeLock["Finalize and Lock Statements (Sequential Number, NRL Journal and Immutable Snapshot)"]

  FinalizeLock --> ZeroCheck{"Net Available Above Zero?"}
  ZeroCheck -->|"Zero or Below Threshold"| SettledZero["Settled Zero Payout (Dispatch PDF Statement)"]
  ZeroCheck -->|"Positive Payout Eligible"| BatchCreate["BACS / Faster Payments Batch Creation (Property Row Lock and CMP Cash Guard)"]

  BatchCreate --> DualSignOff{"Dual Approval Sign-Off (Maker Not Equal Checker, Approval Limit and High-Value Check)"}
  DualSignOff -->|"Rejected by Approver"| ReleaseClaim["Release PaymentRun Claim (Statement Remains FinalizedLocked)"]
  ReleaseClaim --> BatchCreate
  DualSignOff -->|"Dual Approved"| BankExport["Bank File Export / Payment Initiation (BACS Standard 18 / CSV and SHA-256 Hash)"]

  BankExport --> Settlement["Settlement Confirmation, PDF Statement and Remittance Dispatch, Agency Commission Sweep"]
  Settlement --> BankRecon["Bank Reconciliation (Module 13 Zero-Variance Lock)"]
  Settlement -->|"Bank Rejection / ARUDD Bounce"| BounceRecovery["BACS Bounce Recovery Loop (Suspense Reversal, Bank Re-Verification and Re-Issue)"]
  BounceRecovery --> BatchCreate
```

### 3.2 Diagram B — Payout & Statement Lifecycle State Machine (`stateDiagram-v2`)

```mermaid
stateDiagram-v2
  [*] --> Draft: Scheduled or manual statement run creates draft preview

  Draft --> Deleted: Delete draft before finalization
  Draft --> PendingReview: Waterfall computed with zero hard blockers
  Draft --> OnHold_AmlMissing: Owner or UBO AML verification missing or expired
  Draft --> OnHold_BankChangeCooldown: Owner bank details changed within 48h or unverified
  Draft --> OnHold_NegativeBalance: Waterfall net available below zero deficit
  Draft --> OnHold_DisputeRetention: Unapproved maintenance bill or active dispute hold

  OnHold_AmlMissing --> PendingReview: AML verification passed
  OnHold_BankChangeCooldown --> PendingReview: Out-of-band callback and second-staff approval and cooldown cleared
  OnHold_NegativeBalance --> PendingReview: Landlord top-up funds cleared or carry-forward confirmed
  OnHold_DisputeRetention --> PendingReview: Maintenance bill approved or retention confirmed

  OnHold_AmlMissing --> Deleted: Cancel draft run
  OnHold_BankChangeCooldown --> Deleted: Cancel draft run
  OnHold_NegativeBalance --> Deleted: Cancel draft run
  OnHold_DisputeRetention --> Deleted: Cancel draft run

  PendingReview --> Draft: Recompute waterfall after new receipt or invoice
  PendingReview --> Deleted: Delete draft before finalization
  PendingReview --> FinalizedLocked: Finalize statement with sequential number and NRL journal

  FinalizedLocked --> SettledZero: Net payable equals zero or below threshold
  FinalizedLocked --> QueuedForPaymentRun: Claimed by validated BACS or Faster Payments batch

  QueuedForPaymentRun --> AwaitingDualApproval: Maker submits batch for independent Checker approval
  QueuedForPaymentRun --> FinalizedLocked: Remove item or cancel draft payment run

  AwaitingDualApproval --> FinalizedLocked: Checker rejects batch and releases payment run claim
  AwaitingDualApproval --> BacsExported: Checker approves and exports UK BACS or FPS file

  BacsExported --> FinalizedLocked: Cancel batch strictly before bank submission
  BacsExported --> Settled: Bank submission confirmed with outbound journals and fee sweep

  Settled --> BounceRecoveryLoop: Bank returns or rejects payment via BACS ARUDD or FPS

  state "BACS Bounce Recovery Loop" as BounceRecoveryLoop {
    [*] --> ReturnedByBank: Record bank rejection code without mutating locked statement
    ReturnedByBank --> SuspenseReversalPosted: Post inbound return to suspense and restore landlord_payable
    SuspenseReversalPosted --> BankDetailsReverification: Quarantine bounced bank details and complete out-of-band verification
    BankDetailsReverification --> ReissueQueued: Create replacement payout linked to original locked statement
    ReissueQueued --> [*]
  }

  BounceRecoveryLoop --> AwaitingDualApproval: Submit replacement payout for dual approval

  Settled --> ReconciledLocked: Module 13 bank reconciliation locked with zero variance
  SettledZero --> [*]
  ReconciledLocked --> [*]
  Deleted --> [*]
```

---

## 4. Complete State Transition Table

Every transition executes inside a single PostgreSQL transaction with optimistic/row-level locking, writes an immutable `audit_events` diff, and emits an `outbox_events` payload in the same commit.

| From                                   | Trigger (REST / RPC / Worker)                                                                                                                                                                    | To                                                                                      | Hard Guards & Preconditions                                                                                                                                                                                                                                                                        | Side Effects (Module 13 Journals, Lock Flags, BACS CSV, PDFs & Outbox Events)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| _(none)_                               | Worker `payout.scheduledRun` OR `POST /api/v1/accounts/statements` (`accounts.generateStatement`)                                                                                                | `Draft` (or directly into `OnHold_*` / `PendingReview`)                                 | Active `rent_collection` / `fully_managed` tenancy (or `let_only` initial move-in); bank feed freshness within cutoff policy; excludes all `clearing_status != 'cleared'` receipts and all `deposit_account` cash; requires `accounts`, `manager`, or `admin` role                                 | Creates mutable `landlord_statements` draft row(s) per owner (`statement_number = NULL`); snapshots waterfall breakdown; emits `accounts.statement.draft_created`. No journals posted yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `Draft`                                | Automated Pre-Payout Gate (`accounts.evaluateStatementGates`)                                                                                                                                    | `OnHold_AmlMissing`                                                                     | Any individual owner or corporate UBO lacks `verification.status = 'passed'` (`kind = 'aml_id'`) or `expiresAt < today`                                                                                                                                                                            | Sets `hold_reason = 'aml_missing'`, blocks finalization and BACS inclusion, creates high-priority compliance task for Branch Manager, emits `accounts.statement.held`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Draft`                                | Automated Pre-Payout Gate OR `PUT /api/v1/people/{id}/bank-accounts` (`people.upsertBankAccount`)                                                                                                | `OnHold_BankChangeCooldown`                                                             | Owner's nominated payout bank account has `verification_status != 'verified'` OR `now() < bank_account.cooldown_expires_at` (48h BEC lock) OR `bank_account` is missing                                                                                                                            | Sets `hold_reason = 'bank_change_cooldown'`, blocks payout initiation, sends security alert email + SMS to landlord's prior verified channels, creates Maker-Checker verification task, emits `accounts.statement.held` + `party.bank_account.cooldown_locked`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `Draft`                                | Automated Pre-Payout Gate (`accounts.evaluateStatementGates`)                                                                                                                                    | `OnHold_NegativeBalance`                                                                | `availableToPayPence < 0n` (e.g. approved repair or fees exceed cleared rent + unretained surplus)                                                                                                                                                                                                 | Sets `hold_reason = 'negative_balance'`, blocks payout, holds linked unpaid contractor invoices in `awaiting_landlord_funds`, notifies property manager to select Carry-Forward or Landlord Top-Up Invoice, emits `accounts.statement.held`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `Draft`                                | Automated Pre-Payout Gate (`accounts.evaluateStatementGates`)                                                                                                                                    | `OnHold_DisputeRetention`                                                               | One or more `contractor_invoices` for property are in `submitted` / `disputed` status OR an active legal/Section 20 dispute retention is unreviewed                                                                                                                                                | Sets `hold_reason = 'dispute_retention'`, flags unapproved bills in Accounts Review Queue, blocks silent omission, emits `accounts.statement.held`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `OnHold_*`                             | `POST /api/v1/accounts/statements/{id}/release-hold` (`accounts.releaseStatementHold`) OR event listeners (`verification.completed`, `party.bank_account.verified`, `accounts.receipt.recorded`) | `PendingReview`                                                                         | Exact blocker cleared: AML `passed`; OR bank account `verified` with second-staff approval + 48h cooldown elapsed (or dual-admin override); OR landlord top-up cleared / carry-forward confirmed; OR disputed bill approved/retained. Re-runs full waterfall check.                                | Clears `hold_reason`, updates waterfall snapshot, logs audit diff with resolution evidence, emits `accounts.statement.hold_released`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `Draft` / `OnHold_*` / `PendingReview` | `DELETE /api/v1/accounts/statements/{id}` (`accounts.deleteDraftStatement`)                                                                                                                      | `Deleted`                                                                               | Statement must NOT be `finalized`, `paid`, or claimed by any `PaymentRun` (`409 Conflict` otherwise)                                                                                                                                                                                               | Soft-marks draft `deleted`; leaves all `payment_allocations.statement_id = NULL` so lines remain eligible for next run; zero sequential numbers consumed; emits `accounts.statement.deleted`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PendingReview`                        | `POST /api/v1/accounts/statements/{id}/finalize` (`accounts.finalizeStatement`) with `Idempotency-Key`                                                                                           | `FinalizedLocked` (or `SettledZero` if `availableToPayPence === 0n` or below threshold) | Zero active holds; acquires `SELECT ... FOR UPDATE` on `property_id` and candidate allocations/contractor bills; re-verifies Hard CMP Cash Ceiling; validates `statementDate <= today`; requires `accounts`, `manager`, or `admin`                                                                 | (1) Assigns gap-free sequential `statement_number` (`STMT-YYYY-NNNNNN`). (2) Stamps `statement_id` lock on all included `payment_allocations` and `contractor_invoices`. (3) If `nrlTaxWithheldPence > 0n`, posts balanced journal **Dr `landlord_payable` / Cr `suspense (hmrc_nrl_payable)`**. (4) Updates `nrlLossCarryForwardPence` and `heldFloatPence`. (5) Advances `tenancy.next_statement_due_date`. (6) Enqueues `agency_fee_transfer` sweep eligibility for earned fees + VAT. (7) Renders immutable PDF statement to `@proply/storage` (SHA-256 hashed). (8) Emits `accounts.statement.finalized` (and immediately transitions to `SettledZero` + dispatches PDF if net payout is `£0.00`).                                                                                                |
| `FinalizedLocked`                      | `POST /api/v1/accounts/payment-runs` (`accounts.createPaymentRun`) with `Idempotency-Key`                                                                                                        | `QueuedForPaymentRun`                                                                   | Statement is `FinalizedLocked` with `availableToPayPence > 0n` and `payment_run_id IS NULL`; owner bank account is `verified` and past cooldown; acquires property row lock confirming `clearedPropertyClientCash >= totalBatchDisbursements + pairedContractors + fees + NRL + float`             | Creates `payment_runs` row (`status = 'draft'`) and `payment_run_items` rows; sets `payment_run_id` claim on statements (and paired approved contractor invoices) preventing double inclusion; stamps `maker_user_id`; flags `requires_senior_dual_approval = true` if any single payout `>= highValueSinglePayoutPence` or batch total `>= highValueBatchPence`; emits `accounts.payment_run.created`.                                                                                                                                                                                                                                                                                                                                                                                                |
| `QueuedForPaymentRun`                  | `POST /api/v1/accounts/payment-runs/{id}/submit` (`accounts.submitPaymentRun`)                                                                                                                   | `AwaitingDualApproval`                                                                  | All batch items pass live bank-verification, AML, and cleared-funds validation (`accounts.validatePaymentRun`); batch contains `>= 1` item                                                                                                                                                         | Locks batch line items against edits; routes to Dual Approval Queue notifying eligible Checkers (`userId !== maker_user_id` with sufficient `approvalLimitPence`); emits `accounts.payment_run.submitted`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `AwaitingDualApproval`                 | `POST /api/v1/accounts/payment-runs/{id}/reject` (`accounts.rejectPaymentRun`)                                                                                                                   | `FinalizedLocked`                                                                       | Approver supplies mandatory `rejectionReason`; `payment_run.status === 'awaiting_dual_approval'`                                                                                                                                                                                                   | Marks `payment_run` `cancelled`, clears `payment_run_id` claim on statements (statements stay `FinalizedLocked` and immutable), notifies Maker, emits `accounts.payment_run.rejected`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `AwaitingDualApproval`                 | `POST /api/v1/accounts/payment-runs/{id}/approve-export` (`accounts.approveAndExportBacs`) with `Idempotency-Key`                                                                                | `BacsExported`                                                                          | **Maker-Checker Guard:** `actor.userId !== payment_run.maker_user_id`; `requireRole(['manager', 'admin'])` (or `accounts` checker under limit); `requireApprovalLimit(batchTotalPence)`; high-value runs require `admin` / Director sign-off; re-verifies no bank details changed since submission | (1) Records `checker_user_id` and `approved_at`. (2) Generates UK **BACS Standard 18** and bank **CSV / Faster Payments** export files in `@proply/storage`. (3) Computes and stores `export_file_sha256` tamper seal. (4) Locks `payment_run` in `exported` state. (5) Emits `accounts.payment_run.exported`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `BacsExported`                         | `POST /api/v1/accounts/payment-runs/{id}/cancel` (`accounts.cancelPaymentRun`)                                                                                                                   | `FinalizedLocked`                                                                       | Strictly permitted **only** before bank upload confirmation (`bank_submitted_at IS NULL`); requires `manager` or `admin` + `cancelReason`                                                                                                                                                          | Marks `payment_run` `cancelled`, invalidates exported file status, releases `payment_run_id` claims so statements may be re-batched, emits `accounts.payment_run.cancelled`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `BacsExported`                         | `POST /api/v1/accounts/payment-runs/{id}/confirm` (`accounts.confirmPaymentRun`) with `Idempotency-Key`                                                                                          | `Settled`                                                                               | Requires `accounts`, `manager`, or `admin`; bank upload acknowledgement reference provided; verifies `export_file_sha256` match; re-asserts property cleared-cash guard                                                                                                                            | (1) Posts outbound `bank_payments` (`direction = 'out'`, `payment_type = 'landlord_payout'`) for every landlord item and balanced Module 13 journals **Dr `landlord_payable` / Cr `client_bank (client_account)`**. (2) Posts paired contractor payouts (`contractor_payout`) **Dr `contractor_payable` / Cr `client_bank (client_account)`**. (3) Marks statements `paid` (`settled_at`, `bank_payment_id`). (4) Triggers queued **Agency Commission Sweep** (`agency_fee_transfer`) **Dr `client_bank (office_account)` / Cr `client_bank (client_account)`**. (5) Dispatches PDF Statements + Remittance Advice emails (`apps/worker`) and publishes to `apps/resident` Landlord Portal. (6) Emits `accounts.payment_run.completed`, `accounts.payout.settled`, and `accounts.fee_sweep.completed`. |
| `Settled`                              | `POST /api/v1/accounts/payouts/{paymentId}/record-return` (`accounts.recordBacsReturn`) with `Idempotency-Key`                                                                                   | `ReturnedByBank` -> `SuspenseReversalPosted`                                            | Original outbound `bank_payment` exists with `payment_type = 'landlord_payout'`; valid BACS ARUDD / FPS rejection code + bank return date provided; requires `accounts`, `manager`, or `admin`                                                                                                     | (1) Leaves original `LandlordStatement` and original outbound `bank_payment` **100% immutable**. (2) Posts inbound contra `bank_payment` (`direction = 'in'`, `payment_type = 'bacs_return'`, `original_payment_id = originalId`) with journal **Dr `client_bank (client_account)` / Cr `suspense (bacs_return_suspense)`**. (3) Immediately posts clearing journal **Dr `suspense (bacs_return_suspense)` / Cr `landlord_payable`** restoring owner's payable balance. (4) Marks owner's bounced bank account `status = 'rejected_by_bank'` (blocking further payouts). (5) Creates urgent Accounts + Landlord notification task. (6) Emits `accounts.payout.returned_by_bank`.                                                                                                                       |
| `SuspenseReversalPosted`               | `PUT /api/v1/people/{id}/bank-accounts` + `POST /api/v1/people/{id}/bank-accounts/{bankId}/verify`                                                                                               | `BankDetailsReverification` -> `ReissueQueued`                                          | New or corrected bank details submitted, Confirmation of Payee checked, out-of-band landlord callback logged, and second-staff dual approval + 48h cooldown satisfied                                                                                                                              | Updates `party_bank_accounts.verification_status = 'verified'`; enables replacement payout creation via `POST /api/v1/accounts/statements/{id}/reissue-payout` (`accounts.reissuePayout`), which creates a new `payment_run_item` with `replacement_for_payment_id = bouncedPaymentId` linked to the **same locked `statement_id`**; emits `accounts.payout.reissue_queued`.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `Settled`                              | `POST /api/v1/accounts/reconciliations` (`accounts.reconcileStatement`)                                                                                                                          | `ReconciledLocked`                                                                      | Bank statement closing balance variance strictly equals `£0.00` (Module 13 invariant); `statement_date <= today`                                                                                                                                                                                   | Stamps `reconciliation_id` and `reconciled_at` on outbound `bank_payments`, fee sweeps, and any bounce returns; permanently seals audit trail for ARLA CMP; emits `accounts.bank.reconciled`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

---

## 5. Fraud Prevention, Exception Handling & Edge Cases

### 5.1 Bank-Detail Change Cooling-Off & Dual Control (BEC Fraud Prevention)

Business Email Compromise (BEC) targeting UK letting agencies commonly impersonates landlords requesting "urgent bank account updates" immediately before month-end BACS runs. Proply enforces defence-in-depth at the service layer (`packages/core`):

1. **Immediate Cooldown Lock on Any Bank Detail Edit:**
   - Calling `PUT /api/v1/people/{id}/bank-accounts` (`people.upsertBankAccount`) to create or modify `sortCode`, `accountNumber`, `accountHolderName`, `iban`, or `swiftBic` transitions the bank account record to `verificationStatus = 'pending_verification'`, sets `cooldownExpiresAt = now() + LANDLORD_PAYOUT_CONFIG.BANK_CHANGE_COOLDOWN_MS` (48 hours), records `changedByUserId` and `changeSource`, and immediately places all unexported payouts for that owner into `OnHold_BankChangeCooldown`.
   - Sort code and account number are validated against UK modulus-check rules (`422 ValidationError` on invalid sort-code/account combinations).
2. **Automatic Out-of-Band Tamper Alert:**
   - The system automatically dispatches a security alert via **both** email and SMS to the landlord's **previously verified** email address and mobile number (never solely to newly submitted contact details) warning that payout bank details were changed and providing the branch telephone number to freeze payouts if unauthorised.
3. **Mandatory Two-Control Release (`accounts.verifyBankAccountChange`):**
   - **Control 1 — Out-of-Band Landlord Verification:** Staff must verify the change via an independent channel using the previously trusted phone number on file (or MFA-authenticated Landlord Portal confirmation plus UK Confirmation of Payee name match) and log structured proof (`outOfBandChannel`, `verifiedPhoneNumber`, `copMatchResult: 'exact_match' | 'close_match' | 'no_match'`, `notes`). A `no_match` CoP result blocks verification unless escalated with documentary bank-statement proof approved by an `admin`.
   - **Control 2 — Maker-Checker Dual Control + 48-Hour Timer:** A second staff member (`verifierUserId !== changedByUserId`, role `manager` or `admin`) must approve the verification. Payouts remain blocked until **both** dual verification is complete **and** the 48-hour cooling-off timer has expired. Emergency early release requires `admin` role, a second independent `admin` co-signer, an `exact_match` CoP result, and a mandatory audit justification.

### 5.2 Negative Landlord Balance (Major Repair > Rent) & ARLA CMP Prohibition

Under ARLA / Propertymark Client Money Protection rules, a letting agency is **strictly prohibited** from using Client Account cash held for Landlord B to pay a repair invoice or expense for Landlord A (`clearedPropertyClientCash < £0.00` is forbidden at both service and payment-run layers).

When a major repair (e.g. `£2,200.00` emergency boiler replacement) exceeds cleared rent (`£1,200.00` minus `£144.00` fee = `£1,056.00` available, creating a `-£1,144.00` deficit):

1. **Automatic Hold:** The Pre-Payout Gate routes the statement to `OnHold_NegativeBalance` and flags the unpaid contractor invoice as `approved_awaiting_funds` (excluded from contractor BACS runs by `requireSufficientClearedFunds`).
2. **Resolution Path A — Issue Landlord Top-Up Invoice (`accounts.requestLandlordTopUp`):**
   - Generates a formal `landlord_invoice` (`subtype = 'funds_top_up'`) for `£1,144.00` (plus any float restoration to `minimumBalancePence`), showing the approved contractor invoice PDF and property bank payment reference.
   - Landlord transfers cleared funds into `client_account` -> recorded via `accounts.recordReceipt` (`payment_type = 'landlord_receipt'`), posting **Dr `client_bank (client_account)` `£1,144.00` / Cr `landlord_payable` `£1,144.00`**.
   - Property cleared cash is now sufficient (`£2,200.00` available for contractor + `£144.00` fee), automatically unlocking the contractor BACS payout and allowing the statement to finalize cleanly at `£0.00` net payout.
3. **Resolution Path B — Carry Debit Forward (`accounts.confirmDeficitCarryForward`):**
   - Permitted **only** when the unpaid contractor agrees in writing to deferred settlement (contractor invoice remains held in `awaiting_landlord_funds` — never paid from Client Account while cash is short) OR where the deficit arises solely from agency fees (`agency_commission` sweep is deferred until cash clears!).
   - Statement finalizes with `net_payable_pence = 0n` and records `closing_deficit_pence = -114400n` transparently on the PDF statement.
   - Next month's cleared rent automatically clears the brought-forward debit and unlocks the held contractor payment / deferred agency fee sweep before any surplus reaches the landlord.
4. **Prohibited Action (Hard Block):** Paying the contractor from `client_account` while `propertyClearedCash < contractorInvoiceGrossPence` is unconditionally rejected with `412 PreconditionFailed` (`errorCode: INSUFFICIENT_CLEARED_FUNDS`). If an agency chooses to advance funds from its own money in an emergency, it must first transfer cash explicitly from `office_account` into `client_account` as a documented agency loan/advance before disbursing.

### 5.3 Joint Owners with Mixed Tax Residency

Properties owned by multiple parties (`property_owners`) frequently combine differing tax residencies, NRL exemption statuses, and verification states (e.g. Spouse A UK-resident; Spouse B overseas without HMRC NRL approval, or Spouse B awaiting HMRC exemption certificate).

- **Deterministic Apportionment:** Every property-level line (`rent`, `other_income`, `agency_fees_net`, `agency_fees_vat`, `approved_expenses`, `float_target`) is split across owners using `ownershipShareBps` with largest-remainder penny assignment so the sum of co-owner statements equals `100%` of the property ledger down to `£0.01`.
- **Independent Tax Evaluation:** NRL 20% basic-rate tax withholding and tax-year loss carry-forward (`nrlLossCarryForwardPence`) are tracked per `(ownerPartyId, propertyId, ukTaxYear)`. Only the non-exempt overseas owner suffers 20% withholding; the UK-resident or HMRC-exempt co-owner receives their full unwithheld share.
- **Independent Hold Isolation:** If Owner B triggers `OnHold_BankChangeCooldown` or `OnHold_AmlMissing`, only Owner B's `LandlordStatement` and payout item are held. Owner A's statement finalizes and pays out to Bank Account A on schedule, while Owner B's cleared share remains ring-fenced in `landlord_payable` / `client_account` until Owner B's hold clears.
- **Independent Remittance & HMRC Reporting:** Each co-owner receives their own PDF statement, remittance email, and (for non-exempt NRL owners) their individual annual HMRC `NRL6` tax deduction certificate after 5 April.

### 5.4 BACS Bounce / Rejected Payment Recovery (Without Breaking Locked Statements)

Once a `LandlordStatement` is `FinalizedLocked` / `Settled`, its `statement_number`, line totals, and PDF snapshot are permanently immutable. If a landlord's bank rejects a BACS or Faster Payments transfer (e.g. account closed, sort code invalid, or beneficiary name rejected):

1. **Zero Mutation of Original Records:** Proply never edits, deletes, or re-opens the finalized `LandlordStatement` or the original outbound `bank_payment` (which may already appear on the bank statement as an outbound debit followed by a separate inbound return credit).
2. **Two-Leg Auditable Return Posting (`accounts.recordBacsReturn`):**
   - **Step 2a (Bank Cash Return):** Inserts an inbound contra `bank_payment` (`direction = 'in'`, `payment_type = 'bacs_return'`, `original_payment_id = bouncedPaymentId`) posting **Dr `client_bank (client_account)` / Cr `suspense (bacs_return_suspense)`**. This matches the bank statement's inbound return credit line 1:1 during Bank Reconciliation.
   - **Step 2b (Restore Landlord Payable):** Atomically posts **Dr `suspense (bacs_return_suspense)` / Cr `landlord_payable`**, clearing suspense back to `£0.00` and restoring the exact bounced amount to the landlord's cleared payable balance.
3. **Quarantine Bounced Bank Details:** Marks the failed `party_bank_accounts` row `verification_status = 'rejected_by_bank'` with the bank's ARUDD/return reason code so no automated run can accidentally re-attempt the closed account.
4. **Re-Verification & Linked Re-Issue (`accounts.reissuePayout`):**
   - Landlord supplies updated bank details -> passes Section 5.1 out-of-band + dual-control verification.
   - Accounts creates a **Replacement Payout** (`payment_run_item` with `replacement_for_payment_id = bouncedPaymentId`, linked to the **exact same `statement_id`**).
   - Replacement payout flows through Dual Approval -> BACS Export -> Settlement (**Dr `landlord_payable` / Cr `client_bank (client_account)`**), dispatching a Replacement Remittance Advice referencing the original `statement_number`.
   - Bank reconciliation matches all three real-world bank lines (original outbound debit, bank return credit, replacement outbound debit) with exact `£0.00` variance.

### 5.5 Agency Commission Sweep (`client_account -> office_account`)

Under ARLA / Propertymark CMP rules, earned agency fees and output VAT must neither be drawn prematurely before being earned from cleared client funds, nor left co-mingled indefinitely inside `client_account`.

- **Strict Timing Gate:** An `agency_fee_transfer` sweep for a `landlord_invoice` (management fee, setup fee, renewal fee, or authorised works arrangement fee + VAT) is eligible **strictly when ALL three conditions hold:**
  1. Underlying tenant rent/funds have reached `clearing_status = 'cleared'` in `client_account`.
  2. The `LandlordStatement` claiming that fee deduction has reached `FinalizedLocked` (or `SettledZero` / `Settled`).
  3. The property holds sufficient cleared client cash covering the gross fee (`net + VAT`) without breaching the property's zero-cash floor.
- **Exact Double-Entry Separation:**
  - At fee recognition (`accounts.generateRentDemands` or `accounts.finalizeStatement`): **Dr `landlord_payable` `£144.00` / Cr `agency_commission` `£120.00` + Cr `vat_control` `£24.00`**.
  - At commission sweep (`accounts.createFeeSweepRun` -> `accounts.confirmFeeSweep`): **Dr `client_bank (office_account)` `£144.00` / Cr `client_bank (client_account)` `£144.00`**.
  - Notice that `agency_commission` (P&L) and `vat_control` (VAT Return) are unaffected by the bank transfer; the sweep purely aligns physical cash between `client_account` and `office_account` so `client_account` cash equals exact remaining client liabilities (`variance === £0.00`).
- **Sweep Cadence:** Executed automatically as a paired sweep line alongside each finalized payout batch (or daily end-of-day sweep) so earned agency income exits `client_account` within `LANDLORD_PAYOUT_CONFIG.MAX_FEE_SWEEP_DELAY_DAYS` (configurable, default 5 UK working days per CMP best practice).

### 5.6 Additional High-Impact Edge Cases

| Edge Case                                                          | Deterministic Handling Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Uncleared Cheque / Direct Debit Indemnity Clawback Post-Payout** | If a previously cleared receipt is reversed by the bank (e.g. Direct Debit Indemnity Claim) **after** the landlord statement finalized and paid out, `accounts.reverseReceipt` posts a mirrored reversal (**Dr `tenant_receivable` / Cr `client_bank`**) and debits `landlord_payable` (or raises a clawback `landlord_invoice` if the tenancy ended). The negative adjustment flows transparently onto the **next** statement without mutating the locked prior statement. |
| **Mid-Period Property Sale / Ownership Transfer**                  | Updating `property_owners` with an `effectiveToDate` / `effectiveFromDate` splits cleared rent pro-rata by calendar day across the completion date, emitting a final closing statement for the outgoing landlord and an opening statement for the incoming landlord without cross-contaminating NRL tax or floats.                                                                                                                                                          |
| **High-Value Payout Dual Director Sign-Off**                       | Any individual landlord payout `>= HIGH_VALUE_SINGLE_PAYOUT_PENCE` (e.g. `£10,000.00`) or batch total `>= HIGH_VALUE_BATCH_TOTAL_PENCE` (e.g. `£50,000.00`) automatically escalates from standard Checker approval to `admin` / Director dual sign-off and enforces `requireApprovalLimit`.                                                                                                                                                                                 |
| **Concurrent Statement Finalization / Payment Run Race**           | All statement finalization and payment-run validation queries acquire `SELECT ... FOR UPDATE` locks ordered by `property_id ASC` (eliminating deadlocks), guaranteeing that two concurrent runs or a simultaneous contractor payout + landlord payout can never double-spend the same cleared cash balance.                                                                                                                                                                 |
| **Cheque & Card Clearing Windows**                                 | Receipts recorded with `payment_method = 'cheque'` default to `clearing_status = 'pending_clearance'` for `CHEQUE_CLEARANCE_WORKING_DAYS` (6 UK working days); `card` and `direct_debit` settle only upon provider/bank settlement webhook or manual cleared confirmation. Uncleared receipts appear as informational "Pending Receipts (Not Available for Payout)" on draft previews only.                                                                                 |
| **Sub-Threshold Dust Balances**                                    | If `0n < availableToPayPence < MIN_PAYOUT_THRESHOLD_PENCE` (default `£1.00`, configurable to `£0.01`), the statement finalizes as `SettledZero` with `carried_forward_pence = availableToPayPence` unless it is a final termination statement (where exact `£0.01+` clears the account to `£0.00`).                                                                                                                                                                         |

---

## 6. Centralised Configuration (`LANDLORD_PAYOUT_CONFIG`) & Canonical Domain Events

### 6.1 Centralised Configuration Module

All timeouts, thresholds, tax rates, and fraud controls live in one `as const` module under `packages/core/src/accounting/landlord-payout.config.ts` using shared base units (zero inline magic numbers):

```ts
export const MINUTE_MS = 60_000
export const HOUR_MS = 60 * MINUTE_MS
export const DAY_MS = 24 * HOUR_MS

export const LANDLORD_PAYOUT_CONFIG = {
  CURRENCY_DEFAULT: "GBP",
  TIMEZONE_DEFAULT: "Europe/London",
  DEFAULT_BANK_HOLIDAY_REGION: "england_wales",

  NRL_BASIC_RATE_BPS: 2_000n,
  STANDARD_VAT_RATE_BPS: 2_000n,
  OWNERSHIP_TOTAL_BPS: 10_000n,
  UK_TAX_YEAR_START_MONTH: 4,
  UK_TAX_YEAR_START_DAY: 6,
  HMRC_NRL_REMITTANCE_DEADLINE_DAYS: 30,

  DEFAULT_MONTHLY_CUTOFF_HOUR_LOCAL: 15,
  WEEKLY_CUTOFF_HOUR_LOCAL: 14,
  ON_RECEIPT_SWEEP_INTERVAL_MS: 15 * MINUTE_MS,
  BANK_FEED_MAX_STALE_HOURS: 24,
  CHEQUE_CLEARANCE_WORKING_DAYS: 6,
  DIRECT_DEBIT_SETTLEMENT_WORKING_DAYS: 3,

  BANK_CHANGE_COOLDOWN_HOURS: 48,
  BANK_CHANGE_COOLDOWN_MS: 48 * HOUR_MS,
  AML_RECHECK_GRACE_DAYS: 0,

  DEFAULT_FLOAT_MINIMUM_BALANCE_PENCE: 20_000n,
  MIN_PAYOUT_THRESHOLD_PENCE: 100n,
  HIGH_VALUE_SINGLE_PAYOUT_PENCE: 1_000_000n,
  HIGH_VALUE_BATCH_TOTAL_PENCE: 5_000_000n,
  MAX_ITEMS_PER_BACS_BATCH: 500,

  MAX_FEE_SWEEP_DELAY_WORKING_DAYS: 5,
  IDEMPOTENCY_TTL_MS: 24 * HOUR_MS,
  BACS_BOUNCE_ESCALATION_HOURS: 24,
  TOP_UP_INVOICE_DUE_DAYS: 7,
  STATUTORY_RECORD_RETENTION_YEARS: 6,
} as const
```

### 6.2 Canonical Domain Events (Transactional Outbox)

Aligned with the Module 13 and Module 3 event taxonomy in [api-blueprint.md](../api-blueprint.md):

| Event Type                           | Triggering Transition                  | Key Payload Fields                                                                                                            | Downstream Consumers                                                |
| ------------------------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `accounts.statement.draft_created`   | Scheduled or manual draft run          | `statementId`, `propertyId`, `ownerPartyId`, `cadence`, `availableToPayPence`, `outcome`                                      | Agency Accounts Queue (SSE)                                         |
| `accounts.statement.held`            | Pre-payout exception gate block        | `statementId`, `propertyId`, `ownerPartyId`, `holdReason`, `blockerEntityId`                                                  | Agency Tasks, Compliance Alerts, Webhooks                           |
| `accounts.statement.hold_released`   | Blocker resolved                       | `statementId`, `previousHoldReason`, `releasedByUserId`                                                                       | Agency Accounts Queue (SSE)                                         |
| `accounts.statement.finalized`       | Statement finalized and locked         | `statementId`, `statementNumber`, `ownerPartyId`, `netPayablePence`, `nrlTaxWithheldPence`, `feesGrossPence`, `pdfStorageKey` | Worker PDF/Email Dispatch, Fee Sweep Queue, NRL Ledger, Webhooks    |
| `accounts.statement.deleted`         | Draft discarded prior to lock          | `statementId`, `deletedByUserId`                                                                                              | Agency Accounts Queue (SSE)                                         |
| `accounts.payment_run.created`       | BACS / FPS batch created               | `paymentRunId`, `rail`, `itemCount`, `totalPence`, `makerUserId`, `requiresSeniorDualApproval`                                | Agency Accounts Queue (SSE)                                         |
| `accounts.payment_run.submitted`     | Batch submitted for Checker            | `paymentRunId`, `makerUserId`, `totalPence`, `requiresSeniorDualApproval`                                                     | Dual-Approval Queue Notifications                                   |
| `accounts.payment_run.rejected`      | Checker rejected batch                 | `paymentRunId`, `checkerUserId`, `rejectionReason`                                                                            | Maker Alert, Audit Log                                              |
| `accounts.payment_run.exported`      | Dual-approved and BACS exported        | `paymentRunId`, `checkerUserId`, `exportFileSha256`, `exportStorageKey`                                                       | Audit Log, Banking Connector Webhook                                |
| `accounts.payment_run.completed`     | Bank submission confirmed              | `paymentRunId`, `totalLandlordPence`, `totalContractorPence`, `bankPaymentIds[]`                                              | Remittance Emails, Landlord Portal, Bank Recon Queue, Webhooks      |
| `accounts.payout.settled`            | Per-landlord payout confirmed          | `statementId`, `bankPaymentId`, `ownerPartyId`, `amountPence`, `isReplacement`                                                | Landlord Portal (`apps/resident`), Remittance Email                 |
| `accounts.payout.returned_by_bank`   | BACS ARUDD / FPS bounce logged         | `originalPaymentId`, `returnPaymentId`, `statementId`, `ownerPartyId`, `returnCode`, `amountPence`                            | Urgent Accounts Task, Landlord Alert, Bank Quarantine               |
| `accounts.payout.reissue_queued`     | Replacement payout linked to statement | `statementId`, `replacementForPaymentId`, `newPaymentRunItemId`, `ownerPartyId`                                               | Dual-Approval Queue                                                 |
| `accounts.fee_sweep.completed`       | Earned fees swept to office bank       | `feeSweepId`, `bankPaymentId`, `grossSweptPence`, `statementIds[]`                                                            | Office Bank Recon Queue, Accounting Connectors                      |
| `party.bank_account.cooldown_locked` | Landlord bank details edited           | `partyId`, `bankAccountId`, `changedByUserId`, `cooldownExpiresAt`                                                            | Landlord Security Alert (Prior Email + SMS), BEC Verification Queue |
| `party.bank_account.verified`        | Out-of-band + dual control passed      | `partyId`, `bankAccountId`, `verifierUserId`, `copMatchResult`                                                                | Auto-Re-Evaluates `OnHold_BankChangeCooldown` Statements            |

### 6.3 Endpoint & RPC Contract Reference

Extends Modules 3 and 13 of [api-blueprint.md](../api-blueprint.md) without introducing duplicate resources:

| REST Endpoint                                                           | RPC Procedure                                            | Purpose                                                                                    |
| ----------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET, POST /api/v1/accounts/statements`                                 | `accounts.listStatements`, `accounts.generateStatement`  | List statements and generate single or bulk draft statements by cadence                    |
| `POST /api/v1/accounts/statements/{id}/release-hold`                    | `accounts.releaseStatementHold`                          | Re-evaluate and release a cleared compliance, fraud, dispute, or deficit hold              |
| `POST /api/v1/accounts/statements/{id}/finalize`                        | `accounts.finalizeStatement`                             | Assign sequential number, lock lines, post NRL journal, and render PDF                     |
| `DELETE /api/v1/accounts/statements/{id}`                               | `accounts.deleteDraftStatement`                          | Delete unfinalized draft and release allocations cleanly                                   |
| `POST /api/v1/accounts/statements/{id}/request-top-up`                  | `accounts.requestLandlordTopUp`                          | Issue landlord top-up invoice for negative-balance resolution                              |
| `POST /api/v1/accounts/statements/{id}/confirm-carry-forward`           | `accounts.confirmDeficitCarryForward`                    | Record approved deficit carry-forward and hold unpaid contractor invoices                  |
| `POST /api/v1/accounts/statements/{id}/reissue-payout`                  | `accounts.reissuePayout`                                 | Queue replacement payout linked to original locked statement after bounce                  |
| `GET, POST /api/v1/accounts/payment-runs`                               | `accounts.listPaymentRuns`, `accounts.createPaymentRun`  | Create and validate landlord and contractor BACS / FPS batches                             |
| `POST /api/v1/accounts/payment-runs/{id}/submit`                        | `accounts.submitPaymentRun`                              | Lock batch lines and submit to Maker-Checker dual approval queue                           |
| `POST /api/v1/accounts/payment-runs/{id}/approve-export`                | `accounts.approveAndExportBacs`                          | Independent Checker approval and SHA-256 sealed UK BACS / CSV export                       |
| `POST /api/v1/accounts/payment-runs/{id}/reject` / `.../cancel`         | `accounts.rejectPaymentRun`, `accounts.cancelPaymentRun` | Reject or pre-submission cancel batch releasing statement claims                           |
| `POST /api/v1/accounts/payment-runs/{id}/confirm`                       | `accounts.confirmPaymentRun`                             | Confirm bank submission, post outbound journals, dispatch PDFs and remittances             |
| `POST /api/v1/accounts/payouts/{paymentId}/record-return`               | `accounts.recordBacsReturn`                              | Record BACS ARUDD / FPS bounce, post suspense reversal, quarantine bank details            |
| `POST /api/v1/accounts/fee-sweeps` / `POST .../fee-sweeps/{id}/confirm` | `accounts.createFeeSweepRun`, `accounts.confirmFeeSweep` | Sweep finalized earned agency commission and VAT from `client_account` to `office_account` |
| `GET, PUT /api/v1/people/{id}/bank-accounts`                            | `people.upsertBankAccount`                               | Create or edit landlord payout bank details (auto-triggers 48h BEC cooldown)               |
| `POST /api/v1/people/{id}/bank-accounts/{bankId}/verify`                | `people.verifyBankAccountChange`                         | Record out-of-band callback, Confirmation of Payee check, and second-staff approval        |
