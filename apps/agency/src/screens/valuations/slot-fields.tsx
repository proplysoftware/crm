import type React from "react"
import { useId } from "react"

import type { SlotInput, UserId, Workspace } from "@proply/contracts/appraisal"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"

import { MINUTE_MS, VALUATION_APPOINTMENTS } from "./config"
import { addMinutesToLocal, isoToLondonLocal, londonLocalToIso, londonToday } from "./format"

export interface SlotDraft {
  startLocal: string
  durationMinutes: number
  valuerUserIds: ReadonlyArray<UserId>
}

export function defaultSlotDraft(now: Date, valuerUserIds: ReadonlyArray<UserId>): SlotDraft {
  const todayStart = `${londonToday(now)}T${VALUATION_APPOINTMENTS.defaultStartTime}`
  return {
    startLocal: addMinutesToLocal(
      todayStart,
      VALUATION_APPOINTMENTS.defaultLeadDays * VALUATION_APPOINTMENTS.minutesPerDay,
    ),
    durationMinutes: VALUATION_APPOINTMENTS.defaultDurationMinutes,
    valuerUserIds,
  }
}

export function slotDraftFrom(
  startAt: string,
  endAt: string,
  valuerUserIds: ReadonlyArray<UserId>,
): SlotDraft {
  const minutes = Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / MINUTE_MS)
  return {
    startLocal: isoToLondonLocal(startAt),
    durationMinutes: minutes > 0 ? minutes : VALUATION_APPOINTMENTS.defaultDurationMinutes,
    valuerUserIds,
  }
}

export function slotFromDraft(draft: SlotDraft): SlotInput | null {
  const startAt = londonLocalToIso(draft.startLocal)
  const endAt = londonLocalToIso(addMinutesToLocal(draft.startLocal, draft.durationMinutes))
  if (startAt === null || endAt === null) return null
  return { startAt, endAt, valuerUserIds: [...draft.valuerUserIds] }
}

export function SlotFields({
  draft,
  onDraftChange,
  workspace,
  valuersLabel = "Valuers",
}: {
  draft: SlotDraft
  onDraftChange: (draft: SlotDraft) => void
  workspace: Workspace | undefined
  valuersLabel?: string
}): React.ReactElement {
  const startId = useId()
  const durationOptions = VALUATION_APPOINTMENTS.durationChoicesMinutes.map((minutes) => ({
    value: String(minutes),
    label: `${minutes} minutes`,
  }))
  const toggleValuer = (userId: UserId, checked: boolean) => {
    const next = checked
      ? [...draft.valuerUserIds.filter((id) => id !== userId), userId]
      : draft.valuerUserIds.filter((id) => id !== userId)
    onDraftChange({ ...draft, valuerUserIds: next })
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <Field>
          <FieldLabel htmlFor={startId}>Start (UK time)</FieldLabel>
          <Input
            id={startId}
            onChange={(event) => onDraftChange({ ...draft, startLocal: event.target.value })}
            type="datetime-local"
            value={draft.startLocal}
          />
        </Field>
        <Field>
          <FieldLabel>Length</FieldLabel>
          <AppraisalOptionSelect
            aria-label="Appointment length"
            onValueChange={(value) => {
              if (value !== null) onDraftChange({ ...draft, durationMinutes: Number(value) })
            }}
            options={durationOptions}
            value={String(draft.durationMinutes)}
          />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium text-sm">{valuersLabel}</legend>
        {(workspace?.staff ?? []).length === 0 && (
          <p className="text-muted-foreground text-xs">No staff found in this workspace.</p>
        )}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {(workspace?.staff ?? []).map((member) => (
            <label
              className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm has-data-checked:border-primary/40 has-data-checked:bg-primary/4"
              key={member.userId}
            >
              <Checkbox
                checked={draft.valuerUserIds.includes(member.userId)}
                onCheckedChange={(checked) => toggleValuer(member.userId, checked === true)}
              />
              <span className="truncate">{member.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
