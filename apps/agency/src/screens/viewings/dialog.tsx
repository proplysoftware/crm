import { useEffect, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Redacted, Schema } from "effect"
import * as V from "@proply/contracts/viewing"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { ViewingFeedbackFields } from "@proply/ui/components/viewing-feedback-fields"
import { TIME } from "../instructions/shared/config"
import { formatDateTime } from "../instructions/shared/format"
import { useStaffAccess } from "../instructions/shared/queries"
import {
  type Command,
  type Flags,
  type Values,
  type Receipt,
  failure,
  initialFlags,
  initialValues,
  label,
  options,
  perform,
  recipientIds,
  titles,
} from "./actions"

interface Props {
  command: Command
  keys: readonly V.KeySummary[]
  onClose: (result?: Receipt) => void
}
export function ViewingActionDialog({ command, keys, onClose }: Props) {
  const { listing, viewing: v, action } = command
  const { workspace } = useStaffAccess()
  const client = useQueryClient()
  const [f, fields] = useState(() => initialValues(command))
  const [b, flags] = useState(() => initialFlags(command))
  const [ratings, setRatings] = useState<V.ApplicantFeedback>(() =>
    Schema.decodeUnknownSync(V.ApplicantFeedback)(v?.feedback ?? {}),
  )
  const [copied, setCopied] = useState(false)
  const save = useMutation({
    mutationFn: () => perform(command, f, b, ratings),
    retry: false,
    gcTime: 0,
    onSuccess: async (result) => {
      if (result.code) return
      await client.invalidateQueries({ queryKey: ["viewing"] })
      if (result.url) return
      toastManager.add({
        type: "success",
        title: result.offerId ? "Offer created" : action === "link" ? "Link revoked" : "Saved",
        ...(result.offerId && { description: result.offerId }),
      })
      onClose(result)
    },
  })
  const code = save.data?.code
  const { reset } = save
  useEffect(() => {
    if (!code) return
    const hide = () => reset()
    const timer = window.setTimeout(hide, TIME.minuteMs)
    window.addEventListener("blur", hide)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("blur", hide)
    }
  }, [code, reset])
  const update = (key: keyof Values, value: string) =>
    fields((prev) => ({ ...prev, [key]: value, ...(key === "role" && { recipient: "" }) }))
  const input = (key: keyof Values, title: string, type = "text") => (
    <Field>
      <FieldLabel>{title}</FieldLabel>
      {type === "textarea" ? (
        <Textarea
          maxLength={V.VIEWING_LIMITS.feedbackChars}
          value={f[key]}
          onChange={(event) => update(key, event.target.value)}
        />
      ) : (
        <Input type={type} value={f[key]} onChange={(event) => update(key, event.target.value)} />
      )}
    </Field>
  )
  const check = (key: keyof Flags, title: string) => (
    <FieldLabel>
      <Checkbox
        checked={b[key]}
        onCheckedChange={(value) => flags((prev) => ({ ...prev, [key]: value }))}
      />
      {title}
    </FieldLabel>
  )
  const select = (
    key: keyof Values,
    title: string,
    values: readonly string[],
    placeholder?: string,
  ) => (
    <SelectField
      label={title}
      value={f[key]}
      options={[...(placeholder ? [{ value: "", label: placeholder }] : []), ...options(values)]}
      onValueChange={(next) => update(key, next)}
    />
  )
  const sale = listing.kind === "sale"
  const creating = action === "book" || action === "add" || action === "next"
  const slot = creating || action === "move"
  const changeAccess = action === "access" || action === "promote"
  const hasAccess =
    action === "move" ||
    action === "defaults" ||
    changeAccess ||
    action === "book" ||
    action === "next"
  const required =
    v?.access.accessMethod === "office_keys" ? "Permission to use keys" : "Tenant will be present"
  const person = (id: string) =>
    v?.recipients.find((p) => p.id === id)?.displayName ?? v?.applicantName ?? id
  const recipient = (id: string) => ({ value: id, label: person(id) })
  const roles =
    v?.status === "attended"
      ? [...(!v.convertedOfferId ? ["feedback"] : []), ...(v.sharedWithOwnerAt ? ["report"] : [])]
      : [
          "applicant",
          ...(v?.access.occupantType === "owner" ? ["owner"] : []),
          ...(v?.tenancyId ? ["tenant"] : []),
        ]
  const notice = action === "notice"
  const showReason =
    notice ||
    ["correct", "lost", "move", "cancel", "alternative", "tenant", "missed"].includes(action)
  const url = save.data?.url
  const destructive =
    (action === "lockbox" && b.removeCode) ||
    ["cancel", "missed", "lost", "refuse"].includes(action) ||
    (action === "link" && b.revoke)
  const terms = (
    <>
      <div className="grid grid-cols-2 gap-3">
        {input("moveIn", "Move-in date", "date")}
        {input("term", "Fixed term in months, if applicable", "number")}
      </div>
      <div className="flex flex-wrap gap-4">
        {check("pets", "Pets")}
        {check("smokers", "Smokers")}
      </div>
    </>
  )
  return (
    <ActionDialog
      open
      title={url ? "Private link" : titles[action]}
      description={[
        command.lead?.displayName ?? v?.applicantName,
        listing.address,
        v && formatDateTime(v.startAt),
      ]
        .filter(Boolean)
        .join(" — ")}
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose()
      }}
      submitLabel={
        url || code
          ? "Done"
          : action === "lockbox"
            ? b.removeCode
              ? "Remove code"
              : "Save code"
            : action === "link"
              ? b.revoke
                ? "Revoke link"
                : "Create link"
              : titles[action]
      }
      onSubmit={() => (url || code ? onClose() : save.mutate())}
      pending={save.isPending}
      destructive={destructive}
      error={save.isError ? failure(save.error) : null}
      className="sm:max-w-xl"
    >
      {code ? (
        <Field>
          <FieldLabel>Private code for this visit</FieldLabel>
          <output className="font-mono text-xl break-all">{Redacted.value(code)}</output>
          <p className="text-sm text-muted-foreground">
            Hides after one minute or when you leave this window.
          </p>
        </Field>
      ) : url ? (
        <>
          <Field>
            <FieldLabel>Share this link only with the selected recipient</FieldLabel>
            <Input value={url} readOnly onFocus={(e) => e.target.select()} />
          </Field>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              void navigator.clipboard.writeText(url).then(
                () => setCopied(true),
                () =>
                  toastManager.add({ type: "error", title: "Select and copy the link manually" }),
              )
            }
          >
            {copied ? "Copied" : "Copy link"}
          </Button>
        </>
      ) : (
        <>
          {!command.lead && (action === "book" || action === "add" || action === "enquiry") && (
            <>
              {input("name", "Applicant name")}
              <div className="grid gap-3 sm:grid-cols-2">
                {input("email", "Email", "email")}
                {input("phone", "Phone", "tel")}
              </div>
              <p className="text-xs text-muted-foreground">
                Give an email or phone number to match an existing contact.
              </p>
              {select(
                "source",
                "Source",
                action === "enquiry" ? ["enquiry", "portal"] : ["direct", "walk_in"],
              )}
              {(f.source === "enquiry" || f.source === "portal") &&
                input("enquiryId", "Enquiry reference")}
              {check("qualify", "Record requirements")}
              {b.qualify && (
                <>
                  {input(
                    "budget",
                    sale ? "Maximum price (£)" : "Maximum rent per advertised period (£)",
                  )}
                  {sale ? (
                    <>
                      {select(
                        "position",
                        "Buying position",
                        [
                          "FTB",
                          "cash",
                          "chain_dependent",
                          "investor",
                          "selling_sstc",
                          "selling_otm",
                        ],
                        "Not recorded",
                      )}
                      {select(
                        "finance",
                        "Financial position",
                        ["cash", "mortgage_dip", "seeking_advice", "proceeds_from_sale"],
                        "Not recorded",
                      )}
                      {input("chain", "Chain status")}
                      {check("ready", "Proof of funds ready")}
                    </>
                  ) : (
                    <>
                      {terms}
                      <div className="grid grid-cols-2 gap-3">
                        {input("adults", "Adults", "number")}
                        {input("children", "Children", "number")}
                      </div>
                      {input("income", "Annual income (£)")}
                      {check("sharers", "Sharers")}
                      {check("ready", "Right to rent documents ready")}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {slot && (
            <>
              {action === "book" && select("mode", "Viewing type", V.ViewingMode.literals)}
              {action === "move" && (
                <ErrorAlert
                  variant="warning"
                  title="The whole visit will move"
                  message="All slots move together. Confirmations and notice must be obtained again."
                />
              )}
              {action === "add" && v && (
                <p className="text-sm">
                  Site visit from {formatDateTime(v.siteStartAt)} to {formatDateTime(v.siteEndAt)}
                </p>
              )}
              {!(action === "add" && v?.viewingMode === "open_house") && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {input("start", "Start (UK time)", "datetime-local")}
                  {input("end", "End (UK time)", "datetime-local")}
                </div>
              )}
              {action === "book" &&
                f.mode === "block_slot" &&
                input("siteEnd", "End of the whole block (UK time)", "datetime-local")}
              {action === "book" &&
                f.mode !== "individual" &&
                input("capacity", "Capacity, if limited", "number")}
              {creating && action !== "add" && (
                <>
                  <SelectField
                    label="Negotiator"
                    value={f.assigned}
                    onValueChange={(next) => update("assigned", next)}
                    options={[
                      { value: "", label: "Assign to me" },
                      ...(workspace?.staff
                        .filter(
                          (s) =>
                            s.branchIds.some((id) => id === listing.branchId) &&
                            s.userId !== workspace.me.userId,
                        )
                        .map((s) => ({ value: s.userId, label: s.name })) ?? []),
                    ]}
                  />
                  {check("provisional", "Provisional hold")}
                </>
              )}
            </>
          )}
          {hasAccess && (
            <>
              {changeAccess && (
                <ErrorAlert
                  title="Verify access for all slots"
                  message="This resets notice and confirmations for the visit."
                  variant="warning"
                />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {select("occupant", "Occupancy", V.Occupancy.literals)}
                {select("method", "Access method", V.AccessMethod.literals)}
              </div>
              {select("arrangements", "Viewing arrangements", V.Arrangements.literals)}
              {f.method === "office_keys" && (
                <SelectField
                  label="Reserved key set"
                  value={f.key}
                  onValueChange={(key) => update("key", key)}
                  options={[
                    { value: "", label: "Choose a set" },
                    ...keys.map((k) => ({
                      label: k.tag + " (" + label(k.status) + ")",
                      value: k.id,
                      disabled: k.status === "lost",
                    })),
                  ]}
                />
              )}
              {f.occupant === "tenants" &&
                input("hours", "Required written notice in hours", "number")}
              {input("instruction", "Access instructions, excluding codes", "textarea")}
            </>
          )}
          {creating && (
            <div className="flex flex-wrap gap-4">
              {check("notifyApplicant", "Notify applicant")}
              {check("notifyOwner", "Notify owner")}
            </div>
          )}
          {(creating || changeAccess) && check("backdated", "Record a past visit")}
          {(action === "follow" || slot) && (
            <>
              {check("follow", "Schedule follow-up")}
              {b.follow && input("days", "Days after viewing", "number")}
            </>
          )}
          {(slot || changeAccess) && (
            <>
              {select(
                "override",
                "Market status override",
                V.OverrideReason.literals,
                "No override",
              )}
              {f.override && input("explanation", "Override details", "textarea")}
              {(b.overlap ||
                (Schema.is(V.ViewingError)(save.error) && save.error.code === "OVERLAP")) &&
                check("overlap", "Proceed despite the conflicts shown")}
            </>
          )}
          {action === "lockbox" && (
            <>
              {check("removeCode", "Remove the stored code for this listing")}
              {!b.removeCode && (
                <Field>
                  <FieldLabel>New lockbox code</FieldLabel>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    maxLength={V.VIEWING_LIMITS.lockboxChars}
                    value={f.lockbox}
                    onChange={(e) => update("lockbox", e.target.value)}
                  />
                  <p className="text-sm text-muted-foreground">
                    This replaces the code for all lockbox visits on this listing. Keep codes out of
                    access instructions.
                  </p>
                </Field>
              )}
            </>
          )}
          {action === "reveal" && (
            <p>Only reveal the code in private. The access log records who opened it and when.</p>
          )}
          {action === "register" && input("tag", "Unique branch key tag")}
          {action === "checkout" &&
            input("expected", "Expected return (UK time)", "datetime-local")}
          {action === "lost" && (
            <ErrorAlert
              variant="warning"
              title="Losing these keys blocks access on affected visits."
            />
          )}
          {action === "cancel" && (
            <>
              {select("by", "Cancelled by", V.CancelledBy.literals)}
              {v?.siteVisitId && (
                <>
                  {select("scope", "Scope", ["single_slot", "all_slots"])}
                  {f.scope === "single_slot" &&
                    v.viewingMode === "block_slot" &&
                    check("keep", "Keep the site visit open")}
                </>
              )}
            </>
          )}
          {notice && v && (
            <>
              <ErrorAlert
                variant="warning"
                title="Verify delivery to every adult occupier"
                message={
                  "Written notice must cover the entire visit. Required notice is " +
                  v.access.occupantNoticeRequiredHours +
                  " hours."
                }
                items={v.affectedOccupierPartyIds.map(person)}
              />
              {select(
                "channel",
                "Method of written delivery",
                ["hand_delivered", "post", "email", "portal", "sms"],
                "Choose a channel",
              )}
            </>
          )}
          {v?.tenancyId && ["tenant", "refuse", "alternative"].includes(action) && (
            <SelectField
              label="Responding tenant"
              options={v.affectedOccupierPartyIds.map(recipient)}
              value={f.partyId}
              onValueChange={(id) => update("partyId", id)}
            />
          )}
          {action === "tenant" && <p className="text-sm">{required}</p>}
          {action === "refuse" && (
            <ErrorAlert title="Refusal blocks access and cancels all slots." variant="warning" />
          )}
          {showReason &&
            input(
              "reason",
              notice
                ? "Delivery evidence"
                : action === "lost"
                  ? "Incident details"
                  : action === "tenant"
                    ? "Evidence of permission"
                    : action === "alternative"
                      ? "Suggested time"
                      : action === "missed"
                        ? "Reason if recorded in advance"
                        : "Reason",
              "textarea",
            )}
          {action === "attend" &&
            v?.viewingMode === "open_house" &&
            !v.applicantConfirmed &&
            check("walkIn", "Applicant has arrived as a walk-in")}
          {action === "feedback" && (
            <>
              {select(
                "outcome",
                "Outcome",
                V.ViewingOutcome.literals.filter((x) => x !== "no_show"),
              )}
              <ViewingFeedbackFields
                options={V.feedbackOptions}
                value={ratings}
                onChange={setRatings}
              />
              {input("privateNotes", "Private notes for staff", "textarea")}
            </>
          )}
          {action === "share" && v?.feedback && (
            <ErrorAlert
              variant="default"
              title="Check the owner report"
              message="Sharing publishes these ratings, topics and the summary below to the owners. This report cannot be edited after sharing."
              items={[
                v.feedback.overallRating,
                v.feedback.pricePerception,
                v.feedback.conditionRating,
                ...(v.feedback.positives ?? []),
                ...(v.feedback.objections ?? []),
              ].flatMap((x) => (x ? [label(x)] : []))}
            />
          )}
          {action === "share" &&
            check(
              "marketing",
              "Include listing totals, price ratings, common concerns and previously shared summaries",
            )}
          {(action === "share" || (action === "feedback" && !v?.sharedWithOwnerAt)) &&
            input("summary", "Summary for the owner", "textarea")}
          {action === "link" && v && (
            <>
              {select("role", "Link purpose", roles)}
              <SelectField
                label="Recipient"
                value={
                  recipientIds(v, f.role).length === 1
                    ? (recipientIds(v, f.role)[0] ?? "")
                    : f.recipient
                }
                options={recipientIds(v, f.role).map(recipient)}
                onValueChange={(next) => update("recipient", next)}
              />
              {check("revoke", "Revoke without replacing")}
              <p className="text-muted-foreground text-xs">
                Creating a link revokes the previous one for this recipient and purpose.
              </p>
            </>
          )}
          {action === "offer" && (
            <>
              {input("amount", sale ? "Offer amount" : "Rent for one advertised period (£)")}
              {sale ? (
                <>
                  {input("currency", "Currency code")}
                  {select("funding", "Funding type", V.FundingType.literals, "Choose funding")}
                  {input("completion", "Proposed completion", "date")}
                </>
              ) : (
                <>
                  {terms}
                  {input("room", "Room reference, if applicable")}
                </>
              )}
              {input("conditions", "Conditions", "textarea")}
            </>
          )}
        </>
      )}
    </ActionDialog>
  )
}
