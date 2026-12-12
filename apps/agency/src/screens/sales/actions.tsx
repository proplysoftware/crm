import { useState } from "react"
import { Option, Schema } from "effect"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { SalesCommand, SalesError, type SalesRequest } from "@proply/contracts/sales"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import {
  RecordFields,
  type RecordFieldDefinition as RecordField,
} from "@proply/ui/components/record-fields"
import { toastManager } from "@proply/ui/components/toast"
import { rpc } from "../../lib/rpc"
import { label } from "../../data/sales-offers"
import { summariseError } from "../valuations/errors"

export type Fields = readonly RecordField[]
export const field = (
  id: string,
  title: string,
  type: RecordField["type"] = "text",
  initial?: string | null,
  required = false,
): RecordField => ({ id, label: title, type, initial, required })
export const required = (
  id: string,
  title: string,
  type: RecordField["type"] = "text",
  initial?: string | null,
) => field(id, title, type, initial, true)
export const check = (id: string, title: string, initial = false) =>
  field(id, title, "checkbox", String(initial))
export const choice = (
  id: string,
  title: string,
  choices: readonly string[],
  initial?: string | null,
  mandatory = true,
): RecordField => ({
  id,
  label: title,
  options: choices.map((value) => ({ value, label: label(value) })),
  initial,
  required: mandatory,
})
export const change = (values: ReadonlyMap<string, string>, id: string, value: string) =>
  new Map(values).set(id, value)
export const errorFor = (error: unknown) => {
  if (!error) return null
  if (error instanceof SalesError) return { title: error.message, items: error.warnings.map(label) }
  const info = summariseError(error)
  return { title: info.title, message: info.description, items: info.details }
}
const amount = (value: string) => {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return NaN
  const [whole, fraction = ""] = value.split(".")
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}
export const validate = (fields: Fields, values: ReadonlyMap<string, string>) => {
  for (const f of fields) {
    const value = (values.get(f.id) ?? f.initial ?? "").trim()
    if (f.required && (!value || (f.type === "checkbox" && value !== "true")))
      return f.label + " is required."
    if (value && f.type === "amount" && !Number.isSafeInteger(amount(value)))
      return "Enter " + f.label.toLowerCase() + " with up to two decimal places."
    if (value && f.options && !f.options.some((o) => o.value === value))
      return "Choose a valid option for " + f.label.toLowerCase() + "."
  }
  return null
}
export const readFields = (fields: Fields, values: ReadonlyMap<string, string>, clear = false) =>
  Object.fromEntries(
    fields.flatMap<readonly [string, string | number | null | boolean]>((f) => {
      const v = (values.get(f.id) ?? f.initial ?? "").trim()
      if (f.type === "checkbox") return [[f.id, v === "true"] as const]
      if (!v && !clear) return []
      return [[f.id, !v ? null : f.type === "amount" ? amount(v) : v] as const]
    }),
  )
export const parseCommand = Schema.decodeUnknownOption(SalesCommand, { onExcessProperty: "error" })
export function useSaveSale() {
  const client = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (request: SalesRequest) => rpc.sales((c) => c.SalesExecute(request)),
    onSuccess: async (result, { command }) => {
      await Promise.all(
        [["sales"], ["tasks"], ["listings"], ["instructions"]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      )
      toastManager.add({ title: "Saved", type: "success" })
      if (command["_tag"] === "acceptOffer" && result.saleId)
        await navigate({ to: "/sales/property-sales/$saleId", params: { saleId: result.saleId } })
      else if (
        (command["_tag"] === "createOffer" || command["_tag"] === "counterOffer") &&
        result.offerId
      )
        await navigate({ to: "/sales/offers/$offerId", params: { offerId: result.offerId } })
    },
  })
}
interface Action {
  title: string
  description?: string
  tag: SalesCommand["_tag"]
  base?: object
  fields?: Fields
  version?: number
  destructive?: boolean
  nested?: "changes" | "member"
  acknowledge?: boolean
  confirm?: string
}
const override = [
  check("acknowledgeWarnings", "I have reviewed and accept these warnings"),
  field("overrideNote", "Reason for override", "textarea"),
]
export function useSalesActions() {
  const [action, setAction] = useState<(Action & { key: string }) | null>(null)
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map())
  const [problem, setProblem] = useState<string | null>(null)
  const save = useSaveSale()
  const ask = (next: Action) => {
    save.reset()
    setValues(new Map())
    setProblem(null)
    setAction({ ...next, key: crypto.randomUUID() })
  }
  if (!action) return { ask, dialog: null }
  const warning =
    action.acknowledge && save.error instanceof SalesError && save.error.warnings.length > 0
  const fields = action.fields ?? []
  const extra: Fields = [
    ...(warning ? override : []),
    ...(action.confirm ? [required("confirm", action.confirm, "checkbox")] : []),
  ]
  const submit = () => {
    const issue = validate([...fields, ...extra], values)
    if (issue) {
      setProblem(issue)
      return
    }
    const data = readFields(
      fields,
      values,
      action.nested === "changes" ||
        action.tag === "assignSolicitors" ||
        action.tag === "addSolicitor" ||
        action.tag === "counterOffer",
    )
    const parsed = parseCommand({
      _tag: action.tag,
      ...action.base,
      ...(action.nested ? { [action.nested]: data } : data),
      ...(warning ? readFields(override, values) : {}),
    })
    if (Option.isNone(parsed)) {
      setProblem("Check required fields, amounts, email addresses and dates.")
      return
    }
    setProblem(null)
    save.mutate(
      {
        command: parsed.value,
        idempotencyKey: action.key,
        ...(action.version !== undefined ? { expectedVersion: action.version } : {}),
      },
      { onSuccess: () => setAction(null) },
    )
  }
  return {
    ask,
    dialog: (
      <ActionDialog
        key={action.key}
        open
        onOpenChange={(open) => {
          if (!open && !save.isPending) setAction(null)
        }}
        pending={save.isPending}
        destructive={action.destructive}
        title={action.title}
        description={action.description}
        submitLabel={action.title}
        onSubmit={submit}
        error={problem ? { title: problem } : errorFor(save.error)}
      >
        <RecordFields
          fields={[...fields, ...extra]}
          values={values}
          onChange={(id, v) => setValues((previous) => change(previous, id, v))}
        />
      </ActionDialog>
    ),
  }
}
