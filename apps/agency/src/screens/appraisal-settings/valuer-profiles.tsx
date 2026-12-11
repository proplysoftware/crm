import type { StaffMember, ValuerProfile } from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { SaveIcon } from "lucide-react"
import { useState } from "react"

import { Avatar, AvatarFallback, AvatarImage } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import type { ActionDialogError } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { Skeleton } from "@proply/ui/components/skeleton"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import { cn } from "@proply/ui/lib/utils"

import { rpc } from "../../lib/rpc"
import { FORM_LIMITS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { initialsOf } from "../instructions/shared/format"
import { parseOptionalInt, splitList } from "../instructions/shared/parse"
import { useStaffAccess } from "../instructions/shared/queries"
import { SETTINGS_PAGE_CLASS } from "./layout"

const VALUER_PROFILES_KEY = ["valuerProfile"] as const

const ROLE_LABELS: Record<StaffMember["role"], string> = {
  admin: "Admin",
  manager: "Manager",
  negotiator: "Negotiator",
  valuer: "Valuer",
  accounts: "Accounts",
  property_manager: "Property manager",
}

function blankProfile(member: StaffMember): ValuerProfile {
  return {
    userId: member.userId,
    displayName: member.name,
    photoUrl: null,
    bio: null,
    qualifications: [],
    languages: [],
    yearsInArea: null,
    areasCovered: [],
  }
}

export function ValuerProfilesScreen() {
  const { workspace } = useStaffAccess()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const profiles = useQuery({
    queryKey: VALUER_PROFILES_KEY,
    queryFn: () => rpc.agency((client) => client.SettingsListValuerProfiles({})),
  })

  const staff = (workspace?.staff ?? []).filter((member) => member.role !== "accounts")
  const selected = staff.find((member) => member.userId === selectedId) ?? staff[0] ?? null
  const profileFor = (member: StaffMember) =>
    profiles.data?.find((profile) => profile.userId === member.userId) ?? null

  const loadError = profiles.isError ? describeError(profiles.error) : null

  return (
    <div className={SETTINGS_PAGE_CLASS}>
      <PageHeader
        description="Shown to owners in the pack so they know who is coming."
        title="Valuer profiles"
      />
      {loadError ? (
        <ErrorAlert
          message={loadError.message}
          onRetry={() => void profiles.refetch()}
          title={loadError.title}
        />
      ) : profiles.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
          <ul className="flex flex-col gap-1 self-start rounded-xl border bg-card p-1.5">
            {staff.map((member) => {
              const active = member.userId === selected?.userId
              return (
                <li key={member.userId}>
                  <button
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "bg-accent" : "hover:bg-accent/50",
                    )}
                    onClick={() => setSelectedId(member.userId)}
                    type="button"
                  >
                    <span className="min-w-0 flex-1 truncate">{member.name}</span>
                    {profileFor(member) ? (
                      <Badge size="sm" variant="success">
                        Set
                      </Badge>
                    ) : (
                      <Badge size="sm" variant="outline">
                        {ROLE_LABELS[member.role]}
                      </Badge>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
          {selected ? (
            <ProfileEditor
              initial={profileFor(selected) ?? blankProfile(selected)}
              key={selected.userId}
            />
          ) : (
            <p className="text-muted-foreground text-sm">No staff yet.</p>
          )}
        </div>
      )}
    </div>
  )
}

interface Draft {
  displayName: string
  photoUrl: string
  bio: string
  qualifications: string
  languages: string
  yearsInArea: string
  areasCovered: string
}

function ProfileEditor({ initial }: { initial: ValuerProfile }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft>({
    displayName: initial.displayName,
    photoUrl: initial.photoUrl ?? "",
    bio: initial.bio ?? "",
    qualifications: initial.qualifications.join(", "),
    languages: initial.languages.join(", "),
    yearsInArea: initial.yearsInArea === null ? "" : String(initial.yearsInArea),
    areasCovered: initial.areasCovered.join(", "),
  })
  const [invalid, setInvalid] = useState<string | null>(null)
  const set = (key: keyof Draft, value: string) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const save = useMutation({
    mutationFn: (profile: ValuerProfile) =>
      rpc.agency((client) => client.SettingsSaveValuerProfile({ profile })),
    onSuccess: () => {
      toastManager.add({ title: "Profile saved", type: "success" })
      void queryClient.invalidateQueries({ queryKey: VALUER_PROFILES_KEY })
    },
  })

  const submit = () => {
    const years = parseOptionalInt(draft.yearsInArea)
    const photo = draft.photoUrl.trim()
    if (!draft.displayName.trim()) {
      setInvalid("Add the name owners will see.")
      return
    }
    if (!years.ok) {
      setInvalid("Years in the area must be a whole number.")
      return
    }
    if (photo && !URL.canParse(photo)) {
      setInvalid("The photo must be a full web address.")
      return
    }
    setInvalid(null)
    save.mutate({
      userId: initial.userId,
      displayName: draft.displayName.trim(),
      photoUrl: photo || null,
      bio: draft.bio.trim() || null,
      qualifications: splitList(draft.qualifications),
      languages: splitList(draft.languages),
      yearsInArea: years.value,
      areasCovered: splitList(draft.areasCovered),
    })
  }

  const error: ActionDialogError | null = invalid
    ? { title: invalid }
    : save.isError
      ? describeError(save.error)
      : null

  return (
    <SettingsSection
      footer={
        <Button loading={save.isPending} onClick={submit} size="sm">
          <SaveIcon />
          Save profile
        </Button>
      }
      title={initial.displayName}
    >
      <div className="flex items-center gap-3">
        <Avatar className="size-12">
          {draft.photoUrl.trim() && URL.canParse(draft.photoUrl.trim()) && (
            <AvatarImage alt="" src={draft.photoUrl.trim()} />
          )}
          <AvatarFallback>{initialsOf(draft.displayName || initial.displayName)}</AvatarFallback>
        </Avatar>
        <Field className="flex-1">
          <FieldLabel>Photo address</FieldLabel>
          <Input
            onChange={(event) => set("photoUrl", event.target.value)}
            placeholder="https://"
            type="url"
            value={draft.photoUrl}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Name shown to owners</FieldLabel>
          <Input
            maxLength={FORM_LIMITS.shortText}
            onChange={(event) => set("displayName", event.target.value)}
            value={draft.displayName}
          />
        </Field>
        <Field>
          <FieldLabel>Years in the area</FieldLabel>
          <Input
            inputMode="numeric"
            onChange={(event) => set("yearsInArea", event.target.value)}
            value={draft.yearsInArea}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel>Bio</FieldLabel>
        <Textarea
          maxLength={FORM_LIMITS.longText}
          onChange={(event) => set("bio", event.target.value)}
          rows={4}
          value={draft.bio}
        />
      </Field>
      <Field>
        <FieldLabel>Qualifications</FieldLabel>
        <Input
          onChange={(event) => set("qualifications", event.target.value)}
          placeholder="MNAEA, MARLA"
          value={draft.qualifications}
        />
        <FieldDescription>Separate with commas.</FieldDescription>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Languages</FieldLabel>
          <Input
            onChange={(event) => set("languages", event.target.value)}
            placeholder="English, Polish"
            value={draft.languages}
          />
        </Field>
        <Field>
          <FieldLabel>Areas covered</FieldLabel>
          <Input
            onChange={(event) => set("areasCovered", event.target.value)}
            placeholder="Clifton, Redland"
            value={draft.areasCovered}
          />
        </Field>
      </div>
      {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}
    </SettingsSection>
  )
}
