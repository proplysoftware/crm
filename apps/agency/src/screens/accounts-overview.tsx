import { useState } from "react"
import {
  Bank,
  FinancialCommand,
  Vat,
  Protect,
  PrivacyBasis,
  type AccountsView,
  type Split,
} from "@proply/contracts/accounting"
import {
  ActionForm,
  ActionPanel,
  CheckField,
  ChoiceField,
  TextField,
  NoteField,
} from "@proply/ui/components/action-form"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { savePdf } from "@proply/ui/lib/pdf"
import { Badge } from "@proply/ui/components/badge"
import { PageHeader } from "@proply/ui/components/page-header"
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableFooter,
} from "@proply/ui/components/table"
import { Tabs, TabsList, TabsTab, TabsPanel } from "@proply/ui/components/tabs"
import {
  accounts,
  field,
  money,
  decimal,
  options,
  pence,
  title,
  useDesk,
  validate,
} from "./accounting-desk"

const billTypes = ["rent_demand", "tenant_invoice", "landlord_invoice", "deposit_invoice"] as const
const receipts = ["rent_receipt", "landlord_receipt", "deposit_receipt"] as const
const allocationTypes = ["rent_demand", "late_interest", "tenant_invoice"]
const signed = (p: AccountsView["payments"][number]) =>
  p.direction === "in" ? p.amountPence : -p.amountPence
const splits = (form: FormData) => {
  const rows: Split[] = []
  form.forEach((value, k) => {
    if (k.startsWith("split:") && value)
      rows.push({ invoiceId: k.slice("split:".length), amountPence: pence(String(value)) })
  })
  return rows
}
const amountField = {
  label: "Amount (£)",
  name: "amount",
  inputMode: "decimal",
  placeholder: "0.00",
} as const
export function AccountsOverviewScreen({ branchId: initial }: { branchId?: string }) {
  const { view, branchId, branches, select, status, user, save } = useDesk(
    "ledger",
    initial,
    (id) => accounts((c) => c.AccountsView({ branchId: id })),
  )
  const manager = user?.role === "admin" || user?.role === "manager"
  const [selected, setSelected] = useState<string | null>(null)
  const [bank, setBank] = useState<Bank>("client_account")
  const [matches, setMatches] = useState<readonly string[]>([])
  const [closing, setClosing] = useState("")
  const [receiptKind, setKind] = useState<(typeof receipts)[number]>("rent_receipt")
  const [manual, setManual] = useState(false)
  const tenancy = view?.tenancies.find((t) => t.tenancyId === selected) ?? view?.tenancies[0]
  const tenancyId = tenancy?.tenancyId
  const bills = view?.invoices ?? []
  const [query, setQuery] = useState("")
  const [type, setType] = useState("all")
  const [state, setState] = useState("all")
  const [bankQuery, setBankQuery] = useState("")
  const due =
    view?.tenancies.filter(
      (t) =>
        t.nextDue &&
        t.nextDue <= view.horizon &&
        t.rentPence > 0n &&
        t.status !== "open" &&
        t.serviceLevel !== "let_only",
    ) ?? []
  const references = new Map(view?.tenancies.map((t) => [t.tenancyId, t.reference]))
  const visible = bills.filter(
    (b) =>
      (type === "all" || type === b.kind) &&
      (state === "all" || state === b.status) &&
      [b.invoiceNumber, b.description, references.get(b.tenancyId ?? "")].some((v) =>
        v?.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  )
  const outstanding = visible.filter(
    (b) => b.kind === "rent_demand" && b.balancePence > 0n && b.tenancyId,
  )
  const movements =
    view?.payments.filter((p) =>
      [
        p.reference,
        title(p.bank),
        p.paymentDate,
        title(p.kind),
        references.get(p.tenancyId ?? ""),
      ].some((v) => v?.toLowerCase().includes(bankQuery.trim().toLowerCase())),
    ) ?? []
  const positions = view?.banks.find((b) => b.bank === bank)
  const available = view?.payments.filter((p) => p.bank === bank && !p.reconciled) ?? []
  const checked = available.filter((p) => matches.includes(p.id))
  const expected = checked.reduce((sum, row) => sum + signed(row), positions?.closing ?? 0n)
  const difference = /^-?\d+(?:\.\d{1,2})?$/.test(closing) ? pence(closing) - expected : null
  const totals = view?.trial.reduce(
    (n, r) => ({ debit: n.debit + r.debit, credit: n.credit + r.credit }),
    { debit: 0n, credit: 0n },
  )
  const submit = (payload: unknown) => {
    const command = validate(FinancialCommand, payload)
    return save(() => accounts((c) => c.AccountsPost({ command }), command.input.idempotencyKey))
  }
  const reset = () => {
    setMatches([])
    setClosing("")
  }
  const allocationFields = (id: string | null, kind: string) =>
    bills
      .filter(
        (b) =>
          b.tenancyId === id &&
          b.balancePence > 0n &&
          (kind === "deposit_receipt"
            ? b.kind === "deposit_invoice"
            : allocationTypes.includes(b.kind)),
      )
      .map((b) => (
        <TextField
          key={b.id}
          {...amountField}
          name={"split:" + b.id}
          label={b.invoiceNumber + " " + b.description + " (" + money(b.balancePence) + " due)"}
          required={false}
        />
      ))
  return (
    <div className="flex min-h-full min-w-0 flex-col gap-5 p-5 sm:p-6">
      <PageHeader
        title="Client accounts"
        description="Record cleared money, review balances and match bank statements."
        actions={
          <AppraisalOptionSelect
            aria-label="Branch"
            value={branchId}
            options={branches}
            onValueChange={(b) => {
              reset()
              setQuery("")
              setType("all")
              setState("all")
              setBankQuery("")
              select(b)
            }}
          />
        }
      />
      {status && <p role="status">{status}</p>}
      {view && (
        <div key={branchId} className="grid min-w-0 gap-6">
          <div className="grid gap-3 lg:grid-cols-3">
            {view.banks.map((b) => (
              <section key={b.bank} className="space-y-2 rounded-xl border bg-card p-4 shadow-xs">
                <div className="flex items-center justify-between gap-3 text-sm font-medium">
                  {title(b.bank)}
                  <Badge variant="outline">
                    {view.payments.filter((p) => p.bank === b.bank && !p.reconciled).length}{" "}
                    unmatched
                  </Badge>
                </div>
                <p className="text-2xl font-semibold tracking-tight tabular-nums">
                  {money(b.balance)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {b.lastDate
                    ? "Last close " + b.lastDate + " at " + money(b.closing)
                    : "No statement closed"}
                </p>
              </section>
            ))}
          </div>
          <Tabs defaultValue="billing" className="min-w-0">
            <div className="overflow-x-auto">
              <TabsList>
                <TabsTab value="billing">Billing</TabsTab>
                <TabsTab value="payments">Payments</TabsTab>
                <TabsTab value="banks">Reconcile</TabsTab>
                <TabsTab value="trial">Trial balance</TabsTab>
                {user?.role === "admin" && <TabsTab value="privacy">Privacy</TabsTab>}
              </TabsList>
            </div>
            <TabsPanel value="billing" className="mt-5 grid gap-4">
              {due.length > 0 && (
                <ActionPanel title={"Rent due by " + view.horizon + " (" + due.length + ")"}>
                  <p className="text-xs text-muted-foreground">
                    The amounts below show the full interval. Posting applies partial periods and
                    available advance payments. Management fees accrue on cleared rent.
                  </p>
                  <ActionForm
                    label="Issue selected demands"
                    onSubmit={(f, k) =>
                      submit({
                        action: "demands",
                        input: {
                          branchId,
                          idempotencyKey: k,
                          periods: due
                            .filter((t) => f.has(t.tenancyId))
                            .map((t) => ({
                              tenancyId: t.tenancyId,
                              dueDate: t.nextDue,
                              version: t.version,
                            })),
                        },
                      })
                    }
                  >
                    {due.map((t) => (
                      <CheckField
                        key={t.tenancyId + ":" + t.version}
                        name={t.tenancyId}
                        label={
                          t.reference + " " + t.address + " " + t.nextDue + " " + money(t.rentPence)
                        }
                      />
                    ))}
                  </ActionForm>
                </ActionPanel>
              )}
              {tenancy ? (
                <div key={tenancy.tenancyId} className="grid gap-4">
                  <ChoiceField
                    name="tenancy"
                    label="Tenancy"
                    selected={tenancy.tenancyId}
                    onSelect={setSelected}
                    options={view.tenancies.map((t) => ({
                      value: t.tenancyId,
                      label: t.reference + " — " + t.address,
                    }))}
                  />
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    <Badge variant="secondary">{title(tenancy.status)}</Badge>
                    <span>
                      {money(tenancy.rentPence)} every {tenancy.count}{" "}
                      {tenancy.frequency === "monthly" ? "month" : "week"}
                      {tenancy.count === 1 ? "" : "s"}
                    </span>
                    <span>Next due {tenancy.nextDue ?? "unscheduled"}</span>
                    <span>Retention {money(tenancy.retentionPence)}</span>
                  </div>
                  {manager && (
                    <ActionPanel title="Billing settings">
                      <ActionForm
                        label="Save terms"
                        onSubmit={(f, k) =>
                          submit({
                            action: "billing",
                            input: {
                              idempotencyKey: k,
                              branchId,
                              tenancyId,
                              feeBps:
                                tenancy.fixedFeePence === null
                                  ? Number(pence(field(f, "fee")))
                                  : tenancy.feeBps,
                              autoBill: f.has("auto"),
                              vatRegistered: f.has("vat"),
                            },
                          })
                        }
                      >
                        {tenancy.fixedFeePence !== null ? (
                          <p>Fixed fee {money(tenancy.fixedFeePence)} per interval</p>
                        ) : (
                          <TextField
                            name="fee"
                            inputMode="decimal"
                            label="Management fee (%)"
                            defaultValue={decimal(BigInt(tenancy.feeBps))}
                          />
                        )}
                        <CheckField
                          name="vat"
                          label="Agency is VAT registered"
                          defaultChecked={tenancy.vatRegistered}
                        />
                        <CheckField
                          name="auto"
                          label="Generate scheduled rent demands"
                          defaultChecked={tenancy.autoBill}
                        />
                      </ActionForm>
                    </ActionPanel>
                  )}
                  <ActionPanel title="Raise an invoice">
                    <ActionForm
                      label="Post invoice"
                      onSubmit={(f, k) =>
                        submit({
                          action: "charge",
                          input: {
                            idempotencyKey: k,
                            branchId,
                            tenancyId,
                            kind: field(f, "kind"),
                            dueDate: field(f, "date"),
                            description: field(f, "description"),
                            amountPence: pence(field(f, "amount")),
                            vat: field(f, "vat"),
                            inclusive: f.has("inclusive"),
                            excludeFromArrears: f.has("exclude"),
                            ...(field(f, "days")
                              ? { showInArrearsAfterDays: Number(field(f, "days")) }
                              : {}),
                          },
                        })
                      }
                    >
                      <ChoiceField name="kind" options={options(billTypes)} label="Invoice type" />
                      <TextField
                        name="date"
                        type="date"
                        label="Due date"
                        defaultValue={tenancy.nextDue ?? view.today}
                      />
                      <TextField name="description" label="Description" />
                      <TextField {...amountField} />
                      <ChoiceField
                        name="vat"
                        options={options(Vat.literals)}
                        initial="exempt"
                        label="VAT treatment"
                      />
                      <CheckField name="inclusive" label="Amount includes VAT" defaultChecked />
                      <TextField
                        name="days"
                        label="Days before showing in arrears"
                        required={false}
                        placeholder="Use default"
                        type="number"
                        min={0}
                      />
                      <CheckField name="exclude" label="Exclude from arrears" />
                    </ActionForm>
                  </ActionPanel>
                  <ActionPanel title="Record a cleared payment">
                    <ActionForm
                      label="Record payment"
                      onSubmit={(f, k) =>
                        submit({
                          action: "receive",
                          input: {
                            idempotencyKey: k,
                            branchId,
                            tenancyId,
                            kind: receiptKind,
                            paymentDate: field(f, "date"),
                            amountPence: pence(field(f, "amount")),
                            reference: field(f, "reference"),
                            ...(manual && receiptKind !== "landlord_receipt"
                              ? { allocations: splits(f) }
                              : {}),
                          },
                        })
                      }
                    >
                      <ChoiceField
                        name="kind"
                        label="Payment type"
                        options={options(receipts)}
                        selected={receiptKind}
                        onSelect={setKind}
                      />
                      <TextField
                        name="date"
                        type="date"
                        label="Cleared date"
                        defaultValue={view.today}
                        max={view.today}
                      />
                      <TextField name="reference" label="Bank reference" />
                      <TextField {...amountField} />
                      {receiptKind !== "landlord_receipt" && (
                        <>
                          <CheckField
                            name="manual"
                            label="Enter allocations manually"
                            checked={manual}
                            onCheckedChange={setManual}
                          />
                          <p className="text-xs text-muted-foreground">
                            {manual
                              ? "Leave fields blank to keep credit on account."
                              : "Automatic allocation starts with the oldest rent, then interest and charges. Deposit receipts settle deposits only."}
                          </p>
                          {manual && allocationFields(tenancy.tenancyId, receiptKind)}
                        </>
                      )}
                    </ActionForm>
                  </ActionPanel>
                </div>
              ) : (
                <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
                  No open tenancies for this branch.
                </p>
              )}
              <h2 className="font-semibold">Branch invoices</h2>
              <div className="grid items-end gap-3 sm:grid-cols-3">
                <TextField
                  name="find"
                  required={false}
                  label="Find an invoice"
                  placeholder="Number, tenancy or description"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <ChoiceField
                  name="type"
                  label="Invoice type"
                  selected={type}
                  onSelect={setType}
                  options={options(["all", ...new Set(bills.map((b) => b.kind))])}
                />
                <ChoiceField
                  name="status"
                  label="Status"
                  selected={state}
                  onSelect={setState}
                  options={options(["all", ...new Set(bills.map((b) => b.status))])}
                />
              </div>
              {outstanding.length > 0 && (
                <ActionPanel title="Record cleared rent in bulk">
                  <p className="text-xs text-muted-foreground">
                    Select one row for each cleared payment in this batch. Record partial payments
                    individually.
                  </p>
                  <ActionForm
                    label="Record full balances"
                    onSubmit={(f, k) =>
                      submit({
                        action: "receive_batch",
                        input: {
                          branchId,
                          idempotencyKey: k,
                          paymentDate: field(f, "date"),
                          reference: field(f, "reference"),
                          balances: outstanding
                            .filter((b) => f.has(b.id))
                            .map((b) => ({ invoiceId: b.id, amountPence: b.balancePence })),
                        },
                      })
                    }
                  >
                    <TextField
                      label="Cleared date"
                      name="date"
                      type="date"
                      defaultValue={view.today}
                      max={view.today}
                    />
                    <TextField label="Batch reference" name="reference" />
                    {outstanding.map((b) => (
                      <CheckField
                        key={b.id + ":" + b.balancePence}
                        name={b.id}
                        label={
                          b.invoiceNumber +
                          " " +
                          (references.get(b.tenancyId ?? "") ?? "") +
                          " " +
                          b.dueDate +
                          " " +
                          money(b.balancePence)
                        }
                      />
                    ))}
                    <CheckField
                      required
                      name="checked"
                      label="I verified each full balance against cleared funds"
                    />
                  </ActionForm>
                </ActionPanel>
              )}
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      "Number",
                      "Description",
                      "Due",
                      "Gross",
                      "VAT",
                      "Balance",
                      "Status",
                      "Action",
                    ].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell>
                        <span className="font-medium">{b.invoiceNumber}</span>
                        <p className="text-xs text-muted-foreground">
                          {view.tenancies.find((t) => t.tenancyId === b.tenancyId)?.reference}
                        </p>
                      </TableCell>
                      <TableCell>
                        {b.description}
                        <p className="text-xs text-muted-foreground">{title(b.kind)}</p>
                        <details className="text-xs text-muted-foreground">
                          <summary className="cursor-pointer">Record IDs</summary>
                          <p>Invoice {b.id}</p>
                          {b.partyId && <p>Party {b.partyId}</p>}
                        </details>
                      </TableCell>
                      <TableCell>{b.dueDate}</TableCell>
                      <TableCell>{money(b.totalPence)}</TableCell>
                      <TableCell>{money(b.vatPence)}</TableCell>
                      <TableCell className="font-medium">{money(b.balancePence)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            b.status === "paid"
                              ? "success"
                              : b.balancePence && b.dueDate < view.today
                                ? "warning"
                                : "outline"
                          }
                        >
                          {title(b.status)}
                        </Badge>
                        {b.tdpReference && <p className="text-xs">{b.tdpReference}</p>}
                      </TableCell>
                      <TableCell>
                        <ActionForm
                          label="PDF"
                          compact
                          success=""
                          onSubmit={async () =>
                            savePdf(
                              await accounts((c) => c.InvoiceFile({ branchId, invoiceId: b.id })),
                            )
                          }
                        />
                        {b.email && b.kind !== "contractor_invoice" && b.status !== "cancelled" && (
                          <ActionPanel title="Email">
                            <ActionForm
                              compact
                              label="Send private link"
                              success="Queued"
                              onSubmit={(_, k) =>
                                submit({
                                  action: "email_invoice",
                                  input: {
                                    branchId,
                                    invoiceId: b.id,
                                    idempotencyKey: k,
                                    email: b.email,
                                  },
                                })
                              }
                            >
                              <CheckField required name="confirm" label={"Send to " + b.email} />
                            </ActionForm>
                          </ActionPanel>
                        )}
                        {b.status === "unpaid" && billTypes.some((k) => k === b.kind) && (
                          <ActionPanel title="Cancel">
                            <ActionForm
                              compact
                              destructive
                              label="Cancel invoice"
                              onSubmit={(f, k) =>
                                submit({
                                  action: "cancel",
                                  input: {
                                    idempotencyKey: k,
                                    branchId,
                                    invoiceId: b.id,
                                    reason: field(f, "reason"),
                                  },
                                })
                              }
                            >
                              <NoteField name="reason" label="Reason" />
                            </ActionForm>
                          </ActionPanel>
                        )}
                        {b.kind === "deposit_invoice" &&
                          b.status === "paid" &&
                          !b.informationServed && (
                            <ActionPanel title={b.tdpReference ? "Confirm service" : "Protect"}>
                              <ActionForm
                                compact
                                label="Save protection"
                                onSubmit={(f, k) =>
                                  submit({
                                    action: "protect",
                                    input: {
                                      idempotencyKey: k,
                                      branchId,
                                      invoiceId: b.id,
                                      scheme: field(f, "scheme"),
                                      reference: field(f, "reference"),
                                      insured: f.has("insured"),
                                      informationServed: f.has("info"),
                                    },
                                  })
                                }
                              >
                                <ChoiceField
                                  name="scheme"
                                  label="Scheme"
                                  options={Protect.fields.scheme.literals.map((value) => ({
                                    value,
                                    label: value,
                                  }))}
                                  initial={b.tdpScheme ?? undefined}
                                />
                                <TextField
                                  name="reference"
                                  label="Scheme reference"
                                  defaultValue={b.tdpReference ?? ""}
                                />
                                <CheckField
                                  name="insured"
                                  label="Insured scheme"
                                  defaultChecked={!!b.insured}
                                />
                                <CheckField
                                  name="info"
                                  label="Prescribed information served"
                                  defaultChecked={!!b.tdpReference}
                                />
                              </ActionForm>
                            </ActionPanel>
                          )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {!visible.length && (
                <p className="text-sm text-muted-foreground">
                  {bills.length ? "No invoices match these filters." : "No invoices yet."}
                </p>
              )}
            </TabsPanel>
            <TabsPanel value="payments" className="mt-5 grid gap-3">
              <TextField
                name="findPayments"
                required={false}
                label="Find a bank movement"
                placeholder="Date, account, tenancy or reference"
                value={bankQuery}
                onChange={(e) => setBankQuery(e.target.value)}
              />
              {!movements.length && (
                <p className="text-sm text-muted-foreground">
                  {view.payments.length ? "No matching movements." : "No bank movements yet."}
                </p>
              )}
              {movements.map((p) => (
                <article className="grid gap-3 rounded-xl border bg-card p-4 text-sm" key={p.id}>
                  <header className="flex flex-wrap items-center gap-3">
                    <span>{p.paymentDate}</span>
                    <strong>{p.reference}</strong>
                    <Badge variant="outline">{title(p.kind)}</Badge>
                    <span>{title(p.bank)}</span>
                    <span className="ml-auto font-semibold tabular-nums">{money(signed(p))}</span>
                  </header>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    {p.reconciled && <Badge variant="success">Reconciled</Badge>}
                    {p.locked && <Badge variant="secondary">On statement</Badge>}
                    {p.reversed ? (
                      <Badge variant="warning">Reversed</Badge>
                    ) : (
                      <>
                        {p.allocations.map((a) => (
                          <span key={a.invoiceId}>
                            {bills.find((b) => b.id === a.invoiceId)?.invoiceNumber}{" "}
                            {money(a.amountPence)}
                          </span>
                        ))}
                        {p.unallocatedPence > 0n && (
                          <Badge variant="warning">Unallocated {money(p.unallocatedPence)}</Badge>
                        )}
                      </>
                    )}
                  </div>
                  {!p.reversed && receipts.some((k) => k === p.kind) && (
                    <div className="grid items-start gap-3 lg:grid-cols-3">
                      {p.unallocatedPence > 0n && !p.reconciled && !p.locked && (
                        <>
                          <ActionPanel title="Allocate">
                            <ActionForm
                              label="Apply allocations"
                              onSubmit={(f, k) =>
                                submit({
                                  action: "allocate",
                                  input: {
                                    idempotencyKey: k,
                                    branchId,
                                    paymentId: p.id,
                                    allocations: splits(f),
                                  },
                                })
                              }
                            >
                              {allocationFields(p.tenancyId, p.kind)}
                            </ActionForm>
                          </ActionPanel>
                          {manager && (
                            <ActionPanel title="Refund">
                              <ActionForm
                                label="Record refund"
                                onSubmit={(f, k) =>
                                  submit({
                                    action: "refund",
                                    input: {
                                      idempotencyKey: k,
                                      branchId,
                                      paymentId: p.id,
                                      amountPence: pence(field(f, "amount")),
                                      reason: field(f, "reason"),
                                    },
                                  })
                                }
                              >
                                <TextField {...amountField} />
                                <NoteField label="Reason" name="reason" />
                              </ActionForm>
                            </ActionPanel>
                          )}
                        </>
                      )}
                      {manager && (
                        <ActionPanel title="Reverse">
                          <ActionForm
                            label="Post reversal"
                            destructive
                            onSubmit={(f, k) =>
                              submit({
                                action: "reverse",
                                input: {
                                  idempotencyKey: k,
                                  branchId,
                                  paymentId: p.id,
                                  reason: field(f, "reason"),
                                },
                              })
                            }
                          >
                            <NoteField name="reason" label="Reason for the reversing entry" />
                          </ActionForm>
                        </ActionPanel>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </TabsPanel>
            <TabsPanel value="banks" className="mt-5 grid gap-5">
              <ChoiceField
                name="bank"
                label="Account"
                options={options(Bank.literals)}
                selected={bank}
                onSelect={(b) => {
                  setBank(b)
                  reset()
                }}
              />
              <ActionForm
                key={bank}
                label="Close statement"
                onSubmit={async (f, k) => {
                  await submit({
                    action: "reconcile",
                    input: {
                      idempotencyKey: k,
                      branchId,
                      bank,
                      statementDate: field(f, "date"),
                      closingPence: pence(closing),
                      paymentIds: checked.map((p) => p.id),
                      zeroMovement: f.has("zero"),
                    },
                  })
                  reset()
                }}
              >
                <TextField
                  label="Statement date"
                  type="date"
                  name="date"
                  defaultValue={view.today}
                  max={view.today}
                />
                <TextField
                  label="Closing balance (£)"
                  name="closing"
                  inputMode="decimal"
                  value={closing}
                  onChange={(e) => setClosing(e.target.value)}
                />
                <div className="col-span-full divide-y rounded-lg border px-4">
                  {available.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 py-3 text-sm"
                    >
                      <CheckField
                        name="match"
                        label={p.paymentDate + " " + p.reference}
                        checked={matches.includes(p.id)}
                        onCheckedChange={(on) =>
                          setMatches((ids) =>
                            on ? [...ids, p.id] : ids.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span className="tabular-nums">{money(signed(p))}</span>
                    </div>
                  ))}
                </div>
                {!checked.length && (
                  <CheckField name="zero" label="Confirm zero movement on the statement" required />
                )}
                <div className="col-span-full flex flex-wrap gap-4 rounded-lg bg-muted p-4 text-sm">
                  <span>Opening {money(positions?.closing ?? 0n)}</span>
                  <span>Selected close {money(expected)}</span>
                  <strong>Difference {difference === null ? "—" : money(difference)}</strong>
                </div>
                <CheckField
                  name="confirm"
                  label="I checked these movements against the bank statement"
                  required
                />
              </ActionForm>
              <h2 className="font-semibold">Closed statements</h2>
              <Table>
                <TableHeader>
                  <TableRow>
                    {["Date", "Opening", "Closing", "Payments"].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view.reconciliations
                    .filter((r) => r.bank === bank)
                    .map((r) => (
                      <TableRow key={r.date}>
                        <TableCell>{r.date}</TableCell>
                        <TableCell>{money(r.opening)}</TableCell>
                        <TableCell>{money(r.closing)}</TableCell>
                        <TableCell>
                          {r.count ? (
                            <details>
                              <summary className="cursor-pointer">{r.count} matched</summary>
                              {view.payments
                                .filter((p) => p.bank === r.bank && p.statementDate === r.date)
                                .map((p) => (
                                  <div key={p.id} className="flex justify-between gap-4">
                                    <span>
                                      {p.paymentDate} {p.reference}
                                    </span>
                                    <span className="tabular-nums">{money(signed(p))}</span>
                                  </div>
                                ))}
                            </details>
                          ) : (
                            "No movement"
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </TabsPanel>
            {user?.role === "admin" && (
              <TabsPanel value="privacy" className="mt-5 grid gap-4">
                <h2 className="font-semibold">Anonymise a former party</h2>
                <p className="text-sm text-muted-foreground">
                  This permanently removes the party’s contact details, tenancy date of birth and
                  matching signer details across the organisation. The worker removes separate
                  signature files. Sealed PDFs, case histories and financial records remain on file.
                </p>
                <p role="status" className="text-sm">
                  Requests awaiting file removal in this branch {view.pendingPurges}
                </p>
                <ActionForm
                  label="Anonymise party"
                  destructive
                  success="Request recorded"
                  onSubmit={(f, k) =>
                    submit({
                      action: "anonymise",
                      input: {
                        branchId,
                        partyId: field(f, "party"),
                        confirmName: field(f, "confirm"),
                        basis: field(f, "basis"),
                        reviewed: f.has("reviewed"),
                        idempotencyKey: k,
                      },
                    })
                  }
                >
                  <TextField label="Party ID" name="party" autoComplete="off" />
                  <TextField
                    label="Confirm the current full name"
                    name="confirm"
                    autoComplete="off"
                  />
                  <ChoiceField
                    name="basis"
                    label="Basis"
                    options={options(PrivacyBasis.literals)}
                  />
                  <CheckField
                    name="reviewed"
                    required
                    label="I checked identity, retention requirements and outstanding cases across all branches"
                  />
                </ActionForm>
              </TabsPanel>
            )}
            <TabsPanel value="trial" className="mt-5 grid gap-4">
              <p className="text-sm text-muted-foreground">
                All posted journals for this branch, including reversals.
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Debit</TableHead>
                    <TableHead>Credit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view.trial.map((r) => (
                    <TableRow key={r.account}>
                      <TableCell>{title(r.account)}</TableCell>
                      <TableCell>{money(r.debit)}</TableCell>
                      <TableCell>{money(r.credit)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {totals && (
                  <TableFooter>
                    <TableRow>
                      <TableCell>
                        {totals.debit === totals.credit ? "Balanced" : "Out of balance"}
                      </TableCell>
                      <TableCell>{money(totals.debit)}</TableCell>
                      <TableCell>{money(totals.credit)}</TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </TabsPanel>
          </Tabs>
        </div>
      )}
    </div>
  )
}
