import type { ApprovalRule, BranchId, BranchSettings } from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { SaveIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import type { ActionDialogError } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Skeleton } from "@proply/ui/components/skeleton"
import { Switch } from "@proply/ui/components/switch"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { FORM_LIMITS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { APPROVAL_RULE_LABELS, labelOptions } from "../instructions/shared/labels"
import { parseOptionalPercent } from "../instructions/shared/parse"
import { useStaffAccess } from "../instructions/shared/queries"
import { SETTINGS_PAGE_CLASS } from "./layout"

function branchSettingsKey(branchId: BranchId) {
  return ["branchSettings", branchId] as const
}

export function BranchSettingsScreen() {
  const { workspace } = useStaffAccess()
  const branches = workspace?.branches ?? []
  const [selected, setSelected] = useState<string | null>(null)
  const branch = branches.find((item) => item.id === selected) ?? branches[0] ?? null

  return (
    <div className={SETTINGS_PAGE_CLASS}>
      <PageHeader
        actions={
          branches.length > 1 && branch ? (
            <SelectField
              className="w-48"
              hideLabel
              label="Branch"
              onValueChange={setSelected}
              options={branches.map((item) => ({ value: item.id, label: item.name }))}
              size="sm"
              value={branch.id}
            />
          ) : undefined
        }
        description="Pack sending, proposal approval and safety rules for each branch."
        title="Branch rules"
      />
      {branch ? (
        <BranchSettingsLoader branchId={branch.id} key={branch.id} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  )
}

function BranchSettingsLoader({ branchId }: { branchId: BranchId }) {
  const settings = useQuery({
    queryKey: branchSettingsKey(branchId),
    queryFn: () => rpc.agency((client) => client.SettingsGetBranch({ branchId })),
  })
  if (settings.isPending) return <Skeleton className="h-96 w-full" />
  if (settings.isError) {
    const error = describeError(settings.error)
    return (
      <ErrorAlert
        message={error.message}
        onRetry={() => void settings.refetch()}
        title={error.title}
      />
    )
  }
  return <BranchSettingsForm initial={settings.data} />
}

interface Draft {
  autoSendPreValuationPack: boolean
  proposalApproval: ApprovalRule
  allowSelfApproval: boolean
  loneWorkerChecksEnabled: boolean
  manualAmlFourEyes: boolean
  minimumSalesFeePercent: string
  minimumLettingsFeePercent: string
  senderName: string
  replyToEmail: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function toDraft(settings: BranchSettings): Draft {
  return {
    autoSendPreValuationPack: settings.autoSendPreValuationPack,
    proposalApproval: settings.proposalApproval,
    allowSelfApproval: settings.allowSelfApproval,
    loneWorkerChecksEnabled: settings.loneWorkerChecksEnabled,
    manualAmlFourEyes: settings.manualAmlFourEyes,
    minimumSalesFeePercent:
      settings.minimumSalesFeePercent === null ? "" : String(settings.minimumSalesFeePercent),
    minimumLettingsFeePercent:
      settings.minimumLettingsFeePercent === null ? "" : String(settings.minimumLettingsFeePercent),
    senderName: settings.senderName ?? "",
    replyToEmail: settings.replyToEmail ?? "",
  }
}

function SwitchRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Field className="flex-row items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        <FieldLabel>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </Field>
  )
}

function BranchSettingsForm({ initial }: { initial: BranchSettings }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial))
  const [invalid, setInvalid] = useState<string | null>(null)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const save = useMutation({
    mutationFn: (settings: BranchSettings) =>
      rpc.agency((client) => client.SettingsUpdateBranch({ settings })),
    onSuccess: (next) => {
      queryClient.setQueryData(branchSettingsKey(next.branchId), next)
      toastManager.add({ title: "Branch rules saved", type: "success" })
    },
  })

  const submit = () => {
    const salesFee = parseOptionalPercent(draft.minimumSalesFeePercent)
    const lettingsFee = parseOptionalPercent(draft.minimumLettingsFeePercent)
    if (!salesFee.ok || !lettingsFee.ok) {
      setInvalid("Minimum fees must be percentages between 0 and 100.")
      return
    }
    const replyTo = draft.replyToEmail.trim()
    if (replyTo && !EMAIL_PATTERN.test(replyTo)) {
      setInvalid("Enter a valid reply-to email or leave it blank.")
      return
    }
    setInvalid(null)
    save.mutate({
      branchId: initial.branchId,
      autoSendPreValuationPack: draft.autoSendPreValuationPack,
      proposalApproval: draft.proposalApproval,
      allowSelfApproval: draft.allowSelfApproval,
      loneWorkerChecksEnabled: draft.loneWorkerChecksEnabled,
      manualAmlFourEyes: draft.manualAmlFourEyes,
      minimumSalesFeePercent: salesFee.value,
      minimumLettingsFeePercent: lettingsFee.value,
      senderName: draft.senderName.trim() || null,
      replyToEmail: replyTo || null,
    })
  }

  const error: ActionDialogError | null = invalid
    ? { title: invalid }
    : save.isError
      ? describeError(save.error)
      : null

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title="Pre-valuation pack">
        <SwitchRow
          checked={draft.autoSendPreValuationPack}
          description="Send the pack automatically when a visit is confirmed."
          label="Send packs automatically"
          onChange={(value) => set("autoSendPreValuationPack", value)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Sender name</FieldLabel>
            <Input
              maxLength={FORM_LIMITS.shortText}
              onChange={(event) => set("senderName", event.target.value)}
              placeholder="Uses the brand name when blank"
              value={draft.senderName}
            />
          </Field>
          <Field>
            <FieldLabel>Reply-to email</FieldLabel>
            <Input
              onChange={(event) => set("replyToEmail", event.target.value)}
              type="email"
              value={draft.replyToEmail}
            />
          </Field>
        </div>
      </SettingsSection>

      <SettingsSection title="Proposal approval">
        <SelectField
          description="A risk is a figure well above the evidence, too few comparables, or a fee below the minimum."
          label="Manager approval needed"
          onValueChange={(value) => set("proposalApproval", value)}
          options={labelOptions(APPROVAL_RULE_LABELS, ["on_risk", "always", "off"])}
          value={draft.proposalApproval}
        />
        <SwitchRow
          checked={draft.allowSelfApproval}
          description="Managers may approve proposals they prepared."
          label="Allow self-approval"
          onChange={(value) => set("allowSelfApproval", value)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Minimum sales fee (%)</FieldLabel>
            <Input
              inputMode="decimal"
              onChange={(event) => set("minimumSalesFeePercent", event.target.value)}
              value={draft.minimumSalesFeePercent}
            />
          </Field>
          <Field>
            <FieldLabel>Minimum lettings fee (%)</FieldLabel>
            <Input
              inputMode="decimal"
              onChange={(event) => set("minimumLettingsFeePercent", event.target.value)}
              value={draft.minimumLettingsFeePercent}
            />
          </Field>
        </div>
      </SettingsSection>

      <SettingsSection title="Safety and checks">
        <SwitchRow
          checked={draft.loneWorkerChecksEnabled}
          description="Alert the branch manager when a valuer has not checked out after a visit."
          label="Lone-worker check-out alerts"
          onChange={(value) => set("loneWorkerChecksEnabled", value)}
        />
        <SwitchRow
          checked={draft.manualAmlFourEyes}
          description="A second staff member confirms manually recorded identity checks."
          label="Second check on manual AML"
          onChange={(value) => set("manualAmlFourEyes", value)}
        />
      </SettingsSection>

      {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}

      <div className="flex justify-end">
        <Button loading={save.isPending} onClick={submit}>
          <SaveIcon />
          Save
        </Button>
      </div>
    </div>
  )
}
