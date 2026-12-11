import { useDeferredValue, useState } from "react"
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDownIcon, DownloadIcon, FilePlus2Icon, PlusIcon, RefreshCwIcon } from "lucide-react"
import { Schema } from "effect"
import { attachment, humanise, messageFor, pounds } from "@proply/client/decants"
import { UserId } from "@proply/contracts/appraisal"
import {
  CaseDocument,
  type DecantCase,
  type ActionName,
  type LinkKind,
} from "@proply/contracts/decants"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardHeader, CardTitle, CardDescription, CardPanel } from "@proply/ui/components/card"
import { CaseActionForm, type CaseField } from "@proply/ui/components/case-action-form"
import { Input } from "@proply/ui/components/input"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@proply/ui/components/menu"
import { PageHeader } from "@proply/ui/components/page-header"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@proply/ui/components/tabs"
import { rpc } from "../lib/rpc"
import { useStaffAccess } from "./instructions/shared/queries"
import { formatDate, formatDateTime } from "./valuations/format"
import {
  actionFields,
  decodeIntake,
  decodeAction,
  intakeFields,
  titles,
  options,
} from "./decant-fields"

type Form =
  | { kind: "new" }
  | { kind: "change"; tag: ActionName; item: DecantCase }
  | { kind: "link"; link: LinkKind; item: DecantCase }
  | { kind: "upload" | "pdf"; item: DecantCase }
  | { kind: "invite"; item: DecantCase; documentId: string }
type Editor = Form & { key: string }
const labels = {
  new: "Open a decant case",
  upload: "Upload evidence",
  pdf: "Prepare document",
  invite: "Request signatures",
  link: "Send reply link",
}
const attachmentField: CaseField = {
  name: "file",
  label: "PDF, JPEG or PNG up to 8 MB",
  control: "file",
}
const refreshKey = ["decant"]
const statusOptions = [
  { label: "Open cases", value: "open" },
  { label: "Archive", value: "closed" },
]
const sortDate = (a: { dueAt: string }, b: { dueAt: string }) => a.dueAt.localeCompare(b.dueAt)
const dates = (a: string, b: string) => formatDate(a) + " – " + formatDate(b)
const info = (item: DecantCase) => [
  ["Tenancy", item.tenancyReference],
  [
    "Household",
    item.tenancy.adultPartyIds.length + " adults, " + item.intake.childCount + " children",
  ],
  ["Bedrooms", String(item.intake.minBedroomsRequired)],
  ["Cause", humanise(item.intake.trigger)],
  ["Safety", humanise(item.intake.hazard)],
  ["Needs", item.intake.needs.map(humanise).join(", ") || "None recorded"],
  ["Checks", item.intake.systems.map(humanise).join(", ") || "None specified"],
  ["Repairs", item.intake.maintenanceIssueIds.join(", ") || "No linked issues"],
  ["Agreement", item.agreementRef ?? item.envelopeId ?? item.interimConsent ?? "Pending"],
  ["Keys", item.vacate?.keySetId ?? "No checkout recorded"],
  ["Return", item.returnDate ? formatDate(item.returnDate) : "Not scheduled"],
  ["Service", humanise(item.tenancy.serviceLevel)],
]
export function DecantsHubScreen({ branchId }: { branchId?: string }) {
  const queryClient = useQueryClient()
  const { workspace, isManager, me, staffName } = useStaffAccess()
  const [filter, setFilter] = useState<string>()
  const [status, setStatus] = useState("open")
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState("")
  const [editor, setEditor] = useState<Editor>()
  const [tenancy, setTenancy] = useState("")
  const [notice, setNotice] = useState<{ id: string; text: string; url?: string }>()
  const branches = [
    { value: "all", label: "All branches" },
    ...(workspace?.branches ?? []).map((b) => ({ label: b.name, value: String(b.id) })),
  ]
  const branch = filter ?? branches.find((b) => b.value === branchId)?.value ?? "all"
  const scope = branch === "all" ? {} : { branchId: branch }
  const query = useDeferredValue(search.trim())
  const lookup = useDeferredValue(tenancy.trim())
  const cases = useInfiniteQuery({
    queryKey: ["decant", "cases", me?.userId, branch, status, query],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      rpc.decants((c) =>
        c["decant.listCases"]({
          ...scope,
          active: status === "open",
          ...(query ? { query } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  })
  const rows = cases.data?.pages.flatMap((page) => page.items) ?? []
  const id = rows.find((row) => row.id === selected)?.id ?? rows[0]?.id ?? ""
  const detail = useQuery({
    queryKey: ["decant", "file", me?.userId, id],
    queryFn: () => rpc.decants((c) => c["decant.getCase"]({ id })),
    enabled: !!id,
  })
  const item = detail.data?.item
  const allowed = detail.data?.allowed ?? []
  const tenancies = useQuery({
    queryKey: ["decant", "tenancies", branch, lookup],
    enabled: editor?.kind === "new",
    queryFn: () => rpc.decants((c) => c["decant.searchTenancies"]({ ...scope, query: lookup })),
  })
  const title = editor?.kind === "change" ? titles[editor.tag] : editor ? labels[editor.kind] : ""
  const fields: CaseField[] =
    editor?.kind === "new"
      ? intakeFields(
          (tenancies.data ?? []).map((t) => ({
            label: [t.reference, t.address, t.postcode].join(", "),
            value: t.id,
          })),
        )
      : editor?.kind === "change"
        ? actionFields(editor.tag, editor.item)
        : editor?.kind === "upload"
          ? [attachmentField]
          : editor?.kind === "pdf"
            ? [
                {
                  name: "category",
                  label: "Document type",
                  control: "select",
                  full: true,
                  options: options(CaseDocument.fields.category.literals),
                },
              ]
            : editor?.kind === "invite"
              ? [
                  {
                    name: "review",
                    label: "I have reviewed the document and the recipients",
                    control: "check",
                    full: true,
                  },
                ]
              : []
  const refresh = () => queryClient.invalidateQueries({ queryKey: refreshKey })
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      if (!editor) throw new Error("Reopen this form.")
      const idempotencyKey = editor.key
      if (editor.kind === "new") {
        const intake = decodeIntake(fields, data)
        const result = await rpc.decants((c) => c["decant.createCase"]({ intake, idempotencyKey }))
        setSearch("")
        setStatus("open")
        setSelected(result.id)
        return
      }
      const { id: caseId, version: expectedVersion } = editor.item
      const base = { id: caseId, expectedVersion }
      switch (editor.kind) {
        case "change": {
          const action = decodeAction(editor.tag, fields, data)
          await rpc.decants((c) => c["decant.execute"]({ ...base, idempotencyKey, action }))
          setNotice(undefined)
          return
        }
        case "link": {
          const result = await rpc.decants((c) =>
            c["decant.issueLink"]({ ...base, kind: editor.link }),
          )
          setNotice({
            id: caseId,
            text:
              (result.queued ? "Email queued. " : "Email unavailable. Share privately. ") +
              "Link expires " +
              formatDateTime(result.expiresAt),
            url: result.url,
          })
          return
        }
        case "upload": {
          const file = data.get("file")
          if (!(file instanceof File)) throw new Error("Choose a file.")
          const input = await attachment(caseId, file)
          const result = await rpc.decants((c) => c["decant.attach"](input))
          setNotice({ id: caseId, text: "Evidence saved as " + result.id })
          return
        }
        case "pdf": {
          const input = Schema.decodeUnknownSync(CaseDocument)({
            id: caseId,
            category: data.get("category"),
          })
          const result = await rpc.decants((c) => c["decant.generateDocument"](input))
          setNotice({ id: caseId, text: "Document saved as " + result.id })
          return
        }
        case "invite": {
          const result = await rpc.decants((c) =>
            c["decant.requestSignatures"]({ ...base, documentId: editor.documentId }),
          )
          setNotice({ id: caseId, text: "Signature invitations queued for envelope " + result.id })
        }
      }
    },
    onSuccess: async () => {
      setEditor(undefined)
      await refresh()
    },
  })
  const download = useMutation({
    mutationFn: async (documentId: string) => {
      const file = await rpc.decants((c) => c["decant.download"]({ id, documentId }))
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0))], {
          type: file.mediaType,
        }),
      )
      const a = document.createElement("a")
      a.href = url
      a.download = file.title
      a.click()
      URL.revokeObjectURL(url)
    },
  })
  const open = (form: Form) => {
    save.reset()
    setTenancy("")
    setEditor({ ...form, key: crypto.randomUUID() })
  }
  const edit = (tag: ActionName) => {
    if (item) open({ kind: "change", tag, item })
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Decants"
        description="Arrange accommodation, track repairs and confirm safe returns."
        actions={
          <>
            <Button
              variant="outline"
              size="icon"
              aria-label="Refresh cases"
              onClick={() => void refresh()}
            >
              <RefreshCwIcon />
            </Button>
            {me && me.role !== "valuer" && me.role !== "accounts" && (
              <Button onClick={() => open({ kind: "new" })}>
                <PlusIcon />
                New case
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Input
          nativeInput
          className="min-w-48 flex-1"
          type="search"
          maxLength={140}
          placeholder="Find by case, tenancy or address"
          aria-label="Search cases"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <SelectField
          label="Branch"
          hideLabel
          options={branches}
          value={branch}
          onValueChange={setFilter}
        />
        <SelectField
          label="Cases"
          hideLabel
          options={statusOptions}
          value={status}
          onValueChange={setStatus}
        />
      </div>
      {cases.isError ? (
        <ErrorAlert
          title="Could not load cases"
          message={messageFor(cases.error)}
          onRetry={() => void cases.refetch()}
        />
      ) : cases.isPending ? (
        <p role="status">Loading cases…</p>
      ) : !rows.length ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {query
                ? "No matching cases"
                : status === "open"
                  ? "No open cases"
                  : "No archived cases"}
            </CardTitle>
            <CardDescription>
              {query
                ? "Try a different reference or address."
                : "Cases in the selected branches will appear here."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(16rem,0.8fr)_minmax(0,2fr)]">
          <Card className="max-h-80 gap-1 overflow-auto p-2 lg:max-h-[70vh]">
            {rows.map((row) => (
              <Button
                variant={row.id === id ? "secondary" : "ghost"}
                key={row.id}
                aria-pressed={row.id === id}
                onClick={() => {
                  setSelected(row.id)
                  setNotice(undefined)
                  download.reset()
                }}
                className="h-auto w-full flex-col items-stretch gap-1 whitespace-normal px-3 py-3 text-left"
              >
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-mono text-xs">{row.reference}</span>
                  <Badge variant={row.nextDue?.alerted ? "warning" : "outline"}>
                    {humanise(row.status)}
                  </Badge>
                </span>
                <span>{row.address}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {row.nextDue ? row.nextDue.title : humanise(row.decantType)}
                </span>
              </Button>
            ))}
            {cases.hasNextPage && (
              <Button
                variant="outline"
                onClick={() => void cases.fetchNextPage()}
                disabled={cases.isFetchingNextPage}
              >
                More cases
              </Button>
            )}
          </Card>
          {detail.isError ? (
            <ErrorAlert
              title="Could not load this case"
              message={messageFor(detail.error)}
              onRetry={() => void detail.refetch()}
            />
          ) : !item || !detail.data ? (
            <p role="status">Loading case…</p>
          ) : (
            <Card key={item.id} className="min-w-0">
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{item.reference}</span>
                  <Badge variant="info">{humanise(item.status)}</Badge>
                  {item.marketingHold && <Badge variant="warning">Marketing paused</Badge>}
                  {item.arrearsHeld && <Badge variant="warning">Rent review</Badge>}
                  {item.complaintOpen && <Badge variant="error">Open complaint</Badge>}
                </div>
                <CardTitle className="mt-2 text-lg">{item.address}</CardTitle>
                <CardDescription>{humanise(item.decantType)}</CardDescription>
                <div className="mt-3 flex flex-wrap gap-2">
                  {allowed.slice(0, 1).map((tag) => (
                    <Button key={tag} onClick={() => edit(tag)}>
                      {titles[tag]}
                    </Button>
                  ))}
                  {allowed.length > 1 && (
                    <Menu>
                      <MenuTrigger render={<Button variant="outline" />}>
                        More actions
                        <ChevronDownIcon />
                      </MenuTrigger>
                      <MenuPopup align="start">
                        {allowed.slice(1).map((tag) => (
                          <MenuItem key={tag} onClick={() => edit(tag)}>
                            {titles[tag]}
                          </MenuItem>
                        ))}
                      </MenuPopup>
                    </Menu>
                  )}
                  {detail.data.links.map((link) => (
                    <Button
                      key={link}
                      variant="outline"
                      onClick={() => open({ kind: "link", item, link })}
                    >
                      Request {link === "offer" ? "offer response" : link}
                    </Button>
                  ))}
                </div>
              </CardHeader>
              <CardPanel className="min-w-0 space-y-4 text-sm">
                {notice?.id === item.id && (
                  <div role="status" className="space-y-2 rounded-lg bg-muted p-3">
                    <p>{notice.text}</p>
                    {notice.url && (
                      <Input
                        nativeInput
                        aria-label="Private reply link"
                        value={notice.url}
                        readOnly
                        onFocus={(e) => e.target.select()}
                      />
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setNotice(undefined)}>
                      Dismiss
                    </Button>
                  </div>
                )}
                {item.tasks.toSorted(sortDate).map((t) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-primary pl-3"
                    key={t.kind}
                  >
                    <span>{t.title}</span>
                    <Badge variant={t.alerted ? "warning" : "outline"}>
                      {formatDateTime(t.dueAt)}
                    </Badge>
                  </div>
                ))}
                <Tabs defaultValue="summary">
                  <TabsList className="max-w-full overflow-x-auto">
                    <TabsTab value="summary">Case</TabsTab>
                    <TabsTab value="stays">Stays</TabsTab>
                    <TabsTab value="costs">Costs</TabsTab>
                    <TabsTab value="files">Files</TabsTab>
                    <TabsTab value="history">History</TabsTab>
                  </TabsList>
                  <TabsPanel value="summary" className="space-y-4 pt-4">
                    <p className="whitespace-pre-wrap break-words">{item.intake.findings}</p>
                    <dl className="grid gap-4 sm:grid-cols-2">
                      {info(item).map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-xs text-muted-foreground">{label}</dt>
                          <dd className="break-words">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {item.intake.householdNotes && (
                      <p className="whitespace-pre-wrap break-words">
                        {item.intake.householdNotes}
                      </p>
                    )}
                  </TabsPanel>
                  <TabsPanel value="stays" className="space-y-4 pt-4">
                    {item.extension && (
                      <p>
                        Requested checkout {formatDate(item.extension.requestedNewCheckoutDate)} for
                        another {pounds(item.extension.incrementalCostPence)}.{" "}
                        {item.extension.reason}
                      </p>
                    )}
                    {!item.placements.length && !item.offers.length && (
                      <p>No stays or offers recorded.</p>
                    )}
                    {item.placements.map((p) => (
                      <div className="space-y-1 border-b pb-3" key={p.id}>
                        <Badge variant={p.status === "active" ? "success" : "outline"}>
                          {humanise(p.status)}
                        </Badge>
                        <p className="font-medium">{p.unit}</p>
                        <p>{dates(p.checkInDate, p.checkoutDate)}</p>
                        <p>{p.bookingRef}</p>
                        <p>{pounds(p.nightlyRatePence)} per night</p>
                      </div>
                    ))}
                    {item.offers.toReversed().map((o) => (
                      <div className="space-y-1 border-b pb-3" key={o.id}>
                        <Badge variant="outline">{humanise(o.status)}</Badge>
                        <p>{o.unit}</p>
                        <p>{dates(o.checkInDate, o.checkoutDate)}</p>
                        <p>{pounds(o.nightlyRatePence)} per night</p>
                        <p>{o.criteriaFailed.join(", ")}</p>
                        <p>{o.refusalReason}</p>
                      </div>
                    ))}
                  </TabsPanel>
                  <TabsPanel value="costs" className="space-y-4 pt-4">
                    {item.request && (
                      <p>
                        {humanise(item.request.funding)} funding requested for{" "}
                        {pounds(item.request.estimatedCostPence)} from{" "}
                        {formatDate(item.request.displacementStartDate)}. Rent reduction{" "}
                        {item.request.rentAbatementBps / 100}%.
                      </p>
                    )}
                    <dl className="grid grid-cols-2 gap-3 tabular-nums">
                      {Object.entries({
                        Budget: item.approvedBudgetCapPence,
                        Committed: item.committedSpendPence,
                        "Rent credit": item.creditPence,
                        "Office float": item.floatPence,
                        "Insurer share": item.insurerDuePence,
                        "Policy limit": item.policy?.policyAlternativeAccommLimitPence,
                      }).map(
                        ([key, value]) =>
                          value !== undefined && (
                            <div key={key}>
                              <dt className="text-xs text-muted-foreground">{key}</dt>
                              <dd className="font-medium">{pounds(value)}</dd>
                            </div>
                          ),
                      )}
                    </dl>
                    {item.policy && (
                      <p>
                        {item.policy.insurerName} claim {item.policy.insurerClaimRef}
                      </p>
                    )}
                    {item.expenses.map((e) => (
                      <div
                        key={e.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
                      >
                        <span>{humanise(e.category)}</span>
                        <span>{e.receipt}</span>
                        <Badge variant="outline">{humanise(e.status)}</Badge>
                        <span>{pounds(e.amountPence)}</span>
                      </div>
                    ))}
                    {item.postings.map((p) => (
                      <p key={p.id} className="break-all text-xs text-muted-foreground">
                        {p.request.description} / {p.id}
                      </p>
                    ))}
                  </TabsPanel>
                  <TabsPanel value="files" className="space-y-3 pt-4">
                    {allowed.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => open({ kind: "upload", item })}
                        >
                          <FilePlus2Icon />
                          Upload evidence
                        </Button>
                        {item.approvedAt && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => open({ kind: "pdf", item })}
                          >
                            Prepare document
                          </Button>
                        )}
                      </div>
                    )}
                    {download.isError && <ErrorAlert title={messageFor(download.error)} />}
                    {detail.data.files.map((file) => (
                      <div className="space-y-1 border-t pt-3" key={file.id}>
                        <p className="break-all">{file.title}</p>
                        <p className="break-all text-xs text-muted-foreground">{file.id}</p>
                        {file.envelopeId && (
                          <p className="break-all">
                            Envelope {file.envelopeId} ({humanise(file.status ?? "")})
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={download.isPending}
                            onClick={() => download.mutate(file.id)}
                          >
                            <DownloadIcon />
                            Download
                          </Button>
                          {isManager &&
                            allowed.length > 0 &&
                            !file.envelopeId &&
                            ["decant_agreement", "mutual_surrender"].includes(file.category) && (
                              <Button
                                size="sm"
                                onClick={() => open({ kind: "invite", item, documentId: file.id })}
                              >
                                Request signatures
                              </Button>
                            )}
                        </div>
                      </div>
                    ))}
                  </TabsPanel>
                  <TabsPanel value="history" className="divide-y pt-2">
                    {detail.data.history.map((h) => (
                      <div key={h.version} className="space-y-1 py-3">
                        <p className="font-medium">{humanise(h.action)}</p>
                        <p>{h.detail}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(h.at)} /{" "}
                          {h.by.startsWith("staff:")
                            ? staffName(UserId.make(h.by.slice(6)))
                            : humanise(h.by.split(":")[0] ?? "")}
                        </p>
                      </div>
                    ))}
                  </TabsPanel>
                </Tabs>
              </CardPanel>
            </Card>
          )}
        </div>
      )}
      {editor && (
        <CaseActionForm
          key={editor.key}
          title={title}
          description={
            editor.kind === "new"
              ? "Select the tenancy and record the needs of everyone affected."
              : editor.kind === "invite"
                ? [editor.item.tenancy.landlordEmail, ...editor.item.tenancy.adultEmails].join(", ")
                : editor.kind === "link"
                  ? "This replaces any earlier " + editor.link + " link for this case."
                  : editor.item.reference + " / " + editor.item.address
          }
          fields={fields}
          pending={save.isPending}
          {...(save.isError ? { error: messageFor(save.error) } : {})}
          submitLabel={title}
          onCancel={() => setEditor(undefined)}
          onSubmit={(data) => save.mutate(data)}
        >
          {editor.kind === "new" && (
            <div className="space-y-2">
              <Input
                nativeInput
                type="search"
                maxLength={140}
                placeholder="Search tenancies by address or reference"
                aria-label="Find a tenancy"
                value={tenancy}
                onChange={(e) => setTenancy(e.target.value)}
              />
              {tenancies.isError ? (
                <ErrorAlert title={messageFor(tenancies.error)} />
              ) : tenancies.isFetching ? (
                <p role="status">Searching…</p>
              ) : (
                !tenancies.data?.length && <p>No matching active tenancies.</p>
              )}
            </div>
          )}
        </CaseActionForm>
      )}
    </div>
  )
}
