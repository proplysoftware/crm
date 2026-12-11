import { Option, Schema } from "effect"
import { PlusIcon, SendIcon, Trash2Icon } from "lucide-react"
import { useId, useRef, useState } from "react"
import type React from "react"

import {
  type CertificateStatus,
  type ConsentStatus,
  type Furnishing,
  type MoveReason,
  type Occupancy,
  type OnwardPosition,
  OwnerQuestionnaire,
  type PublicToken,
  type Residence,
  type Tenure,
  type ValuationType,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldDescription, FieldError, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Label } from "@proply/ui/components/label"
import {
  OwnerChoiceGroup,
  type OwnerChoiceOption,
  OwnerSelect,
} from "@proply/ui/components/owner-choice"
import { OwnerContact, OwnerSubsection } from "@proply/ui/components/owner-page"
import { Textarea } from "@proply/ui/components/textarea"

import { describeFailure, useSubmitQuestionnaire } from "../lib/owner-api"
import { OWNER_FORM, OWNER_UNITS } from "../lib/owner-config"
import {
  CERTIFICATE_STATUS_LABEL,
  CONSENT_STATUS_LABEL,
  FURNISHING_LABEL,
  LETTINGS_MOVE_REASONS,
  MOVE_REASON_LABEL,
  OCCUPANCY_LABEL,
  ONWARD_POSITION_LABEL,
  RESIDENCE_LABEL,
  SALES_MOVE_REASONS,
  TENURE_LABEL,
} from "../lib/owner-format"

type YesNo = "yes" | "no" | "unsure"

interface WorksRow {
  readonly id: number
  readonly item: string
  readonly year: string
  readonly guaranteeHeld: boolean
}

interface Draft {
  readonly moveReason: MoveReason | null
  readonly timeframe: string
  readonly works: ReadonlyArray<WorksRow>
  readonly hopedFigure: string
  readonly otherAgents: string
  readonly contactTimes: string
  readonly onwardPosition: OnwardPosition | null
  readonly tenure: Tenure | null
  readonly leaseYears: string
  readonly occupancy: Occupancy | null
  readonly furnishing: Furnishing | null
  readonly gasSupply: YesNo | null
  readonly gasSafety: CertificateStatus | null
  readonly eicr: CertificateStatus | null
  readonly epc: CertificateStatus | null
  readonly alarms: YesNo | null
  readonly licence: ConsentStatus | null
  readonly mortgageConsent: ConsentStatus | null
  readonly leaseSublet: ConsentStatus | null
  readonly residence: Residence | null
  readonly documents: ReadonlyArray<string>
}

const EMPTY_DRAFT: Draft = {
  moveReason: null,
  timeframe: "",
  works: [],
  hopedFigure: "",
  otherAgents: "",
  contactTimes: "",
  onwardPosition: null,
  tenure: null,
  leaseYears: "",
  occupancy: null,
  furnishing: null,
  gasSupply: null,
  gasSafety: null,
  eicr: null,
  epc: null,
  alarms: null,
  licence: null,
  mortgageConsent: null,
  leaseSublet: null,
  residence: null,
  documents: [],
}

interface Kinds {
  readonly sales: boolean
  readonly lettings: boolean
}

function kindsOf(valuationType: ValuationType): Kinds {
  return { sales: valuationType !== "lettings", lettings: valuationType !== "sales" }
}

function optionsOf<Value extends string>(
  values: ReadonlyArray<Value>,
  labels: Record<Value, string>,
): ReadonlyArray<OwnerChoiceOption<Value>> {
  return values.map((value) => ({ value, label: labels[value] }))
}

const YES_NO_OPTIONS: ReadonlyArray<OwnerChoiceOption<YesNo>> = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "unsure", label: "Not sure" },
]

const CERTIFICATE_OPTIONS = optionsOf<CertificateStatus>(
  ["valid", "expired", "missing", "unknown"],
  CERTIFICATE_STATUS_LABEL,
)

const CONSENT_OPTIONS = optionsOf<ConsentStatus>(
  ["obtained", "needed", "not_needed", "unknown"],
  CONSENT_STATUS_LABEL,
)

const TENURE_OPTIONS = optionsOf<Tenure>(
  [
    "freehold",
    "leasehold",
    "share_of_freehold",
    "leasehold_with_share_of_freehold",
    "commonhold",
    "flying_freehold",
    "unknown",
  ],
  TENURE_LABEL,
)

const LEASEHOLD_TENURES: ReadonlySet<Tenure> = new Set<Tenure>([
  "leasehold",
  "share_of_freehold",
  "leasehold_with_share_of_freehold",
])

function moveReasonOptions(kinds: Kinds): ReadonlyArray<OwnerChoiceOption<MoveReason>> {
  const reasons = new Set<MoveReason>([
    ...(kinds.lettings ? LETTINGS_MOVE_REASONS : []),
    ...(kinds.sales ? SALES_MOVE_REASONS : []),
  ])
  return optionsOf([...reasons], MOVE_REASON_LABEL)
}

function suggestedDocuments(kinds: Kinds): ReadonlyArray<string> {
  return [
    "Lease (if leasehold)",
    "Energy Performance Certificate (EPC)",
    ...(kinds.lettings
      ? ["Gas safety certificate", "Electrical safety report (EICR)", "Licence"]
      : []),
    "Guarantees and warranties",
  ]
}

function textOrNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function yesNoValue(value: YesNo | null): boolean | null {
  if (value === "yes") return true
  if (value === "no") return false
  return null
}

type Parsed = { readonly ok: true; readonly value: number | null } | { readonly ok: false }

function parsePoundsToPence(raw: string): Parsed {
  const cleaned = raw.replace(/[£,\s]/gu, "")
  if (cleaned.length === 0) return { ok: true, value: null }
  if (!/^\d+(\.\d{1,2})?$/u.test(cleaned)) return { ok: false }
  return { ok: true, value: Math.round(Number(cleaned) * OWNER_UNITS.pencePerPound) }
}

function parseWholeNumber(raw: string, min: number, max: number): Parsed {
  const cleaned = raw.trim()
  if (cleaned.length === 0) return { ok: true, value: null }
  if (!/^\d+$/u.test(cleaned)) return { ok: false }
  const value = Number(cleaned)
  return value >= min && value <= max ? { ok: true, value } : { ok: false }
}

function gasSafetyAnswer(draft: Draft, kinds: Kinds): CertificateStatus | null {
  if (!kinds.lettings) return null
  return draft.gasSupply === "no" ? "not_applicable" : draft.gasSafety
}

interface FieldIssue {
  readonly fieldId: string
  readonly message: string
}

interface BuildResult {
  readonly answers: typeof OwnerQuestionnaire.Encoded
  readonly issues: ReadonlyMap<string, FieldIssue>
}

interface FieldIds {
  readonly hopedFigure: string
  readonly leaseYears: string
  readonly worksYear: (rowId: number) => string
}

function buildAnswers(
  draft: Draft,
  knownIssues: string,
  kinds: Kinds,
  ids: FieldIds,
  currentYear: number,
): BuildResult {
  const issues = new Map<string, FieldIssue>()
  const hoped = parsePoundsToPence(draft.hopedFigure)
  if (!hoped.ok) {
    issues.set("hopedFigure", {
      fieldId: ids.hopedFigure,
      message: "Enter an amount in pounds, for example 350000.",
    })
  }
  const showLease = kinds.sales && draft.tenure !== null && LEASEHOLD_TENURES.has(draft.tenure)
  const lease: Parsed = showLease
    ? parseWholeNumber(draft.leaseYears, 0, OWNER_FORM.leaseYearsMax)
    : { ok: true, value: null }
  if (!lease.ok) {
    issues.set("leaseYears", {
      fieldId: ids.leaseYears,
      message: `Enter a whole number of years up to ${OWNER_FORM.leaseYearsMax}.`,
    })
  }
  const improvements = draft.works
    .filter((row) => row.item.trim().length > 0)
    .map((row) => {
      const year = parseWholeNumber(row.year, OWNER_FORM.earliestWorksYear, currentYear)
      if (!year.ok) {
        issues.set(`works-${row.id}`, {
          fieldId: ids.worksYear(row.id),
          message: `Enter a year between ${OWNER_FORM.earliestWorksYear} and ${currentYear}.`,
        })
      }
      return {
        item: row.item.trim(),
        year: year.ok ? year.value : null,
        costPence: null,
        guaranteeHeld: kinds.sales ? row.guaranteeHeld : null,
      }
    })
  const answers: typeof OwnerQuestionnaire.Encoded = {
    moveReason: draft.moveReason,
    timeframe: textOrNull(draft.timeframe),
    improvements,
    knownIssues: textOrNull(knownIssues),
    hopedFigurePence: hoped.ok ? hoped.value : null,
    otherAgentsVisiting: textOrNull(draft.otherAgents),
    bestContactTimes: textOrNull(draft.contactTimes),
    onwardPosition: kinds.sales ? draft.onwardPosition : null,
    tenure: kinds.sales ? draft.tenure : null,
    leaseYearsRemaining: lease.ok ? lease.value : null,
    occupancy: kinds.lettings ? draft.occupancy : null,
    furnishing: kinds.lettings ? draft.furnishing : null,
    gasSupply: kinds.lettings ? yesNoValue(draft.gasSupply) : null,
    gasSafetyCertificate: gasSafetyAnswer(draft, kinds),
    eicr: kinds.lettings ? draft.eicr : null,
    epcHeld: kinds.lettings ? draft.epc : null,
    alarmsFitted: kinds.lettings ? yesNoValue(draft.alarms) : null,
    licenceHeld: kinds.lettings ? draft.licence : null,
    mortgageConsentToLet: kinds.lettings ? draft.mortgageConsent : null,
    leaseSublet: kinds.lettings ? draft.leaseSublet : null,
    residence: kinds.lettings ? draft.residence : null,
  }
  return { answers, issues }
}

function failureMessage(error: Error): string {
  const failure = describeFailure(error)
  if (failure.state === "inactive")
    return "This page is no longer active, so we couldn't save your answers."
  if (failure.state === "precondition") return failure.message
  return "We couldn't send your answers. Please try again."
}

export interface PackQuestionnaireProps {
  token: PublicToken
  valuationType: ValuationType
  knownIssues: string
  onKnownIssuesChange: (value: string) => void
  knownIssuesRef: React.Ref<HTMLTextAreaElement>
  branchPhone: string | null
  branchEmail: string | null
}

export function PackQuestionnaire({
  token,
  valuationType,
  knownIssues,
  onKnownIssuesChange,
  knownIssuesRef,
  branchPhone,
  branchEmail,
}: PackQuestionnaireProps): React.ReactElement {
  const kinds = kindsOf(valuationType)
  const idPrefix = useId()
  const ids: FieldIds = {
    hopedFigure: `${idPrefix}-hoped`,
    leaseYears: `${idPrefix}-lease`,
    worksYear: (rowId) => `${idPrefix}-works-${rowId}-year`,
  }
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [issues, setIssues] = useState<ReadonlyMap<string, FieldIssue>>(new Map())
  const [otherDocument, setOtherDocument] = useState("")
  const [schemaRejected, setSchemaRejected] = useState(false)
  const nextRowId = useRef(0)
  const submit = useSubmitQuestionnaire(token)

  function update<Key extends keyof Draft>(key: Key, value: Draft[Key]): void {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function clearIssue(key: string): void {
    if (!issues.has(key)) return
    setIssues((current) => {
      const next = new Map(current)
      next.delete(key)
      return next
    })
  }

  function updateRow(rowId: number, patch: Partial<Omit<WorksRow, "id">>): void {
    setDraft((current) => ({
      ...current,
      works: current.works.map((row) => (row.id === rowId ? { ...row, ...patch } : row)),
    }))
  }

  function addRow(): void {
    nextRowId.current += 1
    const row: WorksRow = { id: nextRowId.current, item: "", year: "", guaranteeHeld: false }
    setDraft((current) => ({ ...current, works: [...current.works, row] }))
  }

  function removeRow(rowId: number): void {
    clearIssue(`works-${rowId}`)
    setDraft((current) => ({ ...current, works: current.works.filter((row) => row.id !== rowId) }))
  }

  function toggleDocument(name: string, checked: boolean): void {
    setDraft((current) => ({
      ...current,
      documents: checked
        ? [...current.documents.filter((item) => item !== name), name]
        : current.documents.filter((item) => item !== name),
    }))
  }

  function addOtherDocument(): void {
    const name = otherDocument.trim()
    if (name.length === 0 || draft.documents.length >= OWNER_FORM.documentsMax) return
    toggleDocument(name, true)
    setOtherDocument("")
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setSchemaRejected(false)
    const result = buildAnswers(draft, knownIssues, kinds, ids, new Date().getFullYear())
    setIssues(result.issues)
    const firstIssue = result.issues.values().next()
    if (!firstIssue.done) {
      document.getElementById(firstIssue.value.fieldId)?.focus()
      return
    }
    const decoded = Schema.decodeOption(OwnerQuestionnaire)(result.answers)
    if (Option.isNone(decoded)) {
      setSchemaRejected(true)
      return
    }
    submit.mutate({ answers: decoded.value, documentNames: [...draft.documents] })
  }

  const suggested = suggestedDocuments(kinds)
  const customDocuments = draft.documents.filter((name) => !suggested.includes(name))
  const showLease = draft.tenure !== null && LEASEHOLD_TENURES.has(draft.tenure)
  const hopedIssue = issues.get("hopedFigure")
  const leaseIssue = issues.get("leaseYears")
  const hopedLabel =
    valuationType === "sales"
      ? "Price you hope to achieve"
      : valuationType === "lettings"
        ? "Monthly rent you hope to achieve"
        : "Price or monthly rent you hope to achieve"

  return (
    <form className="flex flex-col gap-8" noValidate onSubmit={handleSubmit}>
      <OwnerSubsection title="About your move">
        <div className="flex flex-col gap-4">
          <OwnerSelect
            label={kinds.sales ? "Reason for moving" : "Reason for letting"}
            onValueChange={(value) => update("moveReason", value)}
            options={moveReasonOptions(kinds)}
            placeholder="Choose a reason"
            value={draft.moveReason}
          />
          <Field>
            <FieldLabel>Ideal timeframe</FieldLabel>
            <Input
              maxLength={OWNER_FORM.shortTextMax}
              onChange={(event) => update("timeframe", event.currentTarget.value)}
              placeholder="For example, within 3 months"
              value={draft.timeframe}
            />
          </Field>
          <Field invalid={hopedIssue !== undefined}>
            <FieldLabel>{hopedLabel}</FieldLabel>
            <Input
              autoComplete="off"
              id={ids.hopedFigure}
              inputMode="decimal"
              maxLength={OWNER_FORM.shortTextMax}
              onChange={(event) => {
                update("hopedFigure", event.currentTarget.value)
                clearIssue("hopedFigure")
              }}
              placeholder="£"
              value={draft.hopedFigure}
            />
            <FieldDescription>Optional. In pounds.</FieldDescription>
            <FieldError match={hopedIssue !== undefined}>{hopedIssue?.message}</FieldError>
          </Field>
          <Field>
            <FieldLabel>Other agents visiting</FieldLabel>
            <Input
              maxLength={OWNER_FORM.shortTextMax}
              onChange={(event) => update("otherAgents", event.currentTarget.value)}
              value={draft.otherAgents}
            />
            <FieldDescription>Optional.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Best times to contact you</FieldLabel>
            <Input
              maxLength={OWNER_FORM.shortTextMax}
              onChange={(event) => update("contactTimes", event.currentTarget.value)}
              placeholder="For example, weekday evenings"
              value={draft.contactTimes}
            />
          </Field>
        </div>
      </OwnerSubsection>

      <OwnerSubsection title="Your home">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            <p className="font-medium text-base/5 sm:text-sm/4">Works done</p>
            {draft.works.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                New kitchen, extension, rewiring, new boiler or similar.
              </p>
            ) : null}
            <ul className="flex flex-col gap-3">
              {draft.works.map((row, index) => {
                const yearIssue = issues.get(`works-${row.id}`)
                return (
                  <li
                    className="flex flex-col gap-3 rounded-xl border bg-background p-3"
                    key={row.id}
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
                      <Field>
                        <FieldLabel>Work {index + 1}</FieldLabel>
                        <Input
                          maxLength={OWNER_FORM.shortTextMax}
                          onChange={(event) =>
                            updateRow(row.id, { item: event.currentTarget.value })
                          }
                          value={row.item}
                        />
                      </Field>
                      <Field invalid={yearIssue !== undefined}>
                        <FieldLabel>Year</FieldLabel>
                        <Input
                          id={ids.worksYear(row.id)}
                          inputMode="numeric"
                          maxLength={4}
                          onChange={(event) => {
                            updateRow(row.id, { year: event.currentTarget.value })
                            clearIssue(`works-${row.id}`)
                          }}
                          value={row.year}
                        />
                        <FieldError match={yearIssue !== undefined}>
                          {yearIssue?.message}
                        </FieldError>
                      </Field>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {kinds.sales ? (
                        <Label>
                          <Checkbox
                            checked={row.guaranteeHeld}
                            onCheckedChange={(checked) =>
                              updateRow(row.id, { guaranteeHeld: checked })
                            }
                          />
                          Guarantee or certificate held
                        </Label>
                      ) : null}
                      <Button
                        className="ms-auto"
                        onClick={() => removeRow(row.id)}
                        size="sm"
                        variant="ghost"
                      >
                        <Trash2Icon aria-hidden="true" />
                        Remove<span className="sr-only"> work {index + 1}</span>
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
            {draft.works.length < OWNER_FORM.improvementsMax ? (
              <div>
                <Button onClick={addRow} size="sm" variant="outline">
                  <PlusIcon aria-hidden="true" />
                  Add works
                </Button>
              </div>
            ) : null}
          </div>
          <Field>
            <FieldLabel>Anything we should know about</FieldLabel>
            <Textarea
              maxLength={OWNER_FORM.longTextMax}
              onChange={(event) => onKnownIssuesChange(event.currentTarget.value)}
              placeholder="Damp, roof repairs, boundary disputes, or anything below that we got wrong"
              ref={knownIssuesRef}
              value={knownIssues}
            />
          </Field>
        </div>
      </OwnerSubsection>

      {kinds.sales ? (
        <OwnerSubsection title={kinds.lettings ? "If you sell" : "Selling"}>
          <div className="flex flex-col gap-4">
            <OwnerChoiceGroup
              columns={2}
              legend="Your next home"
              onValueChange={(value) => update("onwardPosition", value)}
              options={optionsOf<OnwardPosition>(
                ["not_looking", "looking", "offer_accepted", "not_applicable"],
                ONWARD_POSITION_LABEL,
              )}
              value={draft.onwardPosition}
            />
            <OwnerSelect
              label="Tenure"
              onValueChange={(value) => update("tenure", value)}
              options={TENURE_OPTIONS}
              placeholder="Choose tenure"
              value={draft.tenure}
            />
            {showLease ? (
              <Field invalid={leaseIssue !== undefined}>
                <FieldLabel>Years left on the lease</FieldLabel>
                <Input
                  id={ids.leaseYears}
                  inputMode="numeric"
                  maxLength={3}
                  onChange={(event) => {
                    update("leaseYears", event.currentTarget.value)
                    clearIssue("leaseYears")
                  }}
                  value={draft.leaseYears}
                />
                <FieldDescription>If you know it.</FieldDescription>
                <FieldError match={leaseIssue !== undefined}>{leaseIssue?.message}</FieldError>
              </Field>
            ) : null}
          </div>
        </OwnerSubsection>
      ) : null}

      {kinds.lettings ? (
        <OwnerSubsection title={kinds.sales ? "If you let" : "Letting"}>
          <div className="flex flex-col gap-5">
            <OwnerChoiceGroup
              columns={2}
              legend="Who lives there now"
              onValueChange={(value) => update("occupancy", value)}
              options={optionsOf<Occupancy>(
                ["vacant", "owner_occupied", "tenanted"],
                OCCUPANCY_LABEL,
              )}
              value={draft.occupancy}
            />
            <OwnerChoiceGroup
              columns={2}
              legend="Furnishing"
              onValueChange={(value) => update("furnishing", value)}
              options={optionsOf<Furnishing>(
                ["furnished", "part_furnished", "unfurnished", "flexible"],
                FURNISHING_LABEL,
              )}
              value={draft.furnishing}
            />
            <OwnerChoiceGroup
              columns={2}
              legend="Is there a gas supply?"
              onValueChange={(value) => update("gasSupply", value)}
              options={YES_NO_OPTIONS}
              value={draft.gasSupply}
            />
            {draft.gasSupply !== "no" ? (
              <OwnerChoiceGroup
                columns={2}
                legend="Gas safety certificate"
                onValueChange={(value) => update("gasSafety", value)}
                options={CERTIFICATE_OPTIONS}
                value={draft.gasSafety}
              />
            ) : null}
            <OwnerChoiceGroup
              columns={2}
              description="Electrical Installation Condition Report"
              legend="Electrical safety report (EICR)"
              onValueChange={(value) => update("eicr", value)}
              options={CERTIFICATE_OPTIONS}
              value={draft.eicr}
            />
            <OwnerChoiceGroup
              columns={2}
              legend="Energy Performance Certificate (EPC)"
              onValueChange={(value) => update("epc", value)}
              options={CERTIFICATE_OPTIONS}
              value={draft.epc}
            />
            <OwnerChoiceGroup
              columns={2}
              legend="Smoke and carbon monoxide alarms fitted"
              onValueChange={(value) => update("alarms", value)}
              options={YES_NO_OPTIONS}
              value={draft.alarms}
            />
            <OwnerChoiceGroup
              columns={2}
              description="Some councils require a licence to let."
              legend="Landlord licence"
              onValueChange={(value) => update("licence", value)}
              options={CONSENT_OPTIONS}
              value={draft.licence}
            />
            <OwnerChoiceGroup
              columns={2}
              legend="Mortgage lender's consent to let"
              onValueChange={(value) => update("mortgageConsent", value)}
              options={CONSENT_OPTIONS}
              value={draft.mortgageConsent}
            />
            <OwnerChoiceGroup
              columns={2}
              description="For leasehold homes."
              legend="Permission to let under the lease"
              onValueChange={(value) => update("leaseSublet", value)}
              options={CONSENT_OPTIONS}
              value={draft.leaseSublet}
            />
            <OwnerChoiceGroup
              columns={2}
              legend="Where you live"
              onValueChange={(value) => update("residence", value)}
              options={optionsOf<Residence>(["uk", "overseas", "unknown"], RESIDENCE_LABEL)}
              value={draft.residence}
            />
          </div>
        </OwnerSubsection>
      ) : null}

      <OwnerSubsection title="Documents">
        <div className="flex flex-col gap-4">
          <p className="text-muted-foreground text-sm">
            Tick what you have. You can't upload files here yet, so your valuer will collect copies
            at the visit.
          </p>
          <ul className="flex flex-col gap-3">
            {[...suggested, ...customDocuments].map((name) => (
              <li key={name}>
                <Label>
                  <Checkbox
                    checked={draft.documents.includes(name)}
                    onCheckedChange={(checked) => toggleDocument(name, checked)}
                  />
                  {name}
                </Label>
              </li>
            ))}
          </ul>
          {draft.documents.length < OWNER_FORM.documentsMax ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field className="flex-1">
                <FieldLabel>Another document</FieldLabel>
                <Input
                  enterKeyHint="done"
                  maxLength={OWNER_FORM.documentNameMax}
                  onChange={(event) => setOtherDocument(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      addOtherDocument()
                    }
                  }}
                  value={otherDocument}
                />
              </Field>
              <Button onClick={addOtherDocument} variant="outline">
                <PlusIcon aria-hidden="true" />
                Add
              </Button>
            </div>
          ) : null}
        </div>
      </OwnerSubsection>

      <div aria-live="polite" className="flex flex-col gap-3">
        {schemaRejected ? (
          <Alert variant="error">
            <AlertTitle>Some answers are too long</AlertTitle>
            <AlertDescription>Please shorten them and try again.</AlertDescription>
          </Alert>
        ) : null}
        {submit.isError ? (
          <Alert variant="error">
            <AlertTitle>Your answers weren't sent</AlertTitle>
            <AlertDescription>
              {failureMessage(submit.error)}
              <OwnerContact email={branchEmail} phone={branchPhone} />
            </AlertDescription>
          </Alert>
        ) : null}
      </div>

      <div>
        <Button loading={submit.isPending} size="lg" type="submit">
          <SendIcon aria-hidden="true" />
          Send my answers
        </Button>
      </div>
    </form>
  )
}
