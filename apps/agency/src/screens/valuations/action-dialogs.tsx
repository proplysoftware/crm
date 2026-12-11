import { useMutation, useQueryClient } from "@tanstack/react-query"
import type React from "react"
import { useState } from "react"

import {
  FeeType,
  type LegKind,
  LostReason,
  NoShowReason,
  type UserId,
  type Valuation,
  type Workspace,
} from "@proply/contracts/appraisal"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { AppraisalPenceInput } from "@proply/ui/components/appraisal-pence-input"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"

import { rpc } from "../../lib/rpc"
import { VALUATION_TEXT } from "./config"
import { toastError, toastSuccess } from "./errors"
import { parseIntOrNull, parseNumberOrNull, toIsoDate, toPence } from "./format"
import {
  FEE_TYPE_LABELS,
  LEG_KIND_LABELS,
  LEG_STATUS_META,
  LOST_REASON_LABELS,
  NO_SHOW_REASON_LABELS,
  optionsOf,
} from "./labels"
import { useValuationAction, valuationKeys } from "./queries"
import {
  type SlotDraft,
  SlotFields,
  slotDraftFrom,
  slotFromDraft,
  defaultSlotDraft,
} from "./slot-fields"

export type ValuationDialog =
  | { kind: "reschedule" }
  | { kind: "rebook" }
  | { kind: "cancel" }
  | { kind: "no_show" }
  | { kind: "add_leg"; leg: LegKind }
  | { kind: "cancel_leg"; leg: LegKind }
  | { kind: "defer_leg"; leg: LegKind }
  | { kind: "mark_lost"; leg: LegKind }
  | { kind: "competitor_listing"; leg: LegKind }
  | { kind: "convert" }

interface DialogProps {
  valuation: Valuation
  workspace: Workspace | undefined
  onClose: () => void
}

function DialogShell({
  open,
  onClose,
  title,
  description,
  submitLabel,
  pending,
  disabled,
  destructive,
  onSubmit,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  submitLabel: string
  pending: boolean
  disabled?: boolean
  destructive?: boolean
  onSubmit: () => void
  children: React.ReactNode
}): React.ReactElement {
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      open={open}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <DialogPanel className="flex flex-col gap-4">{children}</DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button
              disabled={pending || disabled}
              type="submit"
              variant={destructive ? "destructive" : "default"}
            >
              {pending ? "Saving" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

function currentAppointment(valuation: Valuation) {
  return (
    valuation.nextAppointment ?? valuation.appointments[valuation.appointments.length - 1] ?? null
  )
}

function SlotDialog({
  valuation,
  workspace,
  onClose,
  mode,
}: DialogProps & { mode: "reschedule" | "rebook" }) {
  const appointment = currentAppointment(valuation)
  const [draft, setDraft] = useState<SlotDraft>(() =>
    mode === "reschedule" && appointment
      ? slotDraftFrom(appointment.startAt, appointment.endAt, appointment.valuerUserIds)
      : defaultSlotDraft(new Date(), appointment?.valuerUserIds ?? valuation.valuerUserIds),
  )
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, slot: NonNullable<ReturnType<typeof slotFromDraft>>) =>
      mode === "reschedule"
        ? client.ValuationReschedule({
            valuationId: valuation.id,
            expectedVersion: valuation.version,
            slot,
          })
        : client.ValuationRebook({
            valuationId: valuation.id,
            expectedVersion: valuation.version,
            slot,
          }),
    successTitle: mode === "reschedule" ? "Appointment moved" : "Appointment rebooked",
    onSuccess: onClose,
  })
  const slot = slotFromDraft(draft)
  return (
    <DialogShell
      description={
        mode === "reschedule"
          ? "The owner is told the new time. An active pack gets a new version."
          : "Creates a new appointment and moves the valuation back to booked."
      }
      disabled={slot === null || draft.valuerUserIds.length === 0}
      onClose={onClose}
      onSubmit={() => {
        if (slot) action.mutate(slot)
      }}
      open
      pending={action.isPending}
      submitLabel={mode === "reschedule" ? "Move appointment" : "Rebook"}
      title={mode === "reschedule" ? "Reschedule" : "Rebook"}
    >
      <SlotFields draft={draft} onDraftChange={setDraft} workspace={workspace} />
    </DialogShell>
  )
}

function CancelDialog({ valuation, onClose }: DialogProps) {
  const [reason, setReason] = useState("")
  const [late, setLate] = useState(false)
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: { reason: string; late: boolean }) =>
      client.ValuationCancel({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        reason: input.reason,
        ownerCancelledLate: input.late,
      }),
    successTitle: "Appointment cancelled",
    onSuccess: onClose,
  })
  return (
    <DialogShell
      description="Revokes any active pack link. You can rebook later."
      destructive
      disabled={reason.trim().length === 0}
      onClose={onClose}
      onSubmit={() => action.mutate({ reason: reason.trim(), late })}
      open
      pending={action.isPending}
      submitLabel="Cancel appointment"
      title="Cancel appointment"
    >
      <Field>
        <FieldLabel>Reason</FieldLabel>
        <Textarea
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => setReason(event.target.value)}
          value={reason}
        />
      </Field>
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm">Owner cancelled late</span>
        <Switch checked={late} onCheckedChange={setLate} />
      </label>
    </DialogShell>
  )
}

function NoShowDialog({ valuation, onClose }: DialogProps) {
  const [reason, setReason] = useState<NoShowReason>("owner_no_show")
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: NoShowReason) =>
      client.ValuationRecordNoShow({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        reason: input,
      }),
    successTitle: "No-show recorded",
    onSuccess: onClose,
  })
  return (
    <DialogShell
      description="Legs stay open. The owner gets a rebook link when messaging is set up."
      onClose={onClose}
      onSubmit={() => action.mutate(reason)}
      open
      pending={action.isPending}
      submitLabel="Record no-show"
      title="Owner not here"
    >
      <Field>
        <FieldLabel>What happened</FieldLabel>
        <AppraisalOptionSelect
          aria-label="No-show reason"
          onValueChange={(value) => {
            if (value) setReason(value)
          }}
          options={optionsOf(NO_SHOW_REASON_LABELS, NoShowReason.literals)}
          value={reason}
        />
      </Field>
    </DialogShell>
  )
}

function AddLegDialog({ valuation, workspace, onClose, leg }: DialogProps & { leg: LegKind }) {
  const [valuer, setValuer] = useState<UserId | null>(null)
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: UserId | null) =>
      client.ValuationAddLeg({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        leg,
        valuerUserId: input,
      }),
    successTitle: `${LEG_KIND_LABELS[leg]} leg added`,
    onSuccess: onClose,
  })
  return (
    <DialogShell
      description="Turns this into a sales and lettings valuation. The appointment and existing leg stay as they are."
      onClose={onClose}
      onSubmit={() => action.mutate(valuer)}
      open
      pending={action.isPending}
      submitLabel={`Add ${LEG_KIND_LABELS[leg].toLowerCase()} leg`}
      title={`Add ${LEG_KIND_LABELS[leg].toLowerCase()} leg`}
    >
      <Field>
        <FieldLabel>Valuer for this leg</FieldLabel>
        <AppraisalOptionSelect
          aria-label="Leg valuer"
          clearLabel="Same valuer"
          onValueChange={setValuer}
          options={(workspace?.staff ?? []).map((member) => ({
            value: member.userId,
            label: member.name,
          }))}
          placeholder="Same valuer"
          value={valuer}
        />
      </Field>
    </DialogShell>
  )
}

function CancelLegDialog({ valuation, onClose, leg }: DialogProps & { leg: LegKind }) {
  const [reason, setReason] = useState("")
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: string) =>
      client.ValuationCancelLeg({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        leg,
        reason: input,
      }),
    successTitle: `${LEG_KIND_LABELS[leg]} leg cancelled`,
    onSuccess: onClose,
  })
  return (
    <DialogShell
      description="The leg stays on record for audit. Use this when it was opened in error."
      destructive
      disabled={reason.trim().length === 0}
      onClose={onClose}
      onSubmit={() => action.mutate(reason.trim())}
      open
      pending={action.isPending}
      submitLabel="Cancel leg"
      title={`Cancel ${LEG_KIND_LABELS[leg].toLowerCase()} leg`}
    >
      <Field>
        <FieldLabel>Reason</FieldLabel>
        <Textarea
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => setReason(event.target.value)}
          value={reason}
        />
      </Field>
    </DialogShell>
  )
}

function DeferLegDialog({ valuation, onClose, leg }: DialogProps & { leg: LegKind }) {
  const [followUpOn, setFollowUpOn] = useState("")
  const [reason, setReason] = useState("")
  const date = toIsoDate(followUpOn)
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: { followUpOn: NonNullable<typeof date>; reason: string }) =>
      client.ValuationDeferLeg({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        leg,
        followUpOn: input.followUpOn,
        reason: input.reason,
      }),
    successTitle: `${LEG_KIND_LABELS[leg]} leg deferred`,
    onSuccess: onClose,
  })
  return (
    <DialogShell
      description="Creates a follow-up task for the date you choose."
      disabled={date === null || reason.trim().length === 0}
      onClose={onClose}
      onSubmit={() => {
        if (date) action.mutate({ followUpOn: date, reason: reason.trim() })
      }}
      open
      pending={action.isPending}
      submitLabel="Defer leg"
      title={`Defer ${LEG_KIND_LABELS[leg].toLowerCase()} leg`}
    >
      <Field>
        <FieldLabel>Follow up on</FieldLabel>
        <Input
          onChange={(event) => setFollowUpOn(event.target.value)}
          type="date"
          value={followUpOn}
        />
      </Field>
      <Field>
        <FieldLabel>Reason</FieldLabel>
        <Textarea
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => setReason(event.target.value)}
          value={reason}
        />
      </Field>
    </DialogShell>
  )
}

interface LostDraft {
  lostReason: LostReason
  competitorAgency: string
  competitorFigurePence: number | null
  competitorFeeType: FeeType | null
  competitorFeeValue: string
  competitorFeePence: number | null
  contractLengthWeeks: string
  note: string
}

function MarkLostDialog({ valuation, onClose, leg }: DialogProps & { leg: LegKind }) {
  const [draft, setDraft] = useState<LostDraft>({
    lostReason: "chose_competitor",
    competitorAgency: "",
    competitorFigurePence: null,
    competitorFeeType: null,
    competitorFeeValue: "",
    competitorFeePence: null,
    contractLengthWeeks: "",
    note: "",
  })
  const update = (patch: Partial<LostDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: LostDraft) =>
      client.ValuationMarkLegLost({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        leg,
        lostReason: input.lostReason,
        competitorAgency: input.competitorAgency.trim() || null,
        competitorFigurePence: toPence(input.competitorFigurePence),
        competitorFeeType: input.competitorFeeType,
        competitorFeeValue:
          input.competitorFeeType === "fixed"
            ? input.competitorFeePence
            : parseNumberOrNull(input.competitorFeeValue),
        competitorContractLengthWeeks: parseIntOrNull(input.contractLengthWeeks),
        note: input.note.trim() || null,
      }),
    successTitle: `${LEG_KIND_LABELS[leg]} leg marked lost`,
    onSuccess: onClose,
  })
  const competitor = draft.lostReason === "chose_competitor"
  return (
    <DialogShell
      description="Competitor terms set the re-approach date when their contract ends."
      destructive
      onClose={onClose}
      onSubmit={() => action.mutate(draft)}
      open
      pending={action.isPending}
      submitLabel="Mark lost"
      title={`Mark ${LEG_KIND_LABELS[leg].toLowerCase()} leg lost`}
    >
      <Field>
        <FieldLabel>Reason</FieldLabel>
        <AppraisalOptionSelect
          aria-label="Lost reason"
          onValueChange={(value) => {
            if (value) update({ lostReason: value })
          }}
          options={optionsOf(LOST_REASON_LABELS, LostReason.literals)}
          value={draft.lostReason}
        />
      </Field>
      {competitor && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <FieldLabel>Competitor agency</FieldLabel>
            <Input
              maxLength={VALUATION_TEXT.shortMax}
              onChange={(event) => update({ competitorAgency: event.target.value })}
              value={draft.competitorAgency}
            />
          </Field>
          <Field>
            <FieldLabel>Their figure</FieldLabel>
            <AppraisalPenceInput
              aria-label="Competitor figure"
              onValueChange={(value) => update({ competitorFigurePence: value })}
              value={draft.competitorFigurePence}
            />
          </Field>
          <Field>
            <FieldLabel>Contract length (weeks)</FieldLabel>
            <Input
              inputMode="numeric"
              onChange={(event) => update({ contractLengthWeeks: event.target.value })}
              type="number"
              value={draft.contractLengthWeeks}
            />
          </Field>
          <Field>
            <FieldLabel>Their fee type</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Competitor fee type"
              clearLabel="Not known"
              onValueChange={(value) => update({ competitorFeeType: value })}
              options={optionsOf(FEE_TYPE_LABELS, FeeType.literals)}
              placeholder="Not known"
              value={draft.competitorFeeType}
            />
          </Field>
          <Field>
            <FieldLabel>Their fee</FieldLabel>
            {draft.competitorFeeType === "fixed" ? (
              <AppraisalPenceInput
                aria-label="Competitor fee"
                onValueChange={(value) => update({ competitorFeePence: value })}
                value={draft.competitorFeePence}
              />
            ) : (
              <Input
                disabled={draft.competitorFeeType === null}
                inputMode="decimal"
                onChange={(event) => update({ competitorFeeValue: event.target.value })}
                placeholder="%"
                type="number"
                value={draft.competitorFeeValue}
              />
            )}
          </Field>
        </div>
      )}
      <Field>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => update({ note: event.target.value })}
          value={draft.note}
        />
      </Field>
    </DialogShell>
  )
}

interface CompetitorListingDraft {
  portalUrl: string
  askingPence: number | null
  listedOn: string
  withdrawnOn: string
}

function CompetitorListingDialog({ valuation, onClose, leg }: DialogProps & { leg: LegKind }) {
  const current =
    (leg === "sales" ? valuation.salesLeg : valuation.lettingsLeg)?.competitorListing ?? null
  const [draft, setDraft] = useState<CompetitorListingDraft>({
    portalUrl: current?.portalUrl ?? "",
    askingPence: current?.askingPence ?? null,
    listedOn: current?.listedOn ?? "",
    withdrawnOn: current?.withdrawnOn ?? "",
  })
  const update = (patch: Partial<CompetitorListingDraft>) =>
    setDraft((existing) => ({ ...existing, ...patch }))
  const action = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: CompetitorListingDraft) =>
      client.ValuationUpsertCompetitorListing({
        valuationId: valuation.id,
        leg,
        portalUrl: input.portalUrl.trim() || null,
        askingPence: toPence(input.askingPence),
        listedOn: toIsoDate(input.listedOn),
        withdrawnOn: toIsoDate(input.withdrawnOn),
      }),
    successTitle: "Competitor listing saved",
    onSuccess: onClose,
  })
  return (
    <DialogShell
      description="Price drops and withdrawals raise a re-approach task."
      onClose={onClose}
      onSubmit={() => action.mutate(draft)}
      open
      pending={action.isPending}
      submitLabel="Save listing"
      title="Competitor listing"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field className="sm:col-span-2">
          <FieldLabel>Portal link</FieldLabel>
          <Input
            onChange={(event) => update({ portalUrl: event.target.value })}
            type="url"
            value={draft.portalUrl}
          />
        </Field>
        <Field>
          <FieldLabel>Asking</FieldLabel>
          <AppraisalPenceInput
            aria-label="Competitor asking"
            onValueChange={(value) => update({ askingPence: value })}
            value={draft.askingPence}
          />
        </Field>
        <Field>
          <FieldLabel>Listed on</FieldLabel>
          <Input
            onChange={(event) => update({ listedOn: event.target.value })}
            type="date"
            value={draft.listedOn}
          />
        </Field>
        <Field>
          <FieldLabel>Withdrawn on</FieldLabel>
          <Input
            onChange={(event) => update({ withdrawnOn: event.target.value })}
            type="date"
            value={draft.withdrawnOn}
          />
        </Field>
      </div>
    </DialogShell>
  )
}

const CONVERTIBLE = new Set(["pending", "completed", "awaiting_response", "deferred"])

function ConvertDialog({ valuation, onClose }: DialogProps) {
  const queryClient = useQueryClient()
  const legs = [valuation.salesLeg, valuation.lettingsLeg].filter((leg) => leg !== null)
  const eligible = legs.filter((leg) => CONVERTIBLE.has(leg.legStatus)).map((leg) => leg.kind)
  const [chosen, setChosen] = useState<ReadonlyArray<LegKind>>(eligible)
  const convert = useMutation({
    mutationFn: (input: ReadonlyArray<LegKind>) =>
      rpc.agency((client) =>
        client.ValuationConvertToInstructions({
          valuationId: valuation.id,
          expectedVersion: valuation.version,
          legs: [...input],
        }),
      ),
    onSuccess: (instructions) => {
      void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuation.id) })
      void queryClient.invalidateQueries({ queryKey: valuationKeys.lists })
      toastSuccess(
        instructions.length > 1 ? "Instructions created" : "Instruction created",
        instructions.map((instruction) => instruction.reference).join(", "),
      )
      onClose()
    },
    onError: (error) => toastError(error, "Could not convert"),
  })
  return (
    <DialogShell
      description="Creates draft instructions and off-market listings for the legs you choose."
      disabled={chosen.length === 0}
      onClose={onClose}
      onSubmit={() => convert.mutate(chosen)}
      open
      pending={convert.isPending}
      submitLabel="Convert"
      title="Convert to instructions"
    >
      <fieldset className="flex flex-col gap-2">
        {legs.map((leg) => {
          const allowed = CONVERTIBLE.has(leg.legStatus)
          return (
            <label
              className="flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 has-data-checked:border-primary/40"
              key={leg.kind}
            >
              <span className="flex items-center gap-2">
                <Checkbox
                  checked={chosen.includes(leg.kind)}
                  disabled={!allowed}
                  onCheckedChange={(checked) =>
                    setChosen((current) =>
                      checked === true
                        ? [...current.filter((kind) => kind !== leg.kind), leg.kind]
                        : current.filter((kind) => kind !== leg.kind),
                    )
                  }
                />
                <span className="text-sm">{LEG_KIND_LABELS[leg.kind]}</span>
              </span>
              <span className="text-muted-foreground text-xs">
                {LEG_STATUS_META[leg.legStatus].label}
              </span>
            </label>
          )
        })}
      </fieldset>
      {eligible.length === 0 && (
        <FieldDescription>
          No leg can be converted. Instructed, lost and cancelled legs are locked.
        </FieldDescription>
      )}
    </DialogShell>
  )
}

export function ValuationDialogs({
  dialog,
  valuation,
  workspace,
  onClose,
}: {
  dialog: ValuationDialog | null
  valuation: Valuation
  workspace: Workspace | undefined
  onClose: () => void
}): React.ReactElement | null {
  if (dialog === null) return null
  const props = { valuation, workspace, onClose }
  switch (dialog.kind) {
    case "reschedule":
      return <SlotDialog {...props} mode="reschedule" />
    case "rebook":
      return <SlotDialog {...props} mode="rebook" />
    case "cancel":
      return <CancelDialog {...props} />
    case "no_show":
      return <NoShowDialog {...props} />
    case "add_leg":
      return <AddLegDialog {...props} leg={dialog.leg} />
    case "cancel_leg":
      return <CancelLegDialog {...props} leg={dialog.leg} />
    case "defer_leg":
      return <DeferLegDialog {...props} leg={dialog.leg} />
    case "mark_lost":
      return <MarkLostDialog {...props} leg={dialog.leg} />
    case "competitor_listing":
      return <CompetitorListingDialog {...props} leg={dialog.leg} />
    case "convert":
      return <ConvertDialog {...props} />
  }
}
