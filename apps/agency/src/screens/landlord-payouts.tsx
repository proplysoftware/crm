import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Schema } from "effect"
import { useId, useState } from "react"
import type { FormEvent } from "react"
import { downloadPayoutFile, pounds, statementFigures } from "@proply/client/payouts"
import {
  PayoutCommand,
  type PayoutRequest,
  type Rail,
  type Cadence,
  type Region,
} from "@proply/contracts/payouts"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardAction,
  CardPanel,
  CardFooter,
} from "@proply/ui/components/card"
import { Checkbox } from "@proply/ui/components/checkbox"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
import { Input } from "@proply/ui/components/input"
import { Label } from "@proply/ui/components/label"
import { PageHeader } from "@proply/ui/components/page-header"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { rpc } from "../lib/rpc"

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim()
const gbp = (pence: bigint) => String(pence / 100n) + "." + String(pence % 100n).padStart(2, "0")
function amount(form: FormData, key: string) {
  const raw = field(form, key)
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw))
    throw new Error("Enter a pound amount with up to two decimal places.")
  const [whole, fraction = ""] = raw.split(".")
  return BigInt((whole ?? "0") + fraction.padEnd(2, "0"))
}

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  })
const label = (value: string) => value.replaceAll("_", " ")
const periods: Record<Cadence, string> = {
  monthly_eom: "Monthly",
  weekly: "Weekly",
  twice_monthly: "Twice monthly",
  quarterly: "Calendar quarter",
  quarter_days: "Quarter days",
  on_receipt: "On receipt",
  move_in_only: "Move-in only",
}
const regions: Record<Region, string> = {
  "england-and-wales": "England and Wales",
  scotland: "Scotland",
  "northern-ireland": "Northern Ireland",
}
const taxOptions = {
  uk_resident: "UK resident",
  overseas_withholding: "Overseas, deduct tax",
  overseas_exempt: "Overseas, HMRC approval",
}
const holds = {
  aml_missing: "Review ownership, instruction and AML clearance",
  bank_change_cooldown: "Verify bank details and wait for the hold to expire",
  negative_balance: "Request funds or review the deficit",
  dispute_retention: "Resolve the disputed costs",
}
const statuses = {
  draft: "Draft",
  held: "On hold",
  finalized: "Ready for payment",
  settled_zero: "No payment",
  paid: "Paid",
  returned: "Returned",
  deleted: "Deleted",
}
const rails = [
  { value: "bacs", label: "BACS" },
  { value: "faster_payments", label: "Faster Payments" },
] as const
type Pending = { request: PayoutRequest; title: string; detail: string }
type Download = { id: string; kind: "statement" | "export" | "top_up" | "nrl6"; branchId: string }
const readable = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : "Unable to process the request. Check your access and try again."

export function LandlordPayoutsScreen() {
  const cache = useQueryClient()
  const instance = useId()
  const [branchId, setBranch] = useState<string | null>(null)
  const [tab, setTab] = useState("statements")
  const [selected, setSelected] = useState<string[]>([])
  const [rail, setRail] = useState<Rail>("bacs")
  const [pending, setPending] = useState<Pending | null>(null)
  const [filter, setFilter] = useState("")
  const query = useQuery({
    queryKey: ["ledger", "payouts", instance, branchId],
    queryFn: () => rpc.payouts((client) => client.PayoutDesk({ branchId })),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  const action = useMutation({
    mutationFn: (request: PayoutRequest) =>
      rpc.payouts((client) =>
        client.PayoutAction(request, { headers: { "idempotency-key": request.key } }),
      ),
    gcTime: 0,
    retry: false,
    onSuccess: async (_, request) => {
      const kind = request.command["_tag"]
      if (kind === "createPaymentRun" || kind === "createFeeSweepRun" || kind === "reissuePayout") {
        setTab("runs")
        setSelected([])
      }
      if (kind === "generateStatement") setTab("statements")
      if (kind === "upsertBankAccount") setTab("payees")
      setPending(null)
      await cache.invalidateQueries({ queryKey: ["ledger"] })
      toastManager.add({ title: "Payout records updated", type: "success" })
    },
    onError: async (error) => {
      toastManager.add({ title: "Action blocked", description: readable(error), type: "error" })
      await cache.invalidateQueries({ queryKey: ["ledger"] })
    },
  })
  const file = useMutation({
    mutationFn: async (input: Download) =>
      downloadPayoutFile(await rpc.payouts((client) => client.PayoutFile(input))),
    gcTime: 0,
    onError: (error) =>
      toastManager.add({ title: "Download failed", description: readable(error), type: "error" }),
  })
  const desk = query.data
  if (query.isPending) return <p role="status">Loading landlord payouts…</p>
  if (query.isError || !desk)
    return (
      <Card>
        <CardHeader>
          <CardTitle>Cannot open landlord payouts</CardTitle>
          <CardDescription>{readable(query.error)}</CardDescription>
          <CardAction>
            <Button variant="outline" onClick={() => query.refetch()}>
              Retry
            </Button>
          </CardAction>
        </CardHeader>
      </Card>
    )
  const manager = desk.role === "admin" || desk.role === "manager"
  const busy = action.isPending || file.isPending
  const perform = (command: unknown, title?: string, detail?: string) => {
    if (busy) return
    if (!Schema.is(Schema.toType(PayoutCommand))(command)) {
      toastManager.add({
        title: "Check the details",
        description: "Fill the required fields and check dates, account numbers and amounts.",
        type: "error",
      })
      return
    }
    const request = { command, branchId: desk.branchId, key: crypto.randomUUID() }
    if (title)
      setPending({ request, title, detail: detail ?? "Check these details before confirming." })
    else action.mutate(request)
  }
  const submit =
    (build: (form: FormData) => unknown, title?: string, detail?: string) =>
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      try {
        perform(build(new FormData(event.currentTarget)), title, detail)
      } catch (error) {
        toastManager.add({
          title: "Check the details",
          description: readable(error),
          type: "error",
        })
      }
    }
  const get = (kind: Download["kind"], id: string) =>
    file.mutate({ branchId: desk.branchId, kind, id })
  const current = desk.statements.filter((s) => selected.includes(s.id))
  const payable = current.filter(
    (s) =>
      !s.runId &&
      (s.status === "finalized" ||
        (s.status === "settled_zero" && s.snapshot.breakdown.expenses > 0n)),
  )
  const sweeps = current.filter(
    (s) => !s.sweepId && s.number && s.snapshot.breakdown.fee + s.snapshot.breakdown.vat > 0n,
  )
  const rows = desk.statements.filter((s) =>
    [s.snapshot.owner, s.snapshot.address, s.number, statuses[s.status]].some((v) =>
      v?.toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  )
  const ready = desk.statements.filter((s) => s.status === "finalized" && !s.runId)
  const held = desk.statements.filter((s) => s.status === "held")
  const waiting = desk.runs.filter((r) => r.status === "awaiting_dual_approval")
  const staff = (id: string) => desk.staff.find((s) => s.id === id)?.name ?? id
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Landlord payouts"
        description={
          desk.attestedAt
            ? "Client bank checked " + time(desk.attestedAt)
            : "Reconcile the client account to enable payouts."
        }
        actions={
          <>
            <AppraisalOptionSelect
              aria-label="Branch"
              className="max-w-60"
              disabled={busy}
              value={desk.branchId}
              options={desk.branches.map((b) => ({ value: b.id, label: b.name }))}
              onValueChange={(id) => {
                setSelected([])
                setPending(null)
                setBranch(id)
                action.reset()
              }}
            />
            <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>
              Refresh
            </Button>
          </>
        }
      />
      {!desk.bankingEnabled && (
        <p role="alert" className="text-sm text-destructive">
          Bank details and exports are disabled. Ask your administrator to configure the payout
          encryption key.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Ready to pay</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {pounds(ready.reduce((total, s) => total + s.snapshot.breakdown.payout, 0n))}
            </CardTitle>
            <CardAction>
              <Badge variant="outline">{ready.length} statements</Badge>
            </CardAction>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Statements on hold</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{held.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Runs awaiting approval</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{waiting.length}</CardTitle>
            <CardAction>
              <Button variant="outline" size="sm" onClick={() => setTab("runs")}>
                Review runs
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      </div>
      {action.isError && action.variables?.branchId === desk.branchId && (
        <Card>
          <CardHeader>
            <CardTitle>Action failed</CardTitle>
            <CardDescription>{readable(action.error)}</CardDescription>
            <CardAction>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => action.mutate(action.variables)}
              >
                Retry same request
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      )}
      <Tabs
        key={desk.branchId}
        value={tab}
        onValueChange={(value) => setTab(String(value))}
        className="gap-4"
      >
        <div className="overflow-x-auto">
          <TabsList>
            <TabsTab value="statements">Statements</TabsTab>
            <TabsTab value="runs">Payment runs</TabsTab>
            <TabsTab value="schedules">Schedules</TabsTab>
            <TabsTab value="payees">Bank details</TabsTab>
            {manager && <TabsTab value="controls">Reviews and access</TabsTab>}
          </TabsList>
        </div>
        <TabsPanel value="statements" className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-56 flex-1">
              <Input
                type="search"
                aria-label="Search statements"
                value={filter}
                placeholder="Find an owner, property, number or status"
                onChange={(e) => setFilter(e.currentTarget.value)}
              />
            </div>
            <Button variant="outline" onClick={() => setTab("schedules")}>
              Draft a statement
            </Button>
          </div>
          {current.length > 0 && (
            <Card>
              <CardPanel className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-medium">{current.length} selected</span>
                <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
                  Clear
                </Button>
                <AppraisalOptionSelect<Rail>
                  aria-label="Payment method"
                  className="w-44"
                  options={rails}
                  value={rail}
                  onValueChange={(v) => v && setRail(v)}
                />
                <Button
                  variant="outline"
                  disabled={busy || sweeps.length !== current.length}
                  onClick={() => perform({ _tag: "createFeeSweepRun", statementIds: selected })}
                >
                  Draft fee sweep
                </Button>
                <Button
                  disabled={busy || payable.length !== current.length}
                  onClick={() =>
                    perform({ _tag: "createPaymentRun", statementIds: selected, rail })
                  }
                >
                  Draft payment run
                </Button>
              </CardPanel>
            </Card>
          )}
          {!rows.length && (
            <Card>
              <CardHeader>
                <CardTitle>{filter ? "No results" : "No statements yet"}</CardTitle>
                <CardDescription>
                  {filter
                    ? "Try a different name or status."
                    : "Check the agreement and cleared funds in Schedules."}
                </CardDescription>
              </CardHeader>
            </Card>
          )}
          {rows.map((s) => {
            const statementId = s.id
            const revision = s.revision
            const x = s.snapshot.breakdown
            const changeable = s.status === "draft" || s.status === "held"
            const description = s.snapshot.owner + " at " + s.snapshot.address
            return (
              <Card key={s.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    {s.number &&
                      ((!s.runId && s.status !== "returned") || (!s.sweepId && x.fee > 0n)) && (
                        <Checkbox
                          aria-label={"Select " + s.number}
                          checked={selected.includes(s.id)}
                          onCheckedChange={(checked) =>
                            setSelected((prev) =>
                              checked ? [...prev, s.id] : prev.filter((id) => id !== s.id),
                            )
                          }
                        />
                      )}
                    {s.snapshot.owner}
                    <Badge
                      variant={
                        s.status === "held" || s.status === "returned"
                          ? "warning"
                          : s.status === "paid"
                            ? "success"
                            : "secondary"
                      }
                    >
                      {statuses[s.status]}
                    </Badge>
                    {s.status === "paid" && (
                      <Badge variant="outline">
                        {s.reconciled ? "Reconciled" : "Awaiting reconciliation"}
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription>{s.snapshot.address}</CardDescription>
                  <CardAction>
                    <div className="text-right">
                      <p className="font-semibold text-lg tabular-nums">{pounds(x.payout)}</p>
                      <p className="text-xs text-muted-foreground">Through {s.cutoff}</p>
                    </div>
                  </CardAction>
                </CardHeader>
                <CardPanel className="grid gap-3 text-sm">
                  {s.number && <p className="font-mono text-xs">{s.number}</p>}
                  {s.hold && (
                    <p role="status" className="font-medium">
                      {holds[s.hold]}
                    </p>
                  )}
                  {s.carryApproved && <p>Deficit carry approved</p>}
                  <details>
                    <summary className="cursor-pointer font-medium">
                      Calculation and source items
                    </summary>
                    <div className="mt-3 grid items-start gap-4 lg:grid-cols-2">
                      <AppraisalDefinitionList items={statementFigures(x)} />
                      <AppraisalDefinitionList
                        items={s.snapshot.sources.map((i) => ({
                          id: i.id,
                          label: label(i.kind) + " " + i.date,
                          value: pounds(i.amount),
                          meta: (i.tenancyId ?? "Vacancy") + " / " + i.id,
                        }))}
                      />
                    </div>
                  </details>
                  {s.hold === "negative_balance" && (
                    <div className="flex flex-wrap gap-2">
                      {!s.topUp && (
                        <Button
                          disabled={busy}
                          variant="outline"
                          onClick={() =>
                            perform(
                              { _tag: "requestLandlordTopUp", statementId, revision },
                              "Request " + pounds(-x.available) + "?",
                              description,
                            )
                          }
                        >
                          Request top-up
                        </Button>
                      )}
                      {s.topUpReference && (
                        <form
                          key={revision}
                          className="flex flex-wrap items-end gap-3"
                          onSubmit={submit(
                            (form) => ({
                              _tag: "recordClearedTopUp",
                              statementId,
                              revision,
                              bankMovementId: field(form, "movement").toUpperCase(),
                              paymentDate: field(form, "date"),
                              amount: amount(form, "amount"),
                            }),
                            "Record cleared client funds?",
                            "Check the bank transaction for " +
                              s.topUpReference +
                              ". Only record funds once, after they clear.",
                          )}
                        >
                          <p className="basis-full text-sm">
                            Match the client bank credit to {s.topUpReference}. Check Accounts for
                            an existing receipt first.
                          </p>
                          <Label>
                            Bank transaction ID
                            <Input name="movement" required maxLength={64} />
                          </Label>
                          <Label>
                            Cleared on
                            <Input name="date" type="date" max={desk.today} required />
                          </Label>
                          <Label>
                            Amount received (£)
                            <Input name="amount" inputMode="decimal" required />
                          </Label>
                          <Button type="submit" disabled={busy}>
                            Record cleared funds
                          </Button>
                        </form>
                      )}
                      {manager && (
                        <form
                          className="flex flex-wrap items-end gap-2"
                          onSubmit={submit(
                            (form) => ({
                              _tag: "confirmDeficitCarryForward",
                              statementId,
                              revision,
                              evidence: field(form, "evidence"),
                            }),
                            "Carry the deficit?",
                            description,
                          )}
                        >
                          <Label>
                            Evidence
                            <Input name="evidence" required maxLength={300} />
                          </Label>
                          <Button type="submit" disabled={busy} variant="outline">
                            Approve carry
                          </Button>
                        </form>
                      )}
                    </div>
                  )}
                  {s.status === "paid" && s.paymentId && (
                    <details>
                      <summary className="cursor-pointer font-medium">Record a bank return</summary>
                      <form
                        className="mt-3 flex flex-wrap items-end gap-3"
                        onSubmit={submit(
                          (form) => ({
                            _tag: "recordBacsReturn",
                            paymentId: s.paymentId,
                            date: field(form, "date"),
                            code: field(form, "code").toUpperCase(),
                            bankReference: field(form, "reference").toUpperCase(),
                          }),
                          "Record returned funds?",
                          description + ". This blocks the rejected account.",
                        )}
                      >
                        <Label className="grid">
                          Date
                          <Input name="date" type="date" required max={desk.today} />
                        </Label>
                        <Label className="grid">
                          Return code
                          <Input name="code" maxLength={12} required />
                        </Label>
                        <Label className="grid">
                          Bank reference
                          <Input name="reference" required maxLength={64} />
                        </Label>
                        <Button type="submit" disabled={busy} variant="outline">
                          Record return
                        </Button>
                      </form>
                    </details>
                  )}
                </CardPanel>
                <CardFooter className="flex flex-wrap gap-2">
                  {changeable && (
                    <>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => perform({ _tag: "releaseStatementHold", statementId })}
                      >
                        Refresh and check holds
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy || !!s.topUpReference}
                        onClick={() =>
                          perform(
                            { _tag: "deleteDraftStatement", statementId },
                            "Delete this draft cycle?",
                            "All unfinalised co-owner drafts for " +
                              s.snapshot.address +
                              " will be removed.",
                          )
                        }
                      >
                        Delete drafts
                      </Button>
                      <Button
                        className="ml-auto"
                        disabled={busy || !!s.hold}
                        onClick={() =>
                          perform(
                            { _tag: "finalizeStatement", statementId, revision },
                            "Finalise " + pounds(x.payout) + "?",
                            description + ". This locks the figures and posts any tax withheld.",
                          )
                        }
                      >
                        Finalise statement
                      </Button>
                    </>
                  )}
                  {s.topUp !== null && (
                    <Button variant="outline" disabled={busy} onClick={() => get("top_up", s.id)}>
                      Top-up PDF
                    </Button>
                  )}
                  {s.sha256 && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => get("statement", s.id)}
                    >
                      Statement PDF
                    </Button>
                  )}
                  {s.status === "returned" && !s.runId && (
                    <>
                      <AppraisalOptionSelect<Rail>
                        aria-label="Replacement method"
                        className="w-44"
                        options={rails}
                        value={rail}
                        onValueChange={(v) => v && setRail(v)}
                      />
                      <Button
                        disabled={busy}
                        onClick={() =>
                          perform(
                            { _tag: "reissuePayout", statementId, paymentId: s.paymentId, rail },
                            "Prepare a replacement?",
                            description,
                          )
                        }
                      >
                        Draft replacement
                      </Button>
                    </>
                  )}
                </CardFooter>
              </Card>
            )
          })}
        </TabsPanel>
        <TabsPanel value="runs" className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Your approval limit is {pounds(desk.limit)}. Download the approved file, submit it
            through your bank and record the bank’s acknowledgement here.
          </p>
          {!desk.runs.length && (
            <Card>
              <CardHeader>
                <CardTitle>No payment runs</CardTitle>
                <CardDescription>Select finalised statements to start a run.</CardDescription>
              </CardHeader>
            </Card>
          )}
          {desk.runs.map((run) => {
            const runId = run.id
            const mine = run.maker === desk.actorId
            const signer = mine || run.checker === desk.actorId
            const waitingApproval = run.status === "awaiting_dual_approval"
            const sweep = run.rail === "fee_sweep"
            const summary = pounds(run.total) + " across " + run.items.length + " payments"
            const authorised = (!run.senior || desk.role === "admin") && desk.limit >= run.total
            const submitAllowed = (!run.senior || authorised) && (mine || run.automatic)
            return (
              <Card key={run.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    {sweep
                      ? "Office fee transfer"
                      : run.rail === "bacs"
                        ? "BACS"
                        : "Faster Payments"}
                    <Badge variant={run.status === "completed" ? "success" : "secondary"}>
                      {label(run.status)}
                    </Badge>
                    {run.senior && <Badge variant="warning">Two administrators required</Badge>}
                    {run.status === "completed" && (
                      <Badge
                        variant={
                          run.movementCount > 0 && run.reconciledCount === run.movementCount
                            ? "success"
                            : "warning"
                        }
                      >
                        {run.reconciledCount} of {run.movementCount} bank movements reconciled
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription>{time(run.createdAt)}</CardDescription>
                  <CardAction className="font-semibold text-xl tabular-nums">
                    {pounds(run.total)}
                  </CardAction>
                </CardHeader>
                <CardPanel className="grid gap-3 text-sm">
                  <div className="flex flex-wrap gap-4">
                    <span>
                      {run.automatic ? "Prepared by schedule" : "Prepared by " + staff(run.maker)}
                    </span>
                    {run.checker && <span>Approved by {staff(run.checker)}</span>}
                  </div>
                  <AppraisalDefinitionList
                    items={run.items.map((item) => ({
                      id: item.reference,
                      label: item.name,
                      value: pounds(item.amount),
                      meta: item.reference + (item.lastFour ? " / ending " + item.lastFour : ""),
                    }))}
                  />
                  {run.status === "draft" && (
                    <div>
                      <Button
                        disabled={busy || !submitAllowed}
                        onClick={() =>
                          perform(
                            { _tag: "submitPaymentRun", runId },
                            "Submit for independent approval?",
                            summary,
                          )
                        }
                      >
                        Submit for approval
                      </Button>
                    </div>
                  )}
                  {waitingApproval && (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        disabled={busy || mine || !authorised || !desk.bankingEnabled}
                        onClick={() =>
                          perform(
                            { _tag: "approveAndExportBacs", runId },
                            "Approve this export?",
                            summary + ". Check each beneficiary and the payment references.",
                          )
                        }
                      >
                        Approve and seal export
                      </Button>
                      {mine ? (
                        <p>A different staff member must approve.</p>
                      ) : (
                        !authorised && (
                          <p>Requires a checker with sufficient authority and limit.</p>
                        )
                      )}
                    </div>
                  )}
                  {run.sha256 && (
                    <p className="break-all font-mono text-xs">SHA-256 {run.sha256}</p>
                  )}
                  {run.status === "exported" && signer && (
                    <form
                      className="flex flex-wrap items-end gap-3"
                      onSubmit={submit(
                        (form) => ({
                          _tag: sweep ? "confirmFeeSweep" : "confirmPaymentRun",
                          runId,
                          sha256: run.sha256,
                          bankReference: field(form, "reference").toUpperCase(),
                        }),
                        "Confirm bank submission?",
                        summary +
                          ". This posts to the ledger. Continue only after bank acceptance.",
                      )}
                    >
                      <Button
                        type="button"
                        disabled={busy}
                        variant="outline"
                        onClick={() => get("export", runId)}
                      >
                        Download verified CSV
                      </Button>
                      <Label className="grid">
                        Bank acknowledgement
                        <Input name="reference" required maxLength={64} autoComplete="off" />
                      </Label>
                      <Label className="self-center">
                        <Checkbox name="accepted" required />
                        Bank accepted this file
                      </Label>
                      <Button type="submit" disabled={busy}>
                        Confirm submission
                      </Button>
                    </form>
                  )}
                  {((waitingApproval && !mine) ||
                    (run.status === "draft" && mine) ||
                    (manager && run.status !== "completed" && run.status !== "cancelled")) && (
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">
                        {waitingApproval && !mine ? "Reject run" : "Cancel before submission"}
                      </summary>
                      <form
                        className="mt-3 flex flex-wrap items-end gap-2"
                        onSubmit={submit(
                          (form) => ({
                            _tag:
                              waitingApproval && !mine ? "rejectPaymentRun" : "cancelPaymentRun",
                            runId,
                            reason: field(form, "reason"),
                            unsubmitted: form.has("unsubmitted"),
                          }),
                          "Release this run?",
                          summary + ". Check that no money has been sent.",
                        )}
                      >
                        <Label className="grid">
                          Reason
                          <Input name="reason" required maxLength={300} />
                        </Label>
                        {run.status === "exported" && (
                          <Label>
                            <Checkbox name="unsubmitted" required />I verified that the bank has no
                            pending submission
                          </Label>
                        )}
                        <Button variant="destructive" type="submit" disabled={busy}>
                          {waitingApproval && !mine ? "Reject" : "Cancel run"}
                        </Button>
                      </form>
                    </details>
                  )}
                </CardPanel>
              </Card>
            )
          })}
        </TabsPanel>
        <TabsPanel value="schedules" className="grid gap-4">
          {!desk.properties.length && (
            <Card>
              <CardHeader>
                <CardTitle>No managed properties</CardTitle>
                <CardDescription>
                  A schedule needs an active tenancy or a signed full management agreement for a
                  vacant property.
                </CardDescription>
              </CardHeader>
            </Card>
          )}
          {desk.properties.map((plan) => {
            const propertyId = plan.propertyId
            const isNew = !plan.cadence
            return (
              <Card key={propertyId + (plan.due ?? "new")}>
                <CardHeader>
                  <CardTitle>{plan.address}</CardTitle>
                  <CardDescription>{plan.owners.map((o) => o.name).join(", ")}</CardDescription>
                  <CardAction>
                    <Badge variant="outline">
                      {plan.completed
                        ? "Complete"
                        : plan.cadence
                          ? periods[plan.cadence]
                          : "Setup required"}
                    </Badge>
                  </CardAction>
                </CardHeader>
                {plan.due && (
                  <CardPanel className="grid gap-3">
                    <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                      <span>Next due {plan.due}</span>
                      <span>Float {pounds(plan.minimumBalance)}</span>
                      <span>Other retention {pounds(plan.retention)}</span>
                      <span>Minimum payout {pounds(plan.threshold)}</span>
                    </div>
                    <form
                      className="flex flex-wrap items-end gap-3"
                      onSubmit={submit((form) => ({
                        _tag: "generateStatement",
                        propertyId,
                        cutoff: field(form, "cutoff"),
                        final: form.has("final"),
                      }))}
                    >
                      <Label className="grid">
                        Include through
                        <Input
                          type="date"
                          required
                          name="cutoff"
                          defaultValue={desk.today}
                          max={desk.today}
                        />
                      </Label>
                      <Label className="self-center">
                        <Checkbox name="final" />
                        Final settlement
                      </Label>
                      <Button type="submit" disabled={busy}>
                        Create draft
                      </Button>
                    </form>
                  </CardPanel>
                )}
                {manager && !plan.completed && (
                  <CardPanel>
                    <details open={isNew && desk.properties.length === 1}>
                      <summary className="cursor-pointer text-sm font-medium">
                        {isNew ? "Set up agreement" : "Change schedule"}
                      </summary>
                      <form
                        className="mt-4 grid gap-4"
                        onSubmit={submit(
                          (form) => {
                            const fields = {
                              propertyId,
                              firstDue: field(form, "due"),
                              region: field(form, "region"),
                              cadence: field(form, "cadence"),
                              minimumBalance: amount(form, "float"),
                              threshold: amount(form, "threshold"),
                              emitZero: form.has("zero"),
                            }
                            if (!isNew)
                              return {
                                _tag: "changeSchedule",
                                ...fields,
                                retention: amount(form, "retention"),
                                reason: field(form, "reason"),
                              }
                            return {
                              _tag: "configureSchedule",
                              ...fields,
                              instructionId: plan.instructionId,
                              depositResolved: form.has("deposit"),
                              owners: plan.owners.map((o) => ({
                                partyId: o.id,
                                tax: field(form, "tax" + o.id),
                                exemption: field(form, "exemption" + o.id) || null,
                                exemptFrom: field(form, "date" + o.id) || null,
                              })),
                            }
                          },
                          "Save agreement?",
                          plan.address + ". Match the signed instruction and the verified owners.",
                        )}
                      >
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                          <Label className="grid">
                            Frequency
                            <Select
                              name="cadence"
                              items={periods}
                              defaultValue={
                                plan.cadence ??
                                (plan.service === "let_only" ? "move_in_only" : "monthly_eom")
                              }
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectPopup>
                                {Object.entries(periods).map(([k, v]) => (
                                  <SelectItem key={k} value={k}>
                                    {v}
                                  </SelectItem>
                                ))}
                              </SelectPopup>
                            </Select>
                          </Label>
                          <Label className="grid">
                            Bank holidays
                            <Select name="region" items={regions} defaultValue={plan.region}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectPopup>
                                {Object.entries(regions).map(([k, v]) => (
                                  <SelectItem key={k} value={k}>
                                    {v}
                                  </SelectItem>
                                ))}
                              </SelectPopup>
                            </Select>
                          </Label>
                          <Label className="grid">
                            Next due date
                            <Input name="due" type="date" required defaultValue={plan.due ?? ""} />
                          </Label>
                          <Label className="grid">
                            Maintenance float (£)
                            <Input
                              name="float"
                              inputMode="decimal"
                              required
                              defaultValue={gbp(plan.minimumBalance)}
                            />
                          </Label>
                          <Label className="grid">
                            Minimum payment (£)
                            <Input
                              name="threshold"
                              inputMode="decimal"
                              required
                              defaultValue={gbp(plan.threshold)}
                            />
                          </Label>
                          {!isNew && (
                            <Label className="grid">
                              Other retention (£)
                              <Input
                                name="retention"
                                inputMode="decimal"
                                required
                                defaultValue={gbp(plan.retention)}
                              />
                            </Label>
                          )}
                        </div>
                        <p className="text-muted-foreground text-xs">
                          For monthly schedules choose the 1st to 28th or the last calendar day.
                          Weekends and holidays move the cutoff to the previous working day.
                        </p>
                        <Label>
                          <Checkbox name="zero" defaultChecked={plan.emitZero} />
                          Issue statements with no movements
                        </Label>
                        {plan.service === "let_only" && (
                          <Label>
                            <Checkbox name="deposit" required />
                            Deposit custody is resolved
                          </Label>
                        )}
                        {isNew ? (
                          plan.owners.map((o) => (
                            <div
                              key={o.id}
                              className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3"
                            >
                              <p className="font-medium text-sm sm:col-span-3">
                                {o.name} {o.share !== null && "(" + o.share + "%)"}
                              </p>
                              <Label className="grid">
                                Tax status
                                <Select name={"tax" + o.id} required items={taxOptions}>
                                  <SelectTrigger>
                                    <SelectValue placeholder="Select status" />
                                  </SelectTrigger>
                                  <SelectPopup>
                                    {Object.entries(taxOptions).map(([k, v]) => (
                                      <SelectItem key={k} value={k}>
                                        {v}
                                      </SelectItem>
                                    ))}
                                  </SelectPopup>
                                </Select>
                              </Label>
                              <Label className="grid">
                                HMRC approval reference
                                <Input name={"exemption" + o.id} maxLength={300} />
                              </Label>
                              <Label className="grid">
                                Exempt from
                                <Input type="date" name={"date" + o.id} />
                              </Label>
                            </div>
                          ))
                        ) : (
                          <Label className="grid">
                            Reason
                            <Input required maxLength={300} name="reason" />
                          </Label>
                        )}
                        <div>
                          <Button type="submit" disabled={busy}>
                            Save schedule
                          </Button>
                        </div>
                      </form>
                    </details>
                  </CardPanel>
                )}
              </Card>
            )
          })}
        </TabsPanel>
        <TabsPanel value="payees" className="grid gap-4">
          <p className="text-muted-foreground text-sm">
            A bank change starts a 48-hour hold. Another manager must call the trusted number and
            verify the payee.
          </p>
          {!desk.payees.length && <p>Set up an agreement or review an invoice to add a payee.</p>}
          {desk.payees.map((p) => (
            <Card key={p.id + (p.bankId ?? "")}>
              <CardHeader>
                <CardTitle>{p.name}</CardTitle>
                <CardDescription>
                  {p.lastFour ? "Account ending " + p.lastFour : "No bank details"}
                </CardDescription>
                <CardAction>
                  <Badge variant="outline">{p.status ? label(p.status) : "Setup required"}</Badge>
                </CardAction>
              </CardHeader>
              <CardPanel className="grid gap-4 text-sm">
                {p.cooldownUntil && <p>Hold ends {time(p.cooldownUntil)} London time</p>}
                {p.earlyRelease && (
                  <details>
                    <summary className="cursor-pointer">Emergency release</summary>
                    {p.earlyRelease.request && (
                      <p className="mt-2">
                        Requested by {staff(p.earlyRelease.request.requester)}.{" "}
                        {p.earlyRelease.request.reason}
                      </p>
                    )}
                    <form
                      className="mt-3 flex flex-wrap items-end gap-2"
                      onSubmit={submit(
                        (form) =>
                          p.earlyRelease?.request
                            ? {
                                _tag: "approveEarlyRelease",
                                bankId: p.bankId,
                                requestId: p.earlyRelease.request.id,
                                reason: field(form, "reason"),
                              }
                            : {
                                _tag: "requestEarlyRelease",
                                bankId: p.bankId,
                                reason: field(form, "reason"),
                              },
                        p.earlyRelease.request
                          ? "Release this hold early?"
                          : "Request early release?",
                        p.name +
                          ". This requires an exact name match and two independent administrators.",
                      )}
                    >
                      <Label className="grid">
                        Emergency justification
                        <Input name="reason" maxLength={300} required />
                      </Label>
                      <Button
                        type="submit"
                        variant="outline"
                        disabled={busy || p.earlyRelease.request?.requester === desk.actorId}
                      >
                        {p.earlyRelease.request ? "Co-sign release" : "Request release"}
                      </Button>
                    </form>
                  </details>
                )}
                {manager && p.status === "pending_verification" && p.maker !== desk.actorId && (
                  <form
                    className="flex flex-wrap items-end gap-3"
                    autoComplete="off"
                    onSubmit={submit(
                      (form) => ({
                        _tag: "verifyBankAccountChange",
                        bankId: p.bankId,
                        callbackPhone: field(form, "phone"),
                        match: field(form, "match"),
                        evidence: field(form, "evidence"),
                        document: field(form, "document") || null,
                      }),
                      "Verify bank details?",
                      p.name + ". Confirm the account using the original contact number.",
                    )}
                  >
                    <Label className="grid">
                      Number called
                      <Input name="phone" required type="tel" />
                    </Label>
                    <Label className="grid">
                      Confirmation of Payee
                      <Select
                        name="match"
                        required
                        items={{
                          exact_match: "Exact match",
                          close_match: "Close match",
                          no_match: "No match",
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Choose result" />
                        </SelectTrigger>
                        <SelectPopup>
                          <SelectItem value="exact_match">Exact match</SelectItem>
                          <SelectItem value="close_match">Close match</SelectItem>
                          <SelectItem value="no_match">No match</SelectItem>
                        </SelectPopup>
                      </Select>
                    </Label>
                    <Label className="grid">
                      Callback evidence
                      <Input name="evidence" required maxLength={300} />
                    </Label>
                    {desk.role === "admin" && (
                      <Label className="grid">
                        Bank proof for mismatch
                        <Input name="document" maxLength={300} />
                      </Label>
                    )}
                    <Button disabled={busy || !desk.bankingEnabled} type="submit">
                      Verify account
                    </Button>
                  </form>
                )}
                <details>
                  <summary className="cursor-pointer font-medium">
                    {p.bankId ? "Change account" : "Add UK account"}
                  </summary>
                  <form
                    className="mt-3 flex flex-wrap items-end gap-3"
                    autoComplete="off"
                    onSubmit={submit(
                      (form) => ({
                        _tag: "upsertBankAccount",
                        partyId: p.id,
                        holder: field(form, "holder"),
                        sortCode: field(form, "sort").replaceAll(/[- ]/g, ""),
                        accountNumber: field(form, "number").replaceAll(" ", ""),
                      }),
                      "Save new bank details?",
                      p.name + ". This immediately blocks payments to the old account.",
                    )}
                  >
                    <Label className="grid">
                      Account holder
                      <Input name="holder" required maxLength={70} />
                    </Label>
                    <Label className="grid">
                      Sort code
                      <Input
                        name="sort"
                        inputMode="numeric"
                        placeholder="00-00-00"
                        maxLength={8}
                        required
                      />
                    </Label>
                    <Label className="grid">
                      Account number
                      <Input
                        name="number"
                        inputMode="numeric"
                        placeholder="8 digits"
                        required
                        maxLength={10}
                      />
                    </Label>
                    <Button type="submit" disabled={busy || !desk.bankingEnabled}>
                      Save and start hold
                    </Button>
                  </form>
                </details>
                {manager && p.isOwner && (
                  <details>
                    <summary className="cursor-pointer font-medium">
                      {p.portalUser ? "Manage portal access" : "Link landlord portal"}
                    </summary>
                    <form
                      className="mt-3 flex flex-wrap items-end gap-3"
                      onSubmit={submit(
                        (form) => ({
                          _tag: "grantPortalAccess",
                          partyId: p.id,
                          userId: p.portalUser ? null : p.portalCandidate,
                          evidence: field(form, "evidence"),
                        }),
                        p.portalUser ? "Revoke statement access?" : "Grant statement access?",
                        p.name + ". Verify the portal identity first.",
                      )}
                    >
                      <Label className="grid">
                        Identity evidence
                        <Input name="evidence" maxLength={300} required />
                      </Label>
                      <Button
                        type="submit"
                        variant="outline"
                        disabled={busy || (!p.portalUser && !p.portalCandidate)}
                      >
                        {p.portalUser ? "Revoke access" : "Grant access"}
                      </Button>
                    </form>
                    <p className="mt-2 text-muted-foreground">
                      {p.portalUser
                        ? p.portalUser === p.portalCandidate
                          ? "The verified account has access to this owner's statements."
                          : "Access is blocked. Check the owner’s email and revoke the old link."
                        : p.portalCandidate
                          ? "A verified account matches the owner’s trusted email. Confirm their identity before granting access."
                          : "No verified account matches the owner’s trusted email."}
                    </p>
                  </details>
                )}
              </CardPanel>
            </Card>
          ))}
        </TabsPanel>
        {manager && (
          <TabsPanel value="controls" className="grid gap-4">
            {desk.taxReports.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>Non-resident landlord tax</CardTitle>
                  <CardDescription>
                    Check posted deductions against the quarterly returns before issuing the annual
                    certificate.
                  </CardDescription>
                </CardHeader>
                <CardPanel className="grid gap-4">
                  {desk.taxReports.map((report) => (
                    <div key={report.statementId} className="grid gap-3 border-t pt-4">
                      <div className="flex flex-wrap items-center gap-4 text-sm">
                        <strong>{desk.payees.find((p) => p.id === report.ownerId)?.name}</strong>
                        <span>Year ending {report.yearEnd}</span>
                        <span>Due {report.due}</span>
                        <strong className="ml-auto">{pounds(report.tax)}</strong>
                      </div>
                      <AppraisalDefinitionList
                        items={report.quarters.map((q) => ({
                          id: q.end,
                          label: "Quarter ending " + q.end,
                          value: pounds(q.tax),
                        }))}
                      />
                      {report.issued ? (
                        <div>
                          <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => get("nrl6", report.statementId)}
                          >
                            Download certificate
                          </Button>
                        </div>
                      ) : report.yearEnd < desk.today ? (
                        <form
                          className="grid gap-3"
                          onSubmit={submit(
                            (form) => ({
                              _tag: "issueTaxCertificate",
                              statementId: report.statementId,
                              yearEnd: report.yearEnd,
                              tax: report.tax,
                              ownerAddress: field(form, "ownerAddress"),
                              agencyAddress: field(form, "agencyAddress"),
                              declaration: form.has("declaration"),
                            }),
                            "Issue the tax certificate?",
                            pounds(report.tax) +
                              " for the year ending " +
                              report.yearEnd +
                              ". This certificate will be available to the landlord.",
                          )}
                        >
                          <Label className="grid">
                            Landlord correspondence address
                            <Input name="ownerAddress" required maxLength={300} />
                          </Label>
                          <Label className="grid">
                            Letting agent address
                            <Input name="agencyAddress" required maxLength={300} />
                          </Label>
                          <Label>
                            <Checkbox name="declaration" required />I have checked the quarterly
                            returns and declare that the details are correct and complete.
                          </Label>
                          <div>
                            <Button type="submit" disabled={busy}>
                              Issue tax certificate
                            </Button>
                          </div>
                        </form>
                      ) : (
                        <p className="text-muted-foreground text-sm">
                          Certificates are available after the year ends.
                        </p>
                      )}
                    </div>
                  ))}
                </CardPanel>
              </Card>
            )}
            <Card>
              <CardHeader>
                <CardTitle>Contractor deductions</CardTitle>
                <CardDescription>
                  Check the supporting invoice and who pays it before approving the deduction.
                </CardDescription>
              </CardHeader>
              <CardPanel className="grid gap-4">
                {!desk.deductions.length && (
                  <p className="text-sm">No invoices awaiting a statement.</p>
                )}
                {desk.deductions.map((d) => (
                  <form
                    key={d.itemId}
                    className="grid gap-3 border-t pt-3"
                    onSubmit={submit(
                      (form) => ({
                        _tag: "reviewDeduction",
                        propertyId: d.propertyId,
                        itemId: d.itemId,
                        decision: field(form, "decision"),
                        allowable: form.has("allowable"),
                        evidence: field(form, "evidence"),
                      }),
                      "Record invoice decision?",
                      pounds(d.amount) + " for " + d.contractorId,
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <strong>{pounds(d.amount)}</strong>
                      <span>
                        {desk.properties.find((p) => p.propertyId === d.propertyId)?.address}
                      </span>
                      <Badge variant="outline">{d.decision ?? "Unreviewed"}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Supplier {d.contractorId} / Invoice {d.itemId}
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <Label className="grid">
                        Decision
                        <Select
                          name="decision"
                          required
                          items={{ approved: "Approve", disputed: "Dispute" }}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Review" />
                          </SelectTrigger>
                          <SelectPopup>
                            <SelectItem value="approved">Approve</SelectItem>
                            <SelectItem value="disputed">Dispute</SelectItem>
                          </SelectPopup>
                        </Select>
                      </Label>
                      <Label className="grid">
                        Evidence
                        <Input name="evidence" required maxLength={300} />
                      </Label>
                      <Label className="self-center">
                        <Checkbox name="allowable" />
                        Allowable NRL expense
                      </Label>
                      <Button type="submit" disabled={busy}>
                        Record decision
                      </Button>
                    </div>
                  </form>
                ))}
              </CardPanel>
            </Card>
            {desk.role === "admin" && (
              <Card>
                <CardHeader>
                  <CardTitle>Approval limits</CardTitle>
                  <CardDescription>
                    Limits apply to the whole run. A zero limit blocks approval.
                  </CardDescription>
                </CardHeader>
                <CardPanel className="grid gap-3">
                  {desk.staff.map((member) => (
                    <form
                      key={member.id + String(member.limit)}
                      className="flex flex-wrap items-center gap-3"
                      onSubmit={submit(
                        (form) => ({
                          _tag: "setApprovalLimit",
                          userId: member.id,
                          limit: amount(form, "limit"),
                        }),
                        "Change approval authority?",
                        member.name,
                      )}
                    >
                      <span className="mr-auto text-sm">{member.name}</span>
                      <Label>
                        Limit (£)
                        <Input
                          name="limit"
                          inputMode="decimal"
                          defaultValue={gbp(member.limit)}
                          required
                          disabled={member.id === desk.actorId}
                        />
                      </Label>
                      <Button
                        type="submit"
                        disabled={busy || member.id === desk.actorId}
                        variant="outline"
                      >
                        Save limit
                      </Button>
                    </form>
                  ))}
                </CardPanel>
              </Card>
            )}
          </TabsPanel>
        )}
      </Tabs>
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
        title={pending?.title ?? ""}
        description={pending?.detail ?? ""}
        onConfirm={() => {
          if (pending && !busy) action.mutate(pending.request)
        }}
      />
    </div>
  )
}
