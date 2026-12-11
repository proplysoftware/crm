# Workflow 11 — Monthly Rent Chasing, Arrears Escalation, Payment Plans & Rent Guarantee Claims

Canonical domain, legal, accounting, and API workflow specification for managing the monthly UK residential rent collection cycle, bank-feed-first reconciliation gating, staged arrears escalation, guarantor and landlord briefings, Tenant Fees Act 2019 statutory default interest, Rent Guarantee Insurance (RGI) notification SLAs, payment plan governance, and Renters' Rights Act 2025 Section 8 possession preparation.

This document spans **Modules 6B, 9, 10, 11, 13, 14, 15, and 17** of the [Proply API Blueprint](../api-blueprint.md) and integrates directly with [Workflow 05 (Renewal, Notice & Check-Out)](./05-tenancy-renewal-notice-checkout.md), [Workflow 08 (Client Accounting, E-Sign & Complaints)](./08-client-accounting-esign-complaints.md), and Workflow 12 (Emergency Decant & Rent Abatement). It governs implementation across `packages/contracts`, `packages/core`, `packages/db`, `apps/api`, and `apps/worker`.

---

## 1. Scope & Monthly Chasing Policy Matrix

Workflow 11 governs every active recurring rent billing cycle from pre-due demand issuance (`T-5d`) through bank receipt reconciliation, UK bank-holiday grace buffering, staged credit-control escalation (`Stages 1 to 5`), formal payment plans, statutory holds, Rent Guarantee Insurance (RGI) claims, and handover to legal possession proceedings (`WF-05` Holdover & Notice Service) or post-vacate recovery.

Every automated action in this workflow is strictly gated across three axes:

1. **Management Service Level** (`tenancy.serviceLevel`): `fully_managed`, `rent_collection`, or `let_only`.
2. **Charge Type & Arrears Flags** (`charge.invoiceType`, `charge.excludeFromArrears`, `charge.showInArrearsAfterDays`).
3. **Tenancy Type & Statutory Regime** (`tenancy.tenancyType`): `assured_shorthold` / `assured_periodic`, `hmo` (joint whole-house vs room-by-room), or `company_let` (common-law commercial tenancy).

### 1.1 Service-Level Gating Matrix

| Credit-Control Capability                             | Fully Managed (`fully_managed`)                                                                                | Rent Collection (`rent_collection`)                                                                         | Let Only (`let_only`)                                                                       |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Monthly `rent_demand` Generation**                  | Active (auto-generated at `T-5d` before `nextRentDueDate` with paired management fee `landlord_invoice`)       | Active (auto-generated at `T-5d` before `nextRentDueDate` with paired collection fee `landlord_invoice`)    | **Disabled** (no recurring rent demands; excluded from Rent Demands Due and Arrears queues) |
| **Pre-Due Reminder (`T-5d`)**                         | Active (email and optional SMS reminder with bank reference and live balance)                                  | Active (email and optional SMS reminder with bank reference and live balance)                               | **Disabled**                                                                                |
| **Bank-Feed-First Reconciliation Gate**               | Active (mandatory morning bank feed or manual accounts sign-off before any chase dispatches)                   | Active (mandatory morning bank feed or manual accounts sign-off before any chase dispatches)                | **Disabled** (rent paid directly to landlord; never passes through agency `client_account`) |
| **Automated Staged Arrears Chasing (Stages 1 to 4)**  | Active (full email, SMS, call tasks, guarantor alerts, and landlord briefings)                                 | Active (full email, SMS, call tasks, guarantor alerts, and landlord briefings)                              | **Disabled** (attempts to create an `ArrearsCase` return `412 PreconditionFailed`)          |
| **Payment Plan Negotiation & Breach Monitoring**      | Active (agency negotiates with landlord approval above threshold; automated instalment monitoring)             | Active (agency administers plan on landlord approval; automated instalment monitoring)                      | **Disabled**                                                                                |
| **TFA 2019 Statutory Default Interest (`> 14 days`)** | Active if permitted by AST clause and branch/landlord policy (strictly capped at BoE Base Rate + 3%)           | Active if permitted by AST clause and branch/landlord policy (strictly capped at BoE Base Rate + 3%)        | **Disabled**                                                                                |
| **RGI Insurer Notification & Claim Pack**             | Active when `rent_guarantee_insurance` policy is bound on property/tenancy (tracks strict 14 to 30 day SLA)    | Active when `rent_guarantee_insurance` policy is bound on property/tenancy (tracks strict 14 to 30 day SLA) | **Disabled** (landlord manages any standalone RGI policy directly)                          |
| **Section 8 Notice & Legal Referral (Stage 5)**       | Active on landlord instruction (generates Form 3, live arrears schedule, court bundle, and solicitor referral) | Active on landlord instruction (generates Form 3, live arrears schedule, and solicitor referral)            | Only available as a standalone paid instruction outside automated monthly chasing           |
| **Habitability / Decant Abatement Hold (`WF-12`)**    | Automatically triggered when `Module 10` / `WF-12` activates decant or statutory abatement                     | Triggered manually by manager upon verified landlord/tenant abatement notice                                | **Disabled**                                                                                |

### 1.2 Charge-Type & Arrears Inclusion Gating Matrix

Proply strictly separates **statutory rent arrears** from ancillary recharges and deposits so disputed non-rent invoices never distort Ground 8 statutory thresholds, TFA 2019 interest calculations, or RGI claim eligibility.

| Charge `invoiceType`                          | Included in Automated Monthly Rent Chasing? | Counts Toward Sec 8 Ground 8 (`3m / 13w`) & RGI? | Eligible for TFA 2019 Late Interest (`> 14d`)? | Respects `excludeFromArrears` & `showInArrearsAfterDays`?   | Operational Treatment                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------- | ------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`rent_demand`**                             | **Yes** (primary target)                    | **Yes**                                          | **Yes** (after Day 14 if contractual)          | **Yes** (default `showInArrearsAfterDays = 2` working days) | Drives `ArrearsCase` aging (`arrearsStartedAt`), escalation stages, guarantor demands, RGI SLA clock, and Section 8 arrears schedules.                                                          |
| **`mesne_profits`** (Holdover under WF-05)    | **No automated standard rent chase**        | **No** (post-notice occupancy damages)           | **No**                                         | **Yes**                                                     | Tracked in holdover balance for court claim / deposit offset without issuing "rent" demands that could legally waive a served possession notice.                                                |
| **`tenant_invoice`** (Maintenance Recharge)   | **No** (separate non-rent reminder track)   | **No** (contractual debt, not rent)              | **No** (prohibited under TFA 2019)             | **Yes** (`excludeFromArrears = true` while disputed)        | Disputed tenant recharges (`Module 10`) MUST set `excludeFromArrears = true` until resolved or adjudicated at check-out deposit settlement (`WF-05`). Never triggers rent chasing or Section 8. |
| **`late_interest`** (TFA 2019 Default Fee)    | **No** (accrued alongside principal)        | **No** (interest is not rent under HA 1988)      | **No** (no compound interest on interest)      | **Yes**                                                     | Collected alongside rent arrears or claimed at check-out; strictly excluded from Ground 8 principal calculation and never attracts interest itself.                                             |
| **`deposit_invoice`**                         | **No** (handled in WF-04 pre-move-in gate)  | **No**                                           | **No**                                         | **No** (`excludeFromArrears = true` forced)                 | Unpaid deposits block tenancy activation in `WF-04`; post-move-in renewal top-ups use a dedicated deposit collection task, never rent-arrears escalation.                                       |
| **`landlord_invoice` / `contractor_invoice`** | **No**                                      | **No**                                           | **No**                                         | N/A                                                         | Settled via `LandlordStatement` netting or landlord funds-on-account; never enters tenant arrears.                                                                                              |

### 1.3 UK Legal & Contractual Constraints

Every calculation, fee check, notice period, and statutory hold in `packages/core` enforces UK residential lettings law directly in code:

#### 1. Tenant Fees Act 2019 — Statutory Late-Rent Default Fee Cap (England ASTs & HMOs)

Under **Schedule 1, Paragraph 4 of the Tenant Fees Act 2019**:

- **14-Day Statutory Waiting Threshold:** Default interest on overdue rent may ONLY be charged once a rent payment has been outstanding for **more than 14 calendar days** (`daysOverdue >= 15`, measured from the contractual `dueDate`). No interest may be demanded or posted on Days 1 to 14. Once Day 15 is reached, interest may accrue back to the date the payment fell due (if expressly drafted in the signed AST) or prospectively per the AST clause (`tenancy.lateInterestBasis`: `from_due_date` vs `from_day_15`).
- **Strict Interest Rate Cap (`BoE Base Rate + 3%`):**
  - Maximum permissible annual simple interest rate = `boeBaseRateBps + 300` (where `300 bps = 3.00%`).
  - Daily interest formula using exact integer arithmetic (zero floating-point math):
    `dailyInterestPence = floor((unpaidRentPrincipalPence * (boeBaseRateBps + 300)) / (10_000 * daysInYear))`
    (accumulated across exact days at each historical Bank of England base rate band stored in `boe_base_rates`, rounded down to ensure the statutory cap is never exceeded by even 1 penny).
  - Simple interest ONLY on unpaid `rent_demand` principal; never compounds on prior interest charges and never applies to `tenant_invoice` recharges.
- **Hard Ban on Fixed Admin / Letter Chasing Fees:** Charging any fixed "late rent admin fee", "reminder letter fee", or "arrears chase fee" on an HA 1988 residential tenancy (`assured_shorthold`, `assured_periodic`, `hmo`) is an unlawful prohibited payment under the Tenant Fees Act 2019 (exposing the agency/landlord to Trading Standards penalties up to £5,000 for a first breach / £30,000 for repeat breaches and blocking statutory notices). Proply strictly rejects any fixed late-rent fee line on residential tenancies with `422 ValidationError` (`code: "TFA_PROHIBITED_LATE_FEE"`). Contractual commercial late fees are permitted exclusively on `company_let` (common-law) tenancies where the Late Payment of Commercial Debts (Interest) Act 1998 or lease terms apply.
- **Contractual Clause Prerequisite:** Even within the statutory cap, Proply blocks posting `late_interest` unless `tenancy.lateInterestClauseEnabled === true` (verified from the signed AST).

#### 2. Rent Guarantee Insurance (RGI) Notification SLA

- Most UK Rent Guarantee Insurance policies (bound in `Module 11` under `rent_guarantee_insurance`) contain strict **conditions precedent** requiring the agent or landlord to notify the insurer of missed rent within **14 to 30 calendar days** of the first unpaid rent due date (commonly `14`, `21`, or `30` days depending on underwriter), accompanied by proof of timely chasing, original referencing pass certificates (`Module 8`), signed AST (`Module 14`), deposit protection proof, and live tenant rent ledger (`Module 13`).
- Missing the notification deadline **voids RGI cover** for the default, exposing the agency to a professional negligence claim and TPO/PRS complaint (`WF-08` Part C).
- Proply automatically binds `rgiPolicy` metadata onto the `ArrearsCase` on creation:
  - `rgiNotifyByDate = oldestUnpaidRentDueDate + rgiPolicy.notificationWindowDays`
  - Fires a standard RGI readiness alert at **Stage 3 (Day 14)**, an urgent escalation task at **`rgiNotifyByDate - 5 days`**, and a critical branch-manager breach escalation at **`rgiNotifyByDate - 2 days`** if `rgiNotifiedAt == null`.
  - Provides one-click **RGI Notification & Claim Pack Export** (`Module 14`) bundling the AST, guarantor deed, referencing pass reports, live rent ledger, and complete Stage 1–3 communication audit log.

#### 3. Renters' Rights Act 2025 — Section 8 Rent Arrears Grounds & Universal Credit Protection

Under the **Renters' Rights Act 2025** reforms to **Housing Act 1988 Schedule 2** (replacing legacy 2-month / 2-week rules for assured periodic tenancies):

| Statutory Ground | Nature        | Renters' Rights Act 2025 Threshold                                                                                                                    | Minimum Notice Period | Proply Automated Pre-Service Guard (`arrears.evaluateSection8Readiness`)                                                                                                        |
| ---------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ground 8**     | **Mandatory** | At least **3 months' rent unpaid** (monthly tenancy) or **13 weeks' rent unpaid** (weekly tenancy) at BOTH notice service date AND court hearing date | **4 weeks (28 days)** | Computes `effectiveGround8ArrearsPence = eligibleRentArrearsPence - verifiedUcPendingPence`; blocks Form 3 Ground 8 if below `3 * monthlyRentPence` (or `13 * weeklyRentPence`) |
| **Ground 10**    | Discretionary | Some rent lawfully due from the tenant is unpaid both on the date notice is served and on the date possession proceedings begin                       | **4 weeks (28 days)** | Requires `eligibleRentArrearsPence > 0n` on `rent_demand` charges (strictly excluding `tenant_invoice` recharges and abated periods)                                            |
| **Ground 11**    | Discretionary | Tenant has **persistently delayed** paying rent which has become lawfully due (even if £0.00 arrears exist on the hearing date)                       | **4 weeks (28 days)** | Verifies objective persistent-lateness history (`latePaymentCountRolling12m >= 3` or documented recurring late payment ledger evidence)                                         |

- **Universal Credit Waiting-Period Protection (Mandatory Statutory Disregard):** Under the Renters' Rights Act 2025, any rent arrears caused **solely** by an unpaid Universal Credit housing-element entitlement awaiting DWP assessment or payment MUST be disregarded when determining whether the mandatory Ground 8 threshold is met. When a tenant has a verified pending UC housing claim (`ucClaimVerifiedAt != null` and `ucPendingAmountPence > 0n`), Proply deducts `ucPendingAmountPence` from the Ground 8 eligibility calculation and blocks premature mandatory Ground 8 notice generation (`412 PreconditionFailed`, `code: "GROUND_8_BLOCKED_UC_PROTECTION"`).
- **Pre-Action Conduct & Quiet Hours:** Automated email and SMS chases execute strictly inside `08:00` to `20:00 Europe/London` on permitted days, never send duplicate reminders on the same calendar day for the same stage, and preserve every delivery receipt and bounce log (`Module 15`) as court-admissible evidence.

---

## 2. Detailed Mermaid Workflow Diagrams

### 2.1 Diagram A — Monthly Rent Cycle & Bank-Feed-First Chasing Engine

```mermaid
flowchart TD
  Start["T-5d Worker: Generate Monthly rent_demand + Paired Management Fee"] --> PreDue["T-5d Pre-Due Reminder (Email + Optional SMS with Bank Ref and Balance)"]
  PreDue --> DueDay["Day 0: Contractual Rent Due Date (Adjust to Next UK Working Day if Weekend or Bank Holiday)"]

  DueDay --> BankGate{"Morning Bank Feed Gate: Client Account Import Completed >= 09:00 London OR Manual Accounts Sign-Off?"}
  BankGate -- "No (Feed Delayed or Unconfirmed)" --> WaitCutoff{"Before 14:00 London Cutoff?"}
  WaitCutoff -- "Yes" --> RetryGate["Defer Daily Chase Sweep and Retry on Next Bank Feed Poll"]
  WaitCutoff -- "No" --> AbortSweep["Abort Automated Chase Today + Alert Accounts Team (Zero False-Chase Guard)"]

  BankGate -- "Yes (Bank Feed Current)" --> AutoMatch["Auto-Match Standing Orders and BACS by Reference, Amount and Tenant Name"]
  AutoMatch --> SuspenseCheck{"Unallocated Suspense Receipt Matches Amount or Tenant Name?"}
  SuspenseCheck -- "Yes (Possible Wrong Reference)" --> SuspenseHold["Hold Tenancy 24h in PendingSuspenseMatch + Urgent Accounts Clerk Task"]
  SuspenseCheck -- "No" --> BalCheck{"Eligible rent_demand Balance == £0.00?"}

  BalCheck -- "Yes (Paid In Full)" --> Cleared["Mark Rent Demand Paid -> Close or Prevent ArrearsCase"]
  BalCheck -- "No (Unpaid or Partial Shortfall)" --> GuardCheck{"Active Hold (Decant Abatement / UC APA / Habitability / Deceased) OR Active PaymentPlan On Track?"}

  GuardCheck -- "Yes" --> SuppressChase["Suppress Automated Chase + Log Guard Evaluation"]
  GuardCheck -- "No" --> GraceBuffer["Days 1 to 2 (Working Days): UK Bank-Holiday Grace Buffer (showInArrearsAfterDays)"]

  GraceBuffer --> StillUnpaid1{"Still Unpaid on Day 3 (Post-Grace)?"}
  StillUnpaid1 -- "No" --> Cleared
  StillUnpaid1 -- "Yes" --> Stage1["Day 3 — Stage 1: Friendly Reminder (Email + SMS to All Liable Tenants)"]

  Stage1 --> StillUnpaid2{"Still Unpaid on Day 7?"}
  StillUnpaid2 -- "No" --> Cleared
  StillUnpaid2 -- "Yes" --> Stage2["Day 7 — Stage 2: Formal Arrears Notice + Negotiator Call Task + Guarantor Early Warning"]

  Stage2 --> StillUnpaid3{"Still Unpaid on Day 14?"}
  StillUnpaid3 -- "No" --> Cleared
  StillUnpaid3 -- "Yes" --> Stage3["Day 14 — Stage 3: Formal Guarantor Demand + Landlord Arrears Briefing + RGI Insurer SLA Alert + Optional TFA Interest Clock (Day 15+, BoE + 3% Cap)"]

  Stage3 --> StillUnpaid4{"Still Unpaid on Days 21 to 28?"}
  StillUnpaid4 -- "No" --> Cleared
  StillUnpaid4 -- "Yes" --> Stage4Branch{"Tenant Engages and Landlord Approves Repayment?"}

  Stage4Branch -- "Yes (Repayment Agreed)" --> PayPlan["Activate PaymentPlan (Current Rent + Arrears Instalment) -> Pause Escalation"]
  PayPlan --> PlanCheck{"Instalment Paid Within 2 Working Days Grace?"}
  PlanCheck -- "Yes" --> PlanProgress{"Total Arrears == £0.00?"}
  PlanProgress -- "Yes" --> Cleared
  PlanProgress -- "No" --> PayPlan
  PlanCheck -- "No (Single Missed Instalment)" --> PlanBreach["Auto-Breach PaymentPlan -> Resume Next Escalation Stage Immediately"]
  PlanBreach --> Stage4Final

  Stage4Branch -- "No Engagement or Plan Declined" --> Stage4Final["Days 21 to 28 — Stage 4: Final Pre-Action Demand Letter (All Tenants + Guarantor + Landlord Instruction Request)"]

  Stage4Final --> StillUnpaid5{"Unresolved into Month 2 to 3?"}
  StillUnpaid5 -- "No" --> Cleared
  StillUnpaid5 -- "Yes" --> Stage5["Month 2 to 3 — Stage 5: Section 8 Form 3 Notice (Ground 8 at 3m or 13w Excl. Verified UC Delay, Grounds 10 and 11, 4w Notice) + RGI Formal Claim + Legal Referral"]
```

### 2.2 Diagram B — `ArrearsCase` & `PaymentPlan` State Machine

```mermaid
stateDiagram-v2
  [*] --> Current: Tenancy activated (Fully Managed or Rent Collection)

  state "Current (Zero Eligible Rent Arrears)" as Current
  state "GraceBuffer (Days 1 to 2 Working Days Post-Due)" as GraceBuffer
  state "Stage1_Reminder (Day 3 Friendly Email and SMS)" as Stage1_Reminder
  state "Stage2_FormalNotice (Day 7 Formal Notice, Call Task and Guarantor Warning)" as Stage2_FormalNotice
  state "Stage3_GuarantorAndRgi (Day 14 Guarantor Demand, Landlord Brief, RGI Alert and TFA Clock)" as Stage3_GuarantorAndRgi
  state "Stage4_FinalDemand (Days 21 to 28 Final Pre-Action Demand)" as Stage4_FinalDemand
  state "Stage5_LegalNotice (Month 2 to 3 Section 8 Form 3, RGI Claim and Legal Referral)" as Stage5_LegalNotice
  state "PossessionProceedings (Court Claim N5, Hearing and Bailiff Handover to WF-05)" as PossessionProceedings

  state "PaymentPlanActive (Escalation Paused While Instalments Paid On Time)" as PaymentPlanActive
  state "PaymentPlanBreached (Single Missed or Short Instalment)" as PaymentPlanBreached
  state "OnHold_DisputeOrHardship (Manager-Audited Pause: UC / Bank Error / Decant / Habitability)" as OnHold_DisputeOrHardship
  state "Cleared (Balance £0.00 Restored)" as Cleared
  state "WrittenOffOrDebtRecovery (Bad-Debt Write-Off or Former-Tenant Recovery)" as WrittenOffOrDebtRecovery

  Current --> GraceBuffer: Unpaid rent_demand past effectiveDueDate (Bank Feed Verified)
  GraceBuffer --> Stage1_Reminder: Still unpaid past GraceBuffer (Day 3)
  Stage1_Reminder --> Stage2_FormalNotice: Still unpaid at Day 7
  Stage2_FormalNotice --> Stage3_GuarantorAndRgi: Still unpaid at Day 14
  Stage3_GuarantorAndRgi --> Stage4_FinalDemand: Still unpaid at Day 21 to 28
  Stage4_FinalDemand --> Stage5_LegalNotice: Landlord instructs Sec 8 or RGI Claim (Month 2 to 3)
  Stage5_LegalNotice --> PossessionProceedings: Notice expires unpaid and N5 court claim issued

  Stage1_Reminder --> PaymentPlanActive: Approved PaymentPlan activated
  Stage2_FormalNotice --> PaymentPlanActive: Approved PaymentPlan activated
  Stage3_GuarantorAndRgi --> PaymentPlanActive: Approved PaymentPlan activated
  Stage4_FinalDemand --> PaymentPlanActive: Approved PaymentPlan activated
  Stage5_LegalNotice --> PaymentPlanActive: Pre-hearing PaymentPlan agreed

  PaymentPlanActive --> PaymentPlanBreached: Single instalment missed or short past 2 working days
  PaymentPlanBreached --> Stage2_FormalNotice: Resume next stage (if entered from Stage 1)
  PaymentPlanBreached --> Stage3_GuarantorAndRgi: Resume next stage (if entered from Stage 2)
  PaymentPlanBreached --> Stage4_FinalDemand: Resume next stage (if entered from Stage 3)
  PaymentPlanBreached --> Stage5_LegalNotice: Resume next stage (if entered from Stage 4 or 5)

  GraceBuffer --> OnHold_DisputeOrHardship: Manager hold or WF-12 Decant or Suspense match hold
  Stage1_Reminder --> OnHold_DisputeOrHardship: Manager hold (UC APA, bank error, habitability, decant)
  Stage2_FormalNotice --> OnHold_DisputeOrHardship: Manager hold (UC APA, bank error, habitability, decant)
  Stage3_GuarantorAndRgi --> OnHold_DisputeOrHardship: Manager hold (UC APA, bank error, habitability, decant)
  Stage4_FinalDemand --> OnHold_DisputeOrHardship: Manager hold (UC APA, bank error, habitability, decant)
  Stage5_LegalNotice --> OnHold_DisputeOrHardship: Manager hold (UC APA or court stay)

  OnHold_DisputeOrHardship --> Stage1_Reminder: Hold lifted or review date expired (resumes aging stage)
  OnHold_DisputeOrHardship --> Stage2_FormalNotice: Hold lifted (aging >= Day 7)
  OnHold_DisputeOrHardship --> Stage3_GuarantorAndRgi: Hold lifted (aging >= Day 14)
  OnHold_DisputeOrHardship --> Stage4_FinalDemand: Hold lifted (aging >= Day 21)
  OnHold_DisputeOrHardship --> Stage5_LegalNotice: Hold lifted (legal stage active)

  GraceBuffer --> Cleared: Full rent allocated (£0.00) or retroactive wrong-ref match
  Stage1_Reminder --> Cleared: Full rent allocated (£0.00)
  Stage2_FormalNotice --> Cleared: Full rent allocated (£0.00)
  Stage3_GuarantorAndRgi --> Cleared: Full rent allocated (£0.00)
  Stage4_FinalDemand --> Cleared: Full rent allocated (£0.00)
  Stage5_LegalNotice --> Cleared: Full arrears cleared prior to court order
  PaymentPlanActive --> Cleared: Final instalment settles balance to £0.00
  OnHold_DisputeOrHardship --> Cleared: Credit note, abatement or receipt settles balance to £0.00

  Stage4_FinalDemand --> WrittenOffOrDebtRecovery: Tenancy vacated and manager writes off or transfers debt
  Stage5_LegalNotice --> WrittenOffOrDebtRecovery: Tenancy vacated and manager writes off or transfers debt
  PossessionProceedings --> WrittenOffOrDebtRecovery: Eviction completed and shortfall written off or pursued

  Cleared --> Current: Case archived and ready for next monthly cycle
  Current --> Stage1_Reminder: Re-opened via dishonoured receipt reversal (accounts.reverseReceipt)
  WrittenOffOrDebtRecovery --> [*]
```

---

## 3. Complete State Transition Table & API Surface

All mutations execute inside atomic PostgreSQL transactions in `packages/core` (`ArrearsService`), acquiring a row lock (`SELECT ... FOR UPDATE`) on `arrears_cases` to serialise concurrent bank-feed receipts against the daily escalation worker. Every transition appends an immutable `AuditEvent` and an outbox `DomainEvent`. Financial postings require `Idempotency-Key`.

### 3.1 ArrearsCase & PaymentPlan State Transition Matrix

| From                                                     | Trigger (REST / RPC / Daily Worker / Bank Feed)                                                                                             | To                         | Hard Guards & Preconditions                                                                                                                                                                                                                                                                                                                                                                                | Side Effects — Automated Comms, Tasks, Guarantor/Landlord/RGI Alerts, TFA Interest Charge, Section 8 Notice, Outbox Events                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Current`                                                | **Worker:** `arrears.dailyEscalationSweep` (after `bankFeed.morningImportGate` passes)                                                      | `GraceBuffer`              | `tenancy.serviceLevel` in `["fully_managed", "rent_collection"]`; `tenancy.status` in `["active", "expiring", "renewing", "notice_served", "ending"]`; `eligibleRentArrearsPence > 0n` where `today > effectiveDueDate` (UK banking-day adjusted); morning bank feed verified; zero fuzzy suspense receipt match                                                                                           | Opens `ArrearsCase` (`arrearsStartedAt = oldestUnpaidRentDueDate`, `rgiNotifyByDate` computed if RGI policy bound); records initial principal snapshot; suppresses external chase during 2-working-day buffer; emits `arrears.case.opened`                                                                                                                                                                                                                                                                                                                  |
| `GraceBuffer`                                            | **Worker:** `arrears.dailyEscalationSweep` (Day 3 / `workingDaysPastEffectiveDue > showInArrearsAfterDays`)                                 | `Stage1_Reminder`          | Morning bank feed gate passed; `eligibleRentArrearsPence > 0n`; no active hold or payment plan; current time within `08:00–20:00 Europe/London`; Stage 1 not yet dispatched for current cycle                                                                                                                                                                                                              | Dispatches **Stage 1 Friendly Reminder** (Email + SMS) to **all liable active tenants** (excluding permitted occupiers and under-18s) with exact pence balance, bank sort code/account, and tenant payment reference; logs delivery records in `Module 15`; emits `arrears.stage.escalated`                                                                                                                                                                                                                                                                 |
| `Stage1_Reminder`                                        | **Worker:** `arrears.dailyEscalationSweep` (Day 7 / `daysOverdue >= 7`) or **REST:** `POST /api/v1/arrears/{id}/escalate`                   | `Stage2_FormalNotice`      | Morning bank feed gate passed; `eligibleRentArrearsPence > 0n`; Stage 1 sent at least `3` days prior (or manual manager override)                                                                                                                                                                                                                                                                          | Merges & dispatches **Stage 2 Formal Arrears Notice** PDF (`Module 14`) via email + SMS to all liable tenants; creates high-priority **Negotiator Arrears Call Task** (`Module 6B`, due within 24h); dispatches **Guarantor Early Warning** email to all active `guarantor` parties; emits `arrears.stage.escalated` and `task.created`                                                                                                                                                                                                                     |
| `Stage2_FormalNotice`                                    | **Worker:** `arrears.dailyEscalationSweep` (Day 14 / `daysOverdue >= 14`) or **REST:** `POST /api/v1/arrears/{id}/escalate`                 | `Stage3_GuarantorAndRgi`   | Morning bank feed gate passed; `eligibleRentArrearsPence > 0n`                                                                                                                                                                                                                                                                                                                                             | Merges & dispatches **Stage 3 Formal Demand** to all liable tenants; dispatches **Formal Guarantor Demand Letter** with live rent statement; sends **Landlord Arrears Briefing** (`Module 15` + Resident/Landlord Portal banner); triggers **RGI Insurer Notification Alert & Task** (tracking `rgiNotifyByDate`); arms **TFA 2019 Statutory Interest Clock** (accrual begins Day 15 if `lateInterestClauseEnabled = true`); emits `arrears.stage.escalated`, `arrears.guarantor.demanded`, `arrears.landlord.briefed`, and optional `rgi.notification.due` |
| `Stage3_GuarantorAndRgi` (or `Stage4`/`Stage5`)          | **Worker:** `arrears.tfaInterestSweep` (daily at `daysOverdue >= 15`) or **REST:** `POST /api/v1/arrears/{id}/interest/accrue`              | _(same stage)_             | `daysOverdue >= 15` (strictly `> 14` days overdue per TFA 2019); `tenancy.lateInterestClauseEnabled === true`; `eligibleRentArrearsPence > 0n`; not in `OnHold_DisputeOrHardship`; rate strictly `<= boeBaseRateBps + 300`                                                                                                                                                                                 | Calculates daily simple interest on remaining unpaid `rent_demand` principal only using `boe_base_rates`; posts balanced `late_interest` `Charge` (`Module 13`, `Dr tenant_receivable / Cr landlord_payable`, exempt from VAT); emits `arrears.interest.accrued` and `accounts.charge.created`                                                                                                                                                                                                                                                              |
| `Stage3_GuarantorAndRgi` (or `Stage4`)                   | **REST:** `POST /api/v1/arrears/{id}/rgi/notify` / **RPC:** `arrears.recordRgiNotification`                                                 | _(same stage)_             | Tenancy has active `rent_guarantee_insurance` policy (`Module 11`); `rgiNotifiedAt == null`                                                                                                                                                                                                                                                                                                                | Compiles **RGI Notification Pack** (AST, referencing pass, deposit cert, ledger statement, chase audit log); stamps `rgiNotifiedAt`, `rgiInsurerReference`; clears RGI SLA breach timer; emits `rgi.insurer.notified`                                                                                                                                                                                                                                                                                                                                       |
| `Stage3_GuarantorAndRgi`                                 | **Worker:** `arrears.dailyEscalationSweep` (Days 21–28 / `daysOverdue >= 21`) or **REST:** `POST /api/v1/arrears/{id}/escalate`             | `Stage4_FinalDemand`       | Morning bank feed gate passed; `eligibleRentArrearsPence > 0n`; no active `PaymentPlan`                                                                                                                                                                                                                                                                                                                    | Merges & dispatches **Stage 4 Final Pre-Action Demand Letter** (`Module 14`) via email + recorded post task to all liable tenants and guarantors, warning of Section 8 possession proceedings and RGI claim; sends formal **Landlord Legal Instruction Request**; creates Branch Manager review task; emits `arrears.stage.escalated`                                                                                                                                                                                                                       |
| `Stage1` to `Stage5`                                     | **REST:** `POST /api/v1/arrears/{id}/payment-plans` / **RPC:** `arrears.createPaymentPlan`                                                  | `PaymentPlanActive`        | `requireRole(["negotiator", "property_manager", "accounts", "manager", "admin"])`; landlord written approval recorded (`landlordApprovedAt != null`); every scheduled instalment covers `ongoingRentPence + arrearsInstalmentPence` (`arrearsInstalmentPence > 0`); total plan length `<= ARREARS_CONFIG.MAX_PAYMENT_PLAN_MONTHS` (or manager override)                                                    | Persists `PaymentPlan` and `PaymentPlanInstalment[]` schedule; records `stageBeforePlan`; pauses automated stage escalation and optional TFA interest accrual (if landlord waived interest during compliance); sends Payment Plan Confirmation (or optional `EsignEnvelope` in `Module 14`) to all liable tenants, guarantor, and landlord; emits `payment_plan.activated`                                                                                                                                                                                  |
| `PaymentPlanActive`                                      | **Bank Feed / Receipt:** `accounts.allocatePayment` satisfies current instalment                                                            | `PaymentPlanActive`        | Allocated payment covers `instalment.expectedTotalPence` on or before `instalmentDueDate + PAYMENT_PLAN_GRACE_WORKING_DAYS` (`2` working days) and `eligibleRentArrearsPence > 0n`                                                                                                                                                                                                                         | Marks instalment `paid`; sends positive confirmation receipt to tenant and landlord progress note; keeps escalation paused; emits `payment_plan.instalment_paid`                                                                                                                                                                                                                                                                                                                                                                                            |
| `PaymentPlanActive`                                      | **Worker:** `arrears.paymentPlanMonitorSweep` (instalment unpaid past `2` working days grace) or partial shortfall                          | `PaymentPlanBreached`      | Morning bank feed gate passed; `today > nextUkWorkingDay(instalmentDueDate) + 2 working days` and `instalment.paidPence < instalment.expectedTotalPence`; no pending suspense match                                                                                                                                                                                                                        | Marks `PaymentPlan.status = "breached"` and instalment `missed`; notifies all liable tenants, guarantor, and landlord of immediate breach; creates urgent Negotiator + Manager task; emits `payment_plan.breached`                                                                                                                                                                                                                                                                                                                                          |
| `PaymentPlanBreached`                                    | **Worker:** immediate chained transition inside `arrears.paymentPlanMonitorSweep` (or manual confirm)                                       | `Stage2` to `Stage5`       | Computes `targetStage = max(nextStage(stageBeforePlan), stageForCurrentAging(daysOverdue))`                                                                                                                                                                                                                                                                                                                | Immediately resumes arrears escalation at the next stage without resetting aging clock; re-enables TFA statutory interest accrual if applicable; dispatches breached-plan escalation notice; emits `arrears.stage.escalated`                                                                                                                                                                                                                                                                                                                                |
| `GraceBuffer` to `Stage5`                                | **REST:** `POST /api/v1/arrears/{id}/hold` / **RPC:** `arrears.placeHold` or **Event:** `tenancy.rent_abatement.activated` (`WF-12`)        | `OnHold_DisputeOrHardship` | Manual hold requires `requireRole(["manager", "admin"])`, non-empty `holdReason` (`uc_waiting_period`, `uc_apa_active`, `bank_error_investigation`, `habitability_dispute`, `decant_rent_abatement`, `sole_tenant_deceased`, `pending_suspense_match`), supporting note/document, and mandatory `holdReviewDate` (`<= 30 days` except active decant/APA/deceased)                                          | Pauses automated chasing and TFA interest accrual; pins visible StickyNote (`Module 15`) on tenancy and arrears case; creates calendar review task on `holdReviewDate`; if `uc_waiting_period`, records `ucPendingAmountPence` for Ground 8 safeguard; emits `arrears.case.placed_on_hold`                                                                                                                                                                                                                                                                  |
| `OnHold_DisputeOrHardship`                               | **REST:** `POST /api/v1/arrears/{id}/release-hold` / **RPC:** `arrears.releaseHold` or **Worker:** `holdReviewDate` expired without renewal | `Stage1` to `Stage5`       | `eligibleRentArrearsPence > 0n`; decant/abatement ended or manager confirms hold lifted                                                                                                                                                                                                                                                                                                                    | Clears hold flags and StickyNote; recomputes active stage from remaining non-abated arrears aging (`daysOverdue`); resumes automated sweeps on next verified bank-feed cycle; emits `arrears.case.hold_released`                                                                                                                                                                                                                                                                                                                                            |
| `Stage4_FinalDemand` (or `Stage3` on Ground 11)          | **REST:** `POST /api/v1/arrears/{id}/section-8` / **RPC:** `arrears.issueSection8` (delegating to `tenancy.serveNotice` in `WF-05`)         | `Stage5_LegalNotice`       | Landlord written instruction attached; passes **Renters' Rights Act 2025 Ground Guard**: for Ground 8, `effectiveGround8ArrearsPence >= 3 * monthlyRentPence` (or `13 * weeklyRentPence`) excluding verified `ucPendingAmountPence`; for Ground 10, `eligibleRentArrearsPence > 0n`; for Ground 11, persistent late payment history present; `noticeExpiryDate >= deemedServiceDate + 28 days` (`4 weeks`) | Merges statutory **Section 8 Form 3** PDF (`Module 14`) with live itemised arrears schedule (`Module 13`); serves all liable tenants with certificate of service; updates `Tenancy` status to `notice_served` (`WF-05`); triggers formal **RGI Claim Submission** (if RGI policy active) and prepares **Solicitor Legal Referral Pack**; emits `tenancy.notice_served`, `arrears.legal.notice_served`, and optional `rgi.claim.submitted`                                                                                                                   |
| `Stage5_LegalNotice`                                     | **REST:** `POST /api/v1/arrears/{id}/possession` / **RPC:** `arrears.openPossessionProceedings`                                             | `PossessionProceedings`    | `today > section8ExpiryDate`; tenant remains in occupation with unpaid arrears; solicitor instructed (`Module 7` shared `SolicitorFirm` directory)                                                                                                                                                                                                                                                         | Transitions `Tenancy` to `holdover_possession` (`WF-05` Section 5.2, switching ongoing billing to `mesne_profits` to prevent notice waiver); opens N5 Court Possession Tracker (claim issue, hearing date, order, bailiff); snapshots court-ready arrears bundle; emits `arrears.possession.opened`                                                                                                                                                                                                                                                         |
| `GraceBuffer` to `Stage5`, `PaymentPlanActive`, `OnHold` | **Bank Feed / Receipt:** `accounts.allocatePayment` or **Credit Note / Abatement** reduces `eligibleRentArrearsPence` to `0n`               | `Cleared`                  | `eligibleRentArrearsPence === 0n` (verified inside atomic allocation transaction)                                                                                                                                                                                                                                                                                                                          | Closes active `ArrearsCase` (`clearedAt = now`); completes active `PaymentPlan` if present; cancels any unsent scheduled chase jobs; if retroactive wrong-ref match dated `<= effectiveDueDate + grace`, reverses unearned TFA interest and decrements `latePaymentCountRolling12m`; notifies landlord & tenant; emits `arrears.case.cleared`                                                                                                                                                                                                               |
| `Cleared`                                                | **Worker:** immediate post-clear archival or next billing cycle                                                                             | `Current`                  | `eligibleRentArrearsPence === 0n`                                                                                                                                                                                                                                                                                                                                                                          | Returns tenancy credit-control state to `Current` while preserving immutable case history for Ground 11 persistent-lateness tracking (`latePaymentCountRolling12m`)                                                                                                                                                                                                                                                                                                                                                                                         |
| `Current` or `Cleared`                                   | **REST:** `POST /api/v1/accounts/receipts/{id}/reverse` / **RPC:** `accounts.reverseReceipt` (bounced DD / dishonoured payment)             | `Stage1` to `Stage5`       | Reversed receipt had allocations to a `rent_demand` whose `effectiveDueDate` is now in the past (`eligibleRentArrearsPence > 0n`)                                                                                                                                                                                                                                                                          | Re-opens or spawns `ArrearsCase` preserving original `dueDate` aging; posts mirrored reversal journal (`WF-08` Part A.2 #9); immediately creates urgent Accounts + Negotiator alert task; recalculates `rgiNotifyByDate`; emits `accounts.receipt.reversed` and `arrears.case.reopened`                                                                                                                                                                                                                                                                     |
| `Stage4`, `Stage5`, or `PossessionProceedings`           | **REST:** `POST /api/v1/arrears/{id}/write-off` or `.../transfer-debt-recovery` (linked to `WF-05` Zero-Balance Termination Guard)          | `WrittenOffOrDebtRecovery` | Tenancy vacated (`check_out_completed` / `deposit_settlement`); `requireRole(["manager", "admin"])`; landlord written authorisation attached; deposit deductions already settled; `Idempotency-Key` present                                                                                                                                                                                                | Posts balanced journal (`Dr bad_debt_write_off / Cr tenant_receivable` OR `Dr former_tenant_debt_recovery / Cr tenant_receivable` spawning `FormerTenantArrearsCase`); brings active tenancy balance to `£0.00` to satisfy `WF-05` Termination Guard; emits `arrears.case.written_off` or `arrears.case.transferred_to_recovery`                                                                                                                                                                                                                            |

### 3.2 Arrears REST & RPC Endpoint Map

All endpoints enforce `requireSession`, `requireBranchAccess`, and role policies in `packages/core`, using Effect `Schema` validation at the boundary (`packages/contracts`).

| REST Endpoint                                                                       | RPC Procedure                                                | Purpose                                                                                              |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `GET /api/v1/arrears` / `GET /api/v1/arrears/{id}`                                  | `arrears.listCases`, `arrears.getCase`                       | Live arrears worklist with aging buckets (`0-7`, `8-14`, `15-30`, `31-60`, `60+`), RGI SLA & stage   |
| `POST /api/v1/arrears/{id}/escalate`                                                | `arrears.escalateStage`                                      | Manual stage advancement or immediate dispatch of formal notice with full audit                      |
| `POST /api/v1/arrears/{id}/hold` / `POST /api/v1/arrears/{id}/release-hold`         | `arrears.placeHold`, `arrears.releaseHold`                   | Manager-audited pause (UC APA, bank error, habitability, decant) and release                         |
| `GET, POST /api/v1/arrears/{id}/payment-plans` / `PATCH .../payment-plans/{planId}` | `arrears.createPaymentPlan`, `arrears.updatePaymentPlan`     | Create landlord-approved repayment schedule (`ongoingRent + arrearsInstalment`)                      |
| `POST /api/v1/arrears/{id}/interest/accrue` / `POST .../interest/waive`             | `arrears.accrueTfaInterest`, `arrears.waiveTfaInterest`      | Calculate/post TFA 2019 statutory interest (`> 14d`, `BoE + 3%` cap) or post mirrored waiver credit  |
| `POST /api/v1/arrears/{id}/rgi/notify` / `POST /api/v1/arrears/{id}/rgi/claim`      | `arrears.recordRgiNotification`, `arrears.submitRgiClaim`    | Record insurer notification within 14–30d SLA, export claim pack, and record RGI indemnity payouts   |
| `GET /api/v1/arrears/{id}/section-8-readiness` / `POST .../section-8`               | `arrears.evaluateSection8Readiness`, `arrears.issueSection8` | Evaluate RRA 2025 Ground 8 (`3m/13w` excl. UC delay) / 10 / 11 and serve Form 3 with 4 weeks' notice |
| `POST /api/v1/arrears/{id}/possession`                                              | `arrears.openPossessionProceedings`                          | Hand off expired Section 8 case to `WF-05` Holdover (`mesne_profits`) and N5 court tracker           |
| `POST /api/v1/arrears/{id}/write-off` / `POST .../transfer-debt-recovery`           | `arrears.writeOffArrears`, `arrears.transferToDebtRecovery`  | Post balanced settlement journal for vacated tenancies to satisfy `WF-05` zero-balance termination   |
| `POST /api/v1/accounts/bank-feeds/{bankAccountId}/confirm-cleared`                  | `accounts.confirmMorningBankFeed`                            | Manual accounts sign-off satisfying the Zero False-Chase gate when Open Banking feed is unavailable  |
| `GET, POST /api/v1/accounts/boe-base-rates`                                         | `accounts.listBoeBaseRates`, `accounts.recordBoeBaseRate`    | Manage effective-dated Bank of England Base Rate table driving TFA 2019 interest caps                |

---

## 4. Bank-Feed Matching, Joint-Tenant & Partial-Payment Rules

### 4.1 Zero False-Chase Invariant (Bank-Feed-First Gate)

Sending an arrears threat to a tenant whose standing order already landed in the agency's client account is the single fastest way to damage tenant trust and trigger formal TPO/PRS complaints. Proply enforces a **three-layer Zero False-Chase Invariant** inside `apps/worker` (`arrears.dailyEscalationSweep`):

1. **Layer 1 — Morning Bank Feed Completion Gate:**
   - Before evaluating any `Tenancy` for stage escalation on a given UK working day, the worker queries the `client_account` bound to the tenancy's `LegalEntity`.
   - Escalation proceeds **ONLY IF** one of the following holds:
     - `bankAccount.lastFeedImportedAt >= today 09:00 Europe/London` AND `bankAccount.lastFeedStatus === "succeeded"` (automated Open Banking / SFTP / MT940 / CSV bank statement ingestion), **OR**
     - An `accounts`, `manager`, or `admin` user explicitly recorded `manualMorningCheckConfirmedAt >= today 09:00 Europe/London` via `accounts.confirmMorningBankFeed`.
   - If neither gate is satisfied by `ARREARS_CONFIG.CHASE_CUTOFF_HOUR_LONDON` (`14:00 Europe/London`), the worker **aborts automated chasing for that `LegalEntity` for the day**, writes an audit log (`arrears.sweep.aborted_stale_bank_feed`), and alerts the Accounts Manager. It NEVER guesses that rent is unpaid.

2. **Layer 2 — Deterministic Auto-Matching Before Chasing:**
   - Every inbound `bank_payments` row imported into `client_account` runs through `BankFeedMatcher` before the chase sweep runs:
     - **Tier 1 (Exact Match — Auto-Allocates):** Exact match on `tenancy.tenantBankReference` (normalised alphanumeric) AND `amountPence === unpaidRentDemand.balancePence` (or exact match on standing-order payer fingerprint `sortCode + accountNumber + reference`). Auto-posts allocation (`Dr suspense / Cr tenant_receivable`), marking the demand `paid`.
     - **Tier 2 (Reference Match, Different Amount — Auto-Allocates Partial or Surplus):** Exact match on `tenancy.tenantBankReference`, different amount. Allocates oldest-first per Section 4.3; leaves overpayment in `suspense (unallocated_receipt)` and flags accounts review.
     - **Tier 3 (Fuzzy Candidate Match — Holds Chasing):** No exact bank reference, but an unallocated `suspense` receipt arrived within the last `5` working days whose `amountPence === unpaidRentDemand.balancePence` OR whose narrative contains a liable tenant's surname or property house number/postcode.

3. **Layer 3 — Suspense-Match Chase Suppression:**
   - If Layer 2 detects any Tier 3 fuzzy candidate in `suspense`, the chase worker **blocks external tenant communications**, places the case in a 24-hour `OnHold_DisputeOrHardship` (`holdReason = "pending_suspense_match"`), and assigns an urgent `Match Suspected Rent Receipt` task to the accounts clerk.

### 4.2 Joint & Several Liability, HMO Isolation & Guarantor Scoping

Proply derives outbound arrears recipients strictly from active `tenancy_parties` rows (`movedOutDate == null`) and `tenancy.tenancyType`:

| Tenancy Structure                     | Liable Chased Recipients (Stages 1–5 & Section 8)                                                                                                                | Explicitly Excluded Recipients (Hard Guard)                                                                                                         | Guarantor Handling                                                                                                                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Joint AST / Joint Whole-House HMO** | **ALL** active `lead_tenant` and `tenant` rows (joint and several liability for 100% of monthly rent). Every notice names and dispatches to every liable tenant. | `permitted_occupier` (adult non-signatories), under-18 household members, historical sharers with `movedOutDate != null`, and `next_of_kin`.        | All active `guarantor` parties receive Stage 2 Early Warning (Day 7), Stage 3 Formal Demand (Day 14), and Stage 4 Final Demand; respects deed liability scope (`whole_tenancy` vs `named_tenant_share` cap). |
| **Room-by-Room HMO (`hmo_room`)**     | **ONLY** the defaulting room's active `Tenancy` (`lead_tenant` / `tenant`). Each room holds its own independent `rent_demand`, subledger, and `ArrearsCase`.     | **All other room tenants** in the same property/house (strict UK GDPR data-isolation barrier; never disclose one room tenant's arrears to another). | Only the guarantor linked to the defaulting room's `Tenancy`.                                                                                                                                                |
| **Company Let (`company_let`)**       | Designated corporate billing and legal notice contacts on the `Company` `Party` record.                                                                          | Individual nominated employee occupiers (unless the corporate lease explicitly mandates service of notice at the demised premises).                 | Corporate parent guarantee contact if recorded.                                                                                                                                                              |

- **Channel Fallback & Hard-Bounce Guard (`Module 15`):** If any liable tenant has `doNotEmail = true` (hard bounce) or lacks a mobile number, Proply automatically generates a printable postal letter (`Module 14`) and assigns a `Post Hard-Copy Arrears Notice` task to the branch negotiator so statutory service integrity is never silently broken.

### 4.3 Partial Payments, Oldest-First Allocation & Aging Clock Rules

Consistent with [Workflow 08 Part D.4](./08-client-accounting-esign-complaints.md), all tenant receipts follow strict allocation and aging invariants:

1. **Deterministic Allocation Priority (Default):**
   - `deposit_receipt` allocates strictly to `deposit_invoice` only.
   - Standard rent/tenant receipts allocate automatically in strict priority order:
     1. Oldest unpaid `rent_demand` (`dueDate ASC`, tie-broken by `invoiceNumber ASC`),
     2. Oldest unpaid `late_interest` charge (`dueDate ASC`),
     3. Oldest unpaid `tenant_invoice` maintenance recharge (`dueDate ASC`).
   - **UK Common-Law Appropriation Respect:** If a tenant explicitly specifies in writing that a payment is strictly for rent (and not a disputed repair recharge), staff override allocation to honour the tenant's appropriation instruction so rent arrears are not artificially inflated.
2. **Aging Clock Non-Reset Invariant:**
   - Suppose Monthly Rent of `£1,200.00` falls due on `1st May`. On `5th May` (Stage 1), the tenant pays `£500.00` without an agreed payment plan.
   - `rent_demand` transitions `unpaid -> part_paid` (`balancePence = 70000n`), an immediate partial-receipt acknowledgement is sent, and `arrearsBalancePence` drops to `£700.00`.
   - **CRITICAL RULE:** `arrearsStartedAt` remains `1st May` — the partial payment does **NOT** reset the Day 7 / Day 14 / Day 21 escalation clock! Escalation pauses ONLY if:
     - `eligibleRentArrearsPence` hits `£0.00` (full clearance), **OR**
     - An approved `PaymentPlan` is active and the payment satisfies the scheduled instalment.
   - If the tenant pays the remaining `£700.00` of May's rent on `10th June` while `£1,200.00` for `1st June` is now also overdue, May's demand closes (`paid`), and `arrearsStartedAt` automatically advances to the next oldest unpaid `rent_demand` (`1st June`).
3. **Dynamic TFA Interest Principal:**
   - Any statutory late-rent interest calculation (`daysOverdue >= 15`) steps through exact daily balance tranches using `payment_allocations.paymentDate`: e.g. `£1,200.00` for Days 1–4, then `£700.00` from Day 5 onward. Interest never accrues on already-paid portions.
4. **Payment Plan Strict-Performance Rule:**
   - Every `PaymentPlan` schedule enforces `instalment.expectedTotalPence = ongoingRentPence + arrearsInstalmentPence` so total debt declines on every cycle.
   - A single missed or short instalment past `ARREARS_CONFIG.PAYMENT_PLAN_GRACE_WORKING_DAYS` (`2` working days) automatically transitions `PaymentPlanActive -> PaymentPlanBreached` and immediately advances the `ArrearsCase` to `max(nextStage(stageBeforePlan), stageForCurrentAging(daysOverdue))`.

---

## 5. Edge Cases & Rollback Rules

### 5.1 Weekend & UK Bank Holiday Payment Delays

Standing orders and UK BACS Direct Credits scheduled for a Saturday, Sunday, or UK Bank Holiday do not settle until the **next UK banking working day**.

- **Regional Bank Holiday Calendar:** Each `Branch` configures `holidayRegion` (`england_wales` default, `scotland`, or `northern_ireland`) via shared UK bank holiday tables in `packages/core`.
- **Effective Due Date Computation:**
  - `effectiveDueDate = isUkWorkingDay(dueDate, region) ? dueDate : nextUkWorkingDay(dueDate, region)`.
  - Example: Rent due `Saturday 1st May` with `Monday 3rd May` Early May Bank Holiday yields `effectiveDueDate = Tuesday 4th May`.
  - The 2-working-day `GraceBuffer` runs across `Wednesday 5th May` and `Thursday 6th May`, meaning the earliest possible Stage 1 reminder is `Friday 7th May` (after the morning bank feed confirms non-receipt).
- **Contractual Preservation:** `charge.dueDate` remains the true contractual date (`1st May`) for ledger statements and statutory Ground 8 / TFA 14-day calculations; `effectiveDueDate` governs ONLY the automated chasing grace buffer so tenants are never unfairly penalised for bank clearing calendars.

### 5.2 Tenant Pays via Wrong Bank Reference (Unmatched Suspense Receipt -> Retroactive Cancellation)

- **Scenario:** A tenant pays `£1,200.00` on `1st May` using their partner's account or a generic reference (`"RENT"`). The bank feed imports it into `client_account` -> `suspense (unallocated_receipt)` without an exact `tenantBankReference` match.
- **Automated Prevention:** If Layer 3 fuzzy matching detects the matching amount/name, chasing is automatically held for 24 hours (`pending_suspense_match`).
- **Retroactive Rollback Upon Manual Match (`accounts.allocatePayment`):**
  1. Accounts staff matches the `suspense` receipt to the tenant's `rent_demand`, preserving the bank's true `paymentDate` (`1st May`).
  2. `ArrearsService.onRentPaymentAllocated` compares `receipt.paymentDate` against `effectiveDueDate + graceBuffer`:
     - Immediately cancels any queued/pending chase jobs and transitions `ArrearsCase -> Cleared -> Current`.
     - **Late-Payment Counter Rollback:** Because true `paymentDate` was on time, decrements `tenancy.latePaymentCountRolling12m` so the tenant's Ground 11 persistent-lateness record is spotless.
     - **TFA Interest Auto-Reversal:** If any `late_interest` charge had been posted for days on or after `receipt.paymentDate`, posts an automatic immutable **mirrored reversal journal** (`source_type = "reversal"`, `Dr landlord_payable / Cr tenant_receivable`) cancelling the unearned interest without deleting rows.
     - **Apology / Retraction Dispatch:** If a Stage 1 or Stage 2 notice had already been emailed before the manual match, automatically prompts/queues a plain-English apology and retraction email (`comms.sendEmail`) confirming rent was received on `1st May` and logs an immutable `arrears.chase.retracted` audit event.

### 5.3 Universal Credit Direct-to-Landlord APA (Alternative Payment Arrangement) Hold

- **Scenario:** A tenant receiving Universal Credit falls into arrears (or is vulnerable), and either the tenant or landlord applies to DWP for a **Managed Payment to Landlord (APA)** — or the tenant is in an initial 5-week DWP assessment waiting period.
- **Misaligned Cycle Problem:** DWP APA payments arrive on a **4-weekly (28-day) schedule** (13 payments per year), whereas residential AST rent demands are billed **calendar monthly** (12 demands per year) and often exceed the Local Housing Allowance (LHA) rate, requiring a tenant "top-up".
- **Proply Handling:**
  1. Manager places the `ArrearsCase` in `OnHold_DisputeOrHardship` with `holdReason = "uc_apa_active"` (or `"uc_waiting_period"`), recording `ucClaimRef`, `ucExpectedFourWeeklyPence`, `ucNextExpectedDate`, and `tenantMonthlyTopUpPence`.
  2. **Ground 8 Statutory Protection:** Verified `ucPendingAmountPence` is automatically deducted from `effectiveGround8ArrearsPence` in `arrears.evaluateSection8Readiness`, preventing unlawful mandatory Ground 8 notices during DWP waiting periods.
  3. **Top-Up-Only Monitoring:** While `uc_apa_active` holds automated Stage 1–5 escalation on the DWP-covered portion, Proply monitors two distinct signals: (a) alerts the property manager if a DWP 4-weekly transfer is `> 5 working days` overdue past `ucNextExpectedDate`, and (b) allows optional gentle reminders strictly for any unpaid `tenantMonthlyTopUpPence` shortfall.

### 5.4 Rent Abatement During a Decant (`WF-12`) Suppressing Arrears Automatically

- **Scenario:** A managed property suffers a severe flood, fire, or statutory HHSRS / Awaab's Law hazard rendering it wholly or partially uninhabitable, triggering **Workflow 12 (Emergency Decant & Rent Abatement)**.
- **Cross-Workflow Automation (`tenancy.rent_abatement.activated`):**
  1. When `WF-12` commits an abatement window (`abatementStartDate`, `abatementEndDate`, `abatementPercentBps` — e.g. `10000` for 100% full decant abatement or `2500` for 25% partial room loss), `Module 13` automatically posts a balanced **Rent Abatement Credit Journal** (`Dr landlord_payable / Cr tenant_receivable`, `source_type = "rent_abatement"`) prorated in exact integer pence for the affected period, and sets `excludeFromArrears = true` on any disputed transitional balance.
  2. `ArrearsService` automatically intercepts the event:
     - Suppresses future `rent_demand` generation for 100%-abated cycles (or generates reduced-rent demands for partial abatements).
     - Transitions any open `ArrearsCase` into `OnHold_DisputeOrHardship` (`holdReason = "decant_rent_abatement"`, `linkedDecantId`), immediately halting all automated tenant/guarantor emails, SMS, TFA interest accrual, and Section 8 progression.
  3. **Resolution Upon Return (`tenancy.rent_abatement.ended`):** When the tenant returns to the remediated property, `ArrearsService` creates a manager review task before lifting the hold so pre-existing arrears (if any) are resumed sensitively or converted into a `PaymentPlan`.

### 5.5 Rent Guarantee Insurance (RGI) Payout Accounting (ARLA / CMP Subrogation Integrity)

A frequent accounting error in UK lettings agencies is booking an RGI insurer payout as a tenant rent receipt. Doing so falsely zeros out `tenant_receivable` and destroys the insurer's legal right of subrogation against the defaulting tenant.

- **Canonical Double-Entry Posting (`Module 13`, ARLA / CMP Compliant):**
  1. **RGI Insurer Pays Claim Into Client Account (e.g. `£1,200.00` monthly indemnity):**
     - `DR client_bank (client_account) £1,200.00`
     - `CR landlord_payable £1,200.00` (tagged `source_type = "rgi_claim_payout"`, linked to `rgiClaimId` and `tenancyId`).
     - Landlord payout flows cleanly onto the next `LandlordStatement` (applying management fee and NRL withholding strictly according to the RGI policy terms and landlord instruction).
     - **`tenant_receivable` IS NOT CREDITED.** The tenant's `rent_demand` remains `unpaid` with `rgiIndemnifiedPence = 120000n` tracked separately on the `ArrearsCase`, ensuring the tenant ledger still shows the true debt owed for court/Section 8 and insurer subrogation.
  2. **Tenant Later Pays Back Indemnified Arrears (Subrogation Recovery):**
     - When the tenant (or court order / deposit deduction) subsequently pays `£1,200.00` against an RGI-indemnified `rent_demand`:
       - `DR client_bank (client_account) £1,200.00`
       - `CR tenant_receivable £1,200.00` (closes the tenant's `rent_demand`)
       - Simultaneously reclassifies the landlord entitlement (which was already paid by the insurer) so the landlord is **never paid twice**:
         `DR landlord_payable £1,200.00` -> `CR suspense (rgi_insurer_reimbursement_payable) £1,200.00`
       - Outbound BACS disbursement to the RGI insurer clears `DR suspense (rgi_insurer_reimbursement_payable) £1,200.00` / `CR client_bank (client_account) £1,200.00`.

### 5.6 Habitability Counterclaims, Dishonoured Receipts & Sole Tenant Deceased

- **Active Habitability / Section 11 Disrepair Dispute:** If a tenant withholds rent due to an open `emergency` or statutory `hazardCategory` maintenance issue (`Module 10` — e.g. no heating, severe damp/mould), the Property Manager places the case in `OnHold_DisputeOrHardship` (`holdReason = "habitability_dispute"`, linking `maintenanceIssueId`). Chasing pauses while repairs are remediated, protecting the landlord from a disrepair counterclaim exceeding the arrears.
- **Dishonoured Direct Debit / Bounced Receipt:** Invoking `accounts.reverseReceipt` (`WF-08` Part D.1) posts a mirrored reversal journal and contra `bank_payments` row, re-opens the `rent_demand` (`paid -> unpaid`), and emits `accounts.receipt.reversed`. `ArrearsService` listens to this event and immediately re-opens or creates an `ArrearsCase` anchored to the original `dueDate`, recalculates `rgiNotifyByDate`, and raises an urgent accounts alert.
- **Death of Sole Tenant:** When `tenancy.flags.soleTenantDeceased = true` (`WF-05` Section 5.4), `ArrearsService` immediately forces `OnHold_DisputeOrHardship` (`holdReason = "sole_tenant_deceased"`) with zero automated chasing, routing all estate correspondence manually through the Branch Manager.

---

## 6. Contracts, Centralised Configuration & Canonical Domain Events

All request payloads, state transitions, bank-feed match results, payment plan schedules, and RGI claim payloads are decoded once at the boundary via Effect `Schema` in `packages/contracts` (zero untyped `Record<string, unknown>`). All credit-control thresholds, caps, and windows live in a single centralised `as const` module (`packages/core/src/arrears/arrears-config.ts`) built from shared base units (`DAY_MS`, `HOUR_MS`, `MINUTE_MS`):

```ts
export const ARREARS_CONFIG = {
  RENT_DEMAND_LEAD_DAYS: 5,
  PRE_DUE_REMINDER_DAYS: 5,
  DEFAULT_SHOW_IN_ARREARS_AFTER_WORKING_DAYS: 2,
  BANK_FEED_MORNING_FRESHNESS_HOUR_LONDON: 9,
  CHASE_CUTOFF_HOUR_LONDON: 14,
  QUIET_HOURS_START_LONDON: 20,
  QUIET_HOURS_END_LONDON: 8,
  SUSPENSE_FUZZY_LOOKBACK_WORKING_DAYS: 5,
  SUSPENSE_HOLD_HOURS: 24,
  STAGE_1_MIN_DAYS_OVERDUE: 3,
  STAGE_2_MIN_DAYS_OVERDUE: 7,
  STAGE_3_MIN_DAYS_OVERDUE: 14,
  STAGE_4_MIN_DAYS_OVERDUE: 21,
  STAGE_4_FINAL_DEMAND_MAX_DAYS_OVERDUE: 28,
  NEGOTIATOR_CALL_TASK_SLA_HOURS: 24,
  TFA_INTEREST_MIN_DAYS_OVERDUE: 15,
  TFA_INTEREST_BOE_SPREAD_BPS: 300,
  BPS_SCALE: 10_000,
  RGI_DEFAULT_NOTIFICATION_WINDOW_DAYS: 21,
  RGI_ALERT_LEAD_DAYS: 5,
  RGI_CRITICAL_LEAD_DAYS: 2,
  RRA_GROUND_8_MONTHLY_THRESHOLD_MONTHS: 3,
  RRA_GROUND_8_WEEKLY_THRESHOLD_WEEKS: 13,
  RRA_SECTION_8_MIN_NOTICE_DAYS: 28,
  GROUND_11_PERSISTENT_LATE_COUNT_12M: 3,
  PAYMENT_PLAN_GRACE_WORKING_DAYS: 2,
  MAX_PAYMENT_PLAN_MONTHS: 12,
  DEFAULT_HOLD_MAX_REVIEW_DAYS: 30,
  UC_APA_OVERDUE_ALERT_WORKING_DAYS: 5,
} as const
```

### Canonical Domain Events Emitted by Workflow 11

All events write to PostgreSQL `outbox_events` inside the same database transaction as the state mutation and emit `pg_notify('proply_events', ...)` for SSE invalidation and signed CloudEvents webhooks:

- **Arrears Lifecycle & Escalation:** `arrears.case.opened`, `arrears.case.reopened`, `arrears.stage.escalated`, `arrears.case.placed_on_hold`, `arrears.case.hold_released`, `arrears.case.cleared`, `arrears.case.written_off`, `arrears.case.transferred_to_recovery`, `arrears.chase.retracted`, `arrears.sweep.aborted_stale_bank_feed`
- **Stakeholder Notifications & Statutory Interest:** `arrears.guarantor.warned`, `arrears.guarantor.demanded`, `arrears.landlord.briefed`, `arrears.interest.accrued`, `arrears.interest.waived`
- **Payment Plans:** `payment_plan.activated`, `payment_plan.instalment_paid`, `payment_plan.breached`, `payment_plan.completed`
- **Rent Guarantee Insurance & Legal Action:** `rgi.notification.due`, `rgi.notification.at_risk`, `rgi.insurer.notified`, `rgi.claim.submitted`, `rgi.payout.recorded`, `rgi.subrogation.reimbursed`, `arrears.legal.notice_served`, `arrears.possession.opened`
- **Cross-Module Accounting & Tenancy Events (Consumed / Emitted):** `accounts.charge.created`, `accounts.receipt.recorded`, `accounts.receipt.reversed`, `tenancy.notice_served`, `tenancy.holdover_started`, `tenancy.rent_abatement.activated`, `tenancy.rent_abatement.ended`
