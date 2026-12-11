"use client"

import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Textarea } from "@proply/ui/components/textarea"

interface Feedback<O, P, C, T> {
  overallRating?: O
  pricePerception?: P
  conditionRating?: C
  positives?: readonly T[]
  objections?: readonly T[]
  applicantComments?: string
}
interface Props<O, P, C, T> {
  options: {
    overallRating: readonly O[]
    pricePerception: readonly P[]
    conditionRating: readonly C[]
    tags: readonly T[]
    limit: number
  }
  value: Feedback<O, P, C, T>
  onChange: (next: Feedback<O, P, C, T>) => void
}
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll("_", " ")
export function ViewingFeedbackFields<
  O extends string,
  P extends string,
  C extends string,
  T extends string,
>({ value, options, onChange }: Props<O, P, C, T>) {
  const rating = (name: "overallRating" | "conditionRating" | "pricePerception", title: string) => (
    <SelectField
      label={title}
      value={value[name] ?? ""}
      options={[
        { value: "", label: "Unrated" },
        ...options[name].map((item) => ({ value: item, label: label(item) })),
      ]}
      onValueChange={(next) => {
        const updated = { ...value }
        if (!next) delete updated[name]
        else {
          onChange({ ...value, [name]: next })
          return
        }
        onChange(updated)
      }}
    />
  )
  const tags = (key: "positives" | "objections", title: string) => (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {title} ({value[key]?.length ?? 0})
      </summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {options.tags.map((t) => (
          <FieldLabel key={t}>
            <Checkbox
              checked={value[key]?.includes(t) ?? false}
              onCheckedChange={(checked) =>
                onChange({
                  ...value,
                  [key]: checked ? [...(value[key] ?? []), t] : value[key]?.filter((x) => x !== t),
                })
              }
            />
            {label(t)}
          </FieldLabel>
        ))}
      </div>
    </details>
  )
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {rating("overallRating", "Overall")}
        {rating("pricePerception", "Price")}
        {rating("conditionRating", "Condition")}
      </div>
      {tags("positives", "What stood out")}
      {tags("objections", "Concerns")}
      <Field>
        <FieldLabel>Comments for the agent</FieldLabel>
        <Textarea
          maxLength={options.limit}
          value={value.applicantComments ?? ""}
          onChange={(event) => onChange({ ...value, applicantComments: event.target.value })}
        />
      </Field>
    </>
  )
}
