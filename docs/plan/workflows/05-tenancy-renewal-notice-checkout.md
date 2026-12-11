# Workflow 05 — Active Tenancy Lifecycle: Renewals, Rent Reviews, Sharer Swaps, Notices, Check-Out & Deposit Settlement

Canonical domain and API workflow specification for managing an active UK residential tenancy from post-move-in operation through renewals, rent reviews, mid-tenancy occupier changes, notice service, check-out, deposit settlement, and zero-balance termination.

This document spans **Modules 2, 3, 6A, 6B, 8, 9, 10, 11, 13, and 14** of the [Proply API Blueprint](../api-blueprint.md) and governs implementation across `packages/contracts`, `packages/core`, `packages/db`, `apps/api`, and `apps/worker`.

> **Statutory & Companion Workflow Notes (England — Renters' Rights Act 2025):**
>
> - **Rent Increases:** All England residential rent increases are governed exclusively by [Workflow 09 (Renters' Rights Act Section 13 / Form 4A)](./09-rent-increase-renters-rights.md) — contractual rent-review clauses are void, increases are capped at once per 12 months with 2 full months' period-aligned notice, and First-tier Tribunal decisions cannot exceed the proposed rent or backdate.
> - **Possession Notices:** Under the Renters' Rights Act 2025, England tenancies transition to open-ended Assured Periodic Tenancies using reformed Section 8 grounds (Ground 1/1A landlord move-in/sale with 4 months' notice and 12-month protected period; Ground 8 rent arrears at 3 months with 4 weeks' notice). Section 21 gates in this specification remain active strictly for transitional/pre-commencement regimes and non-RRA jurisdictions where applicable.
> - **Monthly Arrears, Payouts & Decants:** Ongoing credit control lives in [Workflow 11](./11-monthly-rent-chasing-and-arrears.md), monthly landlord disbursements live in [Workflow 10](./10-monthly-landlord-payouts.md), and emergency/planned/permanent tenant relocations live in [Workflow 12](./12-decants-and-alternative-accommodation.md).

---

## 1. Scope & Tenancy Lifecycle Branching Matrix

Workflow 05 begins immediately after `open -> active` activation (move-in completion) and ends when the tenancy reaches `terminated` with all financial ledgers settled to `£0.00` and vacant possession recorded. Pre-tenancy offers, holding deposits, referencing, and initial activation live in Workflow 04; `open -> cancelled` pre-move-in aborts are referenced only where they share the zero-balance ledger guard.

Every operation in this lifecycle branches along two orthogonal axes:

1. **Management Service Level** (`tenancy.serviceLevel`): `fully_managed`, `rent_collection`, or `let_only` (defined on the governing `LettingsInstruction`).
2. **Tenancy Type & Term Structure** (`tenancy.tenancyType` and `currentTerm.termType`): `assured_shorthold` (fixed term), `assured_periodic` (statutory or contractual periodic), `hmo` (joint whole-house or room-by-room AST), or `company_let` (common-law contractual tenancy).

### 1.1 Branching by Service Level

| Lifecycle Area                              | Fully Managed (`fully_managed`)                                                                                                                   | Rent Collection (`rent_collection`)                                                                                                               | Let Only (`let_only`)                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rent Demands & Arrears**                  | Automated `rent_demand` generation on `nextRentDueDate`, paired management fee `landlord_invoice`, automated arrears escalation                   | Automated `rent_demand` generation, paired collection fee `landlord_invoice`, arrears alerts to landlord                                          | No recurring rent demands or landlord fee invoices generated; `nextRentDueDate` excluded from Rent Demands Due queue                            |
| **Landlord Statements & Float**             | Scheduled `LandlordStatement` cycle with `minimumBalancePence` float retention, contractor invoice netting, and BACS payout                       | Scheduled `LandlordStatement` cycle for rent receipts and collection fee netting; no maintenance float required                                   | No recurring landlord statements; only initial setup fee (and optional renewal/ad-hoc fee) billed                                               |
| **Routine & Check-Out Inspections**         | Agency schedules move-in, routine mid-term, and check-out inspections (`Module 9` and `Module 6B`)                                                | Not included by default; landlord arranges or instructs agency as paid add-on                                                                     | Not included; landlord conducts own inspections unless separate inventory add-on instructed                                                     |
| **Maintenance & Compliance**                | Agency holds full management authority up to landlord WAL (`Module 10`) and runs cyclical compliance programmes (`Module 11`)                     | `managementAuthority = landlord_self_managed` for repairs unless one-off authority granted; compliance expiry alerts sent to landlord             | `managementAuthority = landlord_self_managed`; agency blocks contractor instruction by default; compliance renewals are landlord responsibility |
| **Expiry Window & Renewals**                | Worker triggers `90d` and `60d` expiry alerts; agency negotiates fixed renewal or periodic rollover, issues e-sign contract, bills `renewal_fee`  | Worker triggers `90d` and `60d` expiry alerts; agency administers renewal contract and bills `renewal_fee` if instructed                          | Excluded from active management expiry queue by default (optional landlord follow-up task); renewal contract drafted only on new instruction    |
| **Rent Reviews (Section 13 / Contractual)** | Agency conducts market appraisal, recommends rent, serves Form 4 / contractual notice, updates billing schedule                                   | Agency serves Form 4 / contractual notice on landlord instruction and updates billing schedule                                                    | Landlord handles rent increases directly; agency updates tenancy record only if re-instructed                                                   |
| **Mid-Tenancy Sharer Swap**                 | Agency manages referencing, Right to Rent, TFA-capped variation fee, Deed of Assignment / Surrender & Re-Grant, TDP update, and PI re-service     | Agency manages referencing, Right to Rent, deed execution, and rent/deposit schedule updates on landlord instruction                              | Only processed if landlord commissions a paid mid-tenancy variation service                                                                     |
| **Notice Service (Sec 21 / Sec 8 / Break)** | Agency runs full Section 21 Blocker Gate, drafts and serves statutory notice with delivery proof, tracks notice expiry                            | Agency runs Section 21 Blocker Gate and serves notice on written landlord instruction                                                             | Landlord serves notice directly unless separate notice-service fee instructed; agency still records vacate date if re-letting                   |
| **Deposit Custody & End-of-Tenancy ADR**    | Agency registers in custodial or insured TDP scheme, conducts check-out comparison, proposes deductions, manages 10-day release or ADR submission | Agency registers if `depositHeldBy = agent` (or passes to landlord via statement if `depositHeldBy = landlord`); check-out/ADR only if instructed | Deposit usually transferred to landlord (`depositHeldBy = landlord`); if held by agent in custodial TDP, agency completes statutory release/ADR |
| **Zero-Balance Termination Gate**           | Enforces `£0.00` across tenant arrears, unallocated credit, agent-held deposit, landlord balance, unstated rent, and retained float               | Enforces `£0.00` across tenant arrears, unallocated credit, agent-held deposit, landlord balance, and unstated rent                               | Enforces `£0.00` on any posted ad-hoc invoices or agent-held deposit; naturally `£0.00` when no ledger activity exists                          |
| **Re-Letting Trigger (`let_marketing`)**    | Agency launches `let_marketing` listing once notice confirmed, coordinating 24h sitting-tenant viewing notices                                    | Agency launches `let_marketing` listing on landlord confirmation                                                                                  | Agency contacts landlord to pitch re-let instruction and opens new `LettingsInstruction`                                                        |

### 1.2 Branching by Tenancy Type & Tenure

| Dimension                        | Fixed-Term AST (`assured_shorthold`, `fixed`)                                                                                                                                        | Statutory / Contractual Periodic (`assured_periodic`, `periodic`)                                                                                   | HMO (`hmo`, Joint or Room-by-Room)                                                                                    | Company Let (`company_let`, Common Law)                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Statutory Regime**             | Housing Act 1988, Deregulation Act 2015, Tenant Fees Act 2019                                                                                                                        | Housing Act 1988 (s.5 statutory periodic or contractual periodic continuation)                                                                      | Housing Act 1988 + Housing Act 2004 Part 2 (Mandatory / Additional HMO Licensing)                                     | Common Law contractual tenancy (excluded from HA 1988, TDP rules, and TFA 2019)                                                             |
| **Term & End Date**              | Mandatory `termMonths` (`1..120`); `endDate = startDate + termMonths - 1 day` (month-end clamped)                                                                                    | `termMonths = null`, `endDate = null`; rolls by rental period (`monthly` or `weekly`)                                                               | Fixed or periodic; room-by-room HMOs bind each `Tenancy` to a room-level unit under parent property/block             | Contractual fixed term or rolling break structure defined in corporate agreement                                                            |
| **Deposit Cap & TDP Protection** | Capped at `5 weeks` rent (`annualRent < £50,000`) or `6 weeks` (`>= £50,000`); TDP + PI mandatory within `30 days`                                                                   | Same `5 / 6 week` cap; existing TDP protection continues across statutory periodic rollover (re-serve PI only if terms/parties/scheme change)       | Same `5 / 6 week` cap per tenancy; room-by-room HMO protects each room deposit individually                           | Exempt from statutory `5 / 6 week` cap and statutory TDP schemes; typically held in agency segregated deposit account under contract        |
| **Rent Increase Mechanism**      | Only by mutual fixed-term renewal agreement or express contractual rent-review clause                                                                                                | **Section 13 Notice (Form 4)**: max once per `12 months`, minimum `1 month` notice (`6 months` for yearly); tenant may refer to First-tier Tribunal | Same as Fixed-Term AST or Periodic per tenancy structure; utility-inclusive HMOs adjust inclusive rent line           | Governed strictly by contract (fixed uplift, RPI/CPI indexation clause, or renewal negotiation)                                             |
| **Landlord Notice to End**       | Section 21 Form 6A (cannot expire before fixed term or valid break date; cannot be served in first `4 months`; min `2 months` notice) or Section 8 Form 3 (statutory breach grounds) | Section 21 Form 6A (min `2 months` notice; expiry date need not align to period end for post-2015 ASTs) or Section 8 Form 3                         | Same as AST/Periodic; **valid HMO licence is a hard Section 21 statutory blocker**                                    | Common-law **Notice to Quit** or contractual break notice per corporate lease (Section 21 and Section 8 do not apply)                       |
| **Tenant Notice to End**         | No unilateral mid-term exit unless valid break clause exercised; leaving on exact `endDate` ends tenancy by effluxion of time                                                        | Written notice of at least `1 rental period` (min `1 month` for monthly, `4 weeks` for weekly) expiring on last/first day of a rental period        | Joint HMO: one joint tenant's valid periodic notice ends the entire tenancy for all; Room HMO: affects only that room | Strictly per corporate lease break / notice clause                                                                                          |
| **Section 21 Blocker Gate**      | **Mandatory**                                                                                                                                                                        | **Mandatory**                                                                                                                                       | **Mandatory** (plus mandatory HMO licence check)                                                                      | **Bypassed** (non-HA 1988 tenancy)                                                                                                          |
| **Right to Rent & Occupiers**    | Mandatory for every adult tenant and permitted occupier before move-in; visa expiry follow-ups tracked                                                                               | Ongoing visa expiry re-checks (`Verification.expiresAt`) enforced by worker                                                                         | Mandatory per adult occupier plus strict HMO maximum headcount cap check                                              | Corporate entity is tenant (`Company`); every nominated individual occupier still requires individual Right to Rent verification (`Person`) |
| **Mid-Tenancy Occupier Change**  | Joint AST requires **Deed of Assignment** or **Surrender & Re-Grant** plus TDP PI re-service                                                                                         | Same; or transition to fresh periodic/fixed agreement                                                                                               | Joint HMO: Deed of Assignment; Room HMO: terminate outgoing room tenancy and create new room tenancy                  | Update nominated occupier register on corporate tenancy plus Right to Rent check (no AST deed required unless corporate entity changes)     |

---

## 2. Lifecycle State Machine & Statutory Gate Diagrams

### 2.1 Diagram A — Active Tenancy Lifecycle State Machine

```mermaid
stateDiagram-v2
  [*] --> Active: Tenancy activated from Open

  state "Active Tenancy" as Active
  state "Expiring (90d and 60d Alerts)" as Expiring
  state "Sharer Swap In Progress" as SharerSwap
  state "Notice Served" as NoticeServed
  state "Ending (Move-Out Scheduled)" as Ending
  state "Holdover and Possession" as Holdover
  state "Check-Out Completed" as CheckOutCompleted
  state "Terminated (Zero-Balance Locked)" as Terminated

  state "Renewing" as Renewing {
    [*] --> RenewalDraft
    state "Proposal Open" as RenewalDraft
    state "Fixed Renewal AST" as FixedRenewalAST
    state "Section 13 Rent Review" as Sec13RentReview
    state "Tribunal Referral Hold" as TribunalHold
    state "Periodic Rollover" as PeriodicRollover

    RenewalDraft --> FixedRenewalAST: Fixed renewal terms agreed
    RenewalDraft --> Sec13RentReview: Form 4 notice served on periodic
    RenewalDraft --> PeriodicRollover: No fixed renewal signed by expiry
    Sec13RentReview --> TribunalHold: Tenant refers to First-tier Tribunal
    TribunalHold --> Sec13RentReview: Tribunal determination issued
  }

  state "Deposit Settlement" as DepositSettlement {
    [*] --> DeductionsReview
    state "Check-Out Deductions Review" as DeductionsReview
    state "Deposit Agreed" as DepositAgreed
    state "Deductions Proposed" as DeductionsProposed
    state "TDP ADR Dispute" as AdrDispute
    state "Deposit Released" as DepositReleased

    DeductionsReview --> DepositAgreed: Zero deductions or agreed immediately
    DeductionsReview --> DeductionsProposed: Landlord claims dilapidations or arrears
    DeductionsProposed --> DepositAgreed: Tenant agrees split
    DeductionsProposed --> AdrDispute: Tenant disputes proposed deductions
    DepositAgreed --> DepositReleased: Released within 10 calendar days
    AdrDispute --> DepositReleased: Undisputed released and ADR award executed
  }

  Active --> Expiring: Nightly sweep hits 90d or 60d before endDate
  Active --> Renewing: Early renewal or periodic Sec 13 initiated
  Expiring --> Renewing: Renewal option initiated
  Renewing --> Active: New TenancyTerm committed and billing updated

  Active --> SharerSwap: Mid-tenancy sharer swap started
  SharerSwap --> Active: Deed signed and PI re-served or swap cancelled

  Active --> NoticeServed: Sec 21 or Sec 8 or Tenant Notice or Break or Surrender
  Expiring --> NoticeServed: Landlord or tenant serves notice before expiry
  Renewing --> NoticeServed: Renewal declined and notice served

  NoticeServed --> Active: Mutual written notice withdrawal
  NoticeServed --> Ending: Move-out scheduled and optional let_marketing launched
  Ending --> Active: Mutual written notice withdrawal before vacate

  Ending --> Holdover: Tenant fails to vacate past vacateDate
  Holdover --> CheckOutCompleted: Voluntary vacate or bailiff eviction completed
  Ending --> CheckOutCompleted: Keys checked in with inspection and closing meters

  CheckOutCompleted --> DepositSettlement: Settlement workflow opened
  DepositSettlement --> Terminated: Zero-Balance Termination Guard passed
  Terminated --> [*]
```

### 2.2 Diagram B — Section 21 Statutory Validity Blocker Gate & Zero-Balance Termination Guard

```mermaid
flowchart TD
  subgraph S21Gate["Section 21 Statutory Validity Blocker Gate (POST /api/v1/tenancies/:id/notice)"]
    S21Start["Request to Serve Section 21 Notice (Form 6A)"] --> S21Type{"Tenancy is HA 1988 AST, Periodic AST, or AST HMO?"}
    S21Type -- "No (Company Let or Excluded)" --> S21Bypass["Bypass Section 21 Gate: Route to Common-Law Notice to Quit"]
    S21Type -- "Yes" --> S21Timing{"At least 4 months since originalTermStartDate AND expiry >= fixed-term end or break date AND >= 2 months notice?"}
    S21Timing -- "No" --> S21BlockTiming["BLOCK 412: SEC21_TIMING_INVALID"]
    S21Timing -- "Yes" --> S21Dep{"If depositPence > 0: Protected in TDP <= 30 days of receipt AND within 5 or 6 week cap (or returned in full)?"}
    S21Dep -- "No" --> S21BlockDep["BLOCK 412: DEPOSIT_UNPROTECTED_OR_LATE_OR_OVER_CAP"]
    S21Dep -- "Yes" --> S21PI{"Prescribed Information served to tenant and relevant payer (prescribedInfoServedAt != null)?"}
    S21PI -- "No" --> S21BlockPI["BLOCK 412: PRESCRIBED_INFO_UNSERVED"]
    S21PI -- "Yes" --> S21Comp{"Valid CP12 (if gas), EICR (<= 5y, no open C1/C2), EPC (MEES A-E), and current How to Rent all served?"}
    S21Comp -- "No" --> S21BlockComp["BLOCK 412: STATUTORY_DOCS_MISSING_OR_UNSERVED"]
    S21Comp -- "Yes" --> S21Lic{"Required HMO, Additional, or Selective Licence active (or pending application / exemption)?"}
    S21Lic -- "No" --> S21BlockLic["BLOCK 412: PROPERTY_LICENCE_MISSING"]
    S21Lic -- "Yes" --> S21Fees{"Zero unrefunded Tenant Fees Act prohibited payments / overdue holding deposit AND no LA Improvement Notice in last 6 months?"}
    S21Fees -- "No" --> S21BlockFees["BLOCK 412: PROHIBITED_FEE_OR_RETALIATORY_LOCK"]
    S21Fees -- "Yes" --> S21Pass["PASS: Generate Form 6A PDF, record service proof, transition to NoticeServed"]
  end

  subgraph TermGuard["Zero-Balance Termination Guard (POST /api/v1/tenancies/:id/terminate)"]
    TStart["Request to Terminate Tenancy"] --> TState{"Status is DepositSettlement or Ending with vacatedAt recorded?"}
    TState -- "No" --> TBlockState["BLOCK 412: INVALID_STATE_OR_NOT_VACATED"]
    TState -- "Yes" --> TTenant{"Tenant subledger balance == £0.00 (rent, tenant, and deposit invoices)?"}
    TTenant -- "No" --> TArrears["Blocker: Tenant Arrears Non-Zero"]
    TTenant -- "Yes" --> TCredit{"Unallocated tenant receipts and credit suspense == £0.00?"}
    TCredit -- "No" --> TUnalloc["Blocker: Unallocated Tenant Credit"]
    TCredit -- "Yes" --> TDep{"Agent-held deposit ledger balance == £0.00 AND no open ADR dispute?"}
    TDep -- "No" --> TDepHeld["Blocker: Deposit Still Held or In Dispute"]
    TDep -- "Yes" --> TLandlord{"Landlord ledger == £0.00 AND unstated cleared rent == £0.00 AND float == £0.00?"}
    TLandlord -- "No" --> TLandlordOpen["Blocker: Landlord Balance or Float Unsettled"]
    TLandlord -- "Yes" --> TPending{"Zero open draft statements or unposted approved tenant recharges?"}
    TPending -- "No" --> TPendingOpen["Blocker: Pending Statement or Recharge"]
    TPending -- "Yes" --> TPass["PASS: Transition to Terminated, clear billing dates, lock ledger, emit tenancy.terminated"]

    TArrears --> TRemedy["BLOCK 412: Return pence breakdown per subledger"]
    TUnalloc --> TRemedy
    TDepHeld --> TRemedy
    TLandlordOpen --> TRemedy
    TPendingOpen --> TRemedy

    TRemedy --> TAction{"Remediation Path"}
    TAction -- "Settle Cash or Statement" --> TSettle["Collect arrears, refund credit, release deposit, finalize closing LandlordStatement"]
    TAction -- "Unrecoverable Arrears" --> TOverride["Manager Role + Balanced Settlement Journal (Bad-Debt Write-Off or Transfer to Former-Tenant Debt Recovery)"]
    TSettle --> TStart
    TOverride --> TStart
  end
```

---

## 3. Complete State Transition Table

All mutations execute inside atomic PostgreSQL transactions in `packages/core`, writing an immutable `AuditEvent` and outbox `DomainEvent`. Financial endpoints require an `Idempotency-Key` header.

| From                                                   | Trigger (REST / RPC / Worker)                                                                                                                                        | To                                                             | Hard Guards & Preconditions                                                                                                                                                                                                                                                                                                                                        | Side Effects (Terms, Docs, Deposit, Billing, Listings, Events)                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `active`                                               | **Worker:** `tenancy.expirySweep` (nightly cron at `90d` and `60d` before `endDate`)                                                                                 | `expiring`                                                     | `status === "active"`, `currentTerm.termType === "fixed"`, `currentTerm.endDate != null`, `serviceLevel` in `["fully_managed", "rent_collection"]`                                                                                                                                                                                                                 | Sets `status = "expiring"`; creates branch negotiator renewal `Task` (`Module 6B`); sends landlord renewal instruction prompt; emits `tenancy.expiring`                                                                                                                                                                                                                                                                                                                         |
| `active` or `expiring`                                 | **REST:** `POST /api/v1/tenancies/{id}/renew` (`mode: "fixed"`) / **RPC:** `tenancy.renew`                                                                           | `renewing`                                                     | `status` in `["active", "expiring"]`; `newTermMonths` in `1..120`; `newRentPence >= 0`; `newStartDate` is valid calendar date `>= currentTerm.startDate`; no active `notice_served`                                                                                                                                                                                | Creates draft `TenancyTerm` (`status = "proposed"`); computes new `endDate = newStartDate + newTermMonths - 1 day`; checks existing `depositPence` against statutory `5/6 week` cap on `newRentPence`; merges Renewal AST PDF (`Module 14`) and creates multi-party `EsignEnvelope` (landlord, all adult tenants, guarantors); emits `tenancy.renewal_proposed`                                                                                                                 |
| `renewing` (Fixed AST)                                 | **Worker:** `esign.envelope.completed` handler or **REST:** `POST /api/v1/tenancies/{id}/renew/commit` / **RPC:** `tenancy.commitRenewal`                            | `active`                                                       | All required `EsignRecipient` rows signed (or manual wet-ink document uploaded and verified); no overlapping active tenancy on `propertyId`                                                                                                                                                                                                                        | Commits new `TenancyTerm` (`status = "active"`), marks previous term `superseded`, preserves immutable `originalTermStartDate`; updates `tenancy.rentPence`, `endDate`, `renewalReminderDate`; raises landlord `renewal_fee` `landlord_invoice` (`Module 13`); if deposit cap reduced, queues excess deposit refund journal; re-serves `how_to_rent` / `deposit_prescribed_info` if terms or scheme changed; emits `tenancy.renewed`                                            |
| `active` or `expiring`                                 | **REST:** `POST /api/v1/tenancies/{id}/renew` (`mode: "section_13"`) / **RPC:** `tenancy.serveSection13`                                                             | `renewing` (`Sec13RentReview`)                                 | `tenancyType` is HA 1988 periodic (or effective date is after fixed term ends); `>= 12 months` since `originalTermStartDate` or last Section 13 increase; notice period `>= 1 rental period` (min `1 month`, `6 months` for yearly); `effectiveDate` aligns to start of a rental period                                                                            | Merges statutory **Form 4** PDF (`Module 14`); records service date and delivery method; creates scheduled `TenancyTerm` (`effectiveDate`, `newRentPence`); creates tribunal-window follow-up task; emits `tenancy.rent_review_served`                                                                                                                                                                                                                                          |
| `renewing` (`Sec13RentReview`)                         | **REST:** `POST /api/v1/tenancies/{id}/renew/tribunal-referral` / **RPC:** `tenancy.recordTribunalReferral`                                                          | `renewing` (`TribunalHold`)                                    | Tenant referred Form 4 to First-tier Tribunal (Property Chamber) prior to `effectiveDate`; tribunal case reference captured                                                                                                                                                                                                                                        | Freezes scheduled rent uplift; billing continues at existing `rentPence` until tribunal determination recorded; emits `tenancy.rent_review_disputed`                                                                                                                                                                                                                                                                                                                            |
| `renewing` (`Sec13RentReview` or `TribunalHold`)       | **Worker:** `tenancy.rentReviewEffectiveSweep` on `effectiveDate` (if undisputed) or **RPC:** `tenancy.applyTribunalDetermination`                                   | `active`                                                       | Either `today >= effectiveDate` with no tribunal hold, or tribunal determination amount and effective date recorded                                                                                                                                                                                                                                                | Activates new `TenancyTerm` with final `rentPence` (preserving `originalTermStartDate`); updates future `rent_demand` and percentage management fee calculations without retroactively rewriting already-issued demands; if tribunal award is backdated, posts single balanced back-rent adjustment `rent_demand` (`Module 13`); emits `tenancy.renewed`                                                                                                                        |
| `expiring` or `renewing`                               | **Worker:** `tenancy.periodicRolloverSweep` on `endDate + 1 day` or **REST:** `POST /api/v1/tenancies/{id}/roll-periodic` / **RPC:** `tenancy.rollPeriodic`          | `active`                                                       | Fixed term reached `endDate` with no signed fixed renewal and no active vacate / `ending` status; `tenancyType` supports periodic continuation                                                                                                                                                                                                                     | Creates new `TenancyTerm` (`termType = "periodic"`, `termMonths = null`, `endDate = null`, `startDate = priorEndDate + 1 day`); preserves `originalTermStartDate`; keeps `nextRentDueDate` and `nextStatementDueDate` uninterrupted; removes tenancy from fixed-term `Terminating Tenancies` reminder queue; retains existing TDP registration (re-serving PI only if scheme/parties changed); emits `tenancy.rolled_periodic`                                                  |
| `active`                                               | **REST:** `POST /api/v1/tenancies/{id}/sharer-swap` / **RPC:** `tenancy.initiateSharerSwap`                                                                          | `sharer_swap_in_progress`                                      | `status === "active"`; at least 1 outgoing and 1 incoming party specified; landlord written consent recorded; if outgoing party is `lead_tenant`, replacement `lead_tenant` designated                                                                                                                                                                             | Creates `SharerSwap` workflow record; triggers Module 3 **Right to Rent** and Module 8 **Referencing** for incoming party; checks HMO occupancy limit; optionally raises TFA-capped variation fee (`<= £50` inc. VAT unless documented reasonable cost)                                                                                                                                                                                                                         |
| `sharer_swap_in_progress`                              | **REST:** `PUT /api/v1/tenancies/{id}/parties` / **RPC:** `tenancy.completeSharerSwap`                                                                               | `active`                                                       | Incoming party `right_to_rent === "passed"` and referencing passed (or guarantor approved); `lead_tenant` reassigned if outgoing was lead; Deed of Assignment (or Surrender & Re-Grant) signed by all parties                                                                                                                                                      | Stamps `movedOutDate` on outgoing `TenancyParty`, inserts incoming `TenancyParty` with `movedInDate` and `sharePercentage`; updates TDP scheme tenant roster and re-serves `deposit_prescribed_info` within `30 days`; revokes outgoing resident portal access and invites incoming sharer; emits `tenancy.parties_updated` and `deposit.pi_served`                                                                                                                             |
| `active`, `expiring`, or `renewing`                    | **REST:** `POST /api/v1/tenancies/{id}/notice` (`noticeType: "section_21"`) / **RPC:** `tenancy.serveNotice`                                                         | `notice_served`                                                | Passes **100% of Section 21 Statutory Validity Blocker Gate** (Diagram B); `noticeExpiryDate >= deemedServiceDate + 2 calendar months` and `>= fixedEndOrBreakDate`                                                                                                                                                                                                | Merges **Form 6A** PDF (`Module 14`) with certificate of service; stamps `noticeType`, `noticeServedDate`, `deemedServiceDate`, `vacateDate = noticeExpiryDate`; voids any draft renewal `EsignEnvelope`; emits `tenancy.notice_served`                                                                                                                                                                                                                                         |
| `active`, `expiring`, or `renewing`                    | **REST:** `POST /api/v1/tenancies/{id}/notice` (`noticeType: "section_8"`) / **RPC:** `tenancy.serveNotice`                                                          | `notice_served`                                                | One or more Housing Act 1988 Schedule 2 statutory grounds supplied (`ground_8`, `ground_10`, `ground_11`, `ground_12`, `ground_14`, etc.); notice period satisfies strictest invoked ground (`14 days` for Ground 8/10/11, `0 days` immediate for Ground 14 serious ASB, `2 months` for Ground 1/2); arrears ledger evidence snapshot attached for Grounds 8/10/11 | Merges **Form 3** PDF (`Module 14`) attaching live arrears schedule from `Module 13`; stamps `noticeServedDate`, `vacateDate`, `statutoryGrounds[]`; creates court-action follow-up task; emits `tenancy.notice_served`                                                                                                                                                                                                                                                         |
| `active`, `expiring`, or `renewing`                    | **REST:** `POST /api/v1/tenancies/{id}/notice` (`noticeType: "tenant_notice"                                                                                         | "break_clause"                                                 | "mutual_surrender"                                                                                                                                                                                                                                                                                                                                                 | "company_ntq"`) / **RPC:** `tenancy.serveNotice`                                                                                                                                                                                                                                                                                                                                                                                                                                | `notice_served`                                                               | For `break_clause`: `today` within contractual break window and notice length met. For `tenant_notice` on periodic: notice `>= 1 rental period` aligned to period boundary (unless landlord waives). For `mutual_surrender`: dual-signed Deed of Surrender uploaded or e-signed (`Module 14`). For `company_ntq`: matches corporate lease clause | Stores notice evidence document; sets `noticeServedDate` and `vacateDate`; notifies landlord and all co-tenants (noting joint-tenant periodic notice binds entire household); cancels any open renewal envelope; emits `tenancy.notice_served` |
| `notice_served` or `ending`                            | **REST:** `POST /api/v1/tenancies/{id}/notice/withdraw` / **RPC:** `tenancy.withdrawNotice`                                                                          | `active`                                                       | Mutual written consent document from both landlord and tenant attached; `vacatedAt == null`; no conflicting signed/activated incoming replacement tenancy on `propertyId`                                                                                                                                                                                          | Clears `noticeType`, `noticeServedDate`, `vacateDate`; cancels scheduled `MoveOut` and check-out `Inspection`; withdraws `let_marketing` listing (taking property off portals); restores recurring `nextRentDueDate` schedule and reverses any uninvoiced pro-rata cap; emits `tenancy.notice_withdrawn`                                                                                                                                                                        |
| `notice_served`                                        | **REST:** `POST /api/v1/tenancies/{id}/move-out` / **RPC:** `tenancy.scheduleMoveOut` (or worker at `vacateDate - 30d`)                                              | `ending`                                                       | `status === "notice_served"` and `vacateDate != null`                                                                                                                                                                                                                                                                                                              | Creates `MoveOut` record (`contractEndDate`, `moveOutDate`); books check-out `Inspection` (`Module 9` + `Module 6B`); computes final pro-rata rent demand period capped at `vacateDate` (no demands raised past `vacateDate`); if landlord authorises re-letting, transitions `Property` letting `Listing` to `let_marketing` (`Module 2`) with `occupantType = "tenants"` and `occupantNoticeRequiredHours = 24`; emits `tenancy.ending` and optional `listing.status_changed` |
| `ending`                                               | **REST:** `POST /api/v1/tenancies/{id}/holdover` / **RPC:** `tenancy.markHoldover` (or worker alert at `vacateDate + 1d`)                                            | `holdover_possession`                                          | `today > vacateDate` and vacant possession / keys not returned                                                                                                                                                                                                                                                                                                     | Pauses standard `rent_demand` generation (preventing accidental notice waiver); enables `mesne_profits` billing mode (`Module 13`); flags conflict alert on any incoming `let_agreed` application / `open` tenancy on `propertyId`; creates legal possession tracker (`claimType: n5b                                                                                                                                                                                           | n5`, `possessionOrderDate`, `evictionDate`); emits `tenancy.holdover_started` |
| `ending` or `holdover_possession`                      | **REST:** `POST /api/v1/tenancies/{id}/checkout` / **RPC:** `tenancy.completeCheckOut` (bundles `inspection.complete`, `tenancy.recordMeterReading`, `keys.checkin`) | `check_out_completed`                                          | Actual `vacatedAt` recorded; check-out `Inspection` completed (or explicit landlord waiver on `let_only`); closing meter readings captured (`gas`/`electric`/`water` as applicable) or marked inaccessible with reason; all `KeySet` items checked in or marked lost                                                                                               | Stops recurring rent schedule (`nextRentDueDate = null`); freezes final rent accrual at `vacatedAt`; generates **Void Utility & Council Tax Handover Pack**; transitions `Property` listing from `let_marketing` to `available` (if re-letting) and sets `occupantType = "vacant"`; schedules void insurance inspections if unoccupied `> 30 days`; emits `inspection.completed` and `tenancy.checkout_completed`                                                               |
| `check_out_completed`                                  | **REST:** `POST /api/v1/tenancies/{id}/deposit/settlement` / **RPC:** `tenancy.proposeDepositSettlement`                                                             | `deposit_settlement` (`DepositAgreed` or `DeductionsProposed`) | `status === "check_out_completed"`; if `depositPence === 0`, immediately advances to `DepositReleased`                                                                                                                                                                                                                                                             | Links check-out report, photos, quotes/invoices (`Module 10`), and arrears snapshot (`Module 13`); builds itemised deduction breakdown (capped at `depositPence` for deposit claim); notifies tenant with review link; if £0 deductions, enters `DepositAgreed` and sets `depositReleaseDueAt = now + 10 calendar days`; emits `deposit.settlement_proposed`                                                                                                                    |
| `deposit_settlement` (`DeductionsProposed`)            | **REST:** `POST /api/v1/tenancies/{id}/deposit/agree` or `POST .../deposit/dispute` / **RPC:** `tenancy.recordDepositResponse`                                       | `deposit_settlement` (`DepositAgreed` or `AdrDispute`)         | Tenant confirms agreement (with audit timestamp) OR either party escalates disputed tranche to TDP ADR within scheme window                                                                                                                                                                                                                                        | On agreement: sets `depositReleaseDueAt = agreedAt + 10 calendar days`. On ADR dispute: immediately queues undisputed tranche for release (`<= 10 calendar days`), locks disputed tranche (transferring insured disputed funds to TDP scheme stakeholding account via `Module 13`), compiles evidence pack (`Module 14`); emits `deposit.agreed` or `deposit.dispute_opened`                                                                                                    |
| `deposit_settlement` (`DepositAgreed` or `AdrDispute`) | **REST:** `POST /api/v1/accounts/deposits/release` / **RPC:** `accounts.releaseDeposit`                                                                              | `deposit_settlement` (`DepositReleased`)                       | Agreement timestamp or final TDP ADR award document recorded; `Idempotency-Key` present; release amounts sum exactly to `depositPence`                                                                                                                                                                                                                             | Posts balanced double-entry journals (`Module 13`): clears `deposit_held`, disburses tenant refund from `deposit_account` / records custodial TDP release, credits agreed/awarded deductions to `tenant_receivable` (arrears) or `landlord_payable` (dilapidations/cleaning); sets `depositReleasedAt`; emits `deposit.released`                                                                                                                                                |
| `deposit_settlement` (`DepositReleased`)               | **REST:** `POST /api/v1/tenancies/{id}/terminate` / **RPC:** `tenancy.terminate`                                                                                     | `terminated`                                                   | Passes **100% of Zero-Balance Termination Guard** (Diagram B): `tenantBalancePence === 0`, `unallocatedTenantReceiptsPence === 0`, `agentHeldDepositPence === 0`, `landlordBalancePence === 0`, `landlordUnstatedClearedFundsPence === 0`, `retainedFloatPence === 0`, zero draft statements or unposted recharges                                                 | Sets `status = "terminated"`, `terminatedAt = now`; clears `nextRentDueDate`, `nextStatementDueDate`, `nextPayLandlordDueDate`; locks all billing creation endpoints on this tenancy (`412` on any new demand or invoice); flips derived `Party` tenant role from `current` to `previous`; switches tenant portal to read-only historical archive; emits `tenancy.terminated`                                                                                                   |

---

## 4. Mid-Tenancy Events & Check-Out Procedures

### 4.1 Mid-Tenancy Change of Sharer

Mid-tenancy occupier changes occur frequently in joint ASTs and HMOs. Proply treats a sharer swap as a controlled sub-workflow rather than an unguarded party-table edit.

#### 1. Lead Tenant Reassignment Guard (Hard Invariant)

- Every active tenancy MUST have exactly one active `lead_tenant` (`movedOutDate == null`).
- Attempting to delete or set `movedOutDate` on the current `lead_tenant` via `PUT /api/v1/tenancies/{id}/parties` fails with `412 PreconditionFailed` (`code: "LEAD_TENANT_REASSIGNMENT_REQUIRED"`).
- Reassigning `lead_tenant` validates that the target `partyId` is an existing active `tenant` row on the same tenancy (`movedOutDate == null`). Setting `lead_tenant` to `null`, a `guarantor`, a `permitted_occupier`, or an unrelated `Party` is rejected with `422 ValidationError`.
- Invoice emails, standing-order payment search (`tenantBankReference`), and primary notice addressing immediately inherit the new `lead_tenant` upon commit while preserving historical audit attribution on prior invoices.

#### 2. Incoming Tenant Referencing, Right to Rent & Affordability

- Before committing a swap, the incoming `Person` must complete:
  - **Right to Rent (`Module 3` `Verification`):** Mandatory `status === "passed"` (passport, biometric residence permit, or Home Office online share code). Time-limited visas populate `expiresAt`, enrolling the incoming sharer in automated follow-up sweeps.
  - **Referencing & Affordability (`Module 8`):** Credit, employer, and previous landlord checks recalculated against the household rent share (`rentPence / activeTenantCount`), plus guarantor onboarding if affordability fails.
  - **HMO Occupancy Check (`Module 11`):** Where `hmo_licence` applies, the incoming headcount cannot exceed the licensed maximum number of occupiers or households (`412 PreconditionFailed`, `code: "HMO_OCCUPANCY_LIMIT_EXCEEDED"`).

#### 3. Legal Instrument & Tenant Fees Act Cap

- **Deed of Assignment (default for mid-fixed-term swaps):** Preserves the existing `TenancyTerm`, `originalTermStartDate`, and `endDate`; executed via Module 14 `EsignEnvelope` signed by landlord, outgoing tenant, all remaining co-tenants, incoming tenant, and any affected guarantor.
- **Surrender & Re-Grant (when rent, term, or entire household changes):** Closes the prior term and opens a new `TenancyTerm`, triggering full re-service of statutory move-in documents (`gas_safety_cp12`, `electrical_eicr`, `epc`, `how_to_rent`) and fresh TDP protection.
- **Variation Fee Cap:** Under the Tenant Fees Act 2019 (applicable to ASTs and HMOs in England; exempt for `company_let`), any tenant-paid assignment fee is capped at **`£50.00` inc. VAT** (`5000` pence). Higher charges require explicit `reasonableCostEvidenceDocumentId` and manager approval.

#### 4. Deposit Settlement & Prescribed Information Re-Service

- In joint ASTs, the incoming sharer typically reimburses the outgoing sharer's deposit share directly outside the client bank account, or through the custodial TDP scheme's change-of-tenant workflow. Proply records `depositShareTransferConfirmedAt` and updates the named tenants in the TDP register.
- **Mandatory PI Re-Service:** Whenever the tenant roster changes, Proply generates an updated Prescribed Information certificate (`deposit_prescribed_info`) naming the current tenants and relevant third-party payer, resets the `30-day` statutory clock (`piRedeliveryDueAt = swapCompletedAt + 30 days`), and marks `prescribedInfoServedAt` once delivered to all active tenants. Failure to complete PI re-service automatically trips the Section 21 Blocker Gate.
- Historical `tenancy_parties` rows are **never hard-deleted**; the outgoing tenant receives `movedOutDate`, their resident portal access is revoked (`portal.revokeAccess`), and the incoming tenant receives a fresh portal invite (`portal.inviteResident`).

---

### 4.2 Fixed-Term Renewals, Section 13 Rent Reviews & Periodic Rollovers

- **Strict Calendar Math:** Fixed-term end dates compute as `startDate + termMonths - 1 day` clamped to valid month-end dates (e.g. `2026-01-31 + 1 month` clamps to `2026-02-28`, never overflowing into March). Invalid dates like `2026-02-31` are rejected with `422 ValidationError`.
- **Immutable `originalTermStartDate`:** Every renewal, Section 13 uplift, or periodic rollover appends a new `TenancyTerm` row linked to the same `Tenancy`. `Tenancy.originalTermStartDate` never mutates, preserving the statutory 4-month Section 21 bar and total length-of-occupation history.
- **Deposit Cap Re-Check on Rent Change:**
  - If rent decreases on renewal so existing `depositPence` now exceeds `5 weeks` (or `6 weeks` if `>= £50,000/yr`), Proply flags a **Mandatory Excess Deposit Refund** task so the landlord remains compliant with the Tenant Fees Act 2019.
  - If rent increases, any landlord-requested deposit top-up is validated against the new `5/6 week` cap, invoiced via `deposit_invoice`, remitted to the TDP scheme within `30 days`, and followed by PI re-service.
- **Billing Continuity:** Updating rent via renewal or Section 13 applies strictly to demands whose period begins on or after `newTerm.startDate`. Already-posted invoices are never silently edited. If a mid-period effective date is agreed, Proply splits the transition cycle into two explicit pro-rata lines (`oldRate` up to `effectiveDate - 1 day`, `newRate` from `effectiveDate` to period end) using exact integer-pence daily proration (`roundHalfUp(annualRentPence * days / daysInYear)`).

---

### 4.3 Check-Out Inspection, Meter Readings, Keys & Re-Letting (`let_marketing`)

#### 1. Early Re-Letting During Notice (`let_marketing`)

- Once notice is confirmed (`notice_served` or `ending`), the landlord may authorise re-marketing on the permanent `Property` (`Module 2`) without waiting for check-out:
  - Updates or creates the letting `Listing` with `listingStatus = "let_marketing"`, `availableFrom = vacateDate + turnaroundDays`, `occupantType = "tenants"`, and `occupantNoticeRequiredHours = 24`.
  - Every viewing booked in `Module 6A` automatically binds `tenancyId` so sitting tenants receive statutory 24-hour entry notice (`viewing.occupant_notice_sent`) and confirm access before keys are checked out.
  - Accepting a new applicant during notice moves the listing to `let_agreed` and creates a separate `open` replacement `Tenancy` whose `startDate` must be `> currentTenancy.vacateDate` (enforced overlap guard).

#### 2. Check-Out Inspection vs Check-In Inventory

- Check-out `Inspection` (`inspectionType = "check_out"`, `Module 9`) pairs directly against the signed move-in inventory (`inspectionType = "check_in"`) and the property's `PropertyRoom` and `Asset` records (`Module 2`).
- Each recorded defect captures:
  - `roomId` / `assetId`, side-by-side check-in vs check-out condition notes, and timestamped photo evidence (`Module 14`).
  - `liabilityAssessment`: `fair_wear_and_tear` (non-claimable), `tenant_damage`, `cleaning_shortfall`, `missing_item`, or `landlord_maintenance`.
  - **Betterment / Apportionment Inputs:** `assetAgeMonths`, `expectedLifespanMonths`, and `replacementCostPence` so claimable deduction amounts respect TDP adjudication betterment formulas (`claimable = replacementCost * remainingLifespan / expectedLifespan`).
- Any required remedial works spawn linked void maintenance issues in `Module 10` (`tenancyId = null` once vacant, referencing `moveOutId` for quote/invoice evidence).

#### 3. Closing Meter Readings & Key Set Check-In

- **Closing Meter Readings (`POST /api/v1/tenancies/{id}/meter-readings`):** Captures `readingStage = "move_out"` entries for every applicable utility (`gas`, `electric`, `electric_night`, `water`), including meter serial number, MPAN/MPRN where known, numeric reading, `readingTakenAt`, and meter photo upload.
- **Key Set Check-In (`POST /api/v1/keys/{id}/checkin`):** Reconciles every key set issued to the tenancy (front door, rear door, communal entry fob, window keys, mailbox, garage) against Module 2 `KeySet` custody records. Unreturned keys are marked `lost`, automatically prompting a locksmith work order (`Module 10`) and an itemised key-replacement deduction line.
- **Forwarding Address:** Captures `forwarding_address` via `PartyRelationship` (`Module 3`) for statutory deposit notices, final rent statements, and utility/council tax handovers.

---

### 4.4 Deposit Settlement, Statutory 10-Day Release & TDP ADR Adjudication

#### 1. Proposed Deductions & Evidence Bundle

Landlord claims are assembled into a structured `DepositSettlement` record containing typed line items (`arrears`, `cleaning`, `dilapidations`, `missing_keys`, `gardening`, `utility_recharge`, `other`), each backed by either a `Module 13` unpaid ledger reference, a `Module 10` contractor quote/invoice, or a `Module 9` check-out inspection defect.

- The total claimed from the deposit is capped at `depositPence`.
- Any shortfall above `depositPence` remains as an unpaid receivable on the tenant subledger (handled under Section 5.3).

#### 2. Tenant Agreement vs TDP ADR Dispute

- **Full Agreement (`DepositAgreed`):** Tenant accepts proposed deductions (or landlord confirms `£0.00` deductions) via the resident portal or tokenized link. Records signed/timestamped consent (`tenantAgreedAt`).
- **Negotiation Loop:** Tenant may accept some lines and counter others; accepted sums become **undisputed** immediately.
- **TDP ADR Dispute (`AdrDispute`):** If agreement is not reached, either party raises a formal dispute with the registered TDP scheme (`dps`, `tds`, `mydeposits`, `safedeposits_scotland`, `lps_scotland`, `mydeposits_scotland`) within the scheme's submission window (typically `3 months` from tenancy end).
  - **Undisputed Tranche Rule:** Undisputed funds MUST be released immediately (never held hostage pending ADR).
  - **Evidence Pack Compilation (`Module 14`):** One-click export bundles the signed AST, check-in inventory, routine inspection reports, check-out report with timestamped photos, arrears ledger statement, contractor quotes/invoices, and correspondence log.
  - **Insured Scheme Stakeholding:** For insured schemes (`dps_insured`, `tds_insured`, `mydeposits_insured`), the agency MUST transfer the disputed amount from its `deposit_account` to the TDP scheme's dispute stakeholding account within the scheme's statutory deadline (typically `10 working days` of dispute notification), posting an explicit holding journal (`DR deposit_in_dispute`, `CR deposit_bank`).

#### 3. Statutory 10-Day Release Window

- Once landlord and tenant agree on any amount (full return, agreed deductions, or undisputed tranche), funds MUST be returned within **10 calendar days** (`depositReleaseDueAt = agreedAt + 10 days`).
- `apps/worker` runs a daily SLA sweep alerting property managers and accounts staff at **Day 7** (`warning`) and **Day 9** (`urgent`), and flags SLA breach at **Day 11**.

#### 4. Double-Entry Ledger Settlement (`Module 13`)

Every deposit settlement posts balanced, idempotent journals (`SUM(debitPence) === SUM(creditPence)`):

- **Insured / Agent-Held Deposit (`deposit_held` liability > 0):**
  - Tenant refund portion: `DR deposit_held`, `CR deposit_bank` (outbound BACS to tenant's verified bank account).
  - Agreed/awarded arrears deduction: `DR deposit_held`, `CR tenant_receivable` (auto-allocates oldest unpaid rent/tenant charges, moving collected rent into landlord statement eligibility via `DR deposit_bank`, `CR client_bank` inter-account sweep).
  - Agreed/awarded dilapidations deduction: `DR deposit_held`, `CR landlord_payable` (with cash transfer from `deposit_account` to `client_account` for inclusion on closing `LandlordStatement`).
- **Custodial TDP Deposit (`deposit_held` already cleared at move-in remittance):**
  - Tenant refund portion paid directly by TDP scheme: recorded as confirmed scheme release (`depositReleasedAt`, scheme payout ref) with zero client-bank movement.
  - Agreed/awarded deductions paid by TDP scheme into agency `client_account`: recorded as inbound `bank_payment` (`DR client_bank`, `CR tenant_receivable` for arrears or `CR landlord_payable` for dilapidations), then disbursed on the closing `LandlordStatement`.

---

## 5. Edge Cases & Rollback Rules

### 5.1 Notice Withdrawn or Retracted (`notice_served` or `ending` -> `active`)

Under English law, a validly served notice (whether landlord's Section 21 or tenant's Notice to Quit) cannot be unilaterally rescinded; continuation requires mutual express agreement.

- **Hard Guards:**
  1. Mutual written consent evidence (`mutualConsentDocumentId` or completed dual e-sign confirmation) is mandatory.
  2. `vacatedAt` must still be `null` (cannot withdraw notice after vacant possession has been delivered).
  3. **Replacement Tenancy Conflict Guard:** If an incoming replacement `Tenancy` has already been signed or activated on `propertyId`, notice withdrawal is blocked (`409 ConflictError`, `code: "REPLACEMENT_TENANCY_EXISTS"`) until the conflict is explicitly resolved.
- **Rollback Side Effects:**
  - Status reverts to `active`; `noticeType`, `noticeServedDate`, `deemedServiceDate`, and `vacateDate` are cleared (historical values remain permanently preserved in `AuditEvent` and `NoticeHistory`).
  - Cancels any scheduled `MoveOut` record and check-out `Inspection` (`Module 9` + `Module 6B`).
  - Restores `nextRentDueDate` to the normal recurring cycle. If a shortened final pro-rata rent demand was already posted for the cancelled vacate date, posts a balanced top-up `rent_demand` for the remainder of the rental period (never silently edits a posted invoice).
  - If the `Property` listing was placed in `let_marketing`, automatically takes it off market (`listingStatus = "let"`, `onMarket = false`) and removes portal feeds (`Module 2` & `Module 16`).

### 5.2 Tenant Fails to Vacate on Expiry (Holdover & Possession Proceedings)

If the tenant remains in occupation past `vacateDate`, the landlord cannot forcibly evict or change locks (Protection from Eviction Act 1977 criminal offence).

- **State Transition:** `ending -> holdover_possession` (triggered manually via `POST /api/v1/tenancies/{id}/holdover` or flagged automatically by worker at `vacateDate + 1 day` when no key check-in exists).
- **Anti-Waiver Billing Protection (`Module 13`):**
  - Standard automated `rent_demand` generation is immediately paused so the agency does not inadvertently demand or receipt "rent" in a manner that waives a valid notice or creates a new implied periodic tenancy.
  - Ongoing occupancy sums are billed and receipted strictly as **`mesne_profits`** (use and occupation charges), automatically printing `"Accepted strictly as mesne profits for use and occupation without prejudice to notice and possession proceedings"` on receipts and statements.
- **Downstream Re-Letting Protection:**
  - Any linked `let_agreed` `TenancyApplication` or `open` incoming tenancy on the same `Property` receives an immediate high-priority `HOLDOVER_CONFLICT` alert and blocks incoming move-in activation until vacant possession is confirmed.
- **Possession Tracker:** Records court claim route (`n5b_accelerated` for Section 21, `n5_standard` for Section 8), claim issue date, hearing date, Possession Order date, Warrant of Possession / High Court Writ transfer, and scheduled Bailiff / HCEO eviction date. Legal/court fee invoices post to the landlord subledger (`Module 13`).
- **Resolution:** Once keys are surrendered voluntarily or recovered via bailiff/HCEO, the tenancy transitions `holdover_possession -> check_out_completed` and proceeds normally through deposit settlement and zero-balance termination.

### 5.3 Non-Zero Arrears, Credits & Landlord Balances at Vacate

The **Zero-Balance Termination Guard** strictly refuses `POST /api/v1/tenancies/{id}/terminate` (`412 PreconditionFailed`) while any subledger holds a non-zero penny balance. Silent invoice deletion or balance overwriting is prohibited under ARLA / Propertymark Client Money Protection rules.

| Blocking Condition                                                                          | Sanctioned Remediation Path                                                                                                                                                                                                                | Double-Entry Ledger Treatment (`Module 13`)                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Tenant Arrears > `£0.00` (recoverable from deposit)**                                     | Apply agreed or ADR-awarded deposit deduction against unpaid rent/tenant invoices                                                                                                                                                          | `DR deposit_held` (or `DR client_bank` on custodial payout), `CR tenant_receivable` with explicit `payment_allocations`                                                                                                                                |
| **Tenant Arrears > `£0.00` (unrecoverable, landlord writes off)**                           | Manager approval (`requireRole(["manager", "admin"])`) + landlord written write-off authorisation attached                                                                                                                                 | Post immutable **Bad-Debt Write-Off Credit Journal** (`DR bad_debt_write_off`, `CR tenant_receivable`) bringing tenancy balance to `£0.00`                                                                                                             |
| **Tenant Arrears > `£0.00` (pursued via debt collection / CCJ / Rent Guarantee Insurance)** | Manager approval + **Transfer to Former-Tenant Debt Recovery** (`accounts.transferToDebtRecovery`)                                                                                                                                         | Post balanced reclassification journal (`DR former_tenant_debt_recovery`, `CR tenant_receivable`), spawning an independent `FormerTenantArrearsCase` bound to `Party` + `Landlord` so the tenancy closes at `£0.00` without losing collection tracking |
| **Unallocated Tenant Credit / Overpayment > `£0.00`**                                       | Allocate against any remaining open charge, or refund surplus via BACS to verified tenant bank account                                                                                                                                     | `DR unallocated_tenant_credit`, `CR client_bank` (refund) or `payment_allocation` against invoice                                                                                                                                                      |
| **Agent-Held Deposit > `£0.00` or Open ADR Dispute**                                        | Complete deposit release (`<= 10d` post-agreement) or await binding ADR award execution                                                                                                                                                    | `DR deposit_held`, `CR deposit_bank` / `CR landlord_payable` / `CR tenant_receivable`                                                                                                                                                                  |
| **Landlord Balance != `£0.00`, Unstated Rent > `£0.00`, or Float Retained > `£0.00`**       | Generate & finalize **Closing `LandlordStatement`** (`isClosingStatement = true`, forcing `effectiveMinimumBalancePence = 0`) and disburse net payout via BACS (or collect landlord shortfall invoice if landlord owes agency/contractors) | Final statement locks all receipts, fees, and expenses; payout posts `DR landlord_payable`, `CR client_bank`; landlord shortfall receipt posts `DR client_bank`, `CR landlord_payable`                                                                 |
| **Open Draft Statements or Unposted Contractor Recharges**                                  | Finalize or delete draft statements (`Module 13`); approve, reallocate to landlord, or cancel pending maintenance recharges (`Module 10`)                                                                                                  | All approved liabilities reflected on closing statement prior to termination lock                                                                                                                                                                      |

### 5.4 Void Utility Handover, Abandonment & Death of Sole Tenant

- **Void Utility & Council Tax Handover:**
  - Triggered automatically on `check_out_completed` (`vacatedAt` stamped).
  - Generates a **Void Handover Pack** (PDF + structured JSON payload for optional utility-notification webhooks) containing: property canonical address and UPRN, exact `vacatedAt`, outgoing tenants' names and `forwarding_address`, landlord/agent void billing contact, and closing `gas/electric/water` meter readings with serial numbers and photo links.
  - If a back-to-back replacement tenancy begins on `vacatedAt` or `vacatedAt + 1 day`, utility liability hands over directly to the incoming tenant; otherwise liability transfers to the **Landlord** for the void period.
  - **Void Insurance Watch:** For `fully_managed` properties remaining vacant past the insurer's unoccupied threshold (default `30 days`), `apps/worker` automatically schedules recurring `void` inspections (`Module 9` + `Module 6B`, default every `14 days`) to prevent buildings-insurance invalidation.
- **Suspected Abandonment (Implied Surrender):**
  - Staff cannot mark a tenancy `check_out_completed` solely on non-contact or unpaid rent. Proply requires either a signed Deed of Surrender, a court Possession Order, or an audited **Abandonment Verification Checklist** (utility consumption check, neighbour/guarantor contact log, statutory abandonment warning notice displayed, and manager/legal sign-off) before terminating locks or re-letting.
- **Death of Sole Tenant:**
  - A periodic or fixed-term AST does **not** automatically end on the death of a sole tenant; the tenancy vests in the tenant's estate (personal representatives) or the Public Trustee.
  - Proply flags `tenancy.flags.soleTenantDeceased = true`, pauses automated arrears chasing letters immediately (sensitive handling), and requires either formal written surrender by executors/administrators or statutory Notice to Quit served on the Public Trustee plus copy at the property before progressing to `check_out_completed`.

---

## 6. Contracts, Domain Events & Centralized Configuration

All inputs and transitions are decoded once at the boundary via Effect `Schema` in `packages/contracts` (no untyped `Record<string, unknown>`). All lifecycle thresholds live in one centralized `as const` module (`packages/core/src/tenancy/lifecycle-config.ts`) built from shared time units (`DAY_MS`, `HOUR_MS`):

```ts
export const TENANCY_LIFECYCLE_CONFIG = {
  EXPIRY_PRIMARY_ALERT_DAYS: 90,
  EXPIRY_SECONDARY_ALERT_DAYS: 60,
  MOVEOUT_PREP_WINDOW_DAYS: 30,
  TDP_PROTECTION_DEADLINE_DAYS: 30,
  DEPOSIT_RELEASE_SLA_DAYS: 10,
  DEPOSIT_RELEASE_WARN_DAYS: 7,
  DEPOSIT_RELEASE_URGENT_DAYS: 9,
  SEC21_INITIAL_BAR_MONTHS: 4,
  SEC21_MIN_NOTICE_MONTHS: 2,
  SEC21_POSTAL_SERVICE_WORKING_DAYS: 2,
  SEC13_MIN_INTERVAL_MONTHS: 12,
  SEC13_MIN_NOTICE_MONTHS: 1,
  SEC13_YEARLY_MIN_NOTICE_MONTHS: 6,
  RETALIATORY_EVICTION_LOCK_MONTHS: 6,
  DEPOSIT_CAP_LOW_WEEKS: 5,
  DEPOSIT_CAP_HIGH_WEEKS: 6,
  DEPOSIT_CAP_ANNUAL_RENT_THRESHOLD_PENCE: 5_000_000n,
  TFA_VARIATION_FEE_CAP_PENCE: 5_000n,
  OCCUPANT_VIEWING_NOTICE_HOURS: 24,
  VOID_INSURANCE_THRESHOLD_DAYS: 30,
  VOID_INSPECTION_INTERVAL_DAYS: 14,
} as const
```

### Canonical Domain Events Emitted by Workflow 05

- **Renewals & Rent Reviews:** `tenancy.expiring`, `tenancy.renewal_proposed`, `tenancy.renewed`, `tenancy.rent_review_served`, `tenancy.rent_review_disputed`, `tenancy.rolled_periodic`
- **Occupier Changes:** `tenancy.sharer_swap_started`, `tenancy.parties_updated`, `deposit.pi_served`
- **Notices, Holdover & Move-Out:** `tenancy.notice_served`, `tenancy.notice_withdrawn`, `tenancy.ending`, `tenancy.holdover_started`, `inspection.completed`, `tenancy.checkout_completed`, `listing.status_changed`
- **Deposit Settlement & Termination:** `deposit.settlement_proposed`, `deposit.agreed`, `deposit.dispute_opened`, `deposit.adjudicated`, `deposit.released`, `tenancy.terminated`
