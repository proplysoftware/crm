import { useState, useDeferredValue } from "react"
import { Input } from "@proply/ui/components/input"
import type { TaskId } from "@proply/contracts/appraisal"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { SALES, type OfferDetail, type SaleDetail, type ChainMember } from "@proply/contracts/sales"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"
import { Button } from "@proply/ui/components/button"
import { Card, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { StatusTrack } from "@proply/ui/components/instruction-status-track"
import { PageHeader } from "@proply/ui/components/page-header"
import { StatusPill } from "@proply/ui/components/status-dot"
import { Skeleton } from "@proply/ui/components/skeleton"
import { Tabs, TabsList, TabsTab, TabsPanel } from "@proply/ui/components/tabs"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"
import { apiOrigin, rpc } from "../lib/rpc"
import { label, tone, date, money } from "../data/sales-offers"
import { check, choice, field, required, errorFor, useSalesActions } from "./sales/actions"
import {
  acceptanceFields,
  chainFields,
  contactFields,
  fallFields,
  financeFields,
  milestoneFields,
  solicitorFields,
  verificationFields,
} from "./sales/forms"

const layout = "flex min-w-0 flex-1 flex-col gap-5 overflow-auto p-4 lg:p-6"
const group = "flex flex-wrap items-center gap-2"
const stack = "flex flex-col gap-4 pt-3"
const stepsFor = ({ sale }: SaleDetail) => {
  const p = sale.progression
  const lease = p.tenure.includes("leasehold") || p.tenure === "share_of_freehold"
  const cash = p.mortgageMilestoneStatus === "not_applicable_cash"
  const steps = [
    { label: "Draft contract", at: p.draftContractIssuedAt },
    {
      label: p.surveyWaivedAt ? "Survey waived" : "Survey",
      at: p.surveyCompletedAt ?? p.surveyWaivedAt,
    },
    { label: cash ? "Cash verified" : "Mortgage", at: cash ? "Cash" : p.mortgageOfferReceivedAt },
    {
      label: "Searches",
      at: lease && !p.leaseholdEnquiriesClearedAt ? null : p.localSearchesCompletedAt,
      waiting: lease && p.localSearchesCompletedAt ? "Awaiting leasehold clearance" : null,
    },
    { label: "Exchange", at: sale.contractsExchangedAt },
    { label: "Completion", at: sale.completedAt },
  ]
  const current = steps.findIndex((s) => !s.at)
  return steps.map((s, i) => ({
    id: s.label,
    label: s.label,
    caption: s.at === "Cash" ? "No mortgage" : s.at ? date(s.at) : (s.waiting ?? "Pending"),
    state: s.at ? ("done" as const) : i === current ? ("current" as const) : ("upcoming" as const),
  }))
}
export function SalesOfferDetailScreen(props: { offerId: string } | { saleId: string }) {
  const query = useQuery({
    queryKey: ["sales", "case", props],
    queryFn: (): Promise<SaleDetail | OfferDetail> =>
      "saleId" in props
        ? rpc.sales((c) => c.SalesGetProgression(props))
        : rpc.sales((c) => c.SalesGetOffer(props)),
  })
  const client = useQueryClient()
  const [contactQuery, setContactQuery] = useState("")
  const search = useDeferredValue(contactQuery.trim())
  const contacts = useQuery({
    queryKey: ["sales", "contact", search],
    queryFn: () => rpc.sales((c) => c.SalesCatalog({ search })),
    enabled: !!search,
  })
  const completeTask = useMutation({
    mutationFn: (taskId: TaskId) => rpc.agency((c) => c.TaskComplete({ taskId })),
    onSuccess: () =>
      Promise.all([["sales"], ["tasks"]].map((queryKey) => client.invalidateQueries({ queryKey }))),
  })
  const { ask, dialog } = useSalesActions()
  const error = errorFor(query.error)
  if (error)
    return (
      <main className={layout}>
        <ErrorAlert {...error} onRetry={() => void query.refetch()} />
      </main>
    )
  const d = query.data
  if (!d)
    return (
      <main className={layout}>
        <Skeleton className="h-16" />
        <Skeleton className="h-96" />
      </main>
    )
  const { offer, summary, today } = d
  const detail = "sale" in d ? d : null
  const negotiation = "thread" in d ? d : null
  const sale = detail?.sale
  const p = sale?.progression
  const base = sale ? { saleId: sale.id } : { offerId: offer.id }
  const version = (sale ?? offer).version
  const target = { base, version }
  const status = (sale ?? offer).status
  const moneyInCase = (value: number) => money(value, offer.currencyCode)
  const { terms } = offer
  const parties = p ?? terms
  const writable = d.role !== "accounts"
  const manager = d.role === "admin" || d.role === "manager"
  const open =
    writable &&
    !sale &&
    ["pending", "revised", "relayed_to_vendor", "financially_verified"].includes(offer.status)
  const active = writable && sale?.status === "in_progress"
  const ongoing = active || (writable && sale?.status === "exchanged")
  const updateGroup = (
    partyId: string,
    name: string,
    operation: "add" | "remove",
    capacity: "joint" | "beneficial",
  ) =>
    ask({
      base: { ...base, partyId, operation, capacity },
      version,
      tag: "changeBuyerGroup",
      title: label(operation) + (capacity === "joint" ? " joint buyer" : " beneficial owner"),
      description: name,
      fields: [required("reason", "Reason and authority", "textarea")],
      destructive: operation === "remove",
    })
  const solicitor = (id: string | null) => {
    const contact = d.solicitors.find((c) => c.id === id)
    return contact
      ? [contact.firmName, contact.contactName, contact.phone, contact.email]
          .filter(Boolean)
          .join(", ")
      : null
  }
  const move = (link: ChainMember, direction: number) => {
    if (!detail) return
    const side = detail.chain.filter((m) => m.position * link.position > 0).map((m) => m.id)
    const from = side.indexOf(link.id)
    const to = from + direction
    if (to < 0 || to >= side.length) return
    side.splice(from, 1)
    side.splice(to, 0, link.id)
    ask({
      title: "Move chain link",
      tag: "reorderChain",
      description: link.propertyAddress,
      version,
      base: {
        ...base,
        lowerChainIds:
          link.position < 0 ? side : detail.chain.filter((m) => m.position < 0).map((m) => m.id),
        upperChainIds:
          link.position > 0 ? side : detail.chain.filter((m) => m.position > 0).map((m) => m.id),
      },
    })
  }
  const taskError = errorFor(completeTask.error)
  return (
    <main className={layout}>
      <PageHeader
        title={summary.address}
        description={summary.branchName + ", " + summary.buyerName}
        badge={<StatusPill label={label(status)} tone={tone(status)} />}
        actions={
          <div className={group}>
            {sale ? (
              <Button variant="outline" render={<Link to="/sales/property-sales" />}>
                Progression
              </Button>
            ) : (
              <Button variant="outline" render={<Link to="/sales/offers" />}>
                Offers
              </Button>
            )}
            {sale && (
              <Button
                variant="outline"
                render={<Link to="/sales/offers/$offerId" params={{ offerId: offer.id }} />}
              >
                Original offer
              </Button>
            )}
            {!sale && summary.saleId && (
              <Button
                render={
                  <Link to="/sales/property-sales/$saleId" params={{ saleId: summary.saleId }} />
                }
              >
                Open sale
              </Button>
            )}
            {writable && (
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    ...target,
                    title: "Add note",
                    tag: "addNote",
                    fields: [required("body", "Note", "textarea")],
                  })
                }
              >
                Add note
              </Button>
            )}
            {writable && (
              <Button
                variant="outline"
                onClick={() =>
                  ask({
                    ...target,
                    title: "Create task",
                    tag: "createTask",
                    fields: [
                      required("title", "Task"),
                      required("dueDate", "Due", "date", today),
                      check("urgent", "Urgent"),
                    ],
                  })
                }
              >
                Create task
              </Button>
            )}
          </div>
        }
      />
      {detail && <StatusTrack steps={stepsFor(detail)} ariaLabel="Conveyancing progress" />}
      {negotiation?.activeSaleId && !summary.saleId && (
        <ErrorAlert
          variant="warning"
          title="A sale is already active on this listing."
          message="Relay this offer in writing. Accepting a higher offer will end the current sale."
        />
      )}
      {p?.memorandumRevisionRequired && (
        <ErrorAlert variant="warning" title="An amended memorandum is required." />
      )}
      {detail?.chainSummary.immediateLinkBroken && (
        <ErrorAlert
          title="An adjacent chain link has fallen through."
          message="Resolve the broken link before exchange."
        />
      )}
      {offer.currencyCode !== "GBP" && (
        <ErrorAlert variant="warning" title="The office ledger can only post charges in GBP." />
      )}
      <div className={group}>
        {open && !terms.relayedToVendorAt && (
          <Button
            onClick={() =>
              ask({
                ...target,
                title: "Record written relay",
                tag: "relayOfferToVendor",
                fields: [required("reference", "Message or letter reference", "textarea")],
              })
            }
          >
            Record written relay
          </Button>
        )}
        {open && terms.relayedToVendorAt && negotiation && (
          <>
            <Button
              onClick={() =>
                ask({
                  ...target,
                  tag: "acceptOffer",
                  acknowledge: true,
                  title: negotiation.activeSaleId ? "Replace active sale" : "Accept offer",
                  description: moneyInCase(offer.amountPence) + " from " + summary.buyerName,
                  ...(negotiation.activeSaleId
                    ? {
                        base: {
                          ...base,
                          supersedeActiveSaleId: negotiation.activeSaleId,
                          supersedeReason: "gazumped_higher_offer",
                        },
                        destructive: true,
                        confirm:
                          "I confirm the vendor has instructed us to end sale " +
                          negotiation.activeSaleId +
                          " for this higher offer.",
                      }
                    : {}),
                  fields: acceptanceFields(negotiation),
                })
              }
            >
              Accept offer
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  ...target,
                  title: "Verify finances",
                  tag: "verifyOfferFinances",
                  fields: financeFields,
                })
              }
            >
              Verify finances
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  ...target,
                  title: "Record counteroffer",
                  tag: "counterOffer",
                  fields: [
                    required("counterAmountPence", "Revised amount", "amount"),
                    choice("proposedBy", "Proposed by", ["vendor", "buyer"]),
                    field("conditions", "Conditions", "textarea", terms.conditions),
                    field(
                      "proposedCompletionDate",
                      "Preferred completion",
                      "date",
                      terms.proposedCompletionDate,
                    ),
                  ],
                })
              }
            >
              Counteroffer
            </Button>
          </>
        )}
        {open && (
          <>
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  ...target,
                  title: "Decline offer",
                  destructive: true,
                  tag: "declineOffer",
                  fields: [
                    required("declineReason", "Reason", "textarea"),
                    check("keepAsBackup", "Keep as a backup", terms.keepAsBackup),
                  ],
                })
              }
            >
              Decline
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                ask({
                  ...target,
                  title: "Withdraw offer",
                  destructive: true,
                  tag: "withdrawOffer",
                  fields: [required("withdrawalReason", "Reason", "textarea")],
                })
              }
            >
              Withdraw
            </Button>
          </>
        )}
        {active && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                base: { offerId: offer.id },
                version: offer.version,
                tag: "verifyOfferFinances",
                title: "Verify finances",
                fields: financeFields,
              })
            }
          >
            Verify finances
          </Button>
        )}
        {active && p && (
          <Button
            onClick={() =>
              ask({
                ...target,
                title: "Save progression",
                tag: "updateMilestones",
                nested: "changes",
                fields: milestoneFields(p),
                acknowledge: true,
              })
            }
          >
            Update progression
          </Button>
        )}
        {(active || (ongoing && p?.memorandumRevisionRequired)) && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                ...target,
                title: "Prepare memorandum",
                tag: "issueMemorandumOfSale",
                description:
                  "Prepare four recipient packs. Record dispatch from Documents once each has been sent.",
                fields: [check("allowUninstructedSolicitor", "Draft only, without dispatch")],
              })
            }
          >
            Prepare memorandum
          </Button>
        )}
        {ongoing && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                ...target,
                title: "Change agreed price",
                tag: "renegotiatePrice",
                acknowledge: true,
                fields: [
                  required("newAgreedPricePence", "New price", "amount"),
                  required("reason", "Reason", "textarea"),
                  required("effectiveDate", "Effective date", "date", today),
                  ...(p?.exchangeRecorded
                    ? [required("deedOfVariationRef", "Deed of variation reference")]
                    : []),
                ],
              })
            }
          >
            Renegotiate
          </Button>
        )}
        {active && manager && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                ...target,
                title: "Exchange contracts",
                tag: "exchangeContracts",
                acknowledge: true,
                description: "This posts the commission invoice.",
                fields: [
                  required("contractsExchangedAt", "Exchanged", "date", today),
                  required(
                    "targetCompletionDate",
                    "Completion due",
                    "date",
                    p?.targetCompletionDate,
                  ),
                ],
              })
            }
          >
            Exchange
          </Button>
        )}
        {ongoing && manager && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                ...target,
                title: "Complete sale",
                tag: "completeSale",
                acknowledge: true,
                description:
                  "Completion transfers ownership. Confirm cleared funds before releasing keys.",
                fields: [
                  required("actualCompletionDate", "Completion", "date", today),
                  ...(active
                    ? [
                        required(
                          "simultaneousExchangeAndCompletion",
                          "Exchange and complete together",
                          "checkbox",
                        ),
                      ]
                    : []),
                  field("fundsReference", "Cleared funds reference to release keys"),
                ],
              })
            }
          >
            Complete
          </Button>
        )}
        {writable &&
          sale?.status === "completed" &&
          p?.keyReleaseAuthorisedAt &&
          !p.keysReleasedAt && (
            <Button
              onClick={() =>
                ask({
                  ...target,
                  title: "Confirm handover",
                  tag: "confirmKeyHandover",
                  fields: [
                    {
                      id: "recipientPartyId",
                      label: "Buyer",
                      required: true,
                      options: d.buyers.map((b) => ({ value: b.id, label: b.displayName })),
                    },
                    required("receipt", "Signed key register reference"),
                  ],
                })
              }
            >
              Confirm handover
            </Button>
          )}
        {writable &&
          sale?.status === "completed" &&
          !p?.keyReleaseAuthorisedAt &&
          !p?.keysReleasedAt && (
            <Button
              onClick={() =>
                ask({
                  ...target,
                  title: "Authorise key release",
                  tag: "releaseKeys",
                  fields: [required("fundsReference", "Cleared funds reference")],
                })
              }
            >
              Authorise key release
            </Button>
          )}
        {ongoing && (!p?.exchangeRecorded || manager) && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                ...target,
                title: "Mark fallen through",
                tag: "markFallenThrough",
                destructive: true,
                fields: fallFields(today, !!p?.exchangeRecorded),
              })
            }
          >
            Fall through
          </Button>
        )}
        {sale && !ongoing && manager && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                ...target,
                title: "Reopen sale",
                tag: "reopenSale",
                destructive: true,
                fields: [
                  required(
                    "reopenReason",
                    "Reason for correction, at least " + SALES.reasonLength + " characters",
                    "textarea",
                  ),
                  ...(sale.contractsExchangedAt
                    ? [check("preserveExchange", "Preserve exchange", true)]
                    : []),
                ],
              })
            }
          >
            Reopen sale
          </Button>
        )}
      </div>
      <Tabs defaultValue="overview">
        <div className="overflow-x-auto">
          <TabsList variant="underline">
            <TabsTab value="overview">Overview</TabsTab>
            <TabsTab value="contacts">Parties &amp; checks</TabsTab>
            {sale && <TabsTab value="chain">Chain</TabsTab>}
            {sale && <TabsTab value="fees">Fees &amp; receipts</TabsTab>}
            <TabsTab value="documents">Documents ({d.documents.length})</TabsTab>
            <TabsTab value="history">Tasks &amp; activity</TabsTab>
          </TabsList>
        </div>
        <TabsPanel value="overview" className={stack}>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <AppraisalDefinitionList
              items={[
                {
                  id: "price",
                  label: sale ? "Agreed price" : "Offer",
                  value: moneyInCase(sale?.agreedPricePence ?? offer.amountPence),
                  meta: sale
                    ? "Accepted at " + moneyInCase(offer.amountPence)
                    : date(offer.createdAt),
                },
                {
                  id: "listing",
                  label: "Listing",
                  value: label(summary.listingStatus),
                  meta: label(terms.saleMethod),
                },
                {
                  id: "funding",
                  label: "Funding",
                  value: label(terms.fundingType),
                  meta: terms.financiallyVerifiedAt
                    ? "Verified " + date(terms.financiallyVerifiedAt)
                    : "Awaiting verification",
                },
                {
                  id: "relay",
                  label: "Written relay",
                  value: date(terms.relayedToVendorAt),
                  meta: terms.relayReference,
                },
                {
                  id: "conditions",
                  label: "Conditions",
                  value: p ? p.saleConditions : terms.conditions,
                },
                {
                  id: "completion",
                  label: sale ? "Target completion" : "Preferred completion",
                  value: date(p ? p.targetCompletionDate : terms.proposedCompletionDate),
                },
                {
                  id: "source",
                  label: "Source",
                  value: offer.viewingId
                    ? "Viewing " + offer.viewingId
                    : offer.parentOfferId
                      ? "Counteroffer"
                      : "Direct",
                },
                ...(terms.decisionReason
                  ? [{ id: "decision", label: "Decision", value: terms.decisionReason }]
                  : []),
                ...(terms.keepAsBackup
                  ? [{ id: "backup", label: "Backup", value: "Keep on file" }]
                  : []),
              ]}
            />
            {detail && p && sale && (
              <AppraisalDefinitionList
                items={[
                  {
                    id: "progress",
                    label: "Progress",
                    value: detail.saleSummary.completedCount + " / " + SALES.steps,
                    meta: label(p.tenure),
                  },
                  {
                    id: "memorandum",
                    label: "Memorandum",
                    value: p.memorandumVersion ? "Version " + p.memorandumVersion : "Not prepared",
                    meta: p.memorandumSentAt
                      ? "Dispatched " + date(p.memorandumSentAt)
                      : "Awaiting dispatch",
                  },
                  { id: "accepted", label: "Accepted", value: date(p.acceptedDate) },
                  { id: "target", label: "Target exchange", value: date(p.targetExchangeDate) },
                  {
                    id: "fee",
                    label: "Net commission",
                    value: moneyInCase(detail.saleSummary.fee.netPence),
                    meta: "VAT " + moneyInCase(detail.saleSummary.fee.vatPence),
                  },
                  {
                    id: "invoice",
                    label: "Total commission",
                    value: moneyInCase(detail.saleSummary.fee.grossPence),
                    meta: p.chargeId ?? "Awaiting exchange",
                  },
                  {
                    id: "occupation",
                    label: "Possession",
                    value: p.vacantPossessionRequired ? "Vacant" : "Tenant in situ",
                  },
                  ...(p.tenancies ?? []).map((t) => ({
                    id: t.tenancyId,
                    label: "Tenancy",
                    value: money(t.rentPence, "GBP") + " / " + t.frequency,
                    meta: "Notice " + date(t.noticeServedDate) + ", end " + date(t.endsAt),
                  })),
                  {
                    id: "further",
                    label: "Further offers",
                    value:
                      p.acceptFurtherOffers === false
                        ? "Declined by written instruction"
                        : "Permitted",
                    meta: p.signedInstructionRef,
                    action: active && !p.exchangeRecorded && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          ask({
                            ...target,
                            title: "Record vendor instruction",
                            tag: "setFurtherOffers",
                            fields: [
                              check(
                                "acceptFurtherOffers",
                                "Continue to receive offers",
                                p.acceptFurtherOffers !== false,
                              ),
                              required("signedInstructionRef", "Signed instruction reference"),
                            ],
                          })
                        }
                      >
                        Change
                      </Button>
                    ),
                  },
                  {
                    id: "keys",
                    label: "Key release authorised",
                    value: date(p.keyReleaseAuthorisedAt),
                  },
                  { id: "handover", label: "Keys handed over", value: date(p.keysReleasedAt) },
                  ...(sale.fallenThroughDate
                    ? [
                        {
                          id: "fall",
                          label: "Fallen through",
                          value: date(sale.fallenThroughDate),
                          meta: sale.fallenThroughReason,
                        },
                      ]
                    : []),
                ]}
              />
            )}
            {negotiation && (
              <Card>
                <CardHeader>
                  <CardTitle>Offer history</CardTitle>
                </CardHeader>
                <CardPanel>
                  <AppraisalDefinitionList
                    items={negotiation.thread.map((item) => ({
                      id: item.id,
                      label: "Revision " + item.revisionNumber,
                      value: moneyInCase(item.amountPence),
                      meta: label(item.status),
                      action: item.id !== offer.id && (
                        <Button
                          size="xs"
                          variant="outline"
                          render={
                            <Link to="/sales/offers/$offerId" params={{ offerId: item.id }} />
                          }
                        >
                          Open
                        </Button>
                      ),
                    }))}
                  />
                </CardPanel>
              </Card>
            )}
          </div>
          {!!detail?.adjustments.length && (
            <AppraisalDefinitionList
              items={detail.adjustments.map((item) => ({
                id: item.id,
                label: date(item.effectiveDate),
                value:
                  moneyInCase(item.previousPricePence) + " to " + moneyInCase(item.newPricePence),
                meta: item.reason,
              }))}
            />
          )}
        </TabsPanel>
        <TabsPanel value="contacts" className={stack}>
          {active && p && !p.exchangeRecorded && (
            <Card>
              <CardHeader>
                <CardTitle>Buying group</CardTitle>
              </CardHeader>
              <CardPanel className={stack}>
                {d.buyers
                  .filter((b) => b.id !== offer.buyerPartyId)
                  .map((b) => (
                    <div className={group} key={b.id}>
                      {b.displayName}
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => updateGroup(b.id, b.displayName, "remove", "joint")}
                      >
                        Remove joint buyer
                      </Button>
                    </div>
                  ))}
                {d.checks
                  .filter((b) => terms.beneficialOwnerIds.includes(b.partyId))
                  .map((b) => (
                    <div className={group} key={b.id}>
                      {b.name}
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => updateGroup(b.partyId, b.name, "remove", "beneficial")}
                      >
                        Remove beneficial owner
                      </Button>
                    </div>
                  ))}
                <Input
                  type="search"
                  aria-label="Find joint buyers and beneficial owners"
                  placeholder="Find joint buyers or beneficial owners by name or email"
                  value={contactQuery}
                  onChange={(e) => setContactQuery(e.target.value)}
                />
                {contacts.error && (
                  <ErrorAlert
                    title="Could not load contacts."
                    onRetry={() => void contacts.refetch()}
                  />
                )}
                {search &&
                  contacts.data?.parties
                    .filter(
                      (contact) =>
                        ![
                          ...terms.jointBuyerIds,
                          ...terms.beneficialOwnerIds,
                          offer.buyerPartyId,
                        ].includes(contact.id),
                    )
                    .map((contact) => (
                      <div className={group} key={contact.id}>
                        {contact.displayName}
                        <span className="text-muted-foreground text-xs">{contact.id}</span>
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() =>
                            updateGroup(contact.id, contact.displayName, "add", "joint")
                          }
                        >
                          Add joint buyer
                        </Button>
                        {contact.kind === "person" && (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                              updateGroup(contact.id, contact.displayName, "add", "beneficial")
                            }
                          >
                            Add beneficial owner
                          </Button>
                        )}
                      </div>
                    ))}
              </CardPanel>
            </Card>
          )}
          {(open || active) && (
            <div className={group}>
              <Button
                onClick={() =>
                  ask({
                    ...target,
                    title: "Assign solicitors",
                    tag: "assignSolicitors",
                    fields: solicitorFields(d),
                  })
                }
              >
                Assign solicitors
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  ask({ title: "Add solicitor", tag: "addSolicitor", fields: contactFields })
                }
              >
                Add solicitor
              </Button>
            </div>
          )}
          <AppraisalDefinitionList
            items={[
              {
                id: "vendors",
                label: "Vendors",
                value: d.vendors.map((v) => v.displayName).join(", "),
              },
              {
                id: "vendorFirm",
                label: "Vendor solicitor",
                value: solicitor(parties.vendorSolicitorContactId),
              },
              {
                id: "buyers",
                label: "Buyers",
                value: d.buyers.map((b) => b.displayName).join(", "),
              },
              {
                id: "buyerFirm",
                label: "Buyer solicitor",
                value: solicitor(parties.buyerSolicitorContactId),
              },
              ...d.checks.map((v) => ({
                id: v.id,
                label: v.name,
                value: <StatusPill label={label(v.status)} tone={tone(v.status)} />,
                meta: v.expiresOn ? "Expires " + date(v.expiresOn) : null,
                action:
                  writable &&
                  (open || offer.status === "accepted") &&
                  (["pending", "in_progress", "expired"].includes(v.status) ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        ask({
                          base: { offerId: offer.id, verificationId: v.id },
                          version: offer.version,
                          title: "Record buyer check",
                          description: v.name,
                          tag: "recordBuyerCheck",
                          fields: verificationFields,
                        })
                      }
                    >
                      Record check
                    </Button>
                  ) : (
                    ["refer", "failed", "edd_required"].includes(v.status) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          ask({
                            base: { offerId: offer.id, verificationId: v.id },
                            version: offer.version,
                            title: "Review buyer check",
                            description: v.name,
                            tag: "resolveBuyerCheck",
                            fields: [
                              choice(
                                "action",
                                "Decision",
                                v.status === "edd_required"
                                  ? ["approve_edd", "reject_edd"]
                                  : manager
                                    ? ["retry", "manual_override", "decline"]
                                    : ["retry"],
                              ),
                              required("note", "Decision evidence", "textarea"),
                            ],
                          })
                        }
                      >
                        Review
                      </Button>
                    )
                  )),
              })),
            ]}
          />
        </TabsPanel>
        {detail && (
          <TabsPanel value="chain" className={stack}>
            <div className={group}>
              <StatusPill
                label={
                  detail.chainSummary.chainReadyForExchange
                    ? "Ready for exchange"
                    : "Awaiting links"
                }
                tone={detail.chainSummary.chainReadyForExchange ? "success" : "warning"}
              />
              {ongoing &&
                (["lower", "upper"] as const).map((direction) => (
                  <Button
                    key={direction}
                    variant="outline"
                    onClick={() =>
                      ask({
                        base: { ...base, direction },
                        version,
                        title: "Add " + direction + " link",
                        tag: "upsertChainMember",
                        nested: "member",
                        fields: chainFields(offer.currencyCode),
                      })
                    }
                  >
                    Add {direction} link
                  </Button>
                ))}
            </div>
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      "Position",
                      "Property",
                      "Agency",
                      "Solicitor",
                      "Status",
                      "Progress",
                      "Actions",
                    ].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.chain.map((m, i) => (
                    <TableRow key={m.id}>
                      <TableCell>{m.isSubjectAnchor ? "Subject" : m.position}</TableCell>
                      <TableCell>
                        {m.propertyAddress}
                        <div className="text-muted-foreground text-xs">
                          {money(m.agreedPricePence, m.currencyCode)}
                        </div>
                      </TableCell>
                      <TableCell>
                        {m.sellingAgencyName}
                        <div className="text-muted-foreground text-xs">{m.sellingAgencyPhone}</div>
                      </TableCell>
                      <TableCell>{m.solicitor ?? "—"}</TableCell>
                      <TableCell>
                        <StatusPill label={label(m.memberStatus)} tone={tone(m.memberStatus)} />
                        {m.endOfChainReason && <div>{label(m.endOfChainReason)}</div>}
                      </TableCell>
                      <TableCell>
                        {m.completedCount} / {SALES.steps}
                        {detail.chainSummary.weakestMilestoneLinkId === m.id && (
                          <div className="text-muted-foreground text-xs">Least advanced</div>
                        )}
                      </TableCell>
                      <TableCell>
                        {ongoing && !m.isSubjectAnchor && (
                          <div className={group}>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                ask({
                                  base: { ...base, memberId: m.id },
                                  version,
                                  title: "Update link",
                                  tag: "upsertChainMember",
                                  nested: "member",
                                  fields: chainFields(offer.currencyCode, m),
                                })
                              }
                            >
                              Edit
                            </Button>
                            {[-1, 1].map(
                              (dir) =>
                                (detail.chain[i + dir]?.position ?? 0) * m.position > 0 && (
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    key={dir}
                                    onClick={() => move(m, dir)}
                                  >
                                    {dir < 0 ? "Up" : "Down"}
                                  </Button>
                                ),
                            )}
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                ask({
                                  base: { ...base, memberId: m.id },
                                  version,
                                  title: "Remove link",
                                  tag: "removeChainMember",
                                  description: m.propertyAddress,
                                  destructive: true,
                                })
                              }
                            >
                              Remove
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </TabsPanel>
        )}
        {detail && (
          <TabsPanel value="fees" className={stack}>
            {!detail.invoices.length && (
              <p className="text-sm text-muted-foreground">No invoices raised.</p>
            )}
            {detail.invoices.map((b) => (
              <Card key={b.id}>
                <CardHeader>
                  <CardTitle>
                    {b.invoiceNumber} / {label(b.kind)}
                  </CardTitle>
                </CardHeader>
                <CardPanel className={stack}>
                  <AppraisalDefinitionList
                    items={[
                      {
                        id: "amount",
                        label: "Invoice total",
                        value: money(b.totalPence, "GBP"),
                        meta: "Due " + date(b.dueDate),
                      },
                      {
                        id: "balance",
                        label: "Outstanding",
                        value: money(b.balancePence, "GBP"),
                        meta: label(b.status),
                        action: b.balancePence > 0 && (manager || d.role === "accounts") && (
                          <Button
                            size="sm"
                            onClick={() =>
                              ask({
                                base: { ...base, chargeId: b.id },
                                version,
                                title: "Record receipt",
                                description:
                                  "Enter the cleared office bank transaction for " +
                                  b.invoiceNumber +
                                  ". Bank reconciliation is separate.",
                                tag: "recordSalesReceipt",
                                fields: [
                                  required("paymentDate", "Cleared date", "date", today),
                                  required("bankTransactionId", "Unique bank transaction ID"),
                                  required("reference", "Remittance reference"),
                                  required(
                                    "amountPence",
                                    "Received (GBP)",
                                    "amount",
                                    String(b.balancePence / 100),
                                  ),
                                ],
                              })
                            }
                          >
                            Record receipt
                          </Button>
                        ),
                      },
                      ...b.receipts.map((r) => ({
                        id: r.id,
                        label: date(r.paymentDate),
                        value: money(r.amountPence, "GBP") + " / " + r.reference,
                        meta: r.reversed
                          ? "Reversed"
                          : r.reconciled
                            ? "Reconciled"
                            : "Awaiting reconciliation",
                        action: manager && !r.reversed && (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                              ask({
                                base: { ...base, paymentId: r.id },
                                version,
                                title: "Reverse receipt",
                                tag: "reverseSalesReceipt",
                                destructive: true,
                                description: r.reference,
                                fields: [required("reason", "Reason", "textarea")],
                              })
                            }
                          >
                            Reverse receipt
                          </Button>
                        ),
                      })),
                    ]}
                  />
                </CardPanel>
              </Card>
            ))}
          </TabsPanel>
        )}
        <TabsPanel value="documents" className={stack}>
          {!d.documents.length && (
            <p className="text-muted-foreground text-sm">No documents yet.</p>
          )}
          {d.documents.map((doc) => (
            <Card key={doc.id}>
              <CardPanel className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-sm">
                      {label(doc.kind)} v{doc.version} / {label(doc.recipient)}
                    </div>
                    <div className="text-muted-foreground text-xs">{date(doc.createdAt)}</div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    render={<a href={apiOrigin + "/api/v1/sales/documents/" + doc.id} />}
                  >
                    Download PDF
                  </Button>
                </div>
                {doc.deliveries.map((r) => (
                  <div key={r.id} className={group}>
                    <StatusPill label={label(r.status)} tone={tone(r.status)} />
                    <span className="text-muted-foreground text-xs">
                      {r.email ?? "Post"} {r.reference}
                    </span>
                    {ongoing &&
                      p &&
                      !p.memorandumRevisionRequired &&
                      doc.version === p.memorandumVersion &&
                      ["awaiting_dispatch", "review"].includes(r.status) && (
                        <>
                          {r.email && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                ask({
                                  base: { ...base, deliveryId: r.id, email: r.email },
                                  version,
                                  title: "Queue email",
                                  description:
                                    "Send the " + label(doc.recipient) + " PDF to " + r.email + ".",
                                  tag: "queueDelivery",
                                  fields: [
                                    required(
                                      "permissionConfirmed",
                                      "I checked the address, contact permissions and bounce history",
                                      "checkbox",
                                    ),
                                    ...(r.status === "review"
                                      ? [
                                          required(
                                            "retryConfirmed",
                                            "I checked the provider and confirmed this message was not sent",
                                            "checkbox",
                                          ),
                                        ]
                                      : []),
                                  ],
                                })
                              }
                            >
                              Queue email
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() =>
                              ask({
                                base: { ...base, deliveryId: r.id },
                                version,
                                title: "Record dispatch",
                                description: label(doc.recipient) + " v" + doc.version,
                                tag: "confirmDelivery",
                                fields: [required("reference", "Dispatch evidence reference")],
                              })
                            }
                          >
                            Record dispatch
                          </Button>
                        </>
                      )}
                  </div>
                ))}
              </CardPanel>
            </Card>
          ))}
        </TabsPanel>
        <TabsPanel value="history" className={stack}>
          {taskError && <ErrorAlert {...taskError} />}
          {!!d.tasks.length && (
            <AppraisalDefinitionList
              items={d.tasks.map((t) => ({
                id: t.id,
                label: date(t.dueAt),
                value: t.title,
                meta: label(t.status),
                action: writable && t.status === "open" && (
                  <Button
                    variant="outline"
                    size="xs"
                    loading={completeTask.isPending}
                    onClick={() => completeTask.mutate(t.id)}
                  >
                    Complete task
                  </Button>
                ),
              }))}
            />
          )}
          <AppraisalDefinitionList
            items={d.activity.map((e) => ({
              id: e.id,
              label: date(e.createdAt),
              value: label(e.action.replaceAll(".", " ")),
              meta: e.note ?? e.actor,
            }))}
          />
        </TabsPanel>
      </Tabs>
      {dialog}
    </main>
  )
}
