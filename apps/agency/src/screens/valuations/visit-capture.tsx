import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeftIcon,
  CloudOffIcon,
  LogInIcon,
  LogOutIcon,
  MessageSquareIcon,
  PhoneIcon,
  SaveIcon,
  ShieldCheckIcon,
  UserXIcon,
} from "lucide-react"
import type React from "react"
import { useEffect, useRef, useState } from "react"

import {
  EpcBand,
  Furnishing,
  LicensingRequirement,
  ConsentStatus,
  CertificateStatus,
  MoveReason,
  NotFound,
  Occupancy,
  OnwardPosition,
  PropertyType,
  Residence,
  Tenure,
  type LettingsReadiness,
  type Valuation,
  type ValuationId,
  type ValuationVisit,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalFactField } from "@proply/ui/components/appraisal-fact-field"
import { AppraisalListEditor } from "@proply/ui/components/appraisal-list-editor"
import {
  type AppraisalMergeChoice,
  AppraisalMergeRow,
} from "@proply/ui/components/appraisal-merge-row"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill } from "@proply/ui/components/status-dot"

import { rpc } from "../../lib/rpc"
import { type ValuationDialog, ValuationDialogs } from "./action-dialogs"
import { VALUATION_APPOINTMENTS, VALUATION_VISIT } from "./config"
import { isConflict, summariseError, toastError, toastSuccess } from "./errors"
import {
  addressLine,
  formatDateTime,
  formatSlot,
  formatTime,
  toIsoDate,
  toValuationId,
} from "./format"
import { useNow, useOnline } from "./hooks"
import {
  APPOINTMENT_STATUS_META,
  CERTIFICATE_STATUS_LABELS,
  CONSENT_STATUS_LABELS,
  EPC_BAND_LABELS,
  FURNISHING_LABELS,
  LICENSING_LABELS,
  MOVE_REASON_LABELS,
  OCCUPANCY_LABELS,
  ONWARD_POSITION_LABELS,
  OWNER_PRIORITY_LABELS,
  PROPERTY_TYPE_LABELS,
  RESIDENCE_LABELS,
  TENURE_LABELS,
  optionsOf,
} from "./labels"
import { currentAppointment, noShowAvailableAt, useAppointmentActions } from "./overview-tab"
import { useValuation, useVisit, useWorkspace, valuationKeys } from "./queries"
import {
  CompetingAgentsEditor,
  ConditionEditor,
  FactBooleanField,
  FactCertificateField,
  FactNumberField,
  FactPenceField,
  FactSelectField,
  FactTextField,
  ImprovementsEditor,
  OptionalTextField,
  PromisesEditor,
  VisitSection,
} from "./visit-fields"
import {
  VISIT_FIELD_LABELS,
  type VisitDraftPatch,
  type VisitKey,
  changedKeys,
  clearVisitDraft,
  confirmFact,
  describeVisitField,
  editFact,
  emptyLettingsReadiness,
  emptyVisitPatch,
  mergeVisit,
  readVisitDraft,
  sameValue,
  toVisitPatch,
  writeVisitDraft,
} from "./visit-model"

const PRIORITIES = ["price", "speed", "certainty", "low_involvement"] as const
const LEASEHOLD_TENURES = new Set([
  "leasehold",
  "leasehold_with_share_of_freehold",
  "share_of_freehold",
])

export interface VisitCaptureScreenProps {
  valuationId: string
  onBack: () => void
}

export function VisitCaptureScreen({
  valuationId,
  onBack,
}: VisitCaptureScreenProps): React.ReactElement {
  const id = toValuationId(valuationId)
  if (id === null) {
    return (
      <div className="p-6">
        <Alert variant="error">
          <AlertTitle>Valuation not found</AlertTitle>
          <AlertDescription>The link is not valid.</AlertDescription>
        </Alert>
      </div>
    )
  }
  return <VisitCaptureLoader key={id} onBack={onBack} valuationId={id} />
}

function VisitCaptureLoader({
  valuationId,
  onBack,
}: {
  valuationId: ValuationId
  onBack: () => void
}): React.ReactElement {
  const valuation = useValuation(valuationId)
  const visit = useVisit(valuationId)
  const noVisitYet = visit.isError && visit.error instanceof NotFound

  if (valuation.isPending || (visit.isPending && !noVisitYet)) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }
  if (valuation.isError || (visit.isError && !noVisitYet)) {
    const summary = summariseError(valuation.error ?? visit.error)
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4">
        <Button className="w-fit" onClick={onBack} size="sm" variant="ghost">
          <ArrowLeftIcon />
          Back
        </Button>
        <Alert variant="error">
          <AlertTitle>{summary.title}</AlertTitle>
          <AlertDescription>{summary.description}</AlertDescription>
        </Alert>
      </div>
    )
  }
  return <VisitForm onBack={onBack} server={visit.data ?? null} valuation={valuation.data} />
}

type SaveState = "saved" | "unsaved" | "saving" | "offline"

interface ConflictState {
  mine: VisitDraftPatch
  theirs: VisitDraftPatch
  serverVersion: number
  keys: VisitKey[]
}

function initialState(valuationId: ValuationId, server: ValuationVisit | null) {
  const serverPatch = server ? toVisitPatch(server) : emptyVisitPatch()
  const serverVersion = server?.version ?? 0
  const local = readVisitDraft(valuationId)
  if (local && !sameValue(local.visit, serverPatch)) {
    return { draft: local.visit, baseVersion: local.baseVersion, dirty: true, restored: true }
  }
  return { draft: serverPatch, baseVersion: serverVersion, dirty: false, restored: false }
}

function VisitForm({
  valuation,
  server,
  onBack,
}: {
  valuation: Valuation
  server: ValuationVisit | null
  onBack: () => void
}): React.ReactElement {
  const queryClient = useQueryClient()
  const workspace = useWorkspace()
  const online = useOnline()
  const [initial] = useState(() => initialState(valuation.id, server))
  const [draft, setDraft] = useState<VisitDraftPatch>(initial.draft)
  const [baseVersion, setBaseVersion] = useState(initial.baseVersion)
  const [dirty, setDirty] = useState(initial.dirty)
  const [conflict, setConflict] = useState<ConflictState | null>(null)
  const [dialog, setDialog] = useState<ValuationDialog | null>(null)
  const draftRef = useRef(draft)
  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  useEffect(() => {
    if (!dirty) return
    const timer = window.setTimeout(() => {
      writeVisitDraft(valuation.id, {
        baseVersion,
        savedAt: new Date().toISOString(),
        visit: draft,
      })
    }, VALUATION_VISIT.deviceAutosaveMs)
    return () => window.clearTimeout(timer)
  }, [draft, dirty, baseVersion, valuation.id])

  const save = useMutation({
    mutationFn: (input: { visit: VisitDraftPatch; expectedVersion: number; silent: boolean }) =>
      rpc.agency((client) =>
        client.ValuationSaveVisit({
          valuationId: valuation.id,
          expectedVersion: input.expectedVersion,
          visit: input.visit,
        }),
      ),
    onSuccess: (saved, input) => {
      queryClient.setQueryData(valuationKeys.visit(valuation.id), saved)
      void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuation.id) })
      setBaseVersion(saved.version)
      if (sameValue(draftRef.current, input.visit)) {
        setDirty(false)
        clearVisitDraft(valuation.id)
      } else {
        writeVisitDraft(valuation.id, {
          baseVersion: saved.version,
          savedAt: new Date().toISOString(),
          visit: draftRef.current,
        })
      }
      if (!input.silent) toastSuccess("Visit saved")
    },
    onError: async (error, input) => {
      if (isConflict(error) && error.code === "VISIT_VERSION_CONFLICT") {
        try {
          const latest = await queryClient.fetchQuery({
            queryKey: valuationKeys.visit(valuation.id),
            queryFn: () =>
              rpc.agency((client) => client.ValuationGetVisit({ valuationId: valuation.id })),
            staleTime: 0,
          })
          const theirs = toVisitPatch(latest)
          setConflict({
            mine: input.visit,
            theirs,
            serverVersion: latest.version,
            keys: changedKeys(input.visit, theirs),
          })
        } catch (fetchError) {
          toastError(fetchError, "Could not load the server copy")
        }
        return
      }
      if (!input.silent) toastError(error, "Visit not saved")
    },
  })

  const saveNow = (silent: boolean) => {
    if (save.isPending || conflict !== null) return
    writeVisitDraft(valuation.id, { baseVersion, savedAt: new Date().toISOString(), visit: draft })
    save.mutate({ visit: draft, expectedVersion: baseVersion, silent })
  }
  const saveNowRef = useRef(saveNow)
  useEffect(() => {
    saveNowRef.current = saveNow
  })

  useEffect(() => {
    if (!dirty || !online) return
    const timer = window.setInterval(
      () => saveNowRef.current(true),
      VALUATION_VISIT.serverAutosaveMs,
    )
    return () => window.clearInterval(timer)
  }, [dirty, online])

  const set = <K extends VisitKey>(key: K, value: VisitDraftPatch[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setDirty(true)
  }
  const readiness = draft.lettingsReadiness
  const setReadiness = (patch: Partial<LettingsReadiness>) =>
    set("lettingsReadiness", { ...(readiness ?? emptyLettingsReadiness()), ...patch })

  const resolveConflict = (keepMine: ReadonlySet<VisitKey>) => {
    if (!conflict) return
    const merged = mergeVisit(conflict.mine, conflict.theirs, keepMine)
    setDraft(merged)
    setBaseVersion(conflict.serverVersion)
    setDirty(true)
    setConflict(null)
    writeVisitDraft(valuation.id, {
      baseVersion: conflict.serverVersion,
      savedAt: new Date().toISOString(),
      visit: merged,
    })
    save.mutate({ visit: merged, expectedVersion: conflict.serverVersion, silent: false })
  }

  const discardMine = () => {
    if (!conflict) return
    setDraft(conflict.theirs)
    setBaseVersion(conflict.serverVersion)
    setDirty(false)
    clearVisitDraft(valuation.id)
    setConflict(null)
  }

  const hasLettings = valuation.lettingsLeg !== null || readiness !== null
  const hasSales = valuation.salesLeg !== null
  const saveState: SaveState = save.isPending
    ? "saving"
    : !dirty
      ? "saved"
      : online
        ? "unsaved"
        : "offline"
  const floorArea = draft.floorAreaSqFt.value

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 pt-4 pb-28">
      <div className="flex items-center justify-between gap-2">
        <Button className="-ms-2" onClick={onBack} size="sm" variant="ghost">
          <ArrowLeftIcon />
          Valuation
        </Button>
        <SaveStatus state={saveState} />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-balance font-heading font-semibold text-xl tracking-tight">
          {addressLine(valuation.property.address)}
        </h1>
        <p className="text-muted-foreground text-sm">
          {valuation.property.address.postcode}
          {valuation.nextAppointment
            ? `, ${formatSlot(valuation.nextAppointment.startAt, valuation.nextAppointment.endAt)}`
            : ""}
        </p>
      </div>

      {dirty && (
        <Alert variant="warning">
          <CloudOffIcon />
          <AlertTitle>Not yet saved</AlertTitle>
          <AlertDescription>
            {initial.restored && saveState !== "saving"
              ? "Restored unsent changes from this device. Save to send them."
              : online
                ? "Changes are kept on this device until saved."
                : "You are offline. Changes are kept on this device."}
          </AlertDescription>
        </Alert>
      )}

      <SafetyCard onNoShow={() => setDialog({ kind: "no_show" })} valuation={valuation} />

      <VisitSection title="Attendance">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-medium text-sm">Owners present</legend>
          {valuation.owners.length === 0 && (
            <p className="text-muted-foreground text-sm">No owners on record.</p>
          )}
          {valuation.owners.map((owner) => (
            <label
              className="flex min-h-11 items-center gap-3 rounded-lg border px-3"
              key={owner.id}
            >
              <Checkbox
                checked={draft.ownersPresent.includes(owner.id)}
                onCheckedChange={(checked) =>
                  set(
                    "ownersPresent",
                    checked === true
                      ? [...draft.ownersPresent.filter((id) => id !== owner.id), owner.id]
                      : draft.ownersPresent.filter((id) => id !== owner.id),
                  )
                }
              />
              <span className="text-sm">{owner.displayName}</span>
            </label>
          ))}
        </fieldset>
        <OptionalTextField
          label="Others present"
          onChange={(value) => set("othersPresent", value)}
          value={draft.othersPresent}
        />
      </VisitSection>

      <VisitSection
        description="Confirm what the owner told us, or correct it."
        title="Confirmed facts"
      >
        <FactSelectField
          fact={draft.propertyType}
          label="Property type"
          onChange={(fact) => set("propertyType", fact)}
          options={optionsOf(PROPERTY_TYPE_LABELS, PropertyType.literals)}
        />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <FactNumberField
            fact={draft.bedrooms}
            label="Bedrooms"
            onChange={(fact) => set("bedrooms", fact)}
          />
          <FactNumberField
            fact={draft.bathrooms}
            label="Bathrooms"
            onChange={(fact) => set("bathrooms", fact)}
          />
          <FactNumberField
            fact={draft.receptions}
            label="Receptions"
            onChange={(fact) => set("receptions", fact)}
          />
        </div>
        <FactNumberField
          fact={draft.floorAreaSqFt}
          hint={
            floorArea === null
              ? undefined
              : `${Math.round(floorArea * VALUATION_VISIT.squareMetresPerSquareFoot)} m²`
          }
          label="Floor area (sq ft)"
          onChange={(fact) => set("floorAreaSqFt", fact)}
        />
        <FactSelectField
          fact={draft.tenure}
          label="Tenure"
          onChange={(fact) => set("tenure", fact)}
          options={optionsOf(TENURE_LABELS, Tenure.literals)}
        />
        {(draft.tenure.value === null || LEASEHOLD_TENURES.has(draft.tenure.value)) && (
          <FactNumberField
            fact={draft.leaseYearsRemaining}
            label="Lease years left"
            onChange={(fact) => set("leaseYearsRemaining", fact)}
          />
        )}
        <OptionalTextField
          label="Construction"
          onChange={(value) => set("construction", value)}
          value={draft.construction}
        />
        <OptionalTextField
          label="Heating"
          onChange={(value) => set("heating", value)}
          value={draft.heating}
        />
        <OptionalTextField
          label="Parking"
          onChange={(value) => set("parking", value)}
          value={draft.parking}
        />
        <OptionalTextField
          label="Outside space and orientation"
          onChange={(value) => set("outsideSpace", value)}
          value={draft.outsideSpace}
        />
        <ConditionEditor
          items={draft.conditionByArea}
          onChange={(items) => set("conditionByArea", items)}
        />
        <ImprovementsEditor
          items={draft.improvements}
          onChange={(items) => set("improvements", items)}
        />
        <OptionalTextField
          label="Issues noted"
          long
          onChange={(value) => set("issues", value)}
          value={draft.issues}
        />
      </VisitSection>

      <VisitSection title="Owner position">
        <FactSelectField
          fact={draft.moveReason}
          label="Reason for moving"
          onChange={(fact) => set("moveReason", fact)}
          options={optionsOf(MOVE_REASON_LABELS, MoveReason.literals)}
        />
        <FactTextField
          fact={draft.timeframe}
          label="Timeframe"
          onChange={(fact) => set("timeframe", fact)}
        />
        {hasSales && (
          <FactSelectField
            fact={draft.onwardPosition}
            label="Onward purchase"
            onChange={(fact) => set("onwardPosition", fact)}
            options={optionsOf(ONWARD_POSITION_LABELS, OnwardPosition.literals)}
          />
        )}
        <OptionalTextField
          label="Chain notes"
          long
          onChange={(value) => set("chainNotes", value)}
          value={draft.chainNotes}
        />
        {hasSales && (
          <FactPenceField
            fact={draft.ownerExpectationSalePence}
            label="Owner expects to sell for"
            onChange={(fact) => set("ownerExpectationSalePence", fact)}
          />
        )}
        {valuation.lettingsLeg !== null && (
          <FactPenceField
            fact={draft.ownerExpectationRentPence}
            label="Owner expects in rent"
            onChange={(fact) => set("ownerExpectationRentPence", fact)}
          />
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-medium text-sm">What matters most</legend>
          <div className="grid grid-cols-2 gap-2">
            {PRIORITIES.map((priority) => (
              <label
                className="flex min-h-11 items-center gap-3 rounded-lg border px-3"
                key={priority}
              >
                <Checkbox
                  checked={draft.ownerPriorities.includes(priority)}
                  onCheckedChange={(checked) =>
                    set(
                      "ownerPriorities",
                      checked === true
                        ? [...draft.ownerPriorities.filter((item) => item !== priority), priority]
                        : draft.ownerPriorities.filter((item) => item !== priority),
                    )
                  }
                />
                <span className="text-sm">{OWNER_PRIORITY_LABELS[priority]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </VisitSection>

      <VisitSection title="Competition">
        <CompetingAgentsEditor
          items={draft.competingAgents}
          onChange={(items) => set("competingAgents", items)}
        />
      </VisitSection>

      <VisitSection title="Conversation">
        <div className="flex flex-col gap-2">
          <span className="font-medium text-sm">Objections raised</span>
          <AppraisalListEditor
            items={draft.objections}
            onItemsChange={(items) => set("objections", items)}
            placeholder="e.g. Fee seems high"
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="font-medium text-sm">Questions asked</span>
          <AppraisalListEditor
            items={draft.questionsAsked}
            onItemsChange={(items) => set("questionsAsked", items)}
            placeholder="e.g. How long to sell?"
          />
        </div>
        <PromisesEditor items={draft.promises} onChange={(items) => set("promises", items)} />
      </VisitSection>

      {hasLettings && (
        <VisitSection
          description="Feeds the proposal's before-you-can-let list."
          title="Lettings readiness"
        >
          {readiness === null ? (
            <Button
              onClick={() => set("lettingsReadiness", emptyLettingsReadiness())}
              size="lg"
              variant="outline"
            >
              Start lettings checklist
            </Button>
          ) : (
            <>
              <FactSelectField
                fact={readiness.occupancy}
                label="Occupancy"
                onChange={(fact) => setReadiness({ occupancy: fact })}
                options={optionsOf(OCCUPANCY_LABELS, Occupancy.literals)}
              />
              {readiness.occupancy.value === "tenanted" && (
                <Field>
                  <FieldLabel>Tenancy ends</FieldLabel>
                  <Input
                    onChange={(event) =>
                      setReadiness({ tenancyEndsOn: toIsoDate(event.target.value) })
                    }
                    size="lg"
                    type="date"
                    value={readiness.tenancyEndsOn ?? ""}
                  />
                </Field>
              )}
              <FactSelectField
                fact={readiness.furnishing}
                label="Furnishing"
                onChange={(fact) => setReadiness({ furnishing: fact })}
                options={optionsOf(FURNISHING_LABELS, Furnishing.literals)}
              />
              <FactBooleanField
                fact={readiness.gasSupply}
                label="Gas supply"
                onChange={(fact) => setReadiness({ gasSupply: fact })}
              />
              <FactCertificateField
                fact={readiness.gasSafety}
                label="Gas safety certificate"
                onChange={(fact) => setReadiness({ gasSafety: fact })}
              />
              <FactCertificateField
                fact={readiness.eicr}
                label="EICR"
                onChange={(fact) => setReadiness({ eicr: fact })}
              />
              <AppraisalFactField
                canConfirm={readiness.epc.value !== null}
                label="EPC"
                onConfirm={() => setReadiness({ epc: confirmFact(readiness.epc) })}
                provenance={readiness.epc.provenance}
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <AppraisalOptionSelect
                    aria-label="EPC band"
                    clearLabel="Not known"
                    onValueChange={(band) =>
                      setReadiness({
                        epc: editFact(readiness.epc, {
                          band,
                          expiresOn: readiness.epc.value?.expiresOn ?? null,
                        }),
                      })
                    }
                    options={optionsOf(EPC_BAND_LABELS, EpcBand.literals)}
                    placeholder="Band"
                    size="lg"
                    value={readiness.epc.value?.band ?? null}
                  />
                  <Input
                    aria-label="EPC expiry"
                    onChange={(event) =>
                      setReadiness({
                        epc: editFact(readiness.epc, {
                          band: readiness.epc.value?.band ?? null,
                          expiresOn: toIsoDate(event.target.value),
                        }),
                      })
                    }
                    size="lg"
                    type="date"
                    value={readiness.epc.value?.expiresOn ?? ""}
                  />
                </div>
              </AppraisalFactField>
              <FactSelectField
                fact={readiness.smokeCoAlarms}
                label="Smoke and CO alarms"
                onChange={(fact) => setReadiness({ smokeCoAlarms: fact })}
                options={optionsOf(CERTIFICATE_STATUS_LABELS, CertificateStatus.literals)}
              />
              <AppraisalFactField
                canConfirm={readiness.licensing.value !== null}
                label="Licensing"
                onConfirm={() => setReadiness({ licensing: confirmFact(readiness.licensing) })}
                provenance={readiness.licensing.provenance}
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <AppraisalOptionSelect
                    aria-label="Licence requirement"
                    clearLabel="Not known"
                    onValueChange={(requirement) =>
                      setReadiness({
                        licensing: editFact(
                          readiness.licensing,
                          requirement === null
                            ? null
                            : {
                                requirement,
                                status: readiness.licensing.value?.status ?? "unknown",
                              },
                        ),
                      })
                    }
                    options={optionsOf(LICENSING_LABELS, LicensingRequirement.literals)}
                    placeholder="Requirement"
                    size="lg"
                    value={readiness.licensing.value?.requirement ?? null}
                  />
                  <AppraisalOptionSelect
                    aria-label="Licence status"
                    disabled={readiness.licensing.value === null}
                    onValueChange={(status) => {
                      const current = readiness.licensing.value
                      if (status && current) {
                        setReadiness({
                          licensing: editFact(readiness.licensing, {
                            requirement: current.requirement,
                            status,
                          }),
                        })
                      }
                    }}
                    options={optionsOf(CONSENT_STATUS_LABELS, ConsentStatus.literals)}
                    placeholder="Status"
                    size="lg"
                    value={readiness.licensing.value?.status ?? null}
                  />
                </div>
              </AppraisalFactField>
              <FactSelectField
                fact={readiness.mortgageConsentToLet}
                label="Mortgage consent to let"
                onChange={(fact) => setReadiness({ mortgageConsentToLet: fact })}
                options={optionsOf(CONSENT_STATUS_LABELS, ConsentStatus.literals)}
              />
              <FactSelectField
                fact={readiness.leaseSublet}
                label="Lease allows letting"
                onChange={(fact) => setReadiness({ leaseSublet: fact })}
                options={optionsOf(CONSENT_STATUS_LABELS, ConsentStatus.literals)}
              />
              <FactSelectField
                fact={readiness.residence}
                label="Landlord lives"
                onChange={(fact) => setReadiness({ residence: fact })}
                options={optionsOf(RESIDENCE_LABELS, Residence.literals)}
              />
              <OptionalTextField
                label="Readiness notes"
                long
                onChange={(value) => setReadiness({ notes: value })}
                value={readiness.notes}
              />
            </>
          )}
        </VisitSection>
      )}

      <VisitSection
        description="Internal only. Never published until a listing is approved."
        title="Photos"
      >
        <p className="text-sm">
          {draft.photoMediaIds.length === 0
            ? "No photos linked yet."
            : `${draft.photoMediaIds.length} photos linked.`}
        </p>
        <p className="text-muted-foreground text-xs">
          Photo upload from this screen is not available yet.
        </p>
      </VisitSection>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[padding:max(0px)]:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-xl items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
            {server
              ? `Server version ${baseVersion}, ${formatDateTime(server.updatedAt)}`
              : "Not saved to the server yet"}
          </span>
          <Button
            disabled={!dirty || save.isPending || !online}
            onClick={() => saveNow(false)}
            size="lg"
          >
            <SaveIcon />
            {save.isPending ? "Saving" : "Save"}
          </Button>
        </div>
      </div>

      {conflict && (
        <ConflictDialog
          conflict={conflict}
          onDiscardMine={discardMine}
          onResolve={resolveConflict}
          owners={valuation.owners}
        />
      )}
      <ValuationDialogs
        dialog={dialog}
        onClose={() => setDialog(null)}
        valuation={valuation}
        workspace={workspace.data}
      />
    </div>
  )
}

function SaveStatus({ state }: { state: SaveState }): React.ReactElement {
  if (state === "saving") return <StatusPill label="Saving" tone="info" />
  if (state === "saved") return <StatusPill label="Saved" tone="success" />
  if (state === "offline") return <StatusPill label="Offline" tone="warning" />
  return <StatusPill label="Not yet saved" tone="warning" />
}

function SafetyCard({
  valuation,
  onNoShow,
}: {
  valuation: Valuation
  onNoShow: () => void
}): React.ReactElement {
  const now = useNow(VALUATION_APPOINTMENTS.clockTickMs)
  const appointment = currentAppointment(valuation)
  const actions = useAppointmentActions(valuation)
  const status = APPOINTMENT_STATUS_META[valuation.appointmentStatus]
  const arrived = appointment?.arrivedAt ?? null
  const departed = appointment?.departedAt ?? null
  const booked = valuation.appointmentStatus === "booked"
  const noShowFrom = appointment ? noShowAvailableAt(appointment) : null
  const noShowReady = noShowFrom !== null && now.getTime() >= noShowFrom.getTime()
  const ownersWithPhone = valuation.owners.filter((owner) => owner.phone)

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium text-sm">
          <ShieldCheckIcon className="size-4" />
          Lone worker check
        </span>
        <StatusPill label={status.label} tone={status.tone} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          disabled={!booked || arrived !== null || actions.checkIn.isPending}
          onClick={() => actions.checkIn.mutate(null)}
          size="xl"
          variant={arrived ? "outline" : "default"}
        >
          <LogInIcon />
          {arrived ? `Arrived ${formatTime(arrived)}` : "Arrived"}
        </Button>
        <Button
          disabled={arrived === null || departed !== null || actions.checkOut.isPending}
          onClick={() => actions.checkOut.mutate(null)}
          size="xl"
          variant={arrived && !departed ? "default" : "outline"}
        >
          <LogOutIcon />
          {departed ? `Left ${formatTime(departed)}` : "Left safely"}
        </Button>
      </div>
      {arrived && !departed && (
        <p className="text-muted-foreground text-xs">
          Tap Left safely when you leave. The branch is alerted if you do not.
        </p>
      )}
      {booked && (
        <div className="flex flex-col gap-2 border-t pt-3">
          <span className="text-muted-foreground text-xs">Owner not answering the door?</span>
          <div className="flex flex-wrap gap-2">
            {ownersWithPhone.map((owner) => (
              <span className="flex gap-2" key={owner.id}>
                <Button render={<a href={`tel:${owner.phone}`} />} size="sm" variant="outline">
                  <PhoneIcon />
                  Call {owner.displayName}
                </Button>
                <Button render={<a href={`sms:${owner.phone}`} />} size="sm" variant="outline">
                  <MessageSquareIcon />
                  Text
                </Button>
              </span>
            ))}
            <Button disabled={!noShowReady} onClick={onNoShow} size="sm" variant="outline">
              <UserXIcon />
              Owner not here
            </Button>
          </div>
          {!noShowReady && noShowFrom && (
            <span className="text-muted-foreground text-xs">
              Available from {formatTime(noShowFrom.toISOString())}.
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function ConflictDialog({
  conflict,
  owners,
  onResolve,
  onDiscardMine,
}: {
  conflict: ConflictState
  owners: Valuation["owners"]
  onResolve: (keepMine: ReadonlySet<VisitKey>) => void
  onDiscardMine: () => void
}): React.ReactElement {
  const [choices, setChoices] = useState<ReadonlyMap<VisitKey, AppraisalMergeChoice>>(
    () => new Map(conflict.keys.map((key) => [key, "mine"])),
  )
  const keepMine = new Set(conflict.keys.filter((key) => choices.get(key) === "mine"))
  return (
    <Dialog open>
      <DialogPopup className="sm:max-w-2xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>This visit changed elsewhere</DialogTitle>
          <DialogDescription>
            Someone saved a newer copy. Pick which version to keep for each field.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          {conflict.keys.length === 0 && (
            <p className="text-sm">Your changes match the server copy. Save to continue.</p>
          )}
          {conflict.keys.map((key) => (
            <AppraisalMergeRow
              choice={choices.get(key) ?? "mine"}
              key={key}
              label={VISIT_FIELD_LABELS[key]}
              mine={describeVisitField(key, conflict.mine, owners)}
              onChoiceChange={(choice) => setChoices(new Map(choices).set(key, choice))}
              theirs={describeVisitField(key, conflict.theirs, owners)}
            />
          ))}
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{conflict.keys.length} fields differ</Badge>
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button onClick={onDiscardMine} variant="ghost">
            Use server copy
          </Button>
          <Button onClick={() => onResolve(new Set(conflict.keys))} variant="outline">
            Overwrite with mine
          </Button>
          <Button onClick={() => onResolve(keepMine)}>Save choices</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
