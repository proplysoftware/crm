import { useState } from "react"
import { IssueStatus, Priority } from "@proply/contracts/maintenance"
import { Badge } from "./badge"
import { Button } from "./button"
import { Input } from "./input"
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from "./table"
import { PageHeader } from "./page-header"
import { Tabs, TabsList, TabsTab, TabsPanel } from "./tabs"
import {
  ActionForm,
  Attachment,
  Check,
  Field,
  IssueFields,
  Pick,
  Section,
  details,
  choice,
  Expand,
  gbp,
  human,
  maybeAttachment,
  optionalValue,
  value,
  when,
} from "./repair-forms"
import { Registry, type Office } from "./repair-registry"

interface DeskProps {
  office: Office
  open: (id: string) => void
  branch: (id: string) => void
  page: (cursor: string | null) => void
  previous: boolean
}
export function RepairDesk({ office, open, branch, page, previous }: DeskProps) {
  const { desk, command } = office
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState("")
  const [priority, setPriority] = useState("")
  const rows = desk.issues.filter(
    (i) =>
      (!status || i.status === status) &&
      (!priority || i.priority === priority) &&
      [i.title, i.reference, i.location]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const staff = desk.role !== "accounts"
  return (
    <div className="mx-auto grid w-full max-w-[1400px] gap-6 p-4 sm:p-6">
      <PageHeader
        title="Maintenance"
        description={"Your spending limit per repair is " + gbp(desk.limit) + "."}
        actions={
          <Pick
            name="branch"
            label="Branch"
            items={desk.branches}
            initial={desk.branchId}
            onChange={branch}
          />
        }
      />
      <Tabs defaultValue="list">
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTab value="list">Repairs</TabsTab>
          {staff && <TabsTab value="new">New repair</TabsTab>}
          {desk.requests.length > 0 && (
            <TabsTab value="requests">Requests ({desk.requests.length})</TabsTab>
          )}
          {staff && <TabsTab value="setup">Setup and links</TabsTab>}
        </TabsList>
        {desk.requests.length > 0 && (
          <TabsPanel value="requests" className="mt-5 max-w-2xl">
            <Section title="Requests for manager review">
              {desk.requests.map((r) => {
                const property = desk.properties.find((row) => row.id === r.propertyId)
                const issueId = r.issueId
                if (r.kind === "landlord_works_authority") {
                  return (
                    <div className="grid gap-2 border-b pb-3" key={r.id}>
                      <strong>Signed landlord authority {r.reference}</strong>
                      <p>{r.quoteId ? "Applies to one quote" : "Applies to the repair"}</p>
                      {issueId ? (
                        <Button variant="outline" onClick={() => open(issueId)}>
                          Review authority
                        </Button>
                      ) : (
                        <p>
                          The signed document has no matching repair or quote in this branch. Check
                          the document vault.
                        </p>
                      )}
                    </div>
                  )
                }
                return (
                  <Expand
                    key={r.id}
                    title={"Agency repair / " + (property?.name ?? "Check property link")}
                  >
                    <p className="whitespace-pre-wrap">{r.detail}</p>
                    {property ? (
                      <ActionForm
                        label="Create agency-funded repair"
                        submit={async (f, key) => {
                          const result = await command(
                            {
                              _tag: "agencyRemedy",
                              requestId: r.id,
                              title: value(f, "title"),
                              description: value(f, "description"),
                              priority: choice(f, "priority", Priority.literals),
                            },
                            key,
                          )
                          open(result.id)
                        }}
                      >
                        <p>
                          Give residents and contractors only the information they need for this
                          job. Keep complaint details private.
                        </p>
                        <Field label="Repair title" name="title" />
                        <Field label="Work required" name="description" type="textarea" />
                        <Pick label="Priority" name="priority" items={Priority.literals} />
                        <Check
                          required
                          name="reviewed"
                          label="I checked for hazards and confirmed agency funding. Record any statutory hazard separately."
                        />
                      </ActionForm>
                    ) : (
                      <p>
                        Link the complaint to a property in this branch before creating the repair.
                      </p>
                    )}
                  </Expand>
                )
              })}
            </Section>
          </TabsPanel>
        )}
        <TabsPanel value="list" className="mt-5">
          <Section title="Repair queue" hint="Newest first. Deadlines use London time.">
            <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_1fr]">
              <Input
                type="search"
                aria-label="Search current page"
                placeholder="Find by address, reference or title on this page"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Pick
                name="status"
                label="Status filter"
                items={IssueStatus.literals}
                optional
                onChange={setStatus}
              />
              <Pick
                name="priority"
                label="Priority filter"
                items={Priority.literals}
                optional
                onChange={setPriority}
              />
            </div>
            {rows.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    {["Reference", "Repair", "Priority", "Status", "Resolve by"].map((s) => (
                      <TableHead key={s}>{s}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>
                        <Button variant="outline" onClick={() => open(i.id)}>
                          {i.reference}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <div className="grid max-w-sm gap-1 whitespace-normal">
                          <strong>{i.title}</strong>
                          <span className="text-muted-foreground">{i.location}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            i.priority === "emergency"
                              ? "error"
                              : i.priority === "urgent"
                                ? "warning"
                                : "secondary"
                          }
                        >
                          {human(i.priority)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            i.status === "escalated"
                              ? "error"
                              : i.status === "closed"
                                ? "success"
                                : "outline"
                          }
                        >
                          {human(i.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">{when(i.dueAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="py-8 text-center text-muted-foreground">
                {desk.issues.length
                  ? "No repairs match these filters."
                  : "No repairs in this branch yet."}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-muted-foreground">{rows.length} shown</span>
              <div className="flex gap-2">
                <Button variant="outline" disabled={!previous} onClick={() => page(null)}>
                  Previous
                </Button>
                <Button variant="outline" disabled={!desk.next} onClick={() => page(desk.next)}>
                  Next
                </Button>
              </div>
            </div>
          </Section>
        </TabsPanel>
        {staff && (
          <>
            <TabsPanel value="new" className="mt-5 max-w-2xl">
              <Section
                title="Log a repair"
                hint="Choose a property or block with a management instruction."
              >
                {desk.targets.length ? (
                  <ActionForm
                    label="Create repair"
                    submit={async (f, key) => {
                      const result = await command(
                        {
                          _tag: "create",
                          targetId: value(f, "target"),
                          ...details(f),
                          allowKeys: f.has("allowKeys"),
                          accessNotes: optionalValue(f, "access"),
                          file: await maybeAttachment(f),
                        },
                        key,
                      )
                      open(result.id)
                    }}
                  >
                    <Pick
                      name="target"
                      label="Property or block"
                      items={desk.targets.map((t) => ({ id: t.id, name: t.label }))}
                    />
                    <IssueFields />
                    <Field
                      name="access"
                      label="Access instructions (optional)"
                      type="textarea"
                      optional
                    />
                    <Check name="allowKeys" label="Permission to use agency keys is recorded" />
                    <Attachment optional label="Report photo or PDF (optional)" />
                  </ActionForm>
                ) : (
                  <p>Ask a manager to add a property in Setup and links.</p>
                )}
              </Section>
            </TabsPanel>
            <TabsPanel value="setup" className="mt-5">
              <Registry office={office} />
            </TabsPanel>
          </>
        )}
      </Tabs>
    </div>
  )
}
