"use client"

import { useState, type ReactNode } from "react"
import { EpcBand, MeesExemptionType } from "@proply/contracts/appraisal"
import type { ProgrammeDefinition } from "@proply/contracts/compliance"
import { AppraisalOptionSelect } from "./appraisal-option-select"
import { Button } from "./button"
import { Checkbox } from "./checkbox"
import { Input, type InputProps } from "./input"
import { Label } from "./label"
import { Textarea } from "./textarea"

export const humanise = (key: string) =>
  key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ")
export const choices = (list: readonly string[]) =>
  list.map((value) => ({ value, label: humanise(value) }))
type Option = { value: string; label: string }
type People = readonly { id: string; name: string }[]
export const peopleChoices = (people: People) =>
  people.map((person) => ({ value: person.id, label: person.name }))

interface SelectProps {
  label: string
  name: string
  options: readonly Option[]
  initial?: string | null
  placeholder?: string
  optional?: boolean
  onSelect?: (key: string) => void
}
export function ComplianceSelect({
  label,
  name,
  options,
  initial,
  placeholder,
  optional,
  onSelect,
}: SelectProps) {
  const [key, setKey] = useState(initial ?? null)
  const value = options.find((o) => o.value === key)?.value ?? null
  return (
    <div className="grid min-w-0 gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <AppraisalOptionSelect
        aria-label={label}
        options={options}
        value={value}
        onValueChange={(v) => {
          setKey(v)
          onSelect?.(v ?? "")
        }}
        placeholder={placeholder ?? "Choose"}
        clearLabel={optional ? "Clear" : undefined}
      />
      <input type="hidden" name={name} value={value ?? ""} />
    </div>
  )
}

export function ComplianceField({ label, ...props }: InputProps & { label: string }) {
  return (
    <Label className="grid min-w-0 gap-1.5">
      {label}
      <Input nativeInput required {...props} />
    </Label>
  )
}

export function ComplianceNote({
  label = "Notes",
  name = "note",
  optional = false,
}: {
  label?: string
  name?: string
  optional?: boolean
}) {
  return (
    <Label className="col-span-full grid gap-1.5">
      {label}
      <Textarea name={name} maxLength={2000} required={!optional} />
    </Label>
  )
}

export function ComplianceFile({ label = "Report" }: { label?: string }) {
  return (
    <div className="col-span-full grid gap-1">
      <ComplianceField
        label={label}
        name="file"
        type="file"
        accept="application/pdf,image/png,image/jpeg"
      />
      <span className="text-xs text-muted-foreground">PDF, JPEG or PNG up to 30 MB</span>
    </div>
  )
}

interface FormProps {
  title: string
  onSubmit: (form: FormData) => void
  pending: boolean
  children?: ReactNode
  submit: string
  alternate?: string
  danger?: boolean
  action?: string
}
export function ComplianceForm({
  title,
  onSubmit,
  pending,
  children,
  submit,
  alternate,
  danger,
  action,
}: FormProps) {
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!pending)
          onSubmit(
            new FormData(
              event.currentTarget,
              event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null,
            ),
          )
      }}
    >
      <h3 className="font-semibold">{title}</h3>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">{children}</div>
      <div className="flex flex-wrap justify-end gap-2">
        {alternate && (
          <Button
            name="decision"
            value="reject"
            type="submit"
            disabled={pending}
            variant="destructive-outline"
          >
            {alternate}
          </Button>
        )}
        <Button
          name="decision"
          value={action ?? "approve"}
          type="submit"
          disabled={pending}
          variant={danger ? "destructive" : "default"}
        >
          {submit}
        </Button>
      </div>
    </form>
  )
}

interface InspectionProps {
  linked?: boolean
  definition: ProgrammeDefinition
  suppliers?: People
  contractorId?: string | null
  owners?: People
}
export function InspectionFields({
  definition: d,
  linked,
  suppliers,
  contractorId,
  owners,
}: InspectionProps) {
  const [exemption, setExemption] = useState("")
  return (
    <>
      <ComplianceField label="Inspection or issue date" name="inspectionDate" type="date" />
      {d.certificateType !== "gas_safety_cp12" && (
        <ComplianceField
          label={d.licensing ? "Licence expiry" : "Earlier next check (optional)"}
          name="recommendedDate"
          required={d.licensing}
          type="date"
        />
      )}
      {suppliers && (
        <ComplianceSelect
          label="Contractor"
          name="contractorId"
          initial={contractorId}
          optional
          options={peopleChoices(suppliers)}
        />
      )}
      {d.certifications.length > 0 && (
        <>
          <ComplianceSelect
            label="Registration"
            name="registration"
            initial={d.certifications.length === 1 ? d.certifications[0] : null}
            options={choices(d.certifications)}
          />
          <ComplianceField label="Registration number" name="registrationNumber" maxLength={200} />
        </>
      )}
      {d.trade === "gas" && (
        <ComplianceField label="Engineer licence ID" name="engineerId" maxLength={200} />
      )}
      {d.defects.length > 0 && (
        <>
          <fieldset className="col-span-full grid gap-2">
            <legend className="mb-2 font-medium">Findings on the report</legend>
            <div className="flex flex-wrap gap-4">
              {d.defects.map((code) => (
                <Label key={code}>
                  <Checkbox name="defects" value={code} />
                  {humanise(code)}
                </Label>
              ))}
            </div>
          </fieldset>
          <ComplianceField
            label="Earlier remedial deadline (optional)"
            name="remedialBy"
            type="date"
            required={false}
          />
        </>
      )}
      {d.licensing && (
        <>
          <ComplianceField name="authority" label="Local authority" />
          <ComplianceField name="licenceNumber" label="Licence number" />
          <ComplianceField
            name="maxOccupiers"
            label="Occupier limit (optional)"
            type="number"
            min={1}
            required={false}
          />
          <ComplianceField
            name="maxHouseholds"
            label="Household limit (optional)"
            type="number"
            min={1}
            required={false}
          />
          <ComplianceNote label="Licence conditions" name="conditions" optional />
        </>
      )}
      {d.certificateType === "epc" && (
        <>
          <ComplianceField
            label="20-digit certificate number"
            name="certificateNumber"
            inputMode="numeric"
          />
          <ComplianceSelect name="band" label="EPC band" options={choices(EpcBand.literals)} />
          <ComplianceField
            label="Energy score"
            name="currentRating"
            type="number"
            min={1}
            max={100}
          />
          <ComplianceField
            label="Potential score (optional)"
            name="potentialRating"
            type="number"
            min={1}
            max={100}
            required={false}
          />
          {owners && (
            <ComplianceSelect
              name="exemptionType"
              label="PRS exemption (optional)"
              onSelect={setExemption}
              optional
              options={choices(
                MeesExemptionType.literals.filter((v) => v !== "listed_building_exempt"),
              )}
            />
          )}
          {owners && exemption && (
            <>
              <ComplianceSelect
                name="ownerPartyId"
                label="Registered landlord"
                options={peopleChoices(owners)}
              />
              <ComplianceField name="registerRef" label="PRS register reference" />
              <ComplianceField name="registeredOn" label="Registered on" type="date" />
              <ComplianceField name="expiresOn" label="Exemption expires" type="date" />
            </>
          )}
        </>
      )}
      <ComplianceNote label="Report notes (optional)" name="notes" optional />
      {linked ? (
        <p className="col-span-full">
          The attached Maintenance report will be sent for review with these details.
        </p>
      ) : (
        <ComplianceFile />
      )}
    </>
  )
}
