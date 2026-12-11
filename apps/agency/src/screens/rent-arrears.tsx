import { useState } from "react"
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { rentAmount, poundsText } from "@proply/client/arrears"
import { HoldReason, type CaseDetail } from "@proply/contracts/arrears"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardHeader,
  CardContent,
  CardDescription,
  CardTitle,
} from "@proply/ui/components/card"
import { Checkbox } from "@proply/ui/components/checkbox"
import {
  Dialog,
  DialogPopup,
  DialogPanel,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@proply/ui/components/dialog"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "@proply/ui/components/menu"
import { Input } from "@proply/ui/components/input"
import { Textarea } from "@proply/ui/components/textarea"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { StatBand } from "@proply/ui/components/stat-band"
import { Tabs, TabsList, TabsTab, TabsPanel } from "@proply/ui/components/tabs"
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "@proply/ui/components/table"
import { toastManager } from "@proply/ui/components/toast"
import { apiOrigin } from "../lib/rpc"
import { useStaffAccess } from "./instructions/shared/queries"
import {
  actions,
  arrears,
  band,
  bands,
  stageLabel,
  words,
  submitArrears,
  type Operation,
  type Draft,
} from "./arrears-actions"

export interface RentArrearsScreenProps {
  branchId?: string
}
const holds = HoldReason.literals.map((value) => ({ value, label: words(value) }))
const deskFilters = [
  { value: "any", label: "All accounts" },
  { value: "due", label: "Overdue" },
  { value: "held", label: "On hold" },
  { value: "plan", label: "Payment plan" },
  { value: "insurance", label: "Notify insurer" },
]
const bases = [
  { value: "disabled", label: "Disabled" },
  { value: "from_day_15", label: "From day 15" },
  { value: "from_due_date", label: "From the day after the due date, once eligible" },
] as const
const managerActions = [
  "configure",
  "hold",
  "release",
  "benefit",
  "escalate",
  "link",
  "rate",
  "notice",
  "possession",
  "transfer",
  "write_off",
] as const
const accountsActions = [
  "sweep",
  "bank",
  "accrue",
  "waive",
  "notify",
  "claim",
  "payout",
  "reimburse",
] as const
const stamp = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  })
const caseUrl = (id: string) => apiOrigin + "/api/v1/arrears/" + encodeURIComponent(id)
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Check your access and refresh this account."
const planLimit = 156
export function RentArrearsScreen({ branchId = "all" }: RentArrearsScreenProps) {
  const client = useQueryClient()
  const { me, workspace, isManager } = useStaffAccess()
  const canPost = isManager || me?.role === "accounts"
  const branches = workspace?.branches.filter((b) => me?.branchIds.includes(b.id)) ?? []
  const [scope, setScope] = useState<string>()
  const branch = scope ?? branches.find((b) => b.id === branchId)?.id ?? "all"
  const [selected, setSelected] = useState("")
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState("any")
  const [age, setAge] = useState("all")
  const [draft, setDraft] = useState<Draft>()
  const [reason, setReason] = useState<typeof HoldReason.Type>("bank_error_investigation")
  const [basis, setBasis] = useState<CaseDetail["policy"]["interestBasis"]>("disabled")
  const [party, setParty] = useState("")
  const [repaymentCycle, setRepaymentCycle] = useState("")
  const [ground, setGround] = useState("8")
  const [count, setCount] = useState(1)
  const root = ["ledger", "arrears", workspace?.organisationId, me?.userId]
  const list = useInfiniteQuery({
    queryKey: [...root, "list", branch],
    enabled: !!me,
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      arrears((c) =>
        c.ArrearsListCases({
          ...(branch !== "all" ? { branchId: branch } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const rows = list.data?.pages.flatMap((page) => page.items) ?? []
  const visible = rows
    .filter((row) => {
      if (
        (filter === "due" && !row.principalPence) ||
        (filter === "held" && !row.blockedBy.length) ||
        (filter === "plan" && !row.hasPlan) ||
        (filter === "insurance" && !row.deadline)
      )
        return false
      return (
        (age === "all" || (band(row) === age && row.principalPence > 0n)) &&
        [row.reference, row.address].some((x) =>
          x.toLowerCase().includes(query.trim().toLowerCase()),
        )
      )
    })
    .toSorted((a, b) => b.ageDays - a.ageDays || a.reference.localeCompare(b.reference))
  const id = visible.find((row) => row.id === selected)?.id ?? visible[0]?.id ?? ""
  const detail = useQuery({
    queryKey: [...root, "case", id],
    enabled: !!id,
    queryFn: () => arrears((c) => c.ArrearsGetCase({ id })),
    refetchOnWindowFocus: true,
    retry: false,
  })
  const d = detail.data
  const activeBranch = d?.summary.branchId ?? ""
  const rates = useQuery({
    queryKey: [...root, "rates", activeBranch],
    enabled: !!activeBranch && canPost,
    queryFn: () => arrears((c) => c.ArrearsListBoeBaseRates({ branchId: activeBranch })),
    retry: false,
  })
  const refresh = () => client.invalidateQueries({ queryKey: root })
  const mutation = useMutation({
    mutationFn: (form: FormData) => {
      if (!draft) throw new Error("Choose an action.")
      return submitArrears(draft, form)
    },
    onSuccess: async (result) => {
      setDraft(undefined)
      toastManager.add({
        title: result.replayed ? "Already recorded" : "Account updated",
        type: "success",
      })
      await refresh()
    },
    retry: false,
  })
  const choose = (kind: Operation, deliveryId?: string) => {
    if (!d) return
    mutation.reset()
    setCount(1)
    setParty("")
    setRepaymentCycle(d.recoveries[0]?.cycleId ?? "")
    setGround(d.lifecycle?.notice?.grounds.find((g) => ["8", "10", "11"].includes(g)) ?? "8")
    setReason(
      kind === "release"
        ? (d.state.holds[0]?.reason ?? "decant_rent_abatement")
        : "bank_error_investigation",
    )
    setBasis(d.policy.interestBasis)
    setDraft({
      kind,
      detail: d,
      idempotencyKey: crypto.randomUUID(),
      ...(deliveryId ? { deliveryId } : {}),
    })
  }
  const op = draft?.kind
  const original = draft?.detail
  const benefit = original?.state.benefit
  const policy = original?.policy
  const showBenefit = op === "benefit" || (op === "hold" && reason.startsWith("uc_"))
  const menus = [
    { name: "Accounts", items: canPost ? accountsActions : [] },
    { name: "Management", items: isManager ? managerActions : [] },
  ] as const
  const total = visible.reduce((sum, r) => sum + r.principalPence, 0n)
  const discrepancy =
    original &&
    d?.summary.id === original.summary.id &&
    original.summary.version !== d.summary.version
  return (
    <div className="grid min-w-0 gap-5">
      <PageHeader
        title="Rent arrears"
        description="Review rent, bank checks, repayment plans and insurer deadlines."
        actions={
          <Button variant="outline" onClick={() => void refresh()} disabled={list.isFetching}>
            Refresh
          </Button>
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <Field className="min-w-48 flex-1">
          <FieldLabel>Find a loaded account</FieldLabel>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tenancy or address"
          />
        </Field>
        <SelectField
          label="Branch"
          value={branch}
          onValueChange={(value) => {
            setSelected("")
            setScope(value)
          }}
          options={[
            { value: "all", label: "All permitted branches" },
            ...branches.map((x) => ({ value: x.id, label: x.name })),
          ]}
        />
        <SelectField label="Show" value={filter} options={deskFilters} onValueChange={setFilter} />
        <SelectField
          label="Age"
          value={age}
          options={[
            { value: "all", label: "Any age" },
            ...bands.map((b) => ({ value: b.label, label: b.label })),
          ]}
          onValueChange={setAge}
        />
      </div>
      {list.isPending ? (
        <p role="status">Loading accounts…</p>
      ) : list.isError ? (
        <ErrorAlert
          title="Could not load accounts"
          message={errorText(list.error)}
          onRetry={() => void refresh()}
        />
      ) : !list.data.pages[0]?.sourceReady ? (
        <ErrorAlert
          variant="warning"
          title="No client account is configured"
          message="Set up branch billing before collecting rent."
        />
      ) : (
        <>
          <StatBand
            items={[
              {
                id: "principal",
                label: "Overdue rent",
                value: rentAmount(total),
                hint: "Visible accounts",
              },
              {
                id: "cases",
                label: "Overdue",
                value: visible.filter((r) => r.principalPence > 0n).length,
              },
              {
                id: "holds",
                label: "On hold",
                value: visible.filter((r) => r.blockedBy.length > 0).length,
              },
              {
                id: "insurers",
                label: "Insurer due",
                value: visible.filter((r) => r.deadline).length,
              },
            ]}
          />
          <Card>
            <Table variant="card">
              <TableHeader>
                <TableRow>
                  {[
                    "Tenancy",
                    "Property",
                    "Rent overdue",
                    "Age",
                    "Stage",
                    "Bank check",
                    "Notify by",
                  ].map((label) => (
                    <TableHead key={label}>{label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((row) => (
                  <TableRow key={row.id} data-state={row.id === id ? "selected" : undefined}>
                    <TableCell>
                      <Button
                        variant={row.id === id ? "default" : "outline"}
                        size="sm"
                        onClick={() => setSelected(row.id)}
                        aria-pressed={row.id === id}
                      >
                        {row.reference}
                      </Button>
                    </TableCell>
                    <TableCell className="max-w-64 whitespace-normal">{row.address}</TableCell>
                    <TableCell className="tabular-nums">{rentAmount(row.principalPence)}</TableCell>
                    <TableCell>{row.ageDays} days</TableCell>
                    <TableCell>
                      <Badge variant={row.blockedBy.length ? "warning" : "secondary"}>
                        {row.blockedBy.length ? "On hold" : stageLabel(row)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={row.gate === "verified" ? "success" : "outline"}>
                        {words(row.gate)}
                      </Badge>
                    </TableCell>
                    <TableCell>{row.deadline ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {!visible.length && (
              <CardContent>No monitored tenancies match these filters.</CardContent>
            )}
            {list.hasNextPage && (
              <CardContent>
                <Button
                  disabled={list.isFetching}
                  onClick={() => void list.fetchNextPage()}
                  variant="outline"
                >
                  Load more accounts
                </Button>
              </CardContent>
            )}
          </Card>
          {detail.isError ? (
            <ErrorAlert
              title="Account unavailable"
              message={errorText(detail.error)}
              onRetry={() => void detail.refetch()}
            />
          ) : d ? (
            <Card key={id}>
              <CardHeader>
                <CardDescription>{d.summary.address}</CardDescription>
                <CardTitle>{d.summary.reference}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Badge>{stageLabel(d.summary)}</Badge>
                  <strong>{rentAmount(d.summary.principalPence)} rent due</strong>
                  <span>{rentAmount(d.interestPence)} interest</span>
                  <span>{rentAmount(d.rentPence)} per rent period</span>
                </div>
                {d.summary.blockedBy.length > 0 && (
                  <ErrorAlert
                    variant="warning"
                    title="Collection paused"
                    items={d.summary.blockedBy.map(words)}
                  />
                )}
                {d.summary.gate !== "verified" && (
                  <ErrorAlert
                    variant="warning"
                    title={"Bank check " + words(d.summary.gate)}
                    message="Check today's receipts before chasing. Accounts can confirm clearance from 09:00 to 14:00 London time on working days."
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => choose("plan")}>
                    {d.summary.hasPlan ? "Replace plan" : actions.plan}
                  </Button>
                  {menus
                    .filter((m) => m.items.length)
                    .map((m) => (
                      <Menu key={m.name}>
                        <MenuTrigger render={<Button variant="outline" size="sm" />}>
                          {m.name}
                        </MenuTrigger>
                        <MenuPopup align="start">
                          {m.items.map((kind) => (
                            <MenuItem
                              key={kind}
                              onClick={() => choose(kind)}
                              disabled={
                                (kind === "reimburse" && !d.recoveries.length) ||
                                (kind === "notice" && d.lifecycle?.notice?.kind !== "section_8") ||
                                (kind === "possession" && !d.lifecycle?.possession) ||
                                (kind === "release" &&
                                  !d.state.holds.length &&
                                  !d.abatement.some(
                                    (a) => !d.state.decantReleases.includes(a.decantId),
                                  ))
                              }
                            >
                              {actions[kind]}
                            </MenuItem>
                          ))}
                        </MenuPopup>
                      </Menu>
                    ))}
                </div>
                <Tabs defaultValue="rent" className="min-w-0">
                  <TabsList className="flex h-auto flex-wrap justify-start">
                    {["Rent", "Plans", "Holds", "Letters", "Insurance", "Legal", "History"].map(
                      (tab) => (
                        <TabsTab key={tab} value={tab.toLowerCase()}>
                          {tab}
                        </TabsTab>
                      ),
                    )}
                  </TabsList>
                  <TabsPanel value="rent" className="grid gap-3 py-3">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Demand</TableHead>
                          <TableHead>Due</TableHead>
                          <TableHead>Amount</TableHead>
                          <TableHead>Balance</TableHead>
                          <TableHead>Allocation history</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {d.demands.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell>
                              {item.invoiceNumber}
                              {item.excludeFromArrears && <Badge variant="outline">Excluded</Badge>}
                            </TableCell>
                            <TableCell>{item.dueDate}</TableCell>
                            <TableCell>{rentAmount(item.totalPence)}</TableCell>
                            <TableCell>{rentAmount(item.balancePence)}</TableCell>
                            <TableCell>
                              {item.allocations.map((a) => (
                                <p key={a.id}>
                                  {a.paymentDate} {rentAmount(a.amountPence)}{" "}
                                  {a.reversed ? "Reversed" : "Allocated"}
                                </p>
                              ))}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <p>Interest policy {words(d.policy.interestBasis)}</p>
                    {rates.isError && (
                      <ErrorAlert
                        title="Could not load Bank Rate history"
                        onRetry={() => void rates.refetch()}
                      />
                    )}
                    {rates.data?.map((rate) => (
                      <p key={rate.effectiveDate}>
                        Bank Rate {rate.baseRateBps} basis points from {rate.effectiveDate},
                        verified through {rate.verifiedThrough}
                      </p>
                    ))}
                    {d.postings.map((p) => (
                      <p key={p.id}>
                        {words(p.kind)} {rentAmount(p.amountPence)} {p.reference}{" "}
                        <span className="text-muted-foreground">{p.journalId}</span>
                      </p>
                    ))}
                  </TabsPanel>
                  <TabsPanel value="plans" className="grid gap-3 py-3">
                    {!d.state.plans.length && <p>No repayment plan recorded.</p>}
                    {d.state.plans.map((p) => (
                      <div className="grid gap-2" key={p.id}>
                        <p>
                          <Badge>{p.status}</Badge> Approved {p.approvedOn} {p.approval}
                        </p>
                        {p.instalments.map((part, i) => (
                          <p key={part.dueDate}>
                            {part.dueDate} {rentAmount(part.ongoingRentPence)} rent +{" "}
                            {rentAmount(part.arrearsPence)} repayment{" "}
                            {i < p.paidCount ? "Paid" : ""}
                          </p>
                        ))}
                      </div>
                    ))}
                  </TabsPanel>
                  <TabsPanel value="holds" className="grid gap-3 py-3">
                    {!d.summary.blockedBy.length && <p>No active holds.</p>}
                    {d.state.holds.map((h) => (
                      <p key={h.reason}>
                        {words(h.reason)}. Review {h.reviewDate}. {h.note}
                      </p>
                    ))}
                    {d.abatement.map((a) => (
                      <p key={a.decantId}>
                        Decant {a.startDate} to {a.endDate ?? "present"}.{" "}
                        {a.permanent
                          ? "Permanent"
                          : a.resumeAfter
                            ? "Review from " + stamp(a.resumeAfter)
                            : "Awaiting return"}
                      </p>
                    ))}
                    {d.state.benefit && (
                      <p>
                        Delayed benefits {rentAmount(d.state.benefit.pendingPence)}. Next expected{" "}
                        {d.state.benefit.nextExpectedDate ?? "unknown"}.
                      </p>
                    )}
                  </TabsPanel>
                  <TabsPanel value="letters" className="grid gap-3 py-3">
                    {!d.deliveries.length && <p>No messages for this tenancy.</p>}
                    {d.deliveries.map((message) => (
                      <div className="grid gap-2 border-b pb-3" key={message.id}>
                        <div className="flex flex-wrap items-center gap-2">
                          <strong>{message.subject}</strong>
                          <Badge variant="outline">{message.channel}</Badge>
                          <Badge>{message.status}</Badge>
                          <span>{stamp(message.createdAt)}</span>
                        </div>
                        <p className="whitespace-pre-line text-sm">{message.body}</p>
                        {message.receipt && <p>Evidence {message.receipt}</p>}
                        {message.channel === "post" && message.status === "pending" && (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              render={
                                <a
                                  href={caseUrl(id) + "/letters/" + encodeURIComponent(message.id)}
                                />
                              }
                            >
                              Download letter
                            </Button>
                            <Button onClick={() => choose("post", message.id)}>
                              Confirm posting
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </TabsPanel>
                  <TabsPanel value="insurance" className="grid gap-3 py-3">
                    <p>Policy {d.policy.rgi?.policyNumber ?? "not recorded"}</p>
                    <p>Notification deadline {d.state.rgiDeadline ?? "not set"}</p>
                    <p>Insurer reference {d.state.insurerReference ?? "not notified"}</p>
                    <p>Claim {d.state.claimReference ?? "not submitted"}</p>
                    <p>Indemnity received {rentAmount(d.indemnifiedPence)}</p>
                    {d.recoveries.map((r) => (
                      <div key={r.cycleId} className="flex flex-wrap gap-2">
                        <span>Repay insurer for claim {r.claimReference}</span>
                        <strong>{rentAmount(r.availablePence)}</strong>
                      </div>
                    ))}
                    {d.policy.evidence.map((e) => (
                      <p key={e}>{e}</p>
                    ))}
                    {canPost && d.policy.rgi && (
                      <div>
                        <Button variant="outline" render={<a href={caseUrl(id) + "/claim-pack"} />}>
                          Download claim pack
                        </Button>
                      </div>
                    )}
                  </TabsPanel>
                  <TabsPanel value="legal" className="grid gap-3 py-3">
                    <p>
                      Eligible rent after benefit deductions{" "}
                      {rentAmount(d.readiness.effectivePence)}
                    </p>
                    <p>
                      Ground 8 threshold{" "}
                      {d.readiness.thresholdPence === null
                        ? "requires legal review"
                        : rentAmount(d.readiness.thresholdPence)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {([8, 10, 11] as const).map((g) => (
                        <Badge
                          key={g}
                          variant={d.readiness[`ground${g}`] ? "success" : "secondary"}
                        >
                          Ground {g} {d.readiness[`ground${g}`] ? "for review" : "blocked"}
                        </Badge>
                      ))}
                    </div>
                    {d.readiness.blockedBy.map((b) => (
                      <p key={b}>{words(b)}</p>
                    ))}
                    {d.state.notice && (
                      <p>
                        Service {d.state.notice.serviceDate}. Expiry {d.state.notice.expiryDate}.
                      </p>
                    )}
                    {d.state.proceedings && (
                      <p>
                        Claim {d.state.proceedings.claim}. Hearing {d.state.proceedings.hearingDate}
                        .
                      </p>
                    )}
                    {d.lifecycleAvailable ? (
                      <>
                        <p>
                          Record service and proceedings in the tenancy lifecycle before confirming
                          them here.
                        </p>
                        <div>
                          <Button
                            variant="outline"
                            render={
                              <a
                                href={
                                  "/tenancies/" +
                                  encodeURIComponent(d.summary.tenancyId) +
                                  "/lifecycle"
                                }
                              />
                            }
                          >
                            Open tenancy lifecycle
                          </Button>
                        </div>
                      </>
                    ) : (
                      <ErrorAlert
                        variant="warning"
                        title="Tenancy lifecycle is unavailable"
                        message="Legal actions require a verified record from tenancy management."
                      />
                    )}
                  </TabsPanel>
                  <TabsPanel value="history" className="grid gap-3 py-3">
                    {d.history.map((item, i) => (
                      <div key={item.at + i} className="flex flex-wrap gap-3 text-sm">
                        <span>{stamp(item.at)}</span>
                        <strong>{words(item.action.replaceAll(".", " "))}</strong>
                        <span>{item.detail}</span>
                      </div>
                    ))}
                  </TabsPanel>
                </Tabs>
              </CardContent>
            </Card>
          ) : id ? (
            <p role="status">Loading tenancy…</p>
          ) : null}
        </>
      )}

      <Dialog
        open={!!draft}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setDraft(undefined)
        }}
      >
        {op && original && policy && (
          <DialogPopup className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{actions[op]}</DialogTitle>
              <DialogDescription>
                {original.summary.reference} at {original.summary.address}. Overdue rent{" "}
                {rentAmount(original.summary.principalPence)}.
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <form
                id="arrears-action"
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  mutation.mutate(new FormData(event.currentTarget))
                }}
              >
                {op === "configure" && (
                  <>
                    <SelectField
                      label="Interest calculation"
                      value={basis}
                      options={bases}
                      onValueChange={setBasis}
                    />
                    <input type="hidden" name="basis" value={basis} />
                    <Field>
                      <FieldLabel>Signed interest clause reference</FieldLabel>
                      <Input
                        required={basis !== "disabled"}
                        defaultValue={policy.clauseEvidence ?? ""}
                        name="clause"
                      />
                    </Field>
                    <Field>
                      <FieldLabel>Verified payment instructions</FieldLabel>
                      <Input name="instructions" defaultValue={policy.bankInstructions ?? ""} />
                    </Field>
                    <Field>
                      <FieldLabel>Rent guarantee policy number</FieldLabel>
                      <Input name="policy" defaultValue={policy.rgi?.policyNumber ?? ""} />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field>
                        <FieldLabel>Notify within days</FieldLabel>
                        <Input
                          name="notifyWithinDays"
                          type="number"
                          min={14}
                          max={30}
                          defaultValue={policy.rgi?.notifyWithinDays}
                        />
                      </Field>
                      <Field>
                        <FieldLabel>Policy expiry</FieldLabel>
                        <Input name="expires" type="date" defaultValue={policy.rgi?.expires} />
                      </Field>
                    </div>
                    <Field>
                      <FieldLabel>
                        Evidence references, one per line. Use document:ID to attach a tenancy PDF.
                      </FieldLabel>
                      <Textarea name="documents" defaultValue={policy.evidence.join("\n")} />
                    </Field>
                    {original.parties
                      .filter((p) => p.role === "guarantor" && !p.movedOutDate)
                      .map((p) => {
                        const guarantee = policy.guarantees.find((g) => g.partyId === p.id)
                        return (
                          <div key={p.id} className="grid gap-3">
                            <Field>
                              <FieldLabel>{p.name} signed guarantee reference</FieldLabel>
                              <Input
                                name={"guarantee-" + p.id}
                                defaultValue={guarantee?.evidence}
                              />
                            </Field>
                            <Field>
                              <FieldLabel>Guarantee cap in pounds, blank if unlimited</FieldLabel>
                              <Input
                                inputMode="decimal"
                                name={"limit-" + p.id}
                                defaultValue={
                                  guarantee?.limitPence ? poundsText(guarantee.limitPence) : ""
                                }
                              />
                            </Field>
                          </div>
                        )
                      })}
                    {original.parties
                      .filter((p) => p.email)
                      .map((p) => (
                        <FieldLabel key={p.id}>
                          <Checkbox
                            name="blocked"
                            value={p.id}
                            defaultChecked={policy.blockedEmails.includes(p.id)}
                          />
                          Suppress email to {p.name}
                        </FieldLabel>
                      ))}
                  </>
                )}
                {(op === "hold" || op === "release") && (
                  <>
                    <SelectField
                      label="Reason"
                      value={reason}
                      options={
                        op === "hold"
                          ? holds
                          : holds.filter(
                              (h) =>
                                original.state.holds.some((x) => x.reason === h.value) ||
                                (h.value === "decant_rent_abatement" &&
                                  original.abatement.some(
                                    (a) => !original.state.decantReleases.includes(a.decantId),
                                  )),
                            )
                      }
                      onValueChange={setReason}
                    />
                    <input type="hidden" value={reason} name="reason" />
                    {op === "hold" && (
                      <Field>
                        <FieldLabel>Review on</FieldLabel>
                        <Input name="reviewDate" type="date" required />
                      </Field>
                    )}
                    <Field>
                      <FieldLabel>Decision and evidence</FieldLabel>
                      <Input name="note" required />
                    </Field>
                  </>
                )}
                {showBenefit && (
                  <>
                    {op === "benefit" && (
                      <FieldLabel>
                        <Checkbox name="clear" />
                        Clear benefit details after release
                      </FieldLabel>
                    )}
                    <Field>
                      <FieldLabel>Benefit claim reference</FieldLabel>
                      <Input name="claimReference" defaultValue={benefit?.claimReference} />
                    </Field>
                    <Field>
                      <FieldLabel>Verified delayed benefits (£)</FieldLabel>
                      <Input
                        inputMode="decimal"
                        name="pending"
                        defaultValue={poundsText(benefit?.pendingPence ?? 0n)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel>Expected four-weekly payment (£)</FieldLabel>
                      <Input
                        inputMode="decimal"
                        name="expected"
                        defaultValue={poundsText(benefit?.expectedFourWeeklyPence ?? 0n)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel>Next expected payment</FieldLabel>
                      <Input
                        type="date"
                        name="nextExpectedDate"
                        defaultValue={benefit?.nextExpectedDate ?? ""}
                      />
                    </Field>
                    <Field>
                      <FieldLabel>Monthly top-up (£)</FieldLabel>
                      <Input
                        inputMode="decimal"
                        name="topUp"
                        defaultValue={poundsText(benefit?.monthlyTopUpPence ?? 0n)}
                      />
                    </Field>
                  </>
                )}
                {op === "plan" && (
                  <>
                    <p>
                      Each repayment is in addition to the regular rent of{" "}
                      {rentAmount(original.rentPence)}. Repayments must cover the arrears in full.
                    </p>
                    {original.summary.hasPlan && (
                      <ErrorAlert variant="warning" title="This will replace the active schedule" />
                    )}
                    <Field>
                      <FieldLabel>Written landlord approval</FieldLabel>
                      <Input name="approval" required />
                    </Field>
                    <Field>
                      <FieldLabel>Approval date</FieldLabel>
                      <Input type="date" name="approvedOn" required />
                    </Field>
                    <FieldLabel>
                      <Checkbox name="waive" />
                      Pause interest while the plan is active
                    </FieldLabel>
                    {Array.from({ length: count }, (_, i) => (
                      <div className="grid grid-cols-2 gap-3" key={i}>
                        <Field>
                          <FieldLabel>Due date {i + 1}</FieldLabel>
                          <Input type="date" name="dueDate" required />
                        </Field>
                        <Field>
                          <FieldLabel>Repayment (£)</FieldLabel>
                          <Input inputMode="decimal" name={"amount" + i} required />
                        </Field>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={count >= planLimit}
                        onClick={() => setCount((n) => n + 1)}
                      >
                        Add instalment
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={count === 1}
                        onClick={() => setCount((n) => n - 1)}
                      >
                        Remove last
                      </Button>
                    </div>
                  </>
                )}
                {op === "bank" && (
                  <p>
                    Confirm that today’s cleared receipts for this branch have been checked and
                    allocated. This enables collection for all tenancies on the client account.
                  </p>
                )}
                {op === "rate" && (
                  <>
                    <Field>
                      <FieldLabel>Bank Rate in basis points</FieldLabel>
                      <Input type="number" name="baseRateBps" min={0} required />
                    </Field>
                    <Field>
                      <FieldLabel>Effective date</FieldLabel>
                      <Input type="date" name="effectiveDate" required />
                    </Field>
                    <Field>
                      <FieldLabel>Verified through</FieldLabel>
                      <Input type="date" name="verifiedThrough" required />
                    </Field>
                  </>
                )}
                {op === "notify" && (
                  <Field>
                    <FieldLabel>Date notified</FieldLabel>
                    <Input type="date" name="notifiedOn" required />
                  </Field>
                )}
                {["payout", "reimburse", "claim", "notify", "possession"].includes(op) && (
                  <Field>
                    <FieldLabel>
                      {op === "notify"
                        ? "Insurer reference"
                        : op === "claim"
                          ? "Submitted claim reference"
                          : op === "possession"
                            ? "Court claim reference"
                            : "Bank transaction reference"}
                    </FieldLabel>
                    <Input
                      name="reference"
                      required
                      defaultValue={
                        op === "possession" ? original.lifecycle?.possession?.claim : undefined
                      }
                    />
                  </Field>
                )}
                {op === "reimburse" && (
                  <>
                    <SelectField
                      label="Claim and amount available"
                      value={repaymentCycle}
                      options={original.recoveries.map((r) => ({
                        value: r.cycleId,
                        label: r.claimReference + " (" + rentAmount(r.availablePence) + ")",
                      }))}
                      onValueChange={setRepaymentCycle}
                    />
                    <input type="hidden" name="cycleId" value={repaymentCycle} />
                  </>
                )}
                {(op === "payout" || op === "reimburse") && (
                  <Field>
                    <FieldLabel>Amount received or paid (£)</FieldLabel>
                    <Input name="amount" required inputMode="decimal" />
                  </Field>
                )}
                {op === "post" && (
                  <p className="whitespace-pre-line">
                    {original.deliveries.find((x) => x.id === draft?.deliveryId)?.body}
                  </p>
                )}
                {op === "notice" && (
                  <>
                    <p>
                      Confirm previously recorded service in the tenancy lifecycle. This action does
                      not serve a notice.
                    </p>
                    <SelectField
                      label="Ground"
                      options={["8", "10", "11"].map((value) => ({
                        value,
                        label: "Ground " + value,
                      }))}
                      value={ground}
                      onValueChange={setGround}
                    />
                    <input type="hidden" name="ground" value={ground} />
                    <Field>
                      <FieldLabel>Written landlord instruction</FieldLabel>
                      <Input required name="instruction" />
                    </Field>
                    <Field>
                      <FieldLabel>Deemed service date</FieldLabel>
                      <Input
                        required
                        name="serviceDate"
                        type="date"
                        defaultValue={original.lifecycle?.notice?.deemedOn}
                      />
                    </Field>
                    <Field>
                      <FieldLabel>Expiry date</FieldLabel>
                      <Input
                        required
                        name="expiryDate"
                        type="date"
                        defaultValue={original.lifecycle?.notice?.expiresOn}
                      />
                    </Field>
                    {original.parties
                      .filter((p) => ["lead_tenant", "tenant"].includes(p.role) && !p.movedOutDate)
                      .map((p) => (
                        <FieldLabel key={p.id}>
                          <Checkbox name="served" value={p.id} />
                          Served on {p.name}
                        </FieldLabel>
                      ))}
                  </>
                )}
                {op === "possession" && (
                  <>
                    <Field>
                      <FieldLabel>Solicitor</FieldLabel>
                      <Input required name="solicitor" />
                    </Field>
                    <Field>
                      <FieldLabel>Hearing date</FieldLabel>
                      <Input
                        required
                        name="hearingDate"
                        type="date"
                        defaultValue={original.lifecycle?.possession?.hearing ?? ""}
                      />
                    </Field>
                    <FieldLabel>
                      <Checkbox name="occupied" required />
                      Continued occupation confirmed
                    </FieldLabel>
                  </>
                )}
                {op === "link" && (
                  <>
                    <SelectField
                      label="Party"
                      value={party}
                      options={original.parties
                        .filter((p) =>
                          ["lead_tenant", "tenant", "landlord", "company"].includes(p.role),
                        )
                        .map((p) => ({ value: p.id, label: p.name + " (" + words(p.role) + ")" }))}
                      onValueChange={setParty}
                    />
                    <input type="hidden" name="partyId" value={party} />
                    <Field>
                      <FieldLabel>Verified user ID, leave blank to revoke</FieldLabel>
                      <Input name="userId" />
                    </Field>
                  </>
                )}
                {["link", "post", "bank", "benefit", "notice"].includes(op) && (
                  <Field>
                    <FieldLabel>
                      {op === "post"
                        ? "Proof of posting"
                        : op === "notice"
                          ? "Certificate of service"
                          : "Verification evidence"}
                    </FieldLabel>
                    <Input
                      name="evidence"
                      required
                      defaultValue={
                        op === "notice" ? original.lifecycle?.notice?.evidence : undefined
                      }
                    />
                  </Field>
                )}
                {(op === "write_off" || op === "transfer") && (
                  <Field>
                    <FieldLabel>Landlord authorisation</FieldLabel>
                    <Input name="authorisation" required />
                  </Field>
                )}
                {["waive", "transfer", "write_off"].includes(op) && (
                  <Field>
                    <FieldLabel>Reason</FieldLabel>
                    <Input name="reason" required />
                  </Field>
                )}
                {op === "sweep" && (
                  <p>
                    Check live receipts and holds. This can queue messages, escalate a case and post
                    eligible interest.
                  </p>
                )}
                {op === "escalate" && (
                  <p>
                    Advance to the next eligible stage and queue correspondence for review or
                    delivery.
                  </p>
                )}
                {op === "accrue" && (
                  <p>
                    Post permitted interest using verified Bank Rate history and daily unpaid
                    balances.
                  </p>
                )}
              </form>
            </DialogPanel>
            {mutation.isError && (
              <ErrorAlert title="Change not saved" message={errorText(mutation.error)} />
            )}
            {discrepancy && (
              <ErrorAlert
                title="Account changed"
                message="Close this form and review the updated account."
              />
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => setDraft(undefined)}
              >
                Cancel
              </Button>
              <Button
                form="arrears-action"
                type="submit"
                disabled={mutation.isPending || discrepancy}
              >
                {actions[op]}
              </Button>
            </DialogFooter>
          </DialogPopup>
        )}
      </Dialog>
    </div>
  )
}
