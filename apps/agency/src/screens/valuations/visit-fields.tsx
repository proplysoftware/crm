import { PlusIcon, Trash2Icon } from "lucide-react"
import type React from "react"
import { useId, useState } from "react"

import {
  type CertificateFact,
  CertificateStatus,
  Condition,
  type CompetingAgent,
  type Improvement,
  type VisitPromise,
} from "@proply/contracts/appraisal"
import { AppraisalFactField } from "@proply/ui/components/appraisal-fact-field"
import {
  type AppraisalOption,
  AppraisalOptionSelect,
} from "@proply/ui/components/appraisal-option-select"
import { AppraisalPenceInput } from "@proply/ui/components/appraisal-pence-input"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"

import { VALUATION_TEXT } from "./config"
import { formatDate, formatPence, parseIntOrNull, toIsoDate, toPence } from "./format"
import { CERTIFICATE_STATUS_LABELS, CONDITION_LABELS, optionsOf } from "./labels"
import { confirmFact, editFact, type FactValue } from "./visit-model"

export function VisitSection({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardPanel className="flex flex-col gap-5">{children}</CardPanel>
    </Card>
  )
}

export function FactSelectField<T extends string>({
  label,
  fact,
  options,
  onChange,
}: {
  label: string
  fact: FactValue<T>
  options: ReadonlyArray<AppraisalOption<T>>
  onChange: (fact: FactValue<T>) => void
}): React.ReactElement {
  const id = useId()
  return (
    <AppraisalFactField
      canConfirm={fact.value !== null}
      htmlFor={id}
      label={label}
      onConfirm={() => onChange(confirmFact(fact))}
      provenance={fact.provenance}
    >
      <AppraisalOptionSelect
        aria-label={label}
        clearLabel="Not known"
        id={id}
        onValueChange={(value) => onChange(editFact(fact, value))}
        options={options}
        placeholder="Not known"
        size="lg"
        value={fact.value}
      />
    </AppraisalFactField>
  )
}

export function FactNumberField({
  label,
  fact,
  onChange,
  hint,
}: {
  label: string
  fact: FactValue<number>
  onChange: (fact: FactValue<number>) => void
  hint?: React.ReactNode
}): React.ReactElement {
  const id = useId()
  return (
    <AppraisalFactField
      canConfirm={fact.value !== null}
      hint={hint}
      htmlFor={id}
      label={label}
      onConfirm={() => onChange(confirmFact(fact))}
      provenance={fact.provenance}
    >
      <Input
        id={id}
        inputMode="numeric"
        min={0}
        onChange={(event) => onChange(editFact(fact, parseIntOrNull(event.target.value)))}
        size="lg"
        type="number"
        value={fact.value === null ? "" : String(fact.value)}
      />
    </AppraisalFactField>
  )
}

export function FactTextField({
  label,
  fact,
  onChange,
}: {
  label: string
  fact: FactValue<string>
  onChange: (fact: FactValue<string>) => void
}): React.ReactElement {
  const id = useId()
  return (
    <AppraisalFactField
      canConfirm={fact.value !== null}
      htmlFor={id}
      label={label}
      onConfirm={() => onChange(confirmFact(fact))}
      provenance={fact.provenance}
    >
      <Input
        id={id}
        maxLength={VALUATION_TEXT.shortMax}
        onChange={(event) =>
          onChange(editFact(fact, event.target.value.length > 0 ? event.target.value : null))
        }
        size="lg"
        value={fact.value ?? ""}
      />
    </AppraisalFactField>
  )
}

export function FactPenceField<T extends number>({
  label,
  fact,
  onChange,
}: {
  label: string
  fact: FactValue<T>
  onChange: (fact: FactValue<NonNullable<ReturnType<typeof toPence>>>) => void
}): React.ReactElement {
  const id = useId()
  const current: FactValue<NonNullable<ReturnType<typeof toPence>>> = {
    value: toPence(fact.value),
    provenance: fact.provenance,
  }
  return (
    <AppraisalFactField
      canConfirm={fact.value !== null}
      htmlFor={id}
      label={label}
      onConfirm={() => onChange(confirmFact(current))}
      provenance={fact.provenance}
    >
      <AppraisalPenceInput
        id={id}
        onValueChange={(value) => onChange(editFact(current, toPence(value)))}
        size="lg"
        value={fact.value}
      />
    </AppraisalFactField>
  )
}

export function FactBooleanField({
  label,
  fact,
  onChange,
}: {
  label: string
  fact: FactValue<boolean>
  onChange: (fact: FactValue<boolean>) => void
}): React.ReactElement {
  const options = [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ] as const
  const id = useId()
  return (
    <AppraisalFactField
      canConfirm={fact.value !== null}
      htmlFor={id}
      label={label}
      onConfirm={() => onChange(confirmFact(fact))}
      provenance={fact.provenance}
    >
      <AppraisalOptionSelect
        aria-label={label}
        clearLabel="Not known"
        id={id}
        onValueChange={(value) => onChange(editFact(fact, value === null ? null : value === "yes"))}
        options={options}
        placeholder="Not known"
        size="lg"
        value={fact.value === null ? null : fact.value ? "yes" : "no"}
      />
    </AppraisalFactField>
  )
}

export function FactCertificateField({
  label,
  fact,
  onChange,
}: {
  label: string
  fact: FactValue<CertificateFact>
  onChange: (fact: FactValue<CertificateFact>) => void
}): React.ReactElement {
  const id = useId()
  const current = fact.value
  return (
    <AppraisalFactField
      canConfirm={current !== null}
      htmlFor={id}
      label={label}
      onConfirm={() => onChange(confirmFact(fact))}
      provenance={fact.provenance}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <AppraisalOptionSelect
          aria-label={`${label} status`}
          clearLabel="Not known"
          id={id}
          onValueChange={(status) =>
            onChange(
              editFact(
                fact,
                status === null ? null : { status, expiresOn: current?.expiresOn ?? null },
              ),
            )
          }
          options={optionsOf(CERTIFICATE_STATUS_LABELS, CertificateStatus.literals)}
          placeholder="Not known"
          size="lg"
          value={current?.status ?? null}
        />
        <Input
          aria-label={`${label} expiry`}
          disabled={current === null}
          onChange={(event) =>
            onChange(
              editFact(
                fact,
                current === null
                  ? null
                  : { status: current.status, expiresOn: toIsoDate(event.target.value) },
              ),
            )
          }
          size="lg"
          type="date"
          value={current?.expiresOn ?? ""}
        />
      </div>
    </AppraisalFactField>
  )
}

export function OptionalTextField({
  label,
  value,
  onChange,
  long = false,
  placeholder,
}: {
  label: string
  value: string | null
  onChange: (value: string | null) => void
  long?: boolean
  placeholder?: string
}): React.ReactElement {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {long ? (
        <Textarea
          id={id}
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => onChange(event.target.value.length > 0 ? event.target.value : null)}
          placeholder={placeholder}
          value={value ?? ""}
        />
      ) : (
        <Input
          id={id}
          maxLength={VALUATION_TEXT.shortMax}
          onChange={(event) => onChange(event.target.value.length > 0 ? event.target.value : null)}
          placeholder={placeholder}
          size="lg"
          value={value ?? ""}
        />
      )}
    </Field>
  )
}

function RemoveButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}): React.ReactElement {
  return (
    <Button aria-label={label} onClick={onClick} size="icon" type="button" variant="ghost">
      <Trash2Icon />
    </Button>
  )
}

export function ConditionEditor({
  items,
  onChange,
}: {
  items: ReadonlyArray<{ area: string; condition: Condition }>
  onChange: (items: Array<{ area: string; condition: Condition }>) => void
}): React.ReactElement {
  const [area, setArea] = useState("")
  const [condition, setCondition] = useState<Condition>("good")
  return (
    <div className="flex flex-col gap-2">
      <span className="font-medium text-sm">Condition by area</span>
      {items.map((item, index) => (
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-1.5"
          key={`${item.area}-${index}`}
        >
          <span className="min-w-0 flex-1 text-sm">{item.area}</span>
          <AppraisalOptionSelect
            aria-label={`${item.area} condition`}
            className="w-44"
            onValueChange={(value) => {
              if (value)
                onChange(
                  items.map((entry, position) =>
                    position === index ? { ...entry, condition: value } : entry,
                  ),
                )
            }}
            options={optionsOf(CONDITION_LABELS, Condition.literals)}
            value={item.condition}
          />
          <RemoveButton
            label={`Remove ${item.area}`}
            onClick={() => onChange(items.filter((_, position) => position !== index))}
          />
        </div>
      ))}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Area"
          maxLength={VALUATION_TEXT.shortMax}
          onChange={(event) => setArea(event.target.value)}
          placeholder="e.g. Kitchen"
          size="lg"
          value={area}
        />
        <AppraisalOptionSelect
          aria-label="Condition"
          className="sm:w-48"
          onValueChange={(value) => {
            if (value) setCondition(value)
          }}
          options={optionsOf(CONDITION_LABELS, Condition.literals)}
          size="lg"
          value={condition}
        />
        <Button
          disabled={area.trim().length === 0}
          onClick={() => {
            onChange([...items, { area: area.trim(), condition }])
            setArea("")
          }}
          size="lg"
          type="button"
          variant="outline"
        >
          <PlusIcon />
          Add
        </Button>
      </div>
    </div>
  )
}

export function ImprovementsEditor({
  items,
  onChange,
}: {
  items: ReadonlyArray<Improvement>
  onChange: (items: Improvement[]) => void
}): React.ReactElement {
  const [item, setItem] = useState("")
  const [year, setYear] = useState("")
  const [cost, setCost] = useState<number | null>(null)
  const [guarantee, setGuarantee] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <span className="font-medium text-sm">Improvements</span>
      {items.map((entry, index) => (
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-2"
          key={`${entry.item}-${index}`}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">{entry.item}</span>
            <span className="text-muted-foreground text-xs">
              {[
                entry.year ? String(entry.year) : null,
                entry.costPence !== null ? formatPence(entry.costPence) : null,
                entry.guaranteeHeld ? "Guarantee held" : null,
              ]
                .filter((part) => part !== null)
                .join(", ")}
            </span>
          </span>
          <RemoveButton
            label={`Remove ${entry.item}`}
            onClick={() => onChange(items.filter((_, position) => position !== index))}
          />
        </div>
      ))}
      <div className="grid grid-cols-1 gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-2">
        <Input
          aria-label="Improvement"
          className="sm:col-span-2"
          maxLength={VALUATION_TEXT.shortMax}
          onChange={(event) => setItem(event.target.value)}
          placeholder="e.g. New boiler"
          size="lg"
          value={item}
        />
        <Input
          aria-label="Year"
          inputMode="numeric"
          onChange={(event) => setYear(event.target.value)}
          placeholder="Year"
          size="lg"
          type="number"
          value={year}
        />
        <AppraisalPenceInput
          aria-label="Cost"
          onValueChange={setCost}
          placeholder="Cost if known"
          size="lg"
          value={cost}
        />
        <label className="flex items-center justify-between gap-3 sm:col-span-2">
          <span className="text-sm">Guarantee held</span>
          <Switch checked={guarantee} onCheckedChange={setGuarantee} />
        </label>
        <Button
          className="sm:col-span-2"
          disabled={item.trim().length === 0}
          onClick={() => {
            onChange([
              ...items,
              {
                item: item.trim(),
                year: parseIntOrNull(year),
                costPence: toPence(cost),
                guaranteeHeld: guarantee,
              },
            ])
            setItem("")
            setYear("")
            setCost(null)
            setGuarantee(false)
          }}
          size="lg"
          type="button"
          variant="outline"
        >
          <PlusIcon />
          Add improvement
        </Button>
      </div>
    </div>
  )
}

export function CompetingAgentsEditor({
  items,
  onChange,
}: {
  items: ReadonlyArray<CompetingAgent>
  onChange: (items: CompetingAgent[]) => void
}): React.ReactElement {
  const [agency, setAgency] = useState("")
  const [visitOn, setVisitOn] = useState("")
  const [figure, setFigure] = useState<number | null>(null)
  const [fee, setFee] = useState("")
  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 && (
        <p className="text-muted-foreground text-sm">No other agents mentioned.</p>
      )}
      {items.map((entry, index) => (
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-2"
          key={`${entry.agency}-${index}`}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">{entry.agency}</span>
            <span className="text-muted-foreground text-xs">
              {[
                entry.visitOn ? `Visiting ${formatDate(entry.visitOn)}` : null,
                entry.theirFigurePence !== null
                  ? `Figure ${formatPence(entry.theirFigurePence)}`
                  : null,
                entry.theirFee ? `Fee ${entry.theirFee}` : null,
              ]
                .filter((part) => part !== null)
                .join(", ")}
            </span>
          </span>
          <RemoveButton
            label={`Remove ${entry.agency}`}
            onClick={() => onChange(items.filter((_, position) => position !== index))}
          />
        </div>
      ))}
      <div className="grid grid-cols-1 gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-2">
        <Input
          aria-label="Agency"
          className="sm:col-span-2"
          maxLength={VALUATION_TEXT.shortMax}
          onChange={(event) => setAgency(event.target.value)}
          placeholder="Agency name"
          size="lg"
          value={agency}
        />
        <Input
          aria-label="Visit date"
          onChange={(event) => setVisitOn(event.target.value)}
          size="lg"
          type="date"
          value={visitOn}
        />
        <AppraisalPenceInput
          aria-label="Their figure"
          onValueChange={setFigure}
          placeholder="Their figure"
          size="lg"
          value={figure}
        />
        <Input
          aria-label="Their fee"
          className="sm:col-span-2"
          maxLength={VALUATION_TEXT.shortMax}
          onChange={(event) => setFee(event.target.value)}
          placeholder="Their fee, e.g. 1.2% inc VAT"
          size="lg"
          value={fee}
        />
        <Button
          className="sm:col-span-2"
          disabled={agency.trim().length === 0}
          onClick={() => {
            onChange([
              ...items,
              {
                agency: agency.trim(),
                visitOn: toIsoDate(visitOn),
                theirFigurePence: toPence(figure),
                theirFee: fee.trim() || null,
              },
            ])
            setAgency("")
            setVisitOn("")
            setFigure(null)
            setFee("")
          }}
          size="lg"
          type="button"
          variant="outline"
        >
          <PlusIcon />
          Add agent
        </Button>
      </div>
    </div>
  )
}

export function PromisesEditor({
  items,
  onChange,
}: {
  items: ReadonlyArray<VisitPromise>
  onChange: (items: VisitPromise[]) => void
}): React.ReactElement {
  const [text, setText] = useState("")
  const [dueOn, setDueOn] = useState("")
  return (
    <div className="flex flex-col gap-2">
      <span className="font-medium text-sm">Promises made</span>
      {items.map((entry, index) => (
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-2"
          key={`${entry.text}-${index}`}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">{entry.text}</span>
            <span className="text-muted-foreground text-xs">
              {entry.dueOn ? `Due ${formatDate(entry.dueOn)}` : "No due date"}
              {entry.taskId ? ", task created" : ""}
            </span>
          </span>
          <RemoveButton
            label={`Remove ${entry.text}`}
            onClick={() => onChange(items.filter((_, position) => position !== index))}
          />
        </div>
      ))}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Promise"
          maxLength={VALUATION_TEXT.shortMax}
          onChange={(event) => setText(event.target.value)}
          placeholder="e.g. Send proposal by Friday"
          size="lg"
          value={text}
        />
        <Input
          aria-label="Due date"
          className="sm:w-44"
          onChange={(event) => setDueOn(event.target.value)}
          size="lg"
          type="date"
          value={dueOn}
        />
        <Button
          disabled={text.trim().length === 0}
          onClick={() => {
            onChange([...items, { text: text.trim(), dueOn: toIsoDate(dueOn), taskId: null }])
            setText("")
            setDueOn("")
          }}
          size="lg"
          type="button"
          variant="outline"
        >
          <PlusIcon />
          Add
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Promises with a due date become tasks when saved.
      </p>
    </div>
  )
}
