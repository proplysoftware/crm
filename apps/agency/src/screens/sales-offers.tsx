import { useDeferredValue, useState } from "react"
import { Option } from "effect"
import { useQuery, useInfiniteQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  Funding,
  Method,
  SALES,
  type SalesCatalog,
  type OfferSummary,
  type SaleSummary,
} from "@proply/contracts/sales"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Button } from "@proply/ui/components/button"
import { Card, CardHeader, CardTitle, CardPanel } from "@proply/ui/components/card"
import { Input } from "@proply/ui/components/input"
import { PageHeader } from "@proply/ui/components/page-header"
import { StatusPill } from "@proply/ui/components/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { RecordFields } from "@proply/ui/components/record-fields"
import { Skeleton } from "@proply/ui/components/skeleton"
import { rpc } from "../lib/rpc"
import { label, tone, date, money } from "../data/sales-offers"
import { useWorkspace } from "./valuations/queries"
import {
  useSaveSale,
  validate,
  change,
  errorFor,
  choice,
  required,
  field,
  check,
  parseCommand,
  readFields,
  type Fields,
} from "./sales/actions"

type Party = SalesCatalog["parties"][number]
type BuyerRole = "primary" | "joint" | "beneficial"
type Mode = "offers" | "progression" | "reports" | "new"
const titles = {
  offers: "Offers",
  progression: "Sales progression",
  reports: "Sales reports",
  new: "New offer",
}
const modes = { primary: "Buyer", joint: "Joint buyer", beneficial: "Beneficial owner" }
const newContact = [
  required("displayName", "Full name"),
  required("email", "Email", "email"),
  field("phone", "Telephone"),
]
const panel = "flex min-w-0 flex-1 flex-col gap-5 overflow-auto p-4 lg:p-6"
const searchHint = "Search by buyer, address, postcode or status"
export function SalesOffersScreen({ view }: { view: Mode }) {
  const [search, setSearch] = useState("")
  const [branch, setBranch] = useState<string | null>(null)
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map())
  const [buyers, setBuyers] = useState<readonly { role: BuyerRole; party: Party }[]>([])
  const [newBuyer, setNewBuyer] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [key] = useState(() => crypto.randomUUID())
  const term = useDeferredValue(search.trim())
  const filter = { ...(term ? { search: term } : {}), ...(branch ? { branchId: branch } : {}) }
  const workspace = useWorkspace()
  const save = useSaveSale()
  const catalog = useQuery({
    queryKey: ["sales", "catalog", filter],
    queryFn: () => rpc.sales((c) => c.SalesCatalog(filter)),
    enabled: view === "new",
  })
  const rows = useInfiniteQuery({
    queryKey: ["sales", view, filter],
    enabled: view === "offers" || view === "progression",
    initialPageParam: null as string | null,
    queryFn: ({
      pageParam,
    }): Promise<{ items: readonly (OfferSummary | SaleSummary)[]; nextCursor: string | null }> => {
      const where = { ...filter, ...(pageParam ? { cursor: pageParam } : {}) }
      return view === "offers"
        ? rpc.sales((c) => c.SalesListOffers(where))
        : rpc.sales((c) => c.SalesListProgression(where))
    },
    getNextPageParam: (page) => page.nextCursor,
  })
  const reports = useQuery({
    queryKey: ["sales", "reports", filter],
    queryFn: () => rpc.sales((c) => c.SalesReports(filter)),
    enabled: view === "reports",
  })
  const active = view === "new" ? catalog : view === "reports" ? reports : rows
  const error = errorFor(active.error)
  const listing = catalog.data?.listings.find((l) => l.id === values.get("listingId"))
  const fields: Fields = [
    {
      id: "listingId",
      label: "Sales listing",
      required: true,
      options:
        catalog.data?.listings.map((l) => ({
          value: l.id,
          label: l.address + " (" + l.branchName + ", " + label(l.status) + ")",
        })) ?? [],
    },
    required("amountPence", "Offer amount", "amount"),
    required("currencyCode", "Currency code", "text", "GBP"),
    choice("fundingType", "Funding", Funding.literals),
    choice(
      "saleMethod",
      "Sale method",
      listing?.auction ? Method.literals.slice(1) : ["private_treaty"],
      listing?.auction ? "unconditional_auction" : "private_treaty",
    ),
    field("proposedCompletionDate", "Preferred completion", "date"),
    field("conditions", "Conditions", "textarea"),
    check("keepAsBackup", "Keep as a backup if declined"),
  ]
  const primary = buyers.find((b) => b.role === "primary")?.party
  const select = (party: Party, role: BuyerRole) => {
    if (role === "primary") setNewBuyer(false)
    setBuyers((previous) => [
      ...previous.filter(
        (b) => b.party.id !== party.id && (role !== "primary" || b.role !== "primary"),
      ),
      { role, party },
    ])
  }
  const create = () => {
    const issue = validate([...fields, ...(newBuyer ? newContact : [])], values)
    if (issue) {
      setProblem(issue)
      return
    }
    if (!primary && !newBuyer) {
      setProblem("Select a buyer or add a contact.")
      return
    }
    const input = parseCommand({
      _tag: "createOffer",
      ...readFields(fields, values),
      buyer: newBuyer ? readFields(newContact, values) : { partyId: primary?.id },
      jointBuyerIds: buyers.filter((b) => b.role === "joint").map((b) => b.party.id),
      beneficialOwnerIds: buyers.filter((b) => b.role === "beneficial").map((b) => b.party.id),
    })
    if (Option.isNone(input)) {
      setProblem("Check the amount, date, currency code and contact details.")
      return
    }
    setProblem(null)
    save.mutate({ command: input.value, idempotencyKey: key })
  }
  const feedback = problem ? { title: problem } : errorFor(save.error)
  const entries = rows.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <main className={panel}>
      <PageHeader
        title={titles[view]}
        description={
          view === "reports"
            ? "Sales by month, branch and currency. Weighted values use the six conveyancing milestones."
            : view === "new"
              ? "Record a direct offer on a sales listing. Fields marked * are required."
              : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {view !== "offers" && (
              <Button variant="outline" render={<Link to="/sales/offers" />}>
                Offers
              </Button>
            )}
            {view !== "progression" && (
              <Button variant="outline" render={<Link to="/sales/property-sales" />}>
                Progression
              </Button>
            )}
            {view === "progression" && (
              <Button variant="outline" render={<Link to="/sales/property-sales/pipeline" />}>
                Reports
              </Button>
            )}
            {view !== "new" && workspace.data?.me.role !== "accounts" && (
              <Button render={<Link to="/sales/offers/new" />}>New offer</Button>
            )}
          </div>
        }
      />
      {view !== "new" && (
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="max-w-md"
            type="search"
            aria-label={searchHint}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchHint}
          />
          <AppraisalOptionSelect
            aria-label="Branch"
            className="w-52"
            placeholder="All branches"
            clearLabel="All branches"
            value={branch}
            onValueChange={setBranch}
            options={workspace.data?.branches.map((b) => ({ value: b.id, label: b.name })) ?? []}
          />
        </div>
      )}
      {error && <ErrorAlert {...error} onRetry={() => void active.refetch()} />}
      {active.isPending && view !== "new" && <Skeleton className="h-48" />}
      {view === "new" && (
        <form
          className="grid items-start gap-5 xl:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            create()
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle>Offer terms</CardTitle>
            </CardHeader>
            <CardPanel className="flex flex-col gap-4">
              <RecordFields
                fields={fields}
                values={values}
                onChange={(id, v) =>
                  setValues((previous) => {
                    const next = change(previous, id, v)
                    if (id === "listingId") next.delete("saleMethod")
                    return next
                  })
                }
              />
              {listing && (
                <div className="text-muted-foreground text-sm">
                  {listing.pricePence !== null &&
                    "Asking price " + money(listing.pricePence, "GBP")}
                </div>
              )}
              {catalog.data && !catalog.data.listings.length && (
                <ErrorAlert
                  title="No available sales listings in your branches."
                  variant="default"
                />
              )}
            </CardPanel>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Buyers and beneficial owners</CardTitle>
            </CardHeader>
            <CardPanel className="flex flex-col gap-4">
              {buyers.map(({ party, role }) => (
                <div key={party.id} className="flex items-center gap-3">
                  <StatusPill label={modes[role]} tone="info" />
                  <span className="flex-1 text-sm">{party.displayName}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setBuyers((previous) => previous.filter((b) => b.party.id !== party.id))
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {!primary && (
                <Button type="button" variant="outline" onClick={() => setNewBuyer(!newBuyer)}>
                  {newBuyer ? "Use existing buyer" : "Add a new buyer"}
                </Button>
              )}
              {newBuyer && (
                <RecordFields
                  fields={newContact}
                  values={values}
                  onChange={(id, v) => setValues((previous) => change(previous, id, v))}
                />
              )}
              <Input
                aria-label="Find contact"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name or exact email"
              />
              <div className="max-h-72 overflow-auto">
                {catalog.isFetching && <Skeleton className="h-10" />}
                {catalog.data?.parties.length === 0 && (
                  <p className="py-3 text-muted-foreground text-sm">No matching contacts.</p>
                )}
                {catalog.data?.parties
                  .filter((p) => !buyers.some((b) => b.party.id === p.id))
                  .map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center gap-2 border-b py-3">
                      <div className="min-w-36 flex-1 text-sm">
                        {p.displayName}
                        <div className="text-muted-foreground text-xs">
                          {label(p.kind)} / {p.id}
                        </div>
                      </div>
                      {!newBuyer && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => select(p, "primary")}
                        >
                          Buyer
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => select(p, "joint")}
                      >
                        Joint
                      </Button>
                      {p.kind === "person" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => select(p, "beneficial")}
                        >
                          Owner
                        </Button>
                      )}
                    </div>
                  ))}
              </div>
              {feedback && <ErrorAlert {...feedback} />}
              <Button
                type="submit"
                disabled={!listing || catalog.data?.role === "accounts"}
                loading={save.isPending}
              >
                Record offer
              </Button>
            </CardPanel>
          </Card>
        </form>
      )}
      {view === "reports" && reports.data && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  "Month",
                  "Branch",
                  "Status",
                  "Stage",
                  "Sales",
                  "Currency",
                  "Agreed",
                  "Weighted",
                  "Net fee",
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.data.map((r) => (
                <TableRow
                  key={JSON.stringify([r.period, r.branchId, r.status, r.stage, r.currencyCode])}
                >
                  <TableCell>{r.period}</TableCell>
                  <TableCell>{r.branchName}</TableCell>
                  <TableCell>{label(r.status)}</TableCell>
                  <TableCell>
                    {r.stage} / {SALES.steps}
                  </TableCell>
                  <TableCell>{r.count}</TableCell>
                  <TableCell>{r.currencyCode}</TableCell>
                  <TableCell>{money(r.pricePence, r.currencyCode)}</TableCell>
                  <TableCell>{money(r.weightedPence, r.currencyCode)}</TableCell>
                  <TableCell>{money(r.feePence, r.currencyCode)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {(view === "offers" || view === "progression") && rows.data && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  "Property",
                  "Buyer",
                  "Branch",
                  "Status",
                  view === "offers" ? "Offered" : "Agreed",
                  view === "offers" ? "Received" : "Completion",
                  view === "offers" ? "Revision" : "Progress",
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {"offerId" in row ? (
                      <Link
                        className="font-medium hover:underline"
                        to="/sales/property-sales/$saleId"
                        params={{ saleId: row.id }}
                      >
                        {row.address}
                      </Link>
                    ) : (
                      <Link
                        className="font-medium hover:underline"
                        to="/sales/offers/$offerId"
                        params={{ offerId: row.id }}
                      >
                        {row.address}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>{row.buyerName}</TableCell>
                  <TableCell>{row.branchName}</TableCell>
                  <TableCell>
                    <StatusPill label={label(row.status)} tone={tone(row.status)} />
                  </TableCell>
                  <TableCell>
                    {money(
                      "amountPence" in row ? row.amountPence : row.agreedPricePence,
                      row.currencyCode,
                    )}
                  </TableCell>
                  <TableCell>
                    {date(
                      "createdAt" in row
                        ? row.createdAt
                        : (row.completedAt ?? row.targetCompletionDate),
                    )}
                  </TableCell>
                  <TableCell>
                    {"completedCount" in row
                      ? row.completedCount + " / " + SALES.steps
                      : row.revisionNumber}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {rows.hasNextPage && (
            <Button
              variant="ghost"
              loading={rows.isFetchingNextPage}
              onClick={() => void rows.fetchNextPage()}
            >
              Load more
            </Button>
          )}
        </Card>
      )}
      {((view === "reports" && reports.data?.length === 0) ||
        ((view === "offers" || view === "progression") && rows.data && entries.length === 0)) && (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No matching records in your branches.
        </p>
      )}
    </main>
  )
}
