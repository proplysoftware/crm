import type {
  Instruction,
  Pence,
  RevocationReason,
  SigningChannel,
} from "@proply/contracts/appraisal"
import { useMutation } from "@tanstack/react-query"
import { BanknoteIcon, FileSignatureIcon, LandmarkIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { StatusTrack, type StatusTrackStep } from "@proply/ui/components/instruction-status-track"
import { SettingsFact, SettingsSection } from "@proply/ui/components/settings-section"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { useRefreshInstruction } from "./queries"
import { FORM_LIMITS, INSTRUCTION_RULES } from "./shared/config"
import { describeError } from "./shared/errors"
import {
  addDays,
  formatDate,
  formatDateTime,
  formatPence,
  penceToPoundsInput,
  toDateTimeLocalValue,
} from "./shared/format"
import {
  INSTRUCTION_FLOW,
  INSTRUCTION_STATUS_META,
  labelOptions,
  NRL_STATUS_LABELS,
  type NrlStatus,
  REVOCATION_REASON_LABELS,
  SIGNING_CHANNEL_LABELS,
} from "./shared/labels"
import { parseLocalDateTime, parseOptionalPence } from "./shared/parse"

const TERMINAL_STATUSES = new Set(["withdrawn", "revoked", "completed"])

export function isTerminal(instruction: Instruction): boolean {
  return TERMINAL_STATUSES.has(instruction.status)
}

function needsFinanceSetup(instruction: Instruction): boolean {
  const level = instruction.lettingsTerms?.proposedServiceLevel
  return (
    instruction.kind === "lettings" && (level === "rent_collection" || level === "fully_managed")
  )
}

function stepCaption(instruction: Instruction, index: number): string | null {
  switch (INSTRUCTION_FLOW[index]) {
    case "draft":
      return `Created ${formatDate(instruction.createdAt)}`
    case "owner_checks":
      return instruction.signedAt ? `Signed ${formatDate(instruction.signedAt)}` : null
    case "pre_marketing":
      return instruction.ownerComplianceClearedAt
        ? `Cleared ${formatDate(instruction.ownerComplianceClearedAt)}`
        : null
    default:
      return null
  }
}

function reachedIndex(instruction: Instruction): number {
  const flowIndex = INSTRUCTION_FLOW.indexOf(instruction.status)
  if (flowIndex >= 0) return flowIndex
  if (instruction.status === "completed") return INSTRUCTION_FLOW.length
  if (instruction.ownerComplianceClearedAt) return INSTRUCTION_FLOW.indexOf("pre_marketing")
  if (instruction.signedAt) return INSTRUCTION_FLOW.indexOf("owner_checks")
  return 0
}

export function InstructionStatusTrack({ instruction }: { instruction: Instruction }) {
  const reached = reachedIndex(instruction)
  const terminal = isTerminal(instruction)
  const steps: StatusTrackStep[] = INSTRUCTION_FLOW.map((status, index) => ({
    id: status,
    label: INSTRUCTION_STATUS_META[status].label,
    caption: stepCaption(instruction, index),
    state:
      index < reached || (terminal && index === reached && instruction.status === "completed")
        ? "done"
        : index === reached && !terminal
          ? "current"
          : "upcoming",
  }))
  const end = terminal ? INSTRUCTION_STATUS_META[instruction.status] : null
  return <StatusTrack ariaLabel="Instruction progress" endState={end} steps={steps} />
}

type OwnerType = "consumer" | "company"

const OWNER_TYPE_LABELS: Record<OwnerType, string> = {
  consumer: "An individual (consumer)",
  company: "A company or trust",
}

function coolingOffPreview(
  channel: SigningChannel,
  ownerType: OwnerType,
  signedAt: string,
): Date | null {
  if (ownerType !== "consumer" || channel === "on_premises") return null
  const signed = new Date(signedAt)
  if (Number.isNaN(signed.getTime())) return null
  return addDays(signed.toISOString(), INSTRUCTION_RULES.coolingOffPeriodDays)
}

export function ContractPanel({ instruction }: { instruction: Instruction }) {
  const [signOpen, setSignOpen] = useState(false)
  const [ownershipOpen, setOwnershipOpen] = useState(false)
  const [financeOpen, setFinanceOpen] = useState(false)
  const terminal = isTerminal(instruction)
  const hold = instruction.complianceHoldActive

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection
        action={
          !instruction.signedAt && !terminal ? (
            <Button disabled={hold} onClick={() => setSignOpen(true)} size="sm">
              <FileSignatureIcon />
              Record signed contract
            </Button>
          ) : undefined
        }
        description={
          instruction.signedAt
            ? undefined
            : "Record when every owner has signed the terms of business."
        }
        title="Contract"
      >
        {instruction.signedAt && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <SettingsFact label="Signed" value={formatDateTime(instruction.signedAt)} />
            <SettingsFact
              label="Where signed"
              value={
                instruction.signingChannel
                  ? SIGNING_CHANNEL_LABELS[instruction.signingChannel]
                  : "Not recorded"
              }
            />
            <SettingsFact
              label="Owner"
              value={instruction.ownerIsConsumer ? "Consumer" : "Company or trust"}
            />
            <SettingsFact
              label="Cooling-off ends"
              value={formatDateTime(instruction.coolingOffEndsAt, "No cooling-off period")}
            />
            <SettingsFact
              label="Early start requested"
              value={formatDateTime(instruction.earlyStartWaiverSignedAt, "No")}
            />
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        action={
          !instruction.ownershipVerifiedAt && !terminal ? (
            <Button
              disabled={hold}
              onClick={() => setOwnershipOpen(true)}
              size="sm"
              variant="outline"
            >
              <LandmarkIcon />
              Record ownership verified
            </Button>
          ) : undefined
        }
        description={
          instruction.ownershipVerifiedAt
            ? `Verified ${formatDateTime(instruction.ownershipVerifiedAt)}`
            : "Check the Land Registry title, or the power of attorney, grant of probate or consent to let."
        }
        title="Ownership"
      />

      {needsFinanceSetup(instruction) && (
        <SettingsSection
          action={
            !instruction.financeSetupCompletedAt && !terminal ? (
              <Button
                disabled={hold}
                onClick={() => setFinanceOpen(true)}
                size="sm"
                variant="outline"
              >
                <BanknoteIcon />
                Record finance setup
              </Button>
            ) : undefined
          }
          description={
            instruction.financeSetupCompletedAt
              ? `Completed ${formatDateTime(instruction.financeSetupCompletedAt)}`
              : "Rent collection needs a verified bank account and non-resident landlord status. Fully managed also needs a works limit and float."
          }
          title="Landlord finance"
        />
      )}

      <TermsSection instruction={instruction} />

      <RecordSignedDialog instruction={instruction} onOpenChange={setSignOpen} open={signOpen} />
      <OwnershipDialog
        instruction={instruction}
        onOpenChange={setOwnershipOpen}
        open={ownershipOpen}
      />
      <FinanceDialog instruction={instruction} onOpenChange={setFinanceOpen} open={financeOpen} />
    </div>
  )
}

function TermsSection({ instruction }: { instruction: Instruction }) {
  const sales = instruction.salesTerms
  const lettings = instruction.lettingsTerms
  if (!sales && !lettings) return null
  return (
    <SettingsSection title="Agreed terms">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {sales && (
          <>
            <SettingsFact label="Asking price" value={formatPence(sales.recommendedAmountPence)} />
            <SettingsFact
              label="Fee"
              value={
                sales.feeValue === null
                  ? "Not set"
                  : sales.feeType === "percentage"
                    ? `${sales.feeValue}%`
                    : formatPence(sales.feeValue)
              }
            />
            <SettingsFact
              label="Contract length"
              value={
                sales.contractLengthWeeks === null
                  ? "Not set"
                  : `${sales.contractLengthWeeks} weeks`
              }
            />
          </>
        )}
        {lettings && (
          <>
            <SettingsFact label="Rent" value={formatPence(lettings.recommendedRentPence)} />
            <SettingsFact
              label="Service"
              value={
                lettings.proposedServiceLevel === "fully_managed"
                  ? "Fully managed"
                  : lettings.proposedServiceLevel === "rent_collection"
                    ? "Rent collection"
                    : lettings.proposedServiceLevel === "let_only"
                      ? "Let only"
                      : "Not set"
              }
            />
            <SettingsFact
              label="Management fee"
              value={
                lettings.managementFeeValue === null
                  ? "Not set"
                  : lettings.managementFeeType === "percentage"
                    ? `${lettings.managementFeeValue}%`
                    : formatPence(lettings.managementFeeValue)
              }
            />
          </>
        )}
      </div>
    </SettingsSection>
  )
}

interface DialogProps {
  instruction: Instruction
  open: boolean
  onOpenChange: (open: boolean) => void
}

function RecordSignedDialog({ instruction, open, onOpenChange }: DialogProps) {
  const refresh = useRefreshInstruction(instruction.id)
  const [channel, setChannel] = useState<SigningChannel>("distance")
  const [ownerType, setOwnerType] = useState<OwnerType>("consumer")
  const [signedAt, setSignedAt] = useState(() => toDateTimeLocalValue(new Date()))
  const [waiver, setWaiver] = useState(false)
  const [evidence, setEvidence] = useState("")
  const [invalid, setInvalid] = useState<string | null>(null)

  const coolingOffEnds = coolingOffPreview(channel, ownerType, signedAt)

  const save = useMutation({
    mutationFn: () => {
      const parsedSignedAt = parseLocalDateTime(signedAt)
      if (!parsedSignedAt.ok) throw new Error("Enter when the contract was signed.")
      return rpc.agency((client) =>
        client.InstructionRecordSigned({
          instructionId: instruction.id,
          signingChannel: channel,
          ownerIsConsumer: ownerType === "consumer",
          signedAt: parsedSignedAt.value,
          earlyStartWaiver: coolingOffEnds !== null && waiver,
          evidenceNote: evidence.trim(),
        }),
      )
    },
    onSuccess: async () => {
      toastManager.add({ title: "Contract recorded", type: "success" })
      await refresh()
      onOpenChange(false)
    },
  })

  const error = invalid ? { title: invalid } : save.isError ? describeError(save.error) : null

  return (
    <ActionDialog
      description="Owner checks start once the contract is recorded."
      error={error}
      onOpenChange={(next) => {
        if (!next) {
          save.reset()
          setInvalid(null)
        }
        onOpenChange(next)
      }}
      onSubmit={() => {
        if (!evidence.trim()) {
          setInvalid("Add a note about the signed contract, such as the envelope reference.")
          return
        }
        if (!parseLocalDateTime(signedAt).ok) {
          setInvalid("Enter when the contract was signed.")
          return
        }
        setInvalid(null)
        save.mutate()
      }}
      open={open}
      pending={save.isPending}
      submitLabel="Record signed"
      title="Record signed contract"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Where it was signed"
          onValueChange={setChannel}
          options={labelOptions(SIGNING_CHANNEL_LABELS, [
            "on_premises",
            "off_premises",
            "distance",
          ])}
          value={channel}
        />
        <SelectField
          label="Owner is"
          onValueChange={setOwnerType}
          options={labelOptions(OWNER_TYPE_LABELS, ["consumer", "company"])}
          value={ownerType}
        />
      </div>
      <Field>
        <FieldLabel>Signed at</FieldLabel>
        <Input
          onChange={(event) => setSignedAt(event.target.value)}
          type="datetime-local"
          value={signedAt}
        />
      </Field>
      <Field className="flex-row items-start gap-3">
        <Switch
          checked={coolingOffEnds !== null && waiver}
          disabled={coolingOffEnds === null}
          onCheckedChange={setWaiver}
        />
        <div className="flex flex-col gap-1">
          <FieldLabel>Owner asked us to start during the cooling-off period</FieldLabel>
          <FieldDescription>
            Only with a signed early-start request. The owner can still cancel until the period
            ends.
          </FieldDescription>
        </div>
      </Field>
      <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
        {coolingOffEnds ? (
          <>
            <span className="font-medium">
              Cooling-off ends {formatDateTime(coolingOffEnds.toISOString())}
            </span>
            <span className="block text-muted-foreground text-xs">
              {waiver
                ? "Marketing can start now. Cancellation rights still run until this date."
                : "Public marketing waits until this date."}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            No cooling-off period: signed in the branch or by a company.
          </span>
        )}
      </div>
      <Field>
        <FieldLabel>Evidence</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setEvidence(event.target.value)}
          placeholder="Envelope reference, who signed, where the signed copy is stored"
          rows={3}
          value={evidence}
        />
      </Field>
    </ActionDialog>
  )
}

function OwnershipDialog({ instruction, open, onOpenChange }: DialogProps) {
  const refresh = useRefreshInstruction(instruction.id)
  const [evidence, setEvidence] = useState("")
  const [invalid, setInvalid] = useState(false)

  const save = useMutation({
    mutationFn: (note: string) =>
      rpc.agency((client) =>
        client.InstructionRecordOwnershipVerified({
          instructionId: instruction.id,
          evidenceNote: note,
        }),
      ),
    onSuccess: async () => {
      toastManager.add({ title: "Ownership recorded", type: "success" })
      await refresh()
      onOpenChange(false)
    },
  })

  return (
    <ActionDialog
      error={
        invalid
          ? { title: "Describe the evidence you checked." }
          : save.isError
            ? describeError(save.error)
            : null
      }
      onOpenChange={(next) => {
        if (!next) save.reset()
        onOpenChange(next)
      }}
      onSubmit={() => {
        const note = evidence.trim()
        setInvalid(!note)
        if (note) save.mutate(note)
      }}
      open={open}
      pending={save.isPending}
      submitLabel="Record verified"
      title="Record ownership verified"
    >
      <Field>
        <FieldLabel>Evidence</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setEvidence(event.target.value)}
          placeholder="Title number checked and names match, or the authority document seen"
          rows={4}
          value={evidence}
        />
      </Field>
    </ActionDialog>
  )
}

function FinanceDialog({ instruction, open, onOpenChange }: DialogProps) {
  const refresh = useRefreshInstruction(instruction.id)
  const fullyManaged = instruction.lettingsTerms?.proposedServiceLevel === "fully_managed"
  const [bankVerified, setBankVerified] = useState(false)
  const [nrl, setNrl] = useState<NrlStatus>("uk_resident")
  const [wal, setWal] = useState(penceToPoundsInput(null))
  const [float, setFloat] = useState(penceToPoundsInput(null))
  const [invalid, setInvalid] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (input: { wal: Pence | null; float: Pence | null }) =>
      rpc.agency((client) =>
        client.InstructionRecordFinanceSetup({
          instructionId: instruction.id,
          bankAccountVerified: bankVerified,
          nrlStatus: nrl,
          landlordWalPence: input.wal,
          minimumBalancePence: input.float,
        }),
      ),
    onSuccess: async () => {
      toastManager.add({ title: "Finance setup recorded", type: "success" })
      await refresh()
      onOpenChange(false)
    },
  })

  const submit = () => {
    const parsedWal = parseOptionalPence(wal)
    const parsedFloat = parseOptionalPence(float)
    if (!bankVerified) {
      setInvalid("Verify the landlord's bank account first.")
      return
    }
    if (!parsedWal.ok || !parsedFloat.ok) {
      setInvalid("Enter amounts in pounds, for example 250.")
      return
    }
    if (fullyManaged && (parsedWal.value === null || parsedFloat.value === null)) {
      setInvalid("Fully managed needs a works authorisation limit and a float.")
      return
    }
    setInvalid(null)
    save.mutate({
      wal: fullyManaged ? parsedWal.value : null,
      float: fullyManaged ? parsedFloat.value : null,
    })
  }

  return (
    <ActionDialog
      error={invalid ? { title: invalid } : save.isError ? describeError(save.error) : null}
      onOpenChange={(next) => {
        if (!next) save.reset()
        onOpenChange(next)
      }}
      onSubmit={submit}
      open={open}
      pending={save.isPending}
      submitLabel="Record setup"
      title="Landlord finance setup"
    >
      <Field className="flex-row items-center gap-3">
        <Switch checked={bankVerified} onCheckedChange={setBankVerified} />
        <FieldLabel>Bank account verified</FieldLabel>
      </Field>
      <SelectField
        label="Non-resident landlord status"
        onValueChange={setNrl}
        options={labelOptions(NRL_STATUS_LABELS, [
          "uk_resident",
          "overseas_exempt",
          "overseas_withholding",
        ])}
        value={nrl}
      />
      {fullyManaged && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Works authorisation limit (£)</FieldLabel>
            <Input
              inputMode="decimal"
              onChange={(event) => setWal(event.target.value)}
              value={wal}
            />
          </Field>
          <Field>
            <FieldLabel>Float to hold (£)</FieldLabel>
            <Input
              inputMode="decimal"
              onChange={(event) => setFloat(event.target.value)}
              value={float}
            />
          </Field>
        </div>
      )}
    </ActionDialog>
  )
}

export function RevokeDialog({ instruction, open, onOpenChange }: DialogProps) {
  const refresh = useRefreshInstruction(instruction.id)
  const [reason, setReason] = useState<RevocationReason>("agency_declined")
  const [note, setNote] = useState("")
  const [invalid, setInvalid] = useState(false)

  const revoke = useMutation({
    mutationFn: (text: string) =>
      rpc.agency((client) =>
        client.InstructionRevoke({ instructionId: instruction.id, reason, note: text }),
      ),
    onSuccess: async () => {
      toastManager.add({ title: "Instruction revoked", type: "success" })
      await refresh()
      onOpenChange(false)
    },
  })

  return (
    <ActionDialog
      description="The listing comes off the market and any open contract is voided. This cannot be undone."
      destructive
      error={
        invalid
          ? { title: "Add a note explaining the revocation." }
          : revoke.isError
            ? describeError(revoke.error)
            : null
      }
      onOpenChange={(next) => {
        if (!next) revoke.reset()
        onOpenChange(next)
      }}
      onSubmit={() => {
        const text = note.trim()
        setInvalid(!text)
        if (text) revoke.mutate(text)
      }}
      open={open}
      pending={revoke.isPending}
      submitLabel="Revoke instruction"
      title="Revoke instruction"
    >
      <SelectField
        label="Reason"
        onValueChange={setReason}
        options={labelOptions(REVOCATION_REASON_LABELS, [
          "cooling_off_cancellation",
          "owner_cancelled_pre_sign",
          "ownership_unverified",
          "aml_failed",
          "agency_declined",
        ])}
        value={reason}
      />
      <Field>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          value={note}
        />
      </Field>
    </ActionDialog>
  )
}

export function ComplianceHoldBanner() {
  return (
    <ErrorAlert
      message="Contract, listing and launch actions are paused. Your nominated officer will release it."
      title="Compliance hold"
      variant="warning"
    />
  )
}
