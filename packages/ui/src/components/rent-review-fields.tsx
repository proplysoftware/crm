"use client"

import { AppraisalOptionSelect } from "./appraisal-option-select"
import { Checkbox } from "./checkbox"
import { Field, FieldLabel } from "./field"
import { Input, type InputProps } from "./input"

export function ReviewField({
  label,
  required = true,
  ...props
}: InputProps & { label: string; name: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={props.name}>{label}</FieldLabel>
      <Input id={props.name} nativeInput required={required} {...props} />
    </Field>
  )
}
export function ReviewCheck({
  name,
  label,
  value,
  required = false,
}: {
  name: string
  label: string
  value?: string
  required?: boolean
}) {
  return (
    <Field>
      <FieldLabel>
        <Checkbox name={name} required={required} value={value ?? "yes"} />
        {label}
      </FieldLabel>
    </Field>
  )
}
type Choice = "approve" | "revise" | "decline"
export function ReviewDecisionFields({
  value,
  onChange,
  amount,
  date,
}: {
  value: Choice | null
  onChange: (value: Choice | null) => void
  amount: string
  date: string
}) {
  return (
    <>
      <AppraisalOptionSelect<Choice>
        aria-label="Landlord decision"
        value={value}
        onValueChange={onChange}
        placeholder="Choose a decision"
        options={[
          { value: "approve", label: "Approve this proposal" },
          { value: "revise", label: "Request changes" },
          { value: "decline", label: "Decline" },
        ]}
      />
      {value === "revise" && (
        <>
          <ReviewField
            label="Suggested rent (£)"
            name="rent"
            inputMode="decimal"
            defaultValue={amount}
          />
          <ReviewField
            label="Suggested start"
            name="effectiveDate"
            type="date"
            defaultValue={date}
          />
        </>
      )}
      {value === "decline" && (
        <ReviewField
          name="deferUntil"
          label="Review again on (optional)"
          type="date"
          required={false}
        />
      )}
      {(value === "revise" || value === "decline") && <ReviewField name="reason" label="Reason" />}
    </>
  )
}
