import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Schema } from "effect"
import { PlusIcon } from "lucide-react"
import { complianceError, formText } from "@proply/client/compliance"
import { LettingsServiceLevel } from "@proply/contracts/appraisal"
import {
  BindProgramme,
  ComplianceState,
  CreateBlock,
  type ProgrammeSummary,
} from "@proply/contracts/compliance"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import {
  ComplianceForm,
  ComplianceSelect,
  ComplianceField,
  choices,
  humanise,
  peopleChoices,
} from "@proply/ui/components/compliance-form"
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@proply/ui/components/data-table"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Input } from "@proply/ui/components/input"
import { Label } from "@proply/ui/components/label"
import { PageHeader } from "@proply/ui/components/page-header"
import { RecordDrawer } from "@proply/ui/components/record-drawer"
import { StatBand } from "@proply/ui/components/stat-band"
import { rpc } from "../lib/rpc"

const columns: DataTableColumnDef<ProgrammeSummary>[] = [
  {
    accessorKey: "address",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Property or block" />,
    cell: ({ row }) => (
      <div className="grid gap-1">
        <span className="font-medium">{row.original.address}</span>
        <span className="text-xs text-muted-foreground">
          {row.original.programme.blockId
            ? "Communal"
            : humanise(row.original.programme.serviceLevel)}
        </span>
      </div>
    ),
  },
  {
    id: "check",
    accessorFn: (r) => r.definition.label,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Check" />,
  },
  {
    id: "state",
    header: "Status",
    cell: ({ row }) => {
      const { programme: p, verified } = row.original
      return (
        <Badge
          variant={
            p.paused || p.notApplicable
              ? "outline"
              : p.complianceState === "valid"
                ? "success"
                : verified
                  ? "warning"
                  : "error"
          }
        >
          {p.paused ? "Paused" : humanise(p.complianceState)}
        </Badge>
      )
    },
  },
  {
    id: "stage",
    header: "Renewal",
    cell: ({ row }) => (
      <div className="grid gap-1">
        <span>{humanise(row.original.stage)}</span>
        {row.original.deadline && (
          <span className="text-destructive-foreground">Remedy by {row.original.deadline}</span>
        )}
      </div>
    ),
  },
  {
    id: "expiry",
    accessorFn: (r) => r.programme.currentExpiryDate ?? "",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Verified expiry" />,
    cell: ({ row }) => row.original.programme.currentExpiryDate ?? "—",
  },
  {
    id: "due",
    accessorFn: (r) => r.dueDate,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Due" />,
    cell: ({ row }) => (row.original.programme.notApplicable ? "—" : row.original.dueDate),
  },
  {
    id: "start",
    header: "Instruct from",
    cell: ({ row }) => (row.original.stage === "pending" ? row.original.instructionDate : "—"),
  },
]
type Panel = "programme" | "block" | "settings"
const titles = {
  programme: "Add a programme",
  block: "Create a block",
  settings: "Programme settings",
}
const open = (r: ProgrammeSummary) => !r.programme.paused && !r.programme.notApplicable
const overdue = (r: ProgrammeSummary) => open(r) && r.programme.alertBand === "overdue"
const review = (r: ProgrammeSummary) => open(r) && r.stage === "awaiting_review"
const remedial = (r: ProgrammeSummary) => open(r) && r.deadline !== null
const soon = (r: ProgrammeSummary) =>
  open(r) && r.programme.alertBand.startsWith("days_") && !r.deadline
const stats = [
  { id: "active", label: "Active", matches: open },
  { id: "overdue", label: "Overdue", matches: overdue },
  { id: "soon", label: "Expiring soon", matches: soon },
  { id: "review", label: "Awaiting review", matches: review },
  { id: "work", label: "Remedial work", matches: remedial },
]
const rank = (r: ProgrammeSummary) =>
  overdue(r) ? 0 : remedial(r) ? 1 : review(r) ? 2 : !open(r) ? 5 : !r.verified ? 3 : 4

export function ComplianceScreen({ onOpenCompliance }: { onOpenCompliance: (id: string) => void }) {
  const cache = useQueryClient()
  const query = useQuery({
    queryKey: ["compliance", "register"],
    queryFn: () => rpc.compliance((c) => c.ComplianceRegister({})),
  })
  const [search, setSearch] = useState("")
  const [branch, setBranch] = useState<string | null>(null)
  const [state, setState] = useState<string | null>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [code, setCode] = useState("")
  const [assetId, setAssetId] = useState("")
  const { data } = query
  const assets = data?.assets.filter((a) => !a.archived && (!branch || a.branchId === branch)) ?? []
  const asset = assets.find((a) => a.id === assetId)
  const definition = data?.definitions.find((d) => d.code === code)
  const mutation = useMutation({
    mutationFn: async (form: FormData) => {
      const get = (name: string) => formText(form, name)
      if (panel === "block") {
        const block = {
          label: get("label"),
          costCode: get("costCode"),
          propertyIds: form.getAll("propertyIds"),
        }
        if (!Schema.is(CreateBlock)(block))
          throw new Error("Choose at least one property and enter the block and cost code.")
        await rpc.compliance((c) => c.ComplianceCreateBlock(block))
        return null
      }
      if (panel === "settings") {
        if (!definition) throw new Error("Select a programme.")
        await rpc.compliance((c) =>
          c.ComplianceSetDefinition({
            code,
            instructionDays: Number(get("instructionDays")),
            requiresReview:
              definition.isStatutory || definition.certifications.length > 0 || form.has("review"),
          }),
        )
        return null
      }
      const input = {
        requestId: crypto.randomUUID(),
        code: get("code"),
        propertyId: asset?.kind === "property" ? asset.id : null,
        blockId: asset?.kind === "block" ? asset.id : null,
        serviceLevel: asset?.kind === "block" ? "fully_managed" : get("serviceLevel"),
        walOverridePence: null,
        preferredContractorId: null,
      }
      if (!Schema.is(BindProgramme)(input))
        throw new Error("Choose a property or block, a check and the management terms.")
      return rpc.compliance((c) => c.ComplianceBind(input))
    },
    onSuccess: async (id) => {
      await cache.invalidateQueries({ queryKey: ["compliance"] })
      setPanel(null)
      if (id) onOpenCompliance(id)
    },
  })
  const show = (next: Panel) => {
    mutation.reset()
    setAssetId("")
    setCode("")
    setPanel(next)
  }
  const rows = data?.programmes.filter((r) => !branch || r.programme.branchId === branch) ?? []
  const selected = stats.find((s) => s.id === filter)
  const needle = search.toLowerCase().trim()
  const results = rows
    .filter(
      (r) =>
        (!state || r.programme.complianceState === state) &&
        (!selected || selected.matches(r)) &&
        [r.address, r.definition.label, r.definition.code].some((value) =>
          value.toLowerCase().includes(needle),
        ),
    )
    .toSorted(
      (a, b) =>
        rank(a) - rank(b) || (a.deadline ?? a.dueDate).localeCompare(b.deadline ?? b.dueDate),
    )
  return (
    <div className="flex min-h-full flex-col gap-5 p-6">
      <PageHeader
        title="Compliance register"
        description="Track renewals, verify reports and follow up on repairs."
        actions={
          <>
            {data?.canManage && (
              <>
                <Button variant="outline" onClick={() => show("settings")}>
                  Settings
                </Button>
                <Button variant="outline" onClick={() => show("block")}>
                  Create block
                </Button>
              </>
            )}
            {data?.canEdit && (
              <Button onClick={() => show("programme")}>
                <PlusIcon />
                Add programme
              </Button>
            )}
          </>
        }
      />
      {query.error ? (
        <div role="alert" className="flex items-center gap-3">
          {complianceError(query.error)}
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <>
          <StatBand
            items={stats.map((s) => ({
              id: s.id,
              label: s.label,
              value: rows.filter(s.matches).length,
              active: s === selected,
              onClick: () => {
                setState(null)
                setFilter(s === selected ? null : s.id)
              },
            }))}
          />
          <div className="grid gap-3 md:grid-cols-[1fr_14rem_14rem]">
            <Input
              type="search"
              aria-label="Search register"
              placeholder="Search by address or check"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
            <AppraisalOptionSelect
              aria-label="Branch"
              options={peopleChoices(data?.branches ?? [])}
              value={branch}
              onValueChange={setBranch}
              clearLabel="All branches"
              placeholder="All branches"
            />
            <AppraisalOptionSelect
              aria-label="Compliance status"
              options={choices(ComplianceState.literals)}
              value={state}
              onValueChange={(v) => {
                setFilter(null)
                setState(v)
              }}
              placeholder="All statuses"
              clearLabel="All statuses"
            />
          </div>
          <DataTable
            data={results}
            columns={columns}
            loading={query.isPending}
            getRowId={(r) => r.programme.id}
            onRowClick={(r) => onOpenCompliance(r.programme.id)}
            emptyState={{
              title: rows.length ? "No matching programmes" : "No programmes yet",
              description: rows.length
                ? "Clear a filter or try a different address."
                : "Add a check for a property or communal block.",
            }}
          />
        </>
      )}
      {panel && data && (
        <RecordDrawer
          open
          title={titles[panel]}
          onOpenChange={(active) => {
            if (!active && !mutation.isPending) setPanel(null)
          }}
        >
          <ComplianceForm
            title={
              panel === "settings"
                ? "Renewal rules"
                : panel === "block"
                  ? "Communal responsibilities"
                  : "Register a check"
            }
            pending={mutation.isPending}
            onSubmit={mutation.mutate}
            submit={
              panel === "settings"
                ? "Save settings"
                : panel === "block"
                  ? "Create block"
                  : "Add programme"
            }
          >
            {panel === "block" ? (
              <>
                <ComplianceField name="label" label="Block name" />
                <ComplianceField name="costCode" label="Service charge code" />
                <p className="col-span-full text-muted-foreground">
                  Select units in the same branch.
                </p>
                {assets
                  .filter((a) => a.kind === "property")
                  .map((a) => (
                    <Label className="col-span-full" key={a.id}>
                      <Checkbox name="propertyIds" value={a.id} />
                      {a.label}
                    </Label>
                  ))}
              </>
            ) : (
              <>
                {panel === "programme" && (
                  <div className="col-span-full">
                    <ComplianceSelect
                      label="Property or block"
                      name="asset"
                      onSelect={setAssetId}
                      options={assets.map((a) => ({
                        value: a.id,
                        label: a.label + (a.kind === "block" ? " (block)" : ""),
                      }))}
                    />
                  </div>
                )}
                <div className="col-span-full">
                  <ComplianceSelect
                    name="code"
                    label="Check"
                    onSelect={setCode}
                    options={data.definitions
                      .filter((d) => !asset || d.scope === "either" || d.scope === asset.kind)
                      .map((d) => ({ value: d.code, label: d.label }))}
                  />
                </div>
                {panel === "programme" && asset?.kind !== "block" && (
                  <div className="col-span-full">
                    <ComplianceSelect
                      name="serviceLevel"
                      label="Service level when vacant"
                      options={choices(LettingsServiceLevel.literals)}
                    />
                  </div>
                )}
                {panel === "settings" && definition && (
                  <div key={definition.code} className="col-span-full grid gap-4">
                    <p>Every {definition.frequencyMonths} months</p>
                    <ComplianceField
                      label="Days before expiry to start renewal"
                      type="number"
                      name="instructionDays"
                      min={0}
                      defaultValue={definition.instructionDays}
                    />
                    <Label>
                      <Checkbox
                        name="review"
                        defaultChecked={definition.requiresReview}
                        disabled={definition.isStatutory || definition.certifications.length > 0}
                      />
                      Require staff review
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      The lead time applies to newly scheduled cycles. External reports always
                      require review.
                    </p>
                  </div>
                )}
              </>
            )}
          </ComplianceForm>
          {mutation.error && (
            <p className="text-sm text-destructive-foreground" role="alert">
              {complianceError(mutation.error)}
            </p>
          )}
        </RecordDrawer>
      )}
    </div>
  )
}
