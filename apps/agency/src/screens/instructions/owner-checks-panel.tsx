import type {
  DeliveryChannel,
  IdentityOutcome,
  Instruction,
  PartyId,
  PartySummary,
  SanctionsOutcome,
  Verification,
  VerificationProviderName,
  VerificationStatus,
  VerificationSubjectRole,
} from "@proply/contracts/appraisal"
import { useMutation, useQuery } from "@tanstack/react-query"
import { ClipboardCheckIcon, SendIcon, UserPlusIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import { CopyField } from "@proply/ui/components/instruction-copy-field"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@proply/ui/components/menu"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill, type StatusTone } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import {
  capabilitiesQuery,
  linkedValuationQuery,
  useRefreshInstruction,
  verificationsQuery,
} from "./queries"
import { FORM_LIMITS, INSTRUCTION_RULES, LIST_LIMITS } from "./shared/config"
import { describeError } from "./shared/errors"
import { formatDate, formatDateTime } from "./shared/format"
import {
  DELIVERY_CHANNEL_LABELS,
  IDENTITY_OUTCOME_LABELS,
  labelOptions,
  NEUTRAL_REVIEW_LABEL,
  PROVIDER_LABELS,
  RESOLVE_ACTION_LABELS,
  type ResolveAction,
  SANCTIONS_OUTCOME_LABELS,
  SUBJECT_ROLE_LABELS,
  VERIFICATION_STATUS_META,
} from "./shared/labels"
import { useStaffAccess } from "./shared/queries"

interface PersonRow {
  key: string
  partyId: PartyId
  name: string
  role: VerificationSubjectRole
  kind: "person" | "company" | null
  latest: Verification | null
  attempts: number
}

const RESOLVE_BY_STATUS: Partial<Record<VerificationStatus, ReadonlyArray<ResolveAction>>> = {
  pending: ["decline"],
  in_progress: ["decline"],
  refer: ["retry", "manual_override", "decline"],
  failed: ["retry", "manual_override", "decline"],
  edd_required: ["approve_edd", "reject_edd", "decline"],
}

const MANAGER_ACTIONS = new Set<ResolveAction>(["approve_edd", "reject_edd", "manual_override"])

const NEEDS_NEW_REQUEST = new Set<VerificationStatus>(["expired"])

function rowKey(partyId: string, role: VerificationSubjectRole): string {
  return `${partyId}:${role}`
}

function buildRows(
  instruction: Instruction,
  owners: ReadonlyArray<PartySummary> | null,
  verifications: ReadonlyArray<Verification>,
): PersonRow[] {
  const byKey = new Map<string, Verification[]>()
  for (const verification of verifications) {
    const key = rowKey(verification.partyId, verification.subjectRole)
    byKey.set(key, [...(byKey.get(key) ?? []), verification])
  }
  const latestOf = (key: string) =>
    (byKey.get(key) ?? []).reduce<Verification | null>(
      (latest, item) => (!latest || item.createdAt > latest.createdAt ? item : latest),
      null,
    )
  const rows: PersonRow[] = []
  const seen = new Set<string>()
  const ownerList =
    owners ??
    instruction.ownerPartyIds.map((partyId, index) => ({
      id: partyId,
      displayName:
        verifications.find((item) => item.partyId === partyId)?.partyName ?? `Owner ${index + 1}`,
      kind: null,
    }))
  for (const owner of ownerList) {
    const key = rowKey(owner.id, "owner")
    seen.add(key)
    const latest = latestOf(key)
    rows.push({
      key,
      partyId: owner.id,
      name: owner.displayName,
      role: "owner",
      kind: owner.kind,
      latest,
      attempts: latest?.attempts ?? 0,
    })
  }
  for (const [key, items] of byKey) {
    if (seen.has(key)) continue
    const latest = latestOf(key)
    const first = items[0]
    if (!first || !latest) continue
    rows.push({
      key,
      partyId: first.partyId,
      name: first.partyName,
      role: first.subjectRole,
      kind: "person",
      latest,
      attempts: latest.attempts,
    })
  }
  return rows
}

function statusLabel(verification: Verification): { label: string; tone: StatusTone } {
  const meta = VERIFICATION_STATUS_META[verification.status]
  if (meta.restricted) return { label: NEUTRAL_REVIEW_LABEL, tone: "neutral" }
  return { label: meta.label, tone: meta.tone }
}

export function OwnerChecksPanel({ instruction }: { instruction: Instruction }) {
  const verifications = useQuery(verificationsQuery(instruction.id))
  const valuation = useQuery(linkedValuationQuery(instruction.valuationId))
  const [requestFor, setRequestFor] = useState<PersonRow | null>(null)
  const [manualFor, setManualFor] = useState<Verification | null>(null)
  const [resolveFor, setResolveFor] = useState<{
    verification: Verification
    action: ResolveAction
  } | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const { isManager } = useStaffAccess()

  const owners = valuation.data ? valuation.data.owners : null
  const rows = buildRows(instruction, owners, verifications.data ?? [])
  const companyOwner = rows.some((row) => row.kind === "company")
  const blocked = instruction.complianceHoldActive || instruction.status === "revoked"

  const cleared = rows.filter(
    (row) =>
      row.kind !== "company" &&
      (row.latest?.status === "passed" || row.latest?.status === "manual_override"),
  ).length
  const required = rows.filter((row) => row.kind !== "company").length

  if (verifications.isError) {
    const error = describeError(verifications.error)
    return (
      <ErrorAlert
        message={error.message}
        onRetry={() => void verifications.refetch()}
        title={error.title}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection
        action={
          <Button disabled={blocked} onClick={() => setAddOpen(true)} size="sm" variant="outline">
            <UserPlusIcon />
            Add person
          </Button>
        }
        description={
          instruction.ownerComplianceClearedAt
            ? `Everyone cleared ${formatDateTime(instruction.ownerComplianceClearedAt)}.`
            : `Every owner, attorney or executor acting, and for a company every director and anyone owning ${INSTRUCTION_RULES.uboOwnershipThresholdPercent}% or more. ${cleared} of ${required} cleared.`
        }
        title="Owner checks"
      >
        {companyOwner && (
          <ErrorAlert
            message={`A company cannot be checked itself. Add each director and anyone owning ${INSTRUCTION_RULES.uboOwnershipThresholdPercent}% or more.`}
            title="Company owner"
            variant="default"
          />
        )}
        {verifications.isPending ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">No owners linked to this instruction.</p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {rows.map((row) => (
              <PersonCheckRow
                blocked={blocked}
                isManager={isManager}
                key={row.key}
                onManual={setManualFor}
                onRequest={setRequestFor}
                onResolve={(verification, action) => setResolveFor({ verification, action })}
                row={row}
              />
            ))}
          </ul>
        )}
      </SettingsSection>

      <RequestCheckDialog
        instruction={instruction}
        onClose={() => setRequestFor(null)}
        person={requestFor}
      />
      <AddPersonDialog instruction={instruction} onOpenChange={setAddOpen} open={addOpen} />
      <ManualOutcomeDialog
        instruction={instruction}
        onClose={() => setManualFor(null)}
        verification={manualFor}
      />
      <ResolveDialog
        instruction={instruction}
        onClose={() => setResolveFor(null)}
        target={resolveFor}
      />
    </div>
  )
}

function PersonCheckRow({
  row,
  blocked,
  isManager,
  onRequest,
  onManual,
  onResolve,
}: {
  row: PersonRow
  blocked: boolean
  isManager: boolean
  onRequest: (row: PersonRow) => void
  onManual: (verification: Verification) => void
  onResolve: (verification: Verification, action: ResolveAction) => void
}) {
  const { latest } = row
  const status = latest ? statusLabel(latest) : null
  const actions = latest ? (RESOLVE_BY_STATUS[latest.status] ?? []) : []
  const canRequest = row.kind !== "company" && (!latest || NEEDS_NEW_REQUEST.has(latest.status))
  const canRecordManual =
    latest !== null &&
    latest.provider === "manual" &&
    (latest.status === "pending" || latest.status === "in_progress")
  const linkActive =
    latest?.linkUrl &&
    (latest.status === "pending" || latest.status === "in_progress" || latest.status === "refer")

  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-sm">{row.name}</span>
            <Badge size="sm" variant="secondary">
              {row.kind === "company" ? "Company" : SUBJECT_ROLE_LABELS[row.role]}
            </Badge>
            {status ? (
              <StatusPill label={status.label} tone={status.tone} />
            ) : row.kind === "company" ? null : (
              <StatusPill label="Not requested" tone="neutral" />
            )}
          </div>
          {latest && (
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground text-xs">
              <span>{PROVIDER_LABELS[latest.provider]}</span>
              <span>Attempt {latest.attempts}</span>
              {latest.completedAt && <span>Completed {formatDate(latest.completedAt)}</span>}
              {latest.expiresOn && <span>Valid until {formatDate(latest.expiresOn)}</span>}
              {latest.linkExpiresAt && !latest.completedAt && (
                <span>Link expires {formatDateTime(latest.linkExpiresAt)}</span>
              )}
            </div>
          )}
          {latest?.overrideReason && (
            <p className="text-muted-foreground text-xs">Override: {latest.overrideReason}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {canRequest && (
            <Button disabled={blocked} onClick={() => onRequest(row)} size="xs">
              <SendIcon />
              {latest ? "Check again" : "Request check"}
            </Button>
          )}
          {canRecordManual && latest && (
            <Button disabled={blocked} onClick={() => onManual(latest)} size="xs" variant="outline">
              <ClipboardCheckIcon />
              Record outcome
            </Button>
          )}
          {latest && actions.length > 0 && (
            <Menu>
              <MenuTrigger disabled={blocked} render={<Button size="xs" variant="outline" />}>
                Resolve
              </MenuTrigger>
              <MenuPopup align="end" className="w-56">
                {actions.map((action) => (
                  <MenuItem
                    disabled={MANAGER_ACTIONS.has(action) && !isManager}
                    key={action}
                    onClick={() => onResolve(latest, action)}
                    variant={action === "decline" ? "destructive" : "default"}
                  >
                    {RESOLVE_ACTION_LABELS[action]}
                    {MANAGER_ACTIONS.has(action) && !isManager && (
                      <span className="ms-auto text-muted-foreground text-xs">Manager</span>
                    )}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          )}
        </div>
      </div>
      {linkActive && latest?.linkUrl && (
        <CopyField
          label={`check link for ${row.name}`}
          onCopied={() => toastManager.add({ title: "Link copied", type: "success" })}
          onCopyFailed={() =>
            toastManager.add({
              title: "Could not copy. Select the link and copy it.",
              type: "error",
            })
          }
          value={latest.linkUrl}
        />
      )}
    </li>
  )
}

function useProviderOptions() {
  const capabilities = useQuery(capabilitiesQuery)
  const states = capabilities.data?.verification ?? []
  const providers: ReadonlyArray<VerificationProviderName> = ["manual", "didit", "trustid"]
  const options = providers.map((provider) => {
    if (provider === "manual") return { value: provider, label: PROVIDER_LABELS[provider] }
    const state = states.find((item) => item.provider === provider)
    const enabled = state?.enabled ?? false
    const certified = state?.certifiedFor.includes("owner_aml") ?? false
    const suffix = !enabled ? "not set up" : !certified ? "not certified for owner checks" : null
    return {
      value: provider,
      label: suffix ? `${PROVIDER_LABELS[provider]} (${suffix})` : PROVIDER_LABELS[provider],
      disabled: suffix !== null,
    }
  })
  const channels: DeliveryChannel[] = [
    ...(capabilities.data?.emailEnabled ? (["email"] as const) : []),
    ...(capabilities.data?.smsEnabled ? (["sms"] as const) : []),
    "copy_link",
  ]
  const preferred = options.find((option) => option.value !== "manual" && !option.disabled)
  return {
    options,
    channels,
    defaultProvider: preferred?.value ?? "manual",
    loading: capabilities.isPending,
  }
}

function ChannelPicker({
  available,
  selected,
  onChange,
}: {
  available: ReadonlyArray<DeliveryChannel>
  selected: ReadonlyArray<DeliveryChannel>
  onChange: (next: DeliveryChannel[]) => void
}) {
  return (
    <Field>
      <FieldLabel>Send the link by</FieldLabel>
      <div className="flex flex-wrap gap-4">
        {available.map((channel) => (
          <label className="flex items-center gap-2 text-sm" key={channel}>
            <Checkbox
              checked={selected.includes(channel)}
              onCheckedChange={(checked) =>
                onChange(
                  checked ? [...selected, channel] : selected.filter((item) => item !== channel),
                )
              }
            />
            {DELIVERY_CHANNEL_LABELS[channel]}
          </label>
        ))}
      </div>
      <FieldDescription>
        Email and text only appear when they are set up on this server.
      </FieldDescription>
    </Field>
  )
}

function useRequestVerification(instruction: Instruction, onDone: (result: Verification) => void) {
  const refresh = useRefreshInstruction(instruction.id)
  return useMutation({
    mutationFn: (input: {
      partyId: PartyId
      role: VerificationSubjectRole
      provider: VerificationProviderName
      channels: DeliveryChannel[]
    }) =>
      rpc.agency((client) =>
        client.VerificationRequest({
          instructionId: instruction.id,
          partyId: input.partyId,
          subjectRole: input.role,
          provider: input.provider,
          channels: input.provider === "manual" ? [] : input.channels,
        }),
      ),
    onSuccess: async (result) => {
      toastManager.add({
        title: result.provider === "manual" ? "Manual check started" : "Check requested",
        description: result.linkUrl ? "Copy the link from the owner checks list." : undefined,
        type: "success",
      })
      await refresh()
      onDone(result)
    },
  })
}

function RequestCheckDialog({
  instruction,
  person,
  onClose,
}: {
  instruction: Instruction
  person: PersonRow | null
  onClose: () => void
}) {
  const providers = useProviderOptions()
  const [provider, setProvider] = useState<VerificationProviderName | null>(null)
  const [channels, setChannels] = useState<DeliveryChannel[]>(["copy_link"])
  const request = useRequestVerification(instruction, () => onClose())
  const chosen = provider ?? providers.defaultProvider

  return (
    <ActionDialog
      description={
        person ? `${person.name}, ${SUBJECT_ROLE_LABELS[person.role].toLowerCase()}` : undefined
      }
      error={request.isError ? describeError(request.error) : null}
      onOpenChange={(open) => {
        if (!open) {
          request.reset()
          setProvider(null)
          onClose()
        }
      }}
      onSubmit={() => {
        if (person) {
          request.mutate({ partyId: person.partyId, role: person.role, provider: chosen, channels })
        }
      }}
      open={person !== null}
      pending={request.isPending}
      submitDisabled={chosen !== "manual" && channels.length === 0}
      submitLabel={chosen === "manual" ? "Start manual check" : "Send check"}
      title="Request identity and sanctions check"
    >
      <SelectField
        description={
          chosen === "manual"
            ? "Upload ID, proof of address and the sanctions search, then record the outcome."
            : "The owner completes the check through a secure link."
        }
        disabled={providers.loading}
        label="Provider"
        onValueChange={setProvider}
        options={providers.options}
        value={chosen}
      />
      {chosen !== "manual" && (
        <ChannelPicker available={providers.channels} onChange={setChannels} selected={channels} />
      )}
    </ActionDialog>
  )
}

const ADDABLE_ROLES: ReadonlyArray<VerificationSubjectRole> = [
  "director",
  "beneficial_owner",
  "attorney",
  "executor",
  "owner",
]

function AddPersonDialog({
  instruction,
  open,
  onOpenChange,
}: {
  instruction: Instruction
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const providers = useProviderOptions()
  const [query, setQuery] = useState("")
  const [party, setParty] = useState<PartySummary | null>(null)
  const [role, setRole] = useState<VerificationSubjectRole>("director")
  const [provider, setProvider] = useState<VerificationProviderName | null>(null)
  const [channels, setChannels] = useState<DeliveryChannel[]>(["copy_link"])
  const chosen = provider ?? providers.defaultProvider
  const term = query.trim()

  const results = useQuery({
    queryKey: ["party", "search", term],
    queryFn: () =>
      rpc.agency((client) =>
        client.PartySearch({ query: term, limit: LIST_LIMITS.partySearchResults }),
      ),
    enabled: open && term.length >= LIST_LIMITS.partySearchMinChars && party === null,
  })

  const request = useRequestVerification(instruction, () => {
    setParty(null)
    setQuery("")
    onOpenChange(false)
  })

  const people = (results.data ?? []).filter((item) => item.kind === "person")

  return (
    <ActionDialog
      description="Directors, beneficial owners, attorneys and executors must be checked too."
      error={request.isError ? describeError(request.error) : null}
      onOpenChange={(next) => {
        if (!next) request.reset()
        onOpenChange(next)
      }}
      onSubmit={() => {
        if (party) request.mutate({ partyId: party.id, role, provider: chosen, channels })
      }}
      open={open}
      pending={request.isPending}
      submitDisabled={party === null || (chosen !== "manual" && channels.length === 0)}
      submitLabel="Request check"
      title="Add a person to check"
    >
      {party ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
          <div className="flex flex-col">
            <span className="font-medium text-sm">{party.displayName}</span>
            <span className="text-muted-foreground text-xs">
              {party.email ?? party.phone ?? "No contact details"}
            </span>
          </div>
          <Button onClick={() => setParty(null)} size="xs" variant="ghost">
            Change
          </Button>
        </div>
      ) : (
        <Field>
          <FieldLabel>Find a contact</FieldLabel>
          <Input
            maxLength={FORM_LIMITS.shortText}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name, email or phone"
            value={query}
          />
          {results.isError && (
            <FieldDescription className="text-destructive-foreground">
              {describeError(results.error).message}
            </FieldDescription>
          )}
          {people.length > 0 && (
            <ul className="w-full divide-y rounded-lg border">
              {people.map((item) => (
                <li key={item.id}>
                  <button
                    className="flex w-full cursor-pointer flex-col items-start px-3 py-2 text-left hover:bg-accent/50"
                    onClick={() => setParty(item)}
                    type="button"
                  >
                    <span className="text-sm">{item.displayName}</span>
                    <span className="text-muted-foreground text-xs">
                      {item.email ?? item.phone ?? "No contact details"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {term.length >= LIST_LIMITS.partySearchMinChars &&
            results.isSuccess &&
            people.length === 0 && (
              <FieldDescription>No people match. Add them in People first.</FieldDescription>
            )}
        </Field>
      )}
      <SelectField
        label="Role"
        onValueChange={setRole}
        options={labelOptions(SUBJECT_ROLE_LABELS, ADDABLE_ROLES)}
        value={role}
      />
      <SelectField
        disabled={providers.loading}
        label="Provider"
        onValueChange={setProvider}
        options={providers.options}
        value={chosen}
      />
      {chosen !== "manual" && (
        <ChannelPicker available={providers.channels} onChange={setChannels} selected={channels} />
      )}
    </ActionDialog>
  )
}

const IDENTITY_CHOICES: ReadonlyArray<IdentityOutcome> = ["passed", "refer", "failed"]
const SANCTIONS_CHOICES: ReadonlyArray<SanctionsOutcome> = [
  "clear",
  "possible_match",
  "confirmed_match",
]

function ManualOutcomeDialog({
  instruction,
  verification,
  onClose,
}: {
  instruction: Instruction
  verification: Verification | null
  onClose: () => void
}) {
  const refresh = useRefreshInstruction(instruction.id)
  const [identity, setIdentity] = useState<IdentityOutcome>("passed")
  const [sanctions, setSanctions] = useState<SanctionsOutcome>("clear")
  const [pep, setPep] = useState(false)
  const [evidence, setEvidence] = useState("")
  const [invalid, setInvalid] = useState(false)

  const save = useMutation({
    mutationFn: (input: { verification: Verification; note: string }) =>
      rpc.agency((client) =>
        client.VerificationRecordManual({
          verificationId: input.verification.id,
          identity,
          sanctions,
          pepFlag: pep,
          evidenceNote: input.note,
        }),
      ),
    onSuccess: async () => {
      toastManager.add({ title: "Outcome recorded", type: "success" })
      await refresh()
      setEvidence("")
      onClose()
    },
  })

  return (
    <ActionDialog
      description={verification?.partyName}
      error={
        invalid
          ? { title: "Describe the documents and searches you checked." }
          : save.isError
            ? describeError(save.error)
            : null
      }
      onOpenChange={(open) => {
        if (!open) {
          save.reset()
          onClose()
        }
      }}
      onSubmit={() => {
        const note = evidence.trim()
        setInvalid(!note)
        if (note && verification) save.mutate({ verification, note })
      }}
      open={verification !== null}
      pending={save.isPending}
      submitLabel="Record outcome"
      title="Record check outcome"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Identity"
          onValueChange={setIdentity}
          options={labelOptions(IDENTITY_OUTCOME_LABELS, IDENTITY_CHOICES)}
          value={identity}
        />
        <SelectField
          label="Sanctions search"
          onValueChange={setSanctions}
          options={labelOptions(SANCTIONS_OUTCOME_LABELS, SANCTIONS_CHOICES)}
          value={sanctions}
        />
      </div>
      <Field className="flex-row items-center gap-3">
        <Switch checked={pep} onCheckedChange={setPep} />
        <FieldLabel>Politically exposed person or high-risk country</FieldLabel>
      </Field>
      <Field>
        <FieldLabel>Evidence</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setEvidence(event.target.value)}
          placeholder="Documents seen, sanctions list searched and date"
          rows={4}
          value={evidence}
        />
        <FieldDescription>
          A possible sanctions match goes to the nominated officer. Never tell the owner.
        </FieldDescription>
      </Field>
    </ActionDialog>
  )
}

function ResolveDialog({
  instruction,
  target,
  onClose,
}: {
  instruction: Instruction
  target: { verification: Verification; action: ResolveAction } | null
  onClose: () => void
}) {
  const refresh = useRefreshInstruction(instruction.id)
  const [note, setNote] = useState("")
  const [invalid, setInvalid] = useState(false)

  const resolve = useMutation({
    mutationFn: (input: { verification: Verification; action: ResolveAction; note: string }) =>
      rpc.agency((client) =>
        client.VerificationResolve({
          verificationId: input.verification.id,
          action: input.action,
          note: input.note,
        }),
      ),
    onSuccess: async () => {
      toastManager.add({ title: "Check updated", type: "success" })
      await refresh()
      setNote("")
      onClose()
    },
  })

  const action = target?.action ?? "retry"
  const descriptions: Record<ResolveAction, string> = {
    retry: "Sends a fresh link. Say what the owner needs to provide.",
    approve_edd: "Record the source of funds and wealth evidence you reviewed.",
    reject_edd: "The instruction cannot proceed without enhanced checks.",
    manual_override: "Accept other evidence. Upload it first and explain why it is enough.",
    decline: "The instruction is revoked. The owner is only told the agency cannot proceed.",
  }

  return (
    <ActionDialog
      description={target ? `${target.verification.partyName}. ${descriptions[action]}` : undefined}
      destructive={action === "decline" || action === "reject_edd"}
      error={
        invalid
          ? { title: "Add a note for the audit trail." }
          : resolve.isError
            ? describeError(resolve.error)
            : null
      }
      onOpenChange={(open) => {
        if (!open) {
          resolve.reset()
          onClose()
        }
      }}
      onSubmit={() => {
        const text = note.trim()
        setInvalid(!text)
        if (text && target) resolve.mutate({ ...target, note: text })
      }}
      open={target !== null}
      pending={resolve.isPending}
      submitLabel={RESOLVE_ACTION_LABELS[action]}
      title={RESOLVE_ACTION_LABELS[action]}
    >
      <Field>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setNote(event.target.value)}
          rows={4}
          value={note}
        />
      </Field>
    </ActionDialog>
  )
}
