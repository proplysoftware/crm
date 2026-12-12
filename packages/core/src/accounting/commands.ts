import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { FinancialCommand } from "@proply/contracts/accounting"
import { configureBilling, createCharge, cancelCharge } from "./invoices"
import { recordReceipt, allocatePayment, reverseReceipt, refund } from "./receipts"
import { remitDeposit } from "./deposits"
import { reconcileStatement } from "./bank"
import { generateDemands, collectBalances } from "./batch"
import { emailInvoice } from "./invoice-delivery"
import { anonymiseParty } from "./privacy"
import { fail } from "./shared"
export const financialCommand = Effect.fn(function* (actor: StaffActor, cmd: FinancialCommand) {
  switch (cmd.action) {
    case "anonymise":
      return yield* anonymiseParty(actor, cmd.input)
    case "demands":
      return yield* generateDemands(actor, cmd.input)
    case "receive_batch":
      return yield* collectBalances(actor, cmd.input)
    case "email_invoice":
      return yield* emailInvoice(actor, cmd.input)
    case "billing":
      return yield* configureBilling(actor, cmd.input)
    case "charge":
      if (cmd.input.kind === "contractor_invoice")
        return yield* fail("Record a contractor invoice through the approved work order.")
      return yield* createCharge(actor, cmd.input)
    case "cancel":
      return yield* cancelCharge(actor, cmd.input)
    case "receive":
      return yield* recordReceipt(actor, cmd.input)
    case "reverse":
      return yield* reverseReceipt(actor, cmd.input)
    case "allocate":
      return yield* allocatePayment(actor, cmd.input)
    case "refund":
      return yield* refund(actor, cmd.input)
    case "protect":
      return yield* remitDeposit(actor, cmd.input)
    case "reconcile":
      return yield* reconcileStatement(actor, cmd.input)
  }
})
