import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpRightIcon,
  Building2Icon,
  CheckCircle2Icon,
  Edit3Icon,
  FileTextIcon,
  GlobeIcon,
  MailIcon,
  MapPinIcon,
  MessageSquareIcon,
  MessageSquarePlusIcon,
  PhoneIcon,
  PlusIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  UsersIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import {
  type NotificationChannel,
  type NotificationGroup,
  NotificationMatrix,
  type NotificationPrefs,
} from "@proply/ui/components/notification-matrix"
import {
  RecordActivity,
  type RecordActivityEntry,
  RecordOverview,
  RecordPerson,
  type RecordProperty,
} from "@proply/ui/components/record-overview"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import {
  AGENCY_STAFF,
  AML_STATUS_META,
  type AmlStatus,
  type GdprConsents,
  LEAD_SOURCES,
  type LinkedPropertyRef,
  MOVER_POSITIONS,
  PERSON_ROLE_META,
  type PersonRecord,
  type PersonRole,
  RIGHT_TO_RENT_META,
  type RightToRentStatus,
} from "../data/people"
import { INITIAL_PROPERTIES } from "../data/properties"
import { useAgencyWorkflows } from "../state/agency-store"

export interface PersonDetailScreenProps {
  personId: string
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}

type PersonDetailTab = "overview" | "properties" | "compliance" | "activity"
type CommunicationChannel = "Call" | "Email" | "SMS" | "Note"
type VatTreatment = "standard" | "exempt" | "flat_rate"

const PERSON_DETAIL_CONFIG = {
  todayLabel: "09 Dec 2026",
  consentUpdatedLabel: "10 Dec 2026",
  latestUpdatesLimit: 4,
  defaultRtrExpiry: "14 Dec 2027",
} as const

const ALL_PERSON_ROLES: readonly PersonRole[] = [
  "vendor",
  "landlord",
  "buyer",
  "tenant",
  "guarantor",
  "applicant",
] as const

const PERSON_TITLES = ["Mr", "Mrs", "Ms", "Dr", "Mr & Mrs", "Company"] as const

const COMMUNICATION_CHANNELS: readonly CommunicationChannel[] = [
  "Call",
  "Email",
  "SMS",
  "Note",
] as const

const PROPERTY_RELATIONSHIPS = [
  "Vendor",
  "Landlord",
  "Buyer",
  "Current tenant",
  "Guarantor",
  "Shortlisted buyer",
] as const

const VAT_TREATMENT_OPTIONS: readonly { value: VatTreatment; label: string }[] = [
  { value: "standard", label: "Standard UK VAT (20%)" },
  { value: "exempt", label: "Exempt / Residential non-VAT" },
  { value: "flat_rate", label: "Flat Rate Scheme" },
] as const

const CONSENT_CHANNELS: NotificationChannel[] = [
  { id: "email", label: "Email", icon: MailIcon },
  { id: "sms", label: "SMS", icon: MessageSquareIcon },
  { id: "phone", label: "Phone", icon: PhoneIcon },
  { id: "post", label: "Post", icon: FileTextIcon },
]

const CONSENT_GROUPS: NotificationGroup[] = [
  {
    id: "property_marketing",
    label: "Property & Marketing",
    icon: Building2Icon,
    events: [
      {
        id: "property_matches",
        label: "Property match alerts",
        description: "New sales and lettings listings matching saved requirements.",
      },
      {
        id: "price_updates",
        label: "Price drops & new instructions",
        description: "Price reductions and fresh market launches in target postcodes.",
      },
      {
        id: "market_news",
        label: "Local market & newsletter",
        description: "Area insights, valuation reports, and quarterly branch updates.",
      },
    ],
  },
  {
    id: "tenancy_sales_statutory",
    label: "Tenancy, Sales & Statutory",
    icon: ShieldCheckIcon,
    events: [
      {
        id: "transaction_updates",
        label: "Offer, viewing & progression updates",
        description: "Viewing confirmations, offer responses, and progression milestones.",
      },
      {
        id: "statutory_notices",
        label: "Statutory compliance & legal notices",
        description: "Prescribed tenancy documents, safety certificates, and formal notices.",
        locked: {
          email: "Required by UK agency compliance",
          post: "Statutory service fallback",
        },
      },
    ],
  },
]

const EDITABLE_CONSENT_EVENT_IDS = [
  "property_matches",
  "price_updates",
  "market_news",
  "transaction_updates",
] as const

const ALL_CONSENT_EVENT_IDS = [...EDITABLE_CONSENT_EVENT_IDS, "statutory_notices"] as const

function buildConsentDefaults(gdpr: GdprConsents): NotificationPrefs {
  const allowEmail = gdpr.email && !gdpr.doNotEmail
  return {
    property_matches: {
      email: allowEmail,
      sms: gdpr.sms,
      phone: gdpr.phone,
      post: gdpr.post,
    },
    price_updates: {
      email: allowEmail,
      sms: gdpr.sms,
      phone: false,
      post: gdpr.post,
    },
    market_news: {
      email: allowEmail,
      sms: false,
      phone: false,
      post: gdpr.post,
    },
    transaction_updates: {
      email: allowEmail,
      sms: gdpr.sms,
      phone: gdpr.phone,
      post: gdpr.post,
    },
    statutory_notices: {
      email: true,
      sms: gdpr.sms,
      phone: gdpr.phone,
      post: true,
    },
  }
}

function summarizeConsents(gdpr: GdprConsents): string {
  const enabled: string[] = []
  if (gdpr.email && !gdpr.doNotEmail) enabled.push("Email")
  if (gdpr.sms) enabled.push("SMS")
  if (gdpr.phone) enabled.push("Phone")
  if (gdpr.post) enabled.push("Post")
  const channelsSummary = enabled.length > 0 ? enabled.join(", ") : "statutory notices only"
  const suppressionNote = gdpr.doNotEmail ? " (Do Not Email suppression active)" : ""
  return `GDPR & PECR communication preferences saved (${channelsSummary})${suppressionNote}.`
}

function isPersonDetailTab(value: string): value is PersonDetailTab {
  return (
    value === "overview" || value === "properties" || value === "compliance" || value === "activity"
  )
}

function isCommunicationChannel(value: string): value is CommunicationChannel {
  return COMMUNICATION_CHANNELS.some((channel) => channel === value)
}

function isVatTreatment(value: string | null): value is VatTreatment {
  return value !== null && VAT_TREATMENT_OPTIONS.some((option) => option.value === value)
}

function isRightToRentStatus(value: string | null): value is RightToRentStatus {
  return (
    value === "unlimited" ||
    value === "time_limited" ||
    value === "pending" ||
    value === "not_applicable"
  )
}

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => /^[A-Za-z]/.test(part))
  const first = parts[0]?.[0] ?? "P"
  const second = parts[parts.length - 1]?.[0] ?? first
  return `${first}${second}`.toUpperCase()
}

function displayPersonTitle(person: PersonRecord): string {
  return person.title === "Company" ? person.name : `${person.title} ${person.name}`
}

function deriveRoleFromRelationship(relationship: string): PersonRole | null {
  const lower = relationship.toLowerCase()
  if (lower.includes("vendor")) return "vendor"
  if (lower.includes("landlord")) return "landlord"
  if (lower.includes("tenant")) return "tenant"
  if (lower.includes("guarantor")) return "guarantor"
  if (lower.includes("buyer")) return "buyer"
  return null
}

function buildAsideProperties(person: PersonRecord): RecordProperty[] {
  const amlMeta = AML_STATUS_META[person.amlStatus]
  const rtrMeta = RIGHT_TO_RENT_META[person.rightToRentStatus]
  const isLandlord = person.roles.includes("landlord")
  const items: RecordProperty[] = [
    {
      label: "Roles",
      value: (
        <div className="flex flex-wrap items-center gap-1 py-1">
          {person.roles.map((role) => (
            <StatusPill
              key={role}
              label={PERSON_ROLE_META[role].label}
              tone={PERSON_ROLE_META[role].tone}
            />
          ))}
        </div>
      ),
    },
    {
      label: "Status",
      value: (
        <StatusPill
          label={person.status === "archived" ? "Archived" : "In Use"}
          tone={person.status === "archived" ? "neutral" : "success"}
        />
      ),
    },
    {
      label: "AML / ID",
      value: <StatusDot label={amlMeta.label} tone={amlMeta.tone} />,
    },
    {
      label: "Right to Rent",
      value: (
        <StatusDot
          label={
            person.rightToRentExpiry
              ? `${rtrMeta.label} (${person.rightToRentExpiry})`
              : rtrMeta.label
          }
          tone={rtrMeta.tone}
        />
      ),
    },
  ]

  if (isLandlord) {
    items.push({
      label: "HMRC NRL",
      value: (
        <StatusPill
          label={person.nonResidentLandlord ? "Non-Resident (NRL)" : "UK Resident"}
          tone={person.nonResidentLandlord ? "orange" : "neutral"}
        />
      ),
    })
  }

  items.push(
    {
      label: "Negotiator",
      value: (
        <>
          <RecordPerson initials={person.negotiator.initials} tone={person.accentTone} />
          <span className="truncate">{person.negotiator.name}</span>
        </>
      ),
    },
    {
      label: "Branch",
      value: (
        <span className="inline-flex h-6 items-center rounded-md border px-2 text-xs">
          {person.branchName}
        </span>
      ),
    },
    {
      label: "Lead source",
      value: <span className="truncate text-foreground text-xs">{person.leadSource}</span>,
    },
  )

  return items
}

function buildNextUpContent(person: PersonRecord): { heading: string; body: string } {
  if (person.status === "archived") {
    return {
      heading: "Archived contact",
      body: "Retained for statutory UK AML and agency compliance records. Restore to resume active progression.",
    }
  }
  if (person.amlStatus === "refer") {
    return {
      heading: "Enhanced due diligence",
      body: `AML check flagged as Refer. ${person.negotiator.name} must verify certified ID and source of funds.`,
    }
  }
  if (person.amlStatus !== "verified") {
    return {
      heading: "Next up",
      body: `Complete electronic AML / ID verification with ${person.negotiator.name} before formal instruction or offer sign-off.`,
    }
  }
  if (person.roles.includes("tenant") && person.rightToRentStatus === "pending") {
    return {
      heading: "Next up",
      body: "Verify Home Office share code or passport Right to Rent check before tenancy move-in.",
    }
  }
  if (person.roles.includes("landlord") && person.nonResidentLandlord) {
    return {
      heading: "Next up",
      body: "Confirm active HMRC NRL1 exemption certificate on file before quarterly rental remittance.",
    }
  }
  return {
    heading: "Ready to progress",
    body: `Compliance checks complete. ${person.negotiator.name} is managing ongoing updates.`,
  }
}

function buildActivityEntries(person: PersonRecord): RecordActivityEntry[] {
  return person.notes.map((entry) => ({
    id: entry.id,
    who: entry.author,
    initials: deriveInitials(entry.author),
    tone: person.accentTone,
    text: entry.text,
    time: entry.when,
  }))
}

function appendNote(current: PersonRecord, text: string): PersonRecord {
  return {
    ...current,
    notes: [
      {
        id: `pn-${Date.now()}`,
        author: current.negotiator.name,
        text,
        when: "Just now",
      },
      ...current.notes,
    ],
  }
}

function PersonDetailContent({
  person,
  onBack,
  onOpenProperty,
}: {
  person: PersonRecord
  onBack: () => void
  onOpenProperty: (propertyId: string) => void
}): React.ReactElement {
  const { setPeople } = useAgencyWorkflows()
  const [tab, setTab] = useState<PersonDetailTab>("overview")
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [linkPropertyOpen, setLinkPropertyOpen] = useState(false)

  const [editTitle, setEditTitle] = useState(person.title)
  const [editName, setEditName] = useState(person.name)
  const [editCompany, setEditCompany] = useState(person.company ?? "")
  const [editMobile, setEditMobile] = useState(person.mobile)
  const [editEmail, setEditEmail] = useState(person.email)
  const [editAddress, setEditAddress] = useState(person.address)
  const [editPostcode, setEditPostcode] = useState(person.postcode)
  const [editMoverPosition, setEditMoverPosition] = useState(person.moverPosition)
  const [editLeadSource, setEditLeadSource] = useState(person.leadSource)
  const [editNegotiatorName, setEditNegotiatorName] = useState(person.negotiator.name)

  const [linkPropId, setLinkPropId] = useState<string>(INITIAL_PROPERTIES[0]?.id ?? "prop-01")
  const [linkRelationship, setLinkRelationship] = useState<string>(PROPERTY_RELATIONSHIPS[0])

  const [rtrExpiryDraft, setRtrExpiryDraft] = useState<string>(
    person.rightToRentExpiry ?? PERSON_DETAIL_CONFIG.defaultRtrExpiry,
  )
  const [vatTreatment, setVatTreatment] = useState<VatTreatment>(
    person.company ? "standard" : "exempt",
  )

  const [commChannel, setCommChannel] = useState<CommunicationChannel>("Call")
  const [commDraft, setCommDraft] = useState("")
  const [consentPrefs, setConsentPrefs] = useState<NotificationPrefs>(() =>
    buildConsentDefaults(person.gdpr),
  )
  const [matrixRevision, setMatrixRevision] = useState(0)

  const nextUp = buildNextUpContent(person)
  const activity = buildActivityEntries(person)
  const isLandlord = person.roles.includes("landlord")

  function updatePerson(updater: (current: PersonRecord) => PersonRecord): void {
    setPeople((list) => list.map((item) => (item.id === person.id ? updater(item) : item)))
  }

  function handleUpdateAml(nextStatus: AmlStatus, summary: string): void {
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          amlStatus: nextStatus,
          amlCheckedAt: nextStatus === "not_started" ? null : PERSON_DETAIL_CONFIG.todayLabel,
        },
        summary,
      ),
    )
    toastManager.add({
      title: `AML status: ${AML_STATUS_META[nextStatus].label}`,
      description: `${person.name} updated on ${PERSON_DETAIL_CONFIG.todayLabel}.`,
      type: "success",
    })
  }

  function handleRunAmlCheck(): void {
    handleUpdateAml(
      "verified",
      "Electronic AML, PEPs & sanctions check completed and marked Verified.",
    )
  }

  function handleInviteToPortal(): void {
    updatePerson((current) =>
      appendNote(current, `Client portal invitation link sent to ${current.email}.`),
    )
    toastManager.add({
      title: "Portal invite sent",
      description: `Issued secure sign-in link to ${person.email}.`,
      type: "success",
    })
  }

  function handleSaveDetails(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmedName = editName.trim()
    if (!trimmedName) return
    const nextNegotiator =
      AGENCY_STAFF.find((member) => member.name === editNegotiatorName) ?? person.negotiator
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          title: editTitle,
          name: trimmedName,
          initials: deriveInitials(trimmedName),
          company: editCompany.trim() || null,
          mobile: editMobile.trim() || current.mobile,
          email: editEmail.trim() || current.email,
          address: editAddress.trim() || current.address,
          postcode: editPostcode.trim().toUpperCase() || current.postcode,
          moverPosition: editMoverPosition,
          leadSource: editLeadSource,
          negotiator: nextNegotiator,
        },
        "Updated contact identity, address, and negotiator details.",
      ),
    )
    toastManager.add({
      title: "Contact details saved",
      description: `${trimmedName} updated.`,
      type: "success",
    })
    setEditOpen(false)
  }

  function handleConfirmArchiveToggle(): void {
    const nextStatus = person.status === "archived" ? "in_use" : "archived"
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          status: nextStatus,
        },
        nextStatus === "archived"
          ? "Contact moved to archive for statutory retention."
          : "Contact restored to active CRM directory.",
      ),
    )
    toastManager.add({
      title: nextStatus === "archived" ? "Contact archived" : "Contact restored",
      description: person.name,
      type: "success",
    })
  }

  function handleToggleNrl(checked: boolean): void {
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          nonResidentLandlord: checked,
        },
        checked
          ? "Flagged as Non-Resident Landlord (HMRC NRL scheme applies)."
          : "Cleared Non-Resident Landlord flag (UK resident tax status).",
      ),
    )
    toastManager.add({
      title: checked ? "Non-Resident Landlord enabled" : "UK Resident status set",
      description: `Tax treatment updated for ${person.name}.`,
      type: "success",
    })
  }

  function handleToggleRole(role: PersonRole): void {
    const exists = person.roles.includes(role)
    if (exists && person.roles.length === 1) {
      toastManager.add({
        title: "At least one role is required",
        description: "Contacts must retain a primary CRM role.",
        type: "warning",
      })
      return
    }
    const nextRoles = exists
      ? person.roles.filter((item) => item !== role)
      : [...person.roles, role]
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          roles: nextRoles,
        },
        exists
          ? `Removed derived role ${PERSON_ROLE_META[role].label}.`
          : `Added derived role ${PERSON_ROLE_META[role].label}.`,
      ),
    )
    toastManager.add({
      title: exists ? "Role removed" : "Role added",
      description: `${PERSON_ROLE_META[role].label} updated on ${person.name}.`,
      type: "success",
    })
  }

  function handleLinkProperty(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const targetProperty = INITIAL_PROPERTIES.find((item) => item.id === linkPropId)
    if (!targetProperty) return
    const alreadyLinked = person.linkedProperties.some(
      (item) => item.propertyId === targetProperty.id && item.relationship === linkRelationship,
    )
    if (alreadyLinked) {
      toastManager.add({
        title: "Property already linked",
        description: `${targetProperty.displayAddress} is already linked as ${linkRelationship}.`,
        type: "warning",
      })
      return
    }
    const nextLink: LinkedPropertyRef = {
      propertyId: targetProperty.id,
      reference: targetProperty.reference,
      address: targetProperty.displayAddress,
      relationship: linkRelationship,
    }
    const derivedRole = deriveRoleFromRelationship(linkRelationship)
    updatePerson((current) => {
      const nextRoles =
        derivedRole && !current.roles.includes(derivedRole)
          ? [...current.roles, derivedRole]
          : current.roles
      return appendNote(
        {
          ...current,
          roles: nextRoles,
          linkedProperties: [nextLink, ...current.linkedProperties],
        },
        `Linked property ${targetProperty.reference} (${targetProperty.displayAddress}) as ${linkRelationship}.`,
      )
    })
    toastManager.add({
      title: "Property linked",
      description: `${targetProperty.displayAddress} added as ${linkRelationship}.`,
      type: "success",
    })
    setLinkPropertyOpen(false)
  }

  function handleUpdateRightToRent(nextStatus: RightToRentStatus): void {
    const expiry =
      nextStatus === "time_limited"
        ? rtrExpiryDraft.trim() || PERSON_DETAIL_CONFIG.defaultRtrExpiry
        : null
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          rightToRentStatus: nextStatus,
          rightToRentExpiry: expiry,
        },
        expiry
          ? `Right to Rent check updated to ${RIGHT_TO_RENT_META[nextStatus].label} (follow-up due ${expiry}).`
          : `Right to Rent status updated to ${RIGHT_TO_RENT_META[nextStatus].label}.`,
      ),
    )
    toastManager.add({
      title: "Right to Rent updated",
      description: `${RIGHT_TO_RENT_META[nextStatus].label} recorded for ${person.name}.`,
      type: "success",
    })
  }

  function handleToggleDoNotEmail(checked: boolean): void {
    const nextGdpr: GdprConsents = {
      ...person.gdpr,
      doNotEmail: checked,
      email: checked ? false : person.gdpr.email,
      updatedAt: PERSON_DETAIL_CONFIG.consentUpdatedLabel,
    }
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          gdpr: {
            ...current.gdpr,
            doNotEmail: checked,
            email: checked ? false : current.gdpr.email,
            updatedAt: PERSON_DETAIL_CONFIG.consentUpdatedLabel,
          },
        },
        checked
          ? "Enabled Do Not Email suppression; outbound marketing emails blocked."
          : "Lifted Do Not Email suppression; email preferences can now be managed.",
      ),
    )
    setConsentPrefs((current) => {
      const updated: NotificationPrefs = { ...current }
      for (const eventId of EDITABLE_CONSENT_EVENT_IDS) {
        updated[eventId] = {
          ...current[eventId],
          email: checked ? false : Boolean(current[eventId]?.email),
        }
      }
      return updated
    })
    setMatrixRevision((current) => current + 1)
    toastManager.add({
      title: checked ? "Do Not Email suppression enabled" : "Do Not Email suppression cleared",
      description: `Consent audit timestamp updated to ${nextGdpr.updatedAt}.`,
      type: "success",
    })
  }

  async function handleSaveConsentMatrix(nextPrefs: NotificationPrefs): Promise<void> {
    const emailEnabled = EDITABLE_CONSENT_EVENT_IDS.some((id) => Boolean(nextPrefs[id]?.email))
    const smsEnabled = ALL_CONSENT_EVENT_IDS.some((id) => Boolean(nextPrefs[id]?.sms))
    const phoneEnabled = ALL_CONSENT_EVENT_IDS.some((id) => Boolean(nextPrefs[id]?.phone))
    const postEnabled = EDITABLE_CONSENT_EVENT_IDS.some((id) => Boolean(nextPrefs[id]?.post))
    const nextDoNotEmail = emailEnabled ? false : person.gdpr.doNotEmail

    const nextGdpr: GdprConsents = {
      email: emailEnabled,
      sms: smsEnabled,
      phone: phoneEnabled,
      post: postEnabled,
      doNotEmail: nextDoNotEmail,
      updatedAt: PERSON_DETAIL_CONFIG.consentUpdatedLabel,
    }

    setConsentPrefs(nextPrefs)
    updatePerson((current) =>
      appendNote(
        {
          ...current,
          gdpr: nextGdpr,
        },
        summarizeConsents(nextGdpr),
      ),
    )
    toastManager.add({
      title: "Communication preferences saved",
      description: `GDPR & PECR consent timestamp updated to ${PERSON_DETAIL_CONFIG.consentUpdatedLabel}.`,
      type: "success",
    })
  }

  function handleLogCommunication(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const trimmed = commDraft.trim()
    if (!trimmed) return
    updatePerson((current) => appendNote(current, `[${commChannel}] ${trimmed}`))
    setCommDraft("")
    toastManager.add({
      title: `${commChannel} logged`,
      description: `Added to ${person.name} activity timeline.`,
      type: "success",
    })
  }

  return (
    <>
      <RecordOverview
        actions={
          <>
            <Button onClick={handleRunAmlCheck} size="sm">
              <ShieldCheckIcon />
              Run AML Check
            </Button>
            <Button onClick={handleInviteToPortal} size="sm" variant="outline">
              <SendIcon />
              Invite to Portal
            </Button>
            <Button onClick={() => setEditOpen(true)} size="sm" variant="outline">
              <Edit3Icon />
              Edit Details
            </Button>
            <Button
              aria-label={person.status === "archived" ? "Restore contact" : "Archive contact"}
              onClick={() => setArchiveConfirmOpen(true)}
              size="icon-sm"
              variant="outline"
            >
              {person.status === "archived" ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            </Button>
          </>
        }
        activeTab={tab}
        asideFooter={
          <>
            <div className="font-medium text-foreground">{nextUp.heading}</div>
            {nextUp.body}
          </>
        }
        asideHeader={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusDot
              label={person.status === "archived" ? "Archived" : "In Use"}
              tone={person.status === "archived" ? "neutral" : "success"}
            />
            <StatusPill
              label={`AML: ${AML_STATUS_META[person.amlStatus].label}`}
              tone={AML_STATUS_META[person.amlStatus].tone}
            />
          </div>
        }
        back={{
          label: person.status === "archived" ? "Archived contacts" : "People",
          onClick: onBack,
        }}
        badges={
          <>
            {person.roles.map((role) => (
              <StatusPill
                key={role}
                label={PERSON_ROLE_META[role].label}
                tone={PERSON_ROLE_META[role].tone}
              />
            ))}
            <StatusPill
              label={`AML: ${AML_STATUS_META[person.amlStatus].label}`}
              tone={AML_STATUS_META[person.amlStatus].tone}
            />
            {person.nonResidentLandlord && (
              <StatusPill label="Non-Resident Landlord" tone="orange" />
            )}
            <Badge className="font-mono" size="sm" variant="outline">
              {person.reference}
            </Badge>
            <span className="text-muted-foreground text-xs">{person.branchName}</span>
          </>
        }
        onTabChange={(id) => {
          if (isPersonDetailTab(id)) {
            setTab(id)
          }
        }}
        properties={buildAsideProperties(person)}
        summary={`${person.moverPosition}, ${person.address}, ${person.postcode}${person.company && person.company !== person.name ? ` (${person.company})` : ""}`}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "properties", label: "Properties", count: person.linkedProperties.length },
          { id: "compliance", label: "Compliance & GDPR" },
          { id: "activity", label: "Activity", count: person.notes.length },
        ]}
        title={displayPersonTitle(person)}
      >
        {tab === "overview" && (
          <>
            <section className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 sm:grid-cols-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">CRM Roles</span>
                <span className="font-medium text-foreground text-sm tabular-nums">
                  {person.roles.length}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">Linked properties</span>
                <span className="font-medium text-foreground text-sm tabular-nums">
                  {person.linkedProperties.length}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">AML / ID</span>
                <StatusDot
                  label={AML_STATUS_META[person.amlStatus].label}
                  tone={AML_STATUS_META[person.amlStatus].tone}
                />
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">Right to Rent</span>
                <StatusDot
                  label={RIGHT_TO_RENT_META[person.rightToRentStatus].label}
                  tone={RIGHT_TO_RENT_META[person.rightToRentStatus].tone}
                />
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-medium">Identity & Contact</h2>
                <Button onClick={() => setEditOpen(true)} size="xs" variant="outline">
                  <Edit3Icon />
                  Edit
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Telephone / Mobile</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-sm tabular-nums">
                    <PhoneIcon className="size-3.5 text-muted-foreground" />
                    {person.mobile}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Email address</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-sm">
                    <MailIcon className="size-3.5 text-muted-foreground" />
                    {person.email}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">UK Address & Postcode</span>
                  <span className="inline-flex items-center gap-1.5 text-foreground text-sm">
                    <MapPinIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    {person.address}, {person.postcode}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Mover / Buyer Position</span>
                  <span className="inline-flex items-center gap-1.5 text-foreground text-sm">
                    <UserCheckIcon className="size-3.5 text-muted-foreground" />
                    {person.moverPosition}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Company / Entity</span>
                  <span className="text-foreground text-sm">
                    {person.company ?? "Private individual"}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Lead Source</span>
                  <span className="text-foreground text-sm">{person.leadSource}</span>
                </div>
              </div>
            </section>

            {isLandlord && (
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-medium">Landlord Tax & Billing</h2>
                  <Badge size="sm" variant="secondary">
                    HMRC NRL Scheme
                  </Badge>
                </div>
                <div className="flex flex-col gap-4 rounded-xl border bg-card p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-sm">
                        <GlobeIcon className="size-4 text-muted-foreground" />
                        Non-Resident Landlord (HMRC NRL)
                      </span>
                      <span className="text-muted-foreground text-xs">
                        Deduct basic-rate tax at source unless an HMRC NRL1 approval number is held.
                      </span>
                    </div>
                    <Switch
                      aria-label="Non-Resident Landlord"
                      checked={person.nonResidentLandlord}
                      onCheckedChange={handleToggleNrl}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 border-t pt-3.5 sm:grid-cols-2">
                    <Field>
                      <FieldLabel>VAT treatment on management fees</FieldLabel>
                      <Select
                        onValueChange={(value) => {
                          if (isVatTreatment(value)) {
                            setVatTreatment(value)
                            toastManager.add({
                              title: "VAT treatment updated",
                              description:
                                VAT_TREATMENT_OPTIONS.find((item) => item.value === value)?.label ??
                                "",
                              type: "success",
                            })
                          }
                        }}
                        value={vatTreatment}
                      >
                        <SelectTrigger size="sm">
                          <SelectValue>
                            {VAT_TREATMENT_OPTIONS.find((item) => item.value === vatTreatment)
                              ?.label ?? "Standard UK VAT (20%)"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectPopup>
                          {VAT_TREATMENT_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectPopup>
                      </Select>
                    </Field>
                    <div className="flex flex-col justify-center gap-1 rounded-lg bg-muted/50 px-3 py-2 text-xs">
                      <span className="font-medium text-foreground">Remittance status</span>
                      <span className="text-muted-foreground">
                        {person.nonResidentLandlord
                          ? "Overseas landlord withholding verification active"
                          : "UK resident — gross rent remitted net of agency fee"}
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            <RecordActivity
              empty="No communications or notes logged yet."
              entries={activity.slice(0, PERSON_DETAIL_CONFIG.latestUpdatesLimit)}
              title="Latest activity"
            />
          </>
        )}

        {tab === "properties" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <h2 className="font-heading font-semibold text-sm text-foreground">
                    Linked Properties
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Properties owned, rented, guaranteed, or shortlisted by this contact.
                  </p>
                </div>
                <Button onClick={() => setLinkPropertyOpen(true)} size="sm">
                  <PlusIcon />
                  Link property
                </Button>
              </div>

              {person.linkedProperties.length === 0 ? (
                <Empty className="rounded-xl border bg-card py-14">
                  <EmptyMedia variant="icon">
                    <Building2Icon />
                  </EmptyMedia>
                  <EmptyHeader>
                    <EmptyTitle>No linked properties yet</EmptyTitle>
                    <EmptyDescription>
                      Link a sales or lettings property to derive roles and track activity.
                    </EmptyDescription>
                  </EmptyHeader>
                  <Button onClick={() => setLinkPropertyOpen(true)} size="sm">
                    <PlusIcon />
                    Link property
                  </Button>
                </Empty>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {person.linkedProperties.map((prop) => (
                    <button
                      className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3.5 text-left transition-colors hover:bg-accent/60"
                      key={`${prop.propertyId}-${prop.relationship}`}
                      onClick={() => onOpenProperty(prop.propertyId)}
                      type="button"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <Building2Icon className="size-4 text-muted-foreground" />
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate font-medium text-foreground text-sm">
                            {prop.address}
                          </span>
                          <span className="font-mono text-muted-foreground text-xs">
                            {prop.reference}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge size="sm" variant="secondary">
                          {prop.relationship}
                        </Badge>
                        <ArrowUpRightIcon className="size-4 text-muted-foreground" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex flex-col">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Derived CRM Roles
                </h2>
                <p className="text-muted-foreground text-xs">
                  Toggle roles held by this person across sales, lettings, and referencing desks.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 rounded-xl border bg-card p-4">
                {ALL_PERSON_ROLES.map((role) => {
                  const active = person.roles.includes(role)
                  return (
                    <Button
                      key={role}
                      onClick={() => handleToggleRole(role)}
                      size="sm"
                      variant={active ? "secondary" : "outline"}
                    >
                      {active ? <CheckCircle2Icon /> : <PlusIcon />}
                      {PERSON_ROLE_META[role].label}
                    </Button>
                  )
                })}
              </div>
            </section>
          </div>
        )}

        {tab === "compliance" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3">
              <h2 className="font-heading font-semibold text-sm text-foreground">
                AML / ID & Right to Rent Desk
              </h2>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {person.amlStatus === "verified" ? (
                          <ShieldCheckIcon className="size-5 text-success" />
                        ) : (
                          <ShieldAlertIcon className="size-5 text-warning" />
                        )}
                        <div className="flex flex-col">
                          <span className="font-medium text-foreground text-sm">
                            Electronic AML & ID Verification
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {person.amlCheckedAt
                              ? `Last checked ${person.amlCheckedAt}`
                              : "No electronic check recorded yet"}
                          </span>
                        </div>
                      </div>
                      <StatusPill
                        label={AML_STATUS_META[person.amlStatus].label}
                        tone={AML_STATUS_META[person.amlStatus].tone}
                      />
                    </div>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      UK Money Laundering Regulations require identity, sanctions, and PEP checks
                      before formal instruction or acceptance of offers.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
                    <Button onClick={handleRunAmlCheck} size="xs">
                      <ShieldCheckIcon />
                      Run AML Check
                    </Button>
                    <Button
                      onClick={() =>
                        handleUpdateAml("verified", "AML & certified ID manually marked Verified.")
                      }
                      size="xs"
                      variant="outline"
                    >
                      Mark Verified
                    </Button>
                    <Button
                      onClick={() =>
                        handleUpdateAml(
                          "refer",
                          "AML escalated to Refer for MLRO enhanced due diligence.",
                        )
                      }
                      size="xs"
                      variant="outline"
                    >
                      Mark Refer
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-4">
                  <div className="flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-col">
                        <span className="font-medium text-foreground text-sm">
                          Right to Rent Check (England)
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {person.rightToRentExpiry
                            ? `Follow-up check due ${person.rightToRentExpiry}`
                            : "No time-limited expiry diarised"}
                        </span>
                      </div>
                      <StatusPill
                        label={RIGHT_TO_RENT_META[person.rightToRentStatus].label}
                        tone={RIGHT_TO_RENT_META[person.rightToRentStatus].tone}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field>
                        <FieldLabel>Right to Rent status</FieldLabel>
                        <Select
                          onValueChange={(value) => {
                            if (isRightToRentStatus(value)) {
                              handleUpdateRightToRent(value)
                            }
                          }}
                          value={person.rightToRentStatus}
                        >
                          <SelectTrigger size="sm">
                            <SelectValue>
                              {RIGHT_TO_RENT_META[person.rightToRentStatus].label}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectPopup>
                            <SelectItem value="unlimited">Unlimited right</SelectItem>
                            <SelectItem value="time_limited">Time-limited</SelectItem>
                            <SelectItem value="pending">Check pending</SelectItem>
                            <SelectItem value="not_applicable">Not applicable</SelectItem>
                          </SelectPopup>
                        </Select>
                      </Field>
                      <Field>
                        <FieldLabel>Time-limited expiry date</FieldLabel>
                        <Input
                          onChange={(event) => setRtrExpiryDraft(event.target.value)}
                          placeholder="14 Dec 2027"
                          size="sm"
                          value={rtrExpiryDraft}
                        />
                      </Field>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
                    <Button
                      onClick={() => handleUpdateRightToRent("unlimited")}
                      size="xs"
                      variant="outline"
                    >
                      Mark Unlimited
                    </Button>
                    <Button
                      onClick={() => handleUpdateRightToRent("time_limited")}
                      size="xs"
                      variant="outline"
                    >
                      Save Time-Limited Check
                    </Button>
                  </div>
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground text-sm">
                      Do Not Email suppression
                    </span>
                    <Badge size="sm" variant={person.gdpr.doNotEmail ? "destructive" : "secondary"}>
                      {person.gdpr.doNotEmail ? "Suppressed" : "Active"}
                    </Badge>
                    <Badge size="sm" variant="outline">
                      Updated {person.gdpr.updatedAt}
                    </Badge>
                  </div>
                  <span className="text-muted-foreground text-xs">
                    {person.gdpr.doNotEmail
                      ? "All non-statutory outbound marketing emails are blocked under UK GDPR and PECR."
                      : "Enable to immediately suppress outbound marketing emails across all alert groups."}
                  </span>
                </div>
                <Switch
                  aria-label="Do Not Email suppression"
                  checked={person.gdpr.doNotEmail}
                  onCheckedChange={handleToggleDoNotEmail}
                />
              </div>

              <NotificationMatrix
                channels={CONSENT_CHANNELS}
                className="max-w-none [&_.grid]:grid-cols-[minmax(0,1fr)_repeat(4,3.25rem)] sm:[&_.grid]:grid-cols-[minmax(0,1fr)_repeat(4,4.75rem)]"
                defaultValue={consentPrefs}
                description="UK GDPR and PECR channel consents across marketing alerts and statutory correspondence."
                groups={CONSENT_GROUPS}
                key={`${person.id}-${matrixRevision}`}
                onSave={handleSaveConsentMatrix}
                quietHours="9 pm – 8 am"
                title="GDPR & Communication Preferences"
              />
            </section>
          </div>
        )}

        {tab === "activity" && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading font-semibold text-sm text-foreground">
                  Log Communication
                </h2>
                <div className="flex flex-wrap items-center gap-1">
                  {COMMUNICATION_CHANNELS.map((channel) => (
                    <Button
                      key={channel}
                      onClick={() => {
                        if (isCommunicationChannel(channel)) {
                          setCommChannel(channel)
                        }
                      }}
                      size="xs"
                      variant={commChannel === channel ? "secondary" : "ghost"}
                    >
                      {channel}
                    </Button>
                  ))}
                </div>
              </div>
              <form className="flex flex-col gap-3" onSubmit={handleLogCommunication}>
                <Textarea
                  onChange={(event) => setCommDraft(event.target.value)}
                  placeholder={`Record ${commChannel.toLowerCase()} summary, viewing instructions, or compliance update...`}
                  value={commDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={commDraft.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Log {commChannel}
                  </Button>
                </div>
              </form>
            </section>

            <RecordActivity
              empty="No activity logged for this contact yet."
              entries={activity}
              title="Full Activity & Communication Feed"
            />
          </div>
        )}
      </RecordOverview>

      <ConfirmDialog
        confirmLabel={person.status === "archived" ? "Restore contact" : "Archive contact"}
        description={
          person.status === "archived"
            ? `Restore ${person.name} back to active contacts across the agency?`
            : `Archive ${person.name}? The contact remains retained under Archived for UK AML compliance.`
        }
        destructive={person.status !== "archived"}
        onConfirm={handleConfirmArchiveToggle}
        onOpenChange={setArchiveConfirmOpen}
        open={archiveConfirmOpen}
        title={person.status === "archived" ? "Restore CRM contact?" : "Archive CRM contact?"}
      />

      <Dialog onOpenChange={setEditOpen} open={editOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Edit person details</DialogTitle>
            <DialogDescription>
              Update identity, UK address, mover position, and assigned negotiator.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveDetails}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Title</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setEditTitle(value)
                    }}
                    value={editTitle}
                  >
                    <SelectTrigger>
                      <SelectValue>{editTitle}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {PERSON_TITLES.map((title) => (
                        <SelectItem key={title} value={title}>
                          {title}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field className="col-span-2">
                  <FieldLabel>Full name or company</FieldLabel>
                  <Input
                    onChange={(event) => setEditName(event.target.value)}
                    required
                    value={editName}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Company (optional)</FieldLabel>
                  <Input
                    onChange={(event) => setEditCompany(event.target.value)}
                    placeholder="Private individual if blank"
                    value={editCompany}
                  />
                </Field>
                <Field>
                  <FieldLabel>Assigned negotiator</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setEditNegotiatorName(value)
                    }}
                    value={editNegotiatorName}
                  >
                    <SelectTrigger>
                      <SelectValue>{editNegotiatorName}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {AGENCY_STAFF.map((member) => (
                        <SelectItem key={member.name} value={member.name}>
                          {member.name}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Mobile / Telephone</FieldLabel>
                  <Input
                    onChange={(event) => setEditMobile(event.target.value)}
                    required
                    value={editMobile}
                  />
                </Field>
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <Input
                    onChange={(event) => setEditEmail(event.target.value)}
                    required
                    type="email"
                    value={editEmail}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field className="col-span-2">
                  <FieldLabel>UK Address</FieldLabel>
                  <Input
                    onChange={(event) => setEditAddress(event.target.value)}
                    value={editAddress}
                  />
                </Field>
                <Field>
                  <FieldLabel>Postcode</FieldLabel>
                  <Input
                    onChange={(event) => setEditPostcode(event.target.value)}
                    value={editPostcode}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Mover / Buyer position</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setEditMoverPosition(value)
                    }}
                    value={editMoverPosition}
                  >
                    <SelectTrigger>
                      <SelectValue>{editMoverPosition}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {MOVER_POSITIONS.map((position) => (
                        <SelectItem key={position} value={position}>
                          {position}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Lead source</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setEditLeadSource(value)
                    }}
                    value={editLeadSource}
                  >
                    <SelectTrigger>
                      <SelectValue>{editLeadSource}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {LEAD_SOURCES.map((source) => (
                        <SelectItem key={source} value={source}>
                          {source}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save changes</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog onOpenChange={setLinkPropertyOpen} open={linkPropertyOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Link property to contact</DialogTitle>
            <DialogDescription>
              Associate a property with {person.name} and derive the matching CRM role.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleLinkProperty}>
            <DialogPanel className="flex flex-col gap-4">
              <Field>
                <FieldLabel>Property</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setLinkPropId(value)
                  }}
                  value={linkPropId}
                >
                  <SelectTrigger>
                    <SelectValue>
                      {INITIAL_PROPERTIES.find((item) => item.id === linkPropId)?.displayAddress ??
                        "Select property"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {INITIAL_PROPERTIES.map((prop) => (
                      <SelectItem key={prop.id} value={prop.id}>
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-muted-foreground text-xs">
                            {prop.reference}
                          </span>
                          <span>{prop.displayAddress}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
              <Field>
                <FieldLabel>Relationship</FieldLabel>
                <Select
                  onValueChange={(value) => {
                    if (value) setLinkRelationship(value)
                  }}
                  value={linkRelationship}
                >
                  <SelectTrigger>
                    <SelectValue>{linkRelationship}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {PROPERTY_RELATIONSHIPS.map((rel) => (
                      <SelectItem key={rel} value={rel}>
                        {rel}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Link property</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

export function PersonDetailScreen({
  personId,
  onBack,
  onOpenProperty,
}: PersonDetailScreenProps): React.ReactElement {
  const { people } = useAgencyWorkflows()
  const person = people.find((item) => item.id === personId) ?? null

  if (!person) {
    return (
      <div className="p-6">
        <Empty className="rounded-2xl border bg-card py-20">
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Person not found</EmptyTitle>
            <EmptyDescription>
              This contact record may have been removed or the link is out of date.
            </EmptyDescription>
          </EmptyHeader>
          <Button onClick={onBack} size="sm">
            Back to People
          </Button>
        </Empty>
      </div>
    )
  }

  return (
    <PersonDetailContent
      key={person.id}
      onBack={onBack}
      onOpenProperty={onOpenProperty}
      person={person}
    />
  )
}
