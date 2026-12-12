import { Schema } from "effect"
import { Command, Ground, Utility, type LifecycleView } from "@proply/contracts/tenancy"
import { penceFromInput } from "@proply/client/tenancy"

export type ActionName = Command["_tag"]
export const actionLabels = {
  setup: "Check handover details",
  renew: "Propose a renewal",
  commitRenewal: "Confirm signed renewal",
  cancelRenewal: "Cancel renewal",
  rollPeriodic: "Continue periodically",
  sharerSwap: "Change a sharer",
  completeSwap: "Confirm new sharer",
  cancelSwap: "Cancel sharer change",
  servePI: "Record prescribed information",
  notice: "Record notice",
  withdrawNotice: "Withdraw notice",
  moveOut: "Schedule move-out",
  holdover: "Record holdover",
  possession: "Update possession case",
  recordDeath: "Record sole tenant’s death",
  checkout: "Complete check-out",
  propose: "Propose settlement",
  reviewLink: "Replace review link",
  recordResponse: "Record written response",
  disputeFiled: "Record scheme case",
  adjudicate: "Record adjudication",
  release: "Release deposit",
  terminate: "Close tenancy",
} satisfies Record<ActionName, string>

export const readAction = (
  tag: ActionName,
  f: FormData,
  data: LifecycleView,
  rows: readonly string[],
) => {
  const value = (name: string) => String(f.get(name) ?? "").trim()
  const maybe = (name: string) => value(name) || null
  const amount = (name: string) => penceFromInput(value(name))
  const integer = (name: string) => (value(name) ? Number(value(name)) : null)
  const tick = (name: string) => f.has(name)
  const fields = (...names: string[]) => Object.fromEntries(names.map((n) => [n, maybe(n)]))
  const d = data.state.settlement
  const response = () => ({
    disputed: d?.lines.filter((l) => tick("dispute." + l.id)).map((l) => l.id) ?? [],
    reason: maybe("reason"),
  })
  const body = () => {
    switch (tag) {
      case "setup":
        return {
          ...fields(
            "inventory",
            "noKeysReason",
            "noMetersReason",
            "authority",
            "breakFrom",
            "breakTo",
            "protection",
            "prescribedInfo",
          ),
          licenceLimit: integer("licenceLimit"),
          householdLimit: integer("householdLimit"),
          noticeDays: integer("noticeDays"),
          keySets: data.keys.map((k) => k.keySetId),
          utilities: Utility.literals.filter(tick),
        }
      case "renew":
        return {
          startDate: data.nextTermStart,
          months: integer("months"),
          rentPence: amount("rentPence"),
          feePence: amount("feePence"),
          authority: value("authority"),
        }
      case "commitRenewal":
        return fields("signedAgreement")
      case "cancelRenewal":
      case "cancelSwap":
        return fields("reason")
      case "sharerSwap":
        return {
          ...fields(
            "outgoingId",
            "incomingId",
            "leadTenantId",
            "consent",
            "contactProof",
            "reasonableCost",
            "tenantRequest",
          ),
          households: integer("households"),
          feePence: amount("feePence"),
        }
      case "completeSwap":
        return {
          ...fields(
            "dateOfBirth",
            "method",
            "checkedOn",
            "rightToRent",
            "referencing",
            "deed",
            "depositTransfer",
            "expiresOn",
          ),
          annualIncomePence: maybe("annualIncomePence") ? amount("annualIncomePence") : null,
          keyTransfers: data.keys
            .filter((k) => k.holderPartyId === data.state.swap?.outgoingId)
            .map((k) => ({ keySetId: k.keySetId, proof: value("transfer." + k.keySetId) })),
        }
      case "servePI":
        return {
          ...fields("certificate", "roster"),
          recipients: data.piRecipients
            .filter((p) => tick("pi." + p.partyId))
            .map((p) => p.partyId),
        }
      case "notice":
        return {
          ...fields(
            "kind",
            "servedOn",
            "deemedOn",
            "expiresOn",
            "method",
            "evidence",
            "arrearsSchedule",
            "agreement",
          ),
          grounds: Ground.literals.filter((g) => tick("ground." + g)),
          excludedBenefitsPence: value("excludedBenefitsPence")
            ? amount("excludedBenefitsPence")
            : "0",
        }
      case "withdrawNotice":
        return fields("mutualConsent")
      case "moveOut":
        return {
          ...fields("on", "remarketAuthority", "availableFrom", "agreement"),
          inspection: tick("inspection"),
        }
      case "possession":
        return fields("claim", "issuedOn", "hearing", "order", "warrant", "eviction")
      case "recordDeath":
        return fields("evidence")
      case "checkout":
        return {
          ...fields(
            "vacatedAt",
            "possession",
            "proof",
            "inspection",
            "waiver",
            "forwardingAddress",
            "occupationAuthority",
          ),
          abandonment:
            value("possession") === "abandonment"
              ? fields("utilityCheck", "contactLog", "warning", "legalSignOff")
              : null,
          keys: data.keys.map((k) => ({ id: k.keySetId, status: value("key." + k.keySetId) })),
          meters:
            data.state.handover?.utilities.map((utility) => {
              const prefix = utility + "."
              return tick(prefix + "inaccessible")
                ? { _tag: "inaccessible", utility, reason: value(prefix + "reason") }
                : {
                    _tag: "reading",
                    utility,
                    serial: value(prefix + "serial"),
                    supplyId: maybe(prefix + "supplyId"),
                    reading: value(prefix + "reading"),
                    takenOn: value(prefix + "takenOn"),
                    photo: value(prefix + "photo"),
                  }
            }) ?? [],
          defects: rows.map((id) => ({
            id,
            room: value(id + "room"),
            before: value(id + "before"),
            after: value(id + "after"),
            photo: value(id + "photo"),
            liability: value(id + "liability"),
            ageMonths: integer(id + "age"),
            lifeMonths: integer(id + "life"),
            costPence: amount(id + "cost"),
            repair: tick(id + "repair"),
          })),
        }
      case "propose":
        return {
          authority: value("authority"),
          lines: rows.map((id) => ({
            id,
            kind: value(id + "kind"),
            description: value(id + "description"),
            evidence: value(id + "evidence"),
            amountPence: amount(id + "amount"),
            defectId: maybe(id + "defect"),
            invoiceId: maybe(id + "invoice"),
          })),
        }
      case "recordResponse":
        return { ...response(), proof: value("proof") }
      case "disputeFiled":
        return fields("caseReference")
      case "adjudicate":
        return {
          document: value("document"),
          awards: d?.response?.disputed.map((lineId) => ({
            lineId,
            amountPence: amount("award." + lineId),
          })),
        }
      case "release":
        return fields("reference")
      case "terminate":
      case "holdover":
      case "reviewLink":
      case "rollPeriodic":
        return {}
    }
  }
  const command = Schema.decodeUnknownOption(Command)({ _tag: tag, ...body() })
  if (command["_tag"] === "None")
    throw new Error("Check the required fields, references, dates and amounts.")
  return command.value
}
