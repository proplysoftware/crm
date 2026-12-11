import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeftIcon, RefreshCwIcon, PlusIcon } from "lucide-react"
import { displayDate, sterling, words } from "@proply/client/tenancy"
import type { PackKind, Command, LifecycleView } from "@proply/contracts/tenancy"
import { PageHeader } from "@proply/ui/components/page-header"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import {
  AppraisalDefinitionList as Facts,
  type AppraisalDefinitionItem,
} from "@proply/ui/components/appraisal-definition-list"
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPopup,
  DialogPanel,
  DialogFooter,
} from "@proply/ui/components/dialog"
import { CopyField } from "@proply/ui/components/instruction-copy-field"
import { RecordField } from "@proply/ui/components/record-fields"
import { rpc } from "../lib/rpc"
import { LIST_LIMITS } from "./instructions/shared/config"
import { sections } from "./tenancy-fields"
import { readAction, actionLabels, type ActionName } from "./tenancy-form"

const facts = (data: LifecycleView) => {
  const { source: s, state } = data
  const { notice, moveOut, checkout, settlement: d, renewal, swap, piDue, possession } = state
  const items: AppraisalDefinitionItem[] = []
  const fact = (id: string, label: string, value: string, meta?: string) =>
    items.push({ id, label, value, meta })
  fact("service", "Service", words(s.serviceLevel), words(s.tenancyType))
  fact("landlord", "Landlord", s.landlordName)
  fact(
    "term",
    "Current term",
    displayDate(s.startDate) + " onwards",
    s.endDate ? "Ends " + displayDate(s.endDate) : "Periodic",
  )
  fact(
    "rent",
    "Rent per interval",
    sterling(s.rentPence),
    "Every " +
      s.rentFrequencyCount +
      " " +
      (s.rentFrequencyUnit === "monthly" ? "month" : "week") +
      (s.rentFrequencyCount === 1 ? "" : "s"),
  )
  fact(
    "deposit",
    "Deposit",
    sterling(s.depositPence),
    [s.tdpScheme && words(s.tdpScheme), s.tdpReference].filter(Boolean).join(" "),
  )
  if (data.depositCapPence !== null) fact("cap", "Deposit cap", sterling(data.depositCapPence))
  if (piDue) fact("pi", "Serve updated PI by", displayDate(piDue))
  if (state.handover) fact("inventory", "Inventory", state.handover.inventory)
  fact("keys", "Issued keys", data.keys.map((k) => k.tag).join(", ") || "None outstanding")
  if (renewal)
    fact(
      "renewal",
      renewal.signed ? "Signed renewal" : "Proposed renewal",
      sterling(renewal.rentPence),
      displayDate(renewal.startDate) + " to " + displayDate(renewal.endDate),
    )
  if (swap)
    fact(
      "swap",
      "Pending change",
      s.parties.find((p) => p.partyId === swap.outgoingId)?.name + " leaving",
      "Incoming party " + swap.incomingId,
    )
  if (notice)
    fact(
      "notice",
      words(notice.kind),
      "Expires " + displayDate(notice.expiresOn),
      "Served " +
        displayDate(notice.servedOn) +
        (notice.grounds.length ? " on grounds " + notice.grounds.join(", ") : ""),
    )
  if (possession)
    fact(
      "claim",
      "Court claim",
      possession.claim,
      possession.eviction
        ? "Eviction " + displayDate(possession.eviction)
        : possession.hearing
          ? "Hearing " + displayDate(possession.hearing)
          : "Issued " + displayDate(possession.issuedOn),
    )
  if (moveOut) {
    fact(
      "move",
      "Move-out",
      displayDate(moveOut.on),
      moveOut.remarket ? "Re-marketing authorised" : "No re-marketing",
    )
    fact(
      "final",
      "Final period rent",
      sterling(moveOut.finalRentPence),
      "From " + displayDate(moveOut.finalPeriodStart),
    )
  }
  if (checkout)
    fact(
      "vacated",
      "Vacant possession",
      displayDate(checkout.vacatedAt),
      words(checkout.possession),
    )
  if (d) {
    fact(
      "settlement",
      "Settlement",
      words(d.stage),
      d.dueOn ? "Release by " + displayDate(d.dueOn) : undefined,
    )
    for (const l of d.lines) {
      const award = d.awards.find((a) => a.lineId === l.id)
      fact(
        "claim-" + l.id,
        l.description,
        sterling(l.amountPence),
        award
          ? "Awarded " + sterling(award.amountPence)
          : d.response?.disputed.includes(l.id)
            ? "Disputed"
            : words(l.kind),
      )
    }
    if (d.response?.reason) fact("reason", "Resident response", d.response.reason)
    if (d.caseReference) fact("case", "Scheme case", d.caseReference)
    fact("paid", "Released", sterling(d.paidPence))
    if (d.reservedPence) fact("reserve", "In dispute reserve", sterling(d.reservedPence))
  }
  return items
}
const balanceNames = {
  tenantPence: "Tenant",
  landlordPence: "Landlord",
  depositPence: "Deposit",
  suspensePence: "Suspense",
  unstatedPence: "Unstated items and payments",
  floatPence: "Float and retention",
  draftStatements: "Draft statements",
  pendingRecharges: "Pending recharges",
}
const eventLabel = (topic: string) => words(topic.split(".").at(-1) ?? topic)
const errorText = (e: unknown) =>
  e instanceof Error && e.message
    ? e.message
    : "The request could not be completed. Reload the tenancy and try again."
interface Editing {
  tag: ActionName
  version: number
  key: string
}
export function TenancyLifecycleScreen({ tenancyId }: { tenancyId: string }) {
  const queries = useQueryClient()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [rows, setRows] = useState<string[]>([])
  const [selection, setSelection] = useState<ReadonlyMap<string, string>>(new Map())
  const [invalid, setInvalid] = useState("")
  const [link, setLink] = useState<{ tenancyId: string; version: number; url: string } | null>(null)
  const term = selection.get("partySearch")?.trim() ?? ""
  const people = useQuery({
    queryKey: ["party", "tenancy-swap", tenancyId, term],
    queryFn: () =>
      rpc.agency((c) => c.PartySearch({ query: term, limit: LIST_LIMITS.partySearchResults })),
    enabled: editing?.tag === "sharerSwap" && term.length >= LIST_LIMITS.partySearchMinChars,
  })
  const lifecycle = useQuery({
    queryKey: ["tenancy", tenancyId, "lifecycle"],
    queryFn: () => rpc.tenancy((c) => c.TenancyLifecycle({ tenancyId })),
    retry: false,
  })
  const download = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async ({
      kind,
      version,
      json,
    }: {
      kind: PackKind
      version: number
      json: boolean
    }) => {
      const report = await rpc.tenancy((c) => c.TenancyPack({ tenancyId, kind, version }))
      const content = json
        ? new Blob([report.manifest], { type: "application/json" })
        : new Blob([Uint8Array.from(atob(report.pdf), (char) => char.charCodeAt(0))], {
            type: "application/pdf",
          })
      const url = URL.createObjectURL(content)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = tenancyId + "-" + kind + (json ? ".json" : ".pdf")
      anchor.click()
      requestAnimationFrame(() => URL.revokeObjectURL(url))
    },
  })
  const save = useMutation({
    mutationFn: ({ command, version, key }: { command: Command; version: number; key: string }) =>
      rpc.tenancy((c) => c.TenancyAction({ tenancyId, command, version, idempotencyKey: key })),
    retry: false,
    gcTime: 0,
    onSuccess: async (receipt) => {
      setEditing(null)
      setLink(
        receipt.reviewUrl ? { tenancyId, version: receipt.version, url: receipt.reviewUrl } : null,
      )
      await Promise.all(
        ["tenancy", "tenancies", "lettings", "document", "rent-increases", "tasks"].map((entity) =>
          queries.invalidateQueries({ queryKey: [entity] }),
        ),
      )
    },
  })
  const v = lifecycle.data
  const back = (
    <Button
      variant="ghost"
      size="sm"
      render={<Link to="/tenancies/$tenancyId" params={{ tenancyId }} />}
    >
      <ArrowLeftIcon />
      Tenancy
    </Button>
  )
  if (!v)
    return (
      <div className="flex flex-col items-start gap-5 p-6">
        {back}
        {lifecycle.isPending ? (
          <p role="status">Loading tenancy…</p>
        ) : (
          <Alert variant="error">
            <AlertTitle>Unable to load tenancy</AlertTitle>
            <AlertDescription>{errorText(lifecycle.error)}</AlertDescription>
            <Button variant="outline" onClick={() => void lifecycle.refetch()}>
              Try again
            </Button>
          </Alert>
        )}
      </div>
    )
  const { source: s, state } = v
  const start = (tag: ActionName) => {
    setInvalid("")
    setEditing({ tag, version: s.version, key: crypto.randomUUID() })
    setSelection(new Map())
    setRows([])
    save.reset()
  }
  const current = editing?.version === s.version
  const tag = editing?.tag
  const repeat = tag === "checkout" || tag === "propose"
  const canSign = !state.checkout && state.stage !== "terminated"
  const showLink =
    state.settlement?.stage === "proposed" &&
    !state.deceased &&
    link?.tenancyId === tenancyId &&
    link.version === s.version &&
    link.url
  const warning = state.maintenanceDue
    ? "Maintenance has not confirmed the handover. The worker will retry."
    : state.deceased
      ? "Estate handling is active. Verify the representative’s authority."
      : state.legalFollowUp
        ? "Legal follow-up is open. Confirm vacant possession before check-out."
        : state.settlement?.alert
          ? "Deposit release " + state.settlement.alert
          : state.piDue
            ? "Update the scheme roster and serve prescribed information by " +
              displayDate(state.piDue)
            : null
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6">
      <div className="flex justify-between">
        {back}
        <Button
          size="sm"
          variant="outline"
          disabled={lifecycle.isFetching}
          onClick={() => void lifecycle.refetch()}
        >
          <RefreshCwIcon />
          Refresh
        </Button>
      </div>
      <PageHeader
        title={s.reference}
        description={s.address}
        badge={
          <Badge variant={state.stage === "terminated" ? "secondary" : "info"}>
            {words(state.stage)}
          </Badge>
        }
      />
      {lifecycle.isError && (
        <Alert variant="error">
          <AlertTitle>Refresh failed</AlertTitle>
          <AlertDescription>
            Review the latest record before making further changes.
          </AlertDescription>
        </Alert>
      )}
      {warning && (
        <Alert variant="warning">
          <AlertTitle>Action needed</AlertTitle>
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      )}
      {showLink ? (
        <Alert variant="success">
          <AlertTitle>Private review link</AlertTitle>
          <AlertDescription>
            Copy this link for the lead tenant. It cannot be recovered after leaving this page.
          </AlertDescription>
          <CopyField label="Review link" value={showLink} />
        </Alert>
      ) : (
        save.isSuccess && (
          <Alert variant="success">
            <AlertTitle>{eventLabel(save.data.topic)}</AlertTitle>
          </Alert>
        )
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="flex flex-col gap-3">
            <h2 className="font-semibold">Tenancy lifecycle</h2>
            <Facts items={facts(v)} />
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="font-semibold">Household history</h2>
            <Facts
              items={s.parties.map((p) => ({
                id: p.partyId,
                label: words(p.role),
                value: p.name,
                meta: p.movedOutDate
                  ? "Left " + displayDate(p.movedOutDate)
                  : "Since " + displayDate(p.movedInDate ?? s.originalTermStartDate),
              }))}
            />
          </section>
          {v.balanceError && (
            <Alert variant="error">
              <AlertTitle>Closure blocked</AlertTitle>
              <AlertDescription>{v.balanceError}</AlertDescription>
            </Alert>
          )}
          {v.balances && (
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold">Closing checks</h2>
              <Facts
                items={Object.entries(v.balances).map(([id, value]) => ({
                  id,
                  label: balanceNames[id as keyof typeof balanceNames],
                  value: typeof value === "bigint" ? sterling(value) : String(value),
                  action: (
                    <Badge variant={value ? "warning" : "success"}>
                      {value ? "Outstanding" : "Clear"}
                    </Badge>
                  ),
                }))}
              />
            </section>
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-5">
          <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <h2 className="font-semibold">Actions</h2>
            {v.actions.map((action) => (
              <Button
                key={action}
                variant={
                  action === "terminate" || action === "holdover"
                    ? "destructive-outline"
                    : "outline"
                }
                disabled={lifecycle.isError || save.isPending}
                onClick={() => start(action)}
              >
                {actionLabels[action]}
              </Button>
            ))}
            {state.stage !== "terminated" && !state.checkout && (
              <Button
                variant="outline"
                render={
                  <a
                    href={"/tenancies/rent-increases?tenancyId=" + encodeURIComponent(tenancyId)}
                  />
                }
              >
                Rent reviews
              </Button>
            )}
            {!v.actions.length && (
              <p className="text-muted-foreground text-sm">
                {state.stage === "terminated"
                  ? "Closed tenancies are read-only."
                  : "No further actions are available at this stage."}
              </p>
            )}
          </section>
          {v.canManage && (canSign || state.checkout || state.piDue) && (
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <h2 className="font-semibold">Documents</h2>
              {canSign && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Use this ID to link a signature request in the document vault. Refresh this page
                    once everyone has signed.
                  </p>
                  <CopyField label="Tenancy ID" value={tenancyId} />
                  <Button variant="outline" render={<Link to="/documents" />}>
                    Open document vault
                  </Button>
                </>
              )}
              {state.utilityHandover && (
                <>
                  <Button
                    variant="outline"
                    disabled={download.isPending}
                    onClick={() =>
                      download.mutate({ kind: "utilities", version: s.version, json: false })
                    }
                  >
                    Utility handover PDF
                  </Button>
                  <Button
                    variant="outline"
                    disabled={download.isPending}
                    onClick={() =>
                      download.mutate({ kind: "utilities", version: s.version, json: true })
                    }
                  >
                    Utility readings JSON
                  </Button>
                </>
              )}
              {state.piDue && (
                <Button
                  variant="outline"
                  disabled={download.isPending}
                  onClick={() =>
                    download.mutate({
                      kind: "prescribed_information",
                      version: s.version,
                      json: false,
                    })
                  }
                >
                  Prescribed information roster
                </Button>
              )}
              {state.settlement && (
                <Button
                  variant="outline"
                  disabled={download.isPending}
                  onClick={() =>
                    download.mutate({ kind: "deposit_evidence", version: s.version, json: false })
                  }
                >
                  Deposit evidence PDF
                </Button>
              )}
              {download.isError && (
                <Alert variant="error">
                  <AlertTitle>Download failed</AlertTitle>
                  <AlertDescription>{errorText(download.error)}</AlertDescription>
                </Alert>
              )}
            </section>
          )}
          <section className="flex flex-col gap-3">
            <h2 className="font-semibold">Activity</h2>
            {v.history.length ? (
              <ol className="divide-y rounded-xl border bg-card px-4">
                {v.history.map((entry) => (
                  <li key={entry.version} className="flex flex-col gap-1 py-3 text-sm">
                    <span className="font-medium">{eventLabel(entry.topic)}</span>
                    <time className="text-muted-foreground text-xs" dateTime={entry.at}>
                      {displayDate(entry.at)} at{" "}
                      {new Date(entry.at).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Europe/London",
                      })}
                    </time>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">No lifecycle changes recorded yet.</p>
            )}
          </section>
        </aside>
      </div>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open && !save.isPending) setEditing(null)
        }}
      >
        {editing && tag && (
          <DialogPopup className="max-w-2xl" showCloseButton={!save.isPending}>
            <DialogHeader>
              <DialogTitle>{actionLabels[tag]}</DialogTitle>
              <DialogDescription>{s.address}</DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <form
                id="lifecycle-command"
                className="flex flex-col gap-5"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (save.isPending || !current) return
                  setInvalid("")
                  try {
                    save.mutate({
                      ...editing,
                      command: readAction(tag, new FormData(event.currentTarget), v, rows),
                    })
                  } catch (e) {
                    setInvalid(errorText(e))
                  }
                }}
              >
                {sections(tag, v, rows, selection, people.data ?? []).map((part) => (
                  <fieldset
                    disabled={save.isPending || !current}
                    key={part.row ?? part.title}
                    className="flex min-w-0 flex-col gap-3 border-b pb-4"
                  >
                    <legend className="mb-2 text-sm font-semibold">{part.title}</legend>
                    {part.hint && <p className="text-muted-foreground text-sm">{part.hint}</p>}
                    <div className="grid items-end gap-4 sm:grid-cols-2">
                      {part.fields.map((field) => (
                        <RecordField
                          key={field.name === "incomingId" ? field.name + term : field.name}
                          {...field}
                          change={(value) => {
                            if (
                              field.name === "partySearch" ||
                              field.name === "kind" ||
                              field.name === "possession" ||
                              field.name.endsWith(".inaccessible")
                            )
                              setSelection((prev) => new Map(prev).set(field.name, value))
                          }}
                        />
                      ))}
                    </div>
                    {part.row && (
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        className="self-start"
                        onClick={() => setRows((prev) => prev.filter((r) => r !== part.row))}
                      >
                        Remove
                      </Button>
                    )}
                  </fieldset>
                ))}
                {tag === "sharerSwap" && (
                  <p className="text-sm text-muted-foreground">
                    {people.isError
                      ? "Unable to search people. Try again."
                      : people.isFetching
                        ? "Searching…"
                        : term.length < LIST_LIMITS.partySearchMinChars
                          ? "Enter at least two characters to search for a person."
                          : people.data?.length
                            ? "Choose the incoming person from the results."
                            : "No matches. Add the incoming person to your contacts first."}
                  </p>
                )}
                {repeat && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setRows((prev) => [...prev, crypto.randomUUID()])}
                  >
                    <PlusIcon />
                    {tag === "checkout" ? "Add defect" : "Add deduction"}
                  </Button>
                )}
              </form>
            </DialogPanel>
            {(!current || invalid || save.isError) && (
              <Alert variant="error">
                <AlertTitle>Unable to save</AlertTitle>
                <AlertDescription>
                  {!current
                    ? "This tenancy changed. Close and review the latest record."
                    : invalid || errorText(save.error)}
                </AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={save.isPending} onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                form="lifecycle-command"
                type="submit"
                disabled={!current || save.isPending}
                variant={tag === "terminate" ? "destructive" : "default"}
              >
                {save.isPending ? "Saving…" : actionLabels[tag]}
              </Button>
            </DialogFooter>
          </DialogPopup>
        )}
      </Dialog>
    </main>
  )
}
