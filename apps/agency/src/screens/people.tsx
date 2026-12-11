import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpRightIcon,
  Building2Icon,
  EllipsisIcon,
  EyeIcon,
  GlobeIcon,
  MailIcon,
  MessageSquarePlusIcon,
  PhoneIcon,
  PlusIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { ConfirmDialog } from "@proply/ui/components/confirm-dialog"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type SortingState,
} from "@proply/ui/components/data-table"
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
import { Field, FieldLabel } from "@proply/ui/components/field"
import { FilterBar, type FilterTabOption } from "@proply/ui/components/filter-bar"
import { Input } from "@proply/ui/components/input"
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@proply/ui/components/menu"
import { PageHeader } from "@proply/ui/components/page-header"
import {
  RecordDrawer,
  RecordMetaGrid,
  RecordSection,
  RecordTimeline,
} from "@proply/ui/components/record-drawer"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@proply/ui/components/select"
import { StatBand, type StatBandItem } from "@proply/ui/components/stat-band"
import { StatusDot, StatusPill } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"
import {
  AGENCY_STAFF,
  AML_STATUS_META,
  BRANCH_LABELS,
  type BranchId,
  type GdprConsents,
  LEAD_SOURCES,
  MOVER_POSITIONS,
  PERSON_ROLE_META,
  type PersonRecord,
  type PersonRole,
  RIGHT_TO_RENT_META,
} from "../data/people"
import { useAgencyWorkflows } from "../state/agency-store"

export interface PeopleScreenProps {
  branchId: string
  onOpenProperty: (propertyId: string) => void
  onOpenPerson?: (personId: string) => void
}

const REFERENCE_DATE_LABEL = "09 Dec 2026"
const CRM_REF_BASE = 4080
const MAX_VISIBLE_ROLE_PILLS = 2

const PERSON_TITLES = ["Mr", "Mrs", "Ms", "Dr", "Mr & Mrs", "Company"] as const

const PRIMARY_ROLES: readonly PersonRole[] = [
  "vendor",
  "landlord",
  "buyer",
  "tenant",
  "guarantor",
  "applicant",
] as const

const AML_FILTER_OPTIONS = [
  { value: "all", label: "All AML statuses" },
  { value: "verified", label: "Verified" },
  { value: "pending", label: "Pending" },
  { value: "refer", label: "Refer" },
  { value: "not_started", label: "Not started" },
] as const

const GDPR_FIELDS: readonly {
  key: Exclude<keyof GdprConsents, "updatedAt">
  label: string
  hint: string
}[] = [
  { key: "email", label: "Email updates", hint: "Property alerts & progression updates" },
  { key: "sms", label: "SMS notifications", hint: "Viewing reminders & confirmations" },
  { key: "phone", label: "Telephone contact", hint: "Direct negotiator calls" },
  { key: "post", label: "Postal mail", hint: "Printed brochures & statutory notices" },
  { key: "doNotEmail", label: "Do Not Email suppression", hint: "Blocks all marketing emails" },
] as const

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
  const first = parts[0]?.[0] ?? "P"
  const second = parts[parts.length - 1]?.[0] ?? first
  return `${first}${second}`.toUpperCase()
}

function resolveBranchId(branchId: string): BranchId {
  if (branchId === "canary-wharf" || branchId === "kensington") {
    return branchId
  }
  return "mayfair"
}

function buildPeopleColumns(params: {
  onSelect: (id: string) => void
  onOpenFullCase?: (id: string) => void
  onVerifyAml: (person: PersonRecord) => void
  onToggleArchiveRequest: (person: PersonRecord) => void
}): DataTableColumnDef<PersonRecord>[] {
  const { onSelect, onOpenFullCase, onVerifyAml, onToggleArchiveRequest } = params
  return [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Person / Company" />,
      cell: ({ row }) => {
        const person = row.original
        return (
          <div className="flex min-w-56 items-center gap-3">
            <Avatar className="size-8 shrink-0">
              <AvatarFallback className="text-xs font-medium">{person.initials}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <span className="truncate font-medium text-foreground">{person.name}</span>
                <Badge className="font-mono" size="sm" variant="outline">
                  {person.reference}
                </Badge>
              </div>
              <span className="truncate text-muted-foreground text-xs">
                {person.company && person.company !== person.name ? person.company : person.email}
              </span>
            </div>
          </div>
        )
      },
    },
    {
      id: "roles",
      header: "Roles",
      cell: ({ row }) => {
        const person = row.original
        const visibleRoles = person.roles.slice(0, MAX_VISIBLE_ROLE_PILLS)
        const extraCount = person.roles.length - visibleRoles.length
        return (
          <div className="flex flex-wrap items-center gap-1">
            {visibleRoles.map((role) => (
              <StatusPill
                key={role}
                label={PERSON_ROLE_META[role].label}
                tone={PERSON_ROLE_META[role].tone}
              />
            ))}
            {extraCount > 0 && (
              <Badge size="sm" variant="secondary">
                +{extraCount}
              </Badge>
            )}
            {person.nonResidentLandlord && <StatusPill label="NRL" tone="orange" />}
          </div>
        )
      },
    },
    {
      accessorKey: "mobile",
      header: "Contact",
      cell: ({ row }) => {
        const person = row.original
        return (
          <div className="flex flex-col">
            <span className="text-foreground text-sm tabular-nums">{person.mobile}</span>
            <span className="text-muted-foreground text-xs">{person.postcode}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "amlStatus",
      header: ({ column }) => <DataTableColumnHeader column={column} title="AML / ID" />,
      cell: ({ row }) => {
        const person = row.original
        const meta = AML_STATUS_META[person.amlStatus]
        return (
          <div className="flex flex-col">
            <StatusDot label={meta.label} tone={meta.tone} />
            <span className="text-muted-foreground text-[11px]">
              {person.amlCheckedAt ?? "Awaiting check"}
            </span>
          </div>
        )
      },
    },
    {
      id: "properties",
      header: "Linked Properties",
      cell: ({ row }) => {
        const person = row.original
        const primary = person.linkedProperties[0]
        if (!primary) {
          return <span className="text-muted-foreground text-xs">No linked property</span>
        }
        return (
          <div className="flex min-w-44 flex-col">
            <span className="truncate font-medium text-foreground text-xs">{primary.address}</span>
            <span className="text-muted-foreground text-[11px]">
              {primary.relationship}
              {person.linkedProperties.length > 1
                ? ` (+${person.linkedProperties.length - 1} more)`
                : ""}
            </span>
          </div>
        )
      },
    },
    {
      id: "negotiator",
      header: "Negotiator",
      cell: ({ row }) => {
        const person = row.original
        return (
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              <AvatarFallback className="text-[10px]">{person.negotiator.initials}</AvatarFallback>
            </Avatar>
            <div className="flex flex-col">
              <span className="text-foreground text-xs">{person.negotiator.name}</span>
              <span className="text-muted-foreground text-[11px]">{person.branchName}</span>
            </div>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const person = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              aria-label={`Quick peek ${person.name}`}
              onClick={(event) => {
                event.stopPropagation()
                onSelect(person.id)
              }}
              size="icon-sm"
              variant="ghost"
            >
              <EyeIcon />
            </Button>
            <Menu>
              <MenuTrigger
                aria-label={`Actions for ${person.name}`}
                onClick={(event) => event.stopPropagation()}
                render={<Button size="icon-sm" variant="ghost" />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="w-52">
                {onOpenFullCase && (
                  <MenuItem onClick={() => onOpenFullCase(person.id)}>
                    <ArrowUpRightIcon />
                    Open full case
                  </MenuItem>
                )}
                <MenuItem onClick={() => onSelect(person.id)}>
                  <EyeIcon />
                  Quick peek drawer
                </MenuItem>
                {person.amlStatus !== "verified" && (
                  <MenuItem onClick={() => onVerifyAml(person)}>
                    <ShieldCheckIcon />
                    Mark AML verified
                  </MenuItem>
                )}
                <MenuSeparator />
                <MenuItem
                  onClick={() => onToggleArchiveRequest(person)}
                  variant={person.status === "archived" ? "default" : "destructive"}
                >
                  {person.status === "archived" ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                  {person.status === "archived" ? "Restore contact" : "Archive contact"}
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        )
      },
    },
  ]
}

export function PeopleScreen({
  branchId,
  onOpenProperty,
  onOpenPerson,
}: PeopleScreenProps): React.ReactElement {
  const { people, setPeople } = useAgencyWorkflows()
  const [activeTab, setActiveTab] = useState<string>("all")
  const [amlFilter, setAmlFilter] = useState<string>("all")
  const [search, setSearch] = useState("")
  const [sorting, setSorting] = useState<SortingState>([])
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<PersonRecord | null>(null)
  const [noteDraft, setNoteDraft] = useState("")
  const [addOpen, setAddOpen] = useState(false)

  const [newTitle, setNewTitle] = useState<string>("Mr")
  const [newName, setNewName] = useState("")
  const [newCompany, setNewCompany] = useState("")
  const [newRole, setNewRole] = useState<PersonRole>("applicant")
  const [newMobile, setNewMobile] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [newAddress, setNewAddress] = useState("")
  const [newPostcode, setNewPostcode] = useState("")
  const [newLeadSource, setNewLeadSource] = useState<string>(LEAD_SOURCES[0])
  const [newMoverPosition, setNewMoverPosition] = useState<string>(MOVER_POSITIONS[0])
  const [newNegotiatorName, setNewNegotiatorName] = useState<string>(
    AGENCY_STAFF[0]?.name ?? "Charlotte Davies",
  )

  const scopedPeople = useMemo(() => {
    if (branchId === "all") return people
    return people.filter((person) => person.branchId === branchId)
  }, [branchId, people])

  const counts = useMemo(() => {
    const active = scopedPeople.filter((person) => person.status === "in_use")
    return {
      all: active.length,
      vendors: active.filter((person) => person.roles.includes("vendor")).length,
      landlords: active.filter((person) => person.roles.includes("landlord")).length,
      buyers: active.filter((person) => person.roles.includes("buyer")).length,
      tenants: active.filter(
        (person) => person.roles.includes("tenant") || person.roles.includes("guarantor"),
      ).length,
      archived: scopedPeople.filter((person) => person.status === "archived").length,
      landlordsAndVendors: active.filter(
        (person) => person.roles.includes("vendor") || person.roles.includes("landlord"),
      ).length,
      buyersAndTenants: active.filter(
        (person) =>
          person.roles.includes("buyer") ||
          person.roles.includes("tenant") ||
          person.roles.includes("applicant"),
      ).length,
      amlPending: active.filter((person) => person.amlStatus !== "verified").length,
    }
  }, [scopedPeople])

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return scopedPeople.filter((person) => {
      if (activeTab === "archived") {
        if (person.status !== "archived") return false
      } else {
        if (person.status !== "in_use") return false
        if (activeTab === "vendors" && !person.roles.includes("vendor")) return false
        if (activeTab === "landlords" && !person.roles.includes("landlord")) return false
        if (activeTab === "buyers" && !person.roles.includes("buyer")) return false
        if (
          activeTab === "tenants" &&
          !person.roles.includes("tenant") &&
          !person.roles.includes("guarantor")
        ) {
          return false
        }
      }

      if (amlFilter !== "all" && person.amlStatus !== amlFilter) return false

      if (query.length > 0) {
        const propertiesText = person.linkedProperties.map((prop) => prop.address).join(" ")
        const haystack =
          `${person.name} ${person.company ?? ""} ${person.email} ${person.mobile} ${person.postcode} ${person.reference} ${propertiesText}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      return true
    })
  }, [activeTab, amlFilter, scopedPeople, search])

  const selectedPerson = useMemo(
    () => people.find((person) => person.id === selectedPersonId) ?? null,
    [people, selectedPersonId],
  )

  const handleVerifyAml = useCallback(
    (person: PersonRecord) => {
      setPeople((current) =>
        current.map((item) =>
          item.id === person.id
            ? {
                ...item,
                amlStatus: "verified",
                amlCheckedAt: REFERENCE_DATE_LABEL,
                notes: [
                  {
                    id: `pn-${Date.now()}`,
                    author: "Charlotte Davies",
                    text: "AML & electronic ID verification marked as Verified.",
                    when: "Just now",
                  },
                  ...item.notes,
                ],
              }
            : item,
        ),
      )
      toastManager.add({
        title: "AML verification recorded",
        description: `${person.name} marked as Verified on ${REFERENCE_DATE_LABEL}.`,
        type: "success",
      })
    },
    [setPeople],
  )

  const handleConfirmArchiveToggle = () => {
    if (!archiveTarget) return
    const nextStatus = archiveTarget.status === "archived" ? "in_use" : "archived"
    setPeople((current) =>
      current.map((item) =>
        item.id === archiveTarget.id
          ? {
              ...item,
              status: nextStatus,
              notes: [
                {
                  id: `pn-${Date.now()}`,
                  author: "Charlotte Davies",
                  text:
                    nextStatus === "archived"
                      ? "Contact moved to archive."
                      : "Contact restored to active CRM directory.",
                  when: "Just now",
                },
                ...item.notes,
              ],
            }
          : item,
      ),
    )
    toastManager.add({
      title: nextStatus === "archived" ? "Contact archived" : "Contact restored",
      description: archiveTarget.name,
      type: "success",
    })
    setArchiveTarget(null)
  }

  const handleToggleConsent = (
    person: PersonRecord,
    key: Exclude<keyof GdprConsents, "updatedAt">,
    checked: boolean,
  ) => {
    setPeople((current) =>
      current.map((item) => {
        if (item.id !== person.id) return item
        const nextGdpr: GdprConsents = {
          ...item.gdpr,
          [key]: checked,
          ...(key === "doNotEmail" && checked ? { email: false } : {}),
          updatedAt: REFERENCE_DATE_LABEL,
        }
        return { ...item, gdpr: nextGdpr }
      }),
    )
    toastManager.add({
      title: "GDPR preferences updated",
      description: `Consent log updated for ${person.name}.`,
      type: "success",
    })
  }

  const handleAddNote = (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedPerson) return
    const trimmed = noteDraft.trim()
    if (!trimmed) return

    setPeople((current) =>
      current.map((item) =>
        item.id === selectedPerson.id
          ? {
              ...item,
              notes: [
                {
                  id: `pn-${Date.now()}`,
                  author: "Charlotte Davies",
                  text: trimmed,
                  when: "Just now",
                },
                ...item.notes,
              ],
            }
          : item,
      ),
    )
    setNoteDraft("")
    toastManager.add({
      title: "Note logged",
      description: `Added activity note to ${selectedPerson.name}.`,
      type: "success",
    })
  }

  const handleAddPerson = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmedName = newName.trim()
    if (!trimmedName) return

    const duplicate = people.find(
      (item) => item.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    )
    if (duplicate) {
      toastManager.add({
        title: "Possible duplicate contact detected",
        description: `${duplicate.name} (${duplicate.reference}) already exists. New record still created for review.`,
        type: "warning",
      })
    }

    const assignedBranch = resolveBranchId(branchId)
    const negotiator = AGENCY_STAFF.find((member) => member.name === newNegotiatorName) ?? {
      name: "Charlotte Davies",
      initials: "CD",
    }
    const nextRef = `CRM-${CRM_REF_BASE + people.length}`

    const record: PersonRecord = {
      id: `per-new-${Date.now()}`,
      reference: nextRef,
      title: newTitle,
      name: trimmedName,
      initials: deriveInitials(trimmedName),
      company: newCompany.trim() || null,
      roles: [newRole],
      status: "in_use",
      mobile: newMobile.trim() || "07700 900000",
      email: newEmail.trim() || "client@example.co.uk",
      address: newAddress.trim() || "London",
      postcode: newPostcode.trim().toUpperCase() || "W1K 1AA",
      branchId: assignedBranch,
      branchName: BRANCH_LABELS[assignedBranch],
      negotiator,
      leadSource: newLeadSource,
      moverPosition: newMoverPosition,
      amlStatus: "not_started",
      amlCheckedAt: null,
      rightToRentStatus: newRole === "tenant" ? "pending" : "not_applicable",
      rightToRentExpiry: null,
      nonResidentLandlord: false,
      gdpr: {
        email: true,
        sms: true,
        phone: true,
        post: false,
        doNotEmail: false,
        updatedAt: REFERENCE_DATE_LABEL,
      },
      linkedProperties: [],
      notes: [
        {
          id: `pn-create-${Date.now()}`,
          author: negotiator.name,
          text: `Unified CRM record created as ${PERSON_ROLE_META[newRole].label}.`,
          when: "Just now",
        },
      ],
      accentTone: PERSON_ROLE_META[newRole].tone,
    }

    setPeople((current) => [record, ...current])
    if (!duplicate) {
      toastManager.add({
        title: "Person added",
        description: `${trimmedName} (${nextRef}) added to ${BRANCH_LABELS[assignedBranch]}.`,
        type: "success",
      })
    }
    setNewName("")
    setNewCompany("")
    setNewMobile("")
    setNewEmail("")
    setNewAddress("")
    setNewPostcode("")
    setAddOpen(false)
    setSelectedPersonId(record.id)
  }

  const statItems: StatBandItem[] = [
    {
      id: "active-contacts",
      label: "Active contacts",
      value: counts.all,
      caption: `${counts.archived} archived for retention`,
      active: activeTab === "all" && amlFilter === "all",
      onClick: () => {
        setActiveTab("all")
        setAmlFilter("all")
      },
    },
    {
      id: "landlords-vendors",
      label: "Landlords & Vendors",
      value: counts.landlordsAndVendors,
      caption: `${counts.vendors} vendors, ${counts.landlords} landlords`,
      active: activeTab === "vendors" || activeTab === "landlords",
      onClick: () => setActiveTab("vendors"),
    },
    {
      id: "buyers-tenants",
      label: "Buyers & Tenants",
      value: counts.buyersAndTenants,
      caption: `${counts.buyers} buyers, ${counts.tenants} tenants & guarantors`,
      active: activeTab === "buyers" || activeTab === "tenants",
      onClick: () => setActiveTab("buyers"),
    },
    {
      id: "aml-pending",
      label: "AML pending",
      value: counts.amlPending,
      caption: "Requires ID / source-of-funds sign-off",
      icon: counts.amlPending > 0 ? <ShieldAlertIcon className="size-4 text-warning" /> : undefined,
      active: amlFilter === "pending" || amlFilter === "refer",
      onClick: () => {
        setActiveTab("all")
        setAmlFilter("pending")
      },
    },
  ]

  const filterTabs: FilterTabOption[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "vendors", label: "Vendors", count: counts.vendors },
    { id: "landlords", label: "Landlords", count: counts.landlords },
    { id: "buyers", label: "Buyers", count: counts.buyers },
    { id: "tenants", label: "Tenants & Guarantors", count: counts.tenants },
    { id: "archived", label: "Archived", count: counts.archived },
  ]

  const columns = useMemo(
    () =>
      buildPeopleColumns({
        onSelect: (id) => setSelectedPersonId(id),
        onOpenFullCase: onOpenPerson,
        onVerifyAml: handleVerifyAml,
        onToggleArchiveRequest: (person) => setArchiveTarget(person),
      }),
    [handleVerifyAml, onOpenPerson],
  )

  const resetFilters = () => {
    setActiveTab("all")
    setAmlFilter("all")
    setSearch("")
  }

  return (
    <div className="flex h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Button onClick={() => setAddOpen(true)} size="sm">
            <PlusIcon />
            Add person
          </Button>
        }
        badge={
          <Badge size="sm" variant="secondary">
            {counts.all}
          </Badge>
        }
        description="Unified UK client directory with derived roles, AML & Right to Rent compliance, and GDPR consent tracking."
        title="People & Contacts"
      />

      <StatBand ariaLabel="People summary" items={statItems} />

      <FilterBar
        activeFilterCount={amlFilter !== "all" ? 1 : 0}
        activeTab={activeTab}
        filters={
          <Menu>
            <MenuTrigger
              render={<Button size="sm" variant={amlFilter !== "all" ? "secondary" : "outline"} />}
            >
              <ShieldCheckIcon />
              {AML_FILTER_OPTIONS.find((item) => item.value === amlFilter)?.label ?? "AML status"}
            </MenuTrigger>
            <MenuPopup align="start" className="w-48">
              <MenuGroup>
                <MenuGroupLabel>AML compliance status</MenuGroupLabel>
                <MenuRadioGroup onValueChange={setAmlFilter} value={amlFilter}>
                  {AML_FILTER_OPTIONS.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuGroup>
            </MenuPopup>
          </Menu>
        }
        onClearFilters={resetFilters}
        onSearchChange={setSearch}
        onTabChange={setActiveTab}
        search={search}
        searchPlaceholder="Search name, company, email, postcode, property..."
        tabs={filterTabs}
      />

      <DataTable
        activeRowId={selectedPersonId}
        columns={columns}
        data={filteredRows}
        emptyState={{
          icon: <UsersIcon />,
          title: "No contacts match these filters",
          description: "Clear your active filters or add a new person to the directory.",
          action: (
            <div className="flex items-center gap-2">
              <Button onClick={resetFilters} size="sm" variant="outline">
                Clear filters
              </Button>
              <Button onClick={() => setAddOpen(true)} size="sm">
                <PlusIcon />
                Add person
              </Button>
            </div>
          ),
        }}
        fill
        getRowId={(row) => row.id}
        onRowClick={(row) => (onOpenPerson ? onOpenPerson(row.id) : setSelectedPersonId(row.id))}
        onSortingChange={setSorting}
        sorting={sorting}
      />

      <RecordDrawer
        actions={
          selectedPerson ? (
            <>
              {onOpenPerson && (
                <Button
                  onClick={() => {
                    const id = selectedPerson.id
                    setSelectedPersonId(null)
                    onOpenPerson(id)
                  }}
                  size="sm"
                >
                  <ArrowUpRightIcon />
                  Open full case
                </Button>
              )}
              {selectedPerson.amlStatus !== "verified" && (
                <Button
                  onClick={() => handleVerifyAml(selectedPerson)}
                  size="sm"
                  variant={onOpenPerson ? "outline" : "default"}
                >
                  <ShieldCheckIcon />
                  Verify AML / ID
                </Button>
              )}
              <Button onClick={() => setArchiveTarget(selectedPerson)} size="sm" variant="outline">
                {selectedPerson.status === "archived" ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                {selectedPerson.status === "archived" ? "Restore" : "Archive"}
              </Button>
            </>
          ) : undefined
        }
        badges={
          selectedPerson ? (
            <>
              {selectedPerson.roles.map((role) => (
                <StatusPill
                  key={role}
                  label={PERSON_ROLE_META[role].label}
                  tone={PERSON_ROLE_META[role].tone}
                />
              ))}
              <StatusPill
                label={`AML: ${AML_STATUS_META[selectedPerson.amlStatus].label}`}
                tone={AML_STATUS_META[selectedPerson.amlStatus].tone}
              />
              {selectedPerson.nonResidentLandlord && (
                <StatusPill label="Non-Resident Landlord" tone="orange" />
              )}
              {selectedPerson.status === "archived" && (
                <StatusPill label="Archived" tone="neutral" />
              )}
            </>
          ) : undefined
        }
        leading={
          selectedPerson ? (
            <Avatar className="size-10 shrink-0">
              <AvatarFallback className="text-sm font-semibold">
                {selectedPerson.initials}
              </AvatarFallback>
            </Avatar>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedPersonId(null)
        }}
        open={selectedPerson !== null}
        subtitle={
          selectedPerson
            ? `${selectedPerson.company ? `${selectedPerson.company}, ` : ""}${selectedPerson.branchName} (${selectedPerson.reference})`
            : undefined
        }
        title={selectedPerson ? `${selectedPerson.title} ${selectedPerson.name}` : ""}
      >
        {selectedPerson && (
          <>
            <RecordSection title="Contact & Compliance">
              <RecordMetaGrid
                items={[
                  {
                    label: "Mobile",
                    value: (
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <PhoneIcon className="size-3.5 text-muted-foreground" />
                        {selectedPerson.mobile}
                      </span>
                    ),
                  },
                  {
                    label: "Email",
                    value: (
                      <span className="inline-flex items-center gap-1.5">
                        <MailIcon className="size-3.5 text-muted-foreground" />
                        {selectedPerson.email}
                      </span>
                    ),
                  },
                  {
                    label: "Address",
                    value: `${selectedPerson.address}, ${selectedPerson.postcode}`,
                  },
                  {
                    label: "Negotiator",
                    value: selectedPerson.negotiator.name,
                  },
                  {
                    label: "Lead source",
                    value: selectedPerson.leadSource,
                  },
                  {
                    label: "Mover / Buyer position",
                    value: selectedPerson.moverPosition,
                  },
                  {
                    label: "Right to Rent",
                    value: (
                      <StatusDot
                        label={
                          selectedPerson.rightToRentExpiry
                            ? `${RIGHT_TO_RENT_META[selectedPerson.rightToRentStatus].label} (${selectedPerson.rightToRentExpiry})`
                            : RIGHT_TO_RENT_META[selectedPerson.rightToRentStatus].label
                        }
                        tone={RIGHT_TO_RENT_META[selectedPerson.rightToRentStatus].tone}
                      />
                    ),
                  },
                  {
                    label: "NRL status",
                    value: selectedPerson.roles.includes("landlord") ? (
                      <span className="inline-flex items-center gap-1.5">
                        <GlobeIcon className="size-3.5 text-muted-foreground" />
                        {selectedPerson.nonResidentLandlord
                          ? "Overseas landlord (HMRC NRL)"
                          : "UK resident landlord"}
                      </span>
                    ) : (
                      "Not applicable"
                    ),
                  },
                ]}
              />
            </RecordSection>

            <RecordSection title="Linked Properties">
              {selectedPerson.linkedProperties.length === 0 ? (
                <div className="rounded-xl border bg-card p-3.5 text-muted-foreground text-xs">
                  No properties linked to this contact yet.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {selectedPerson.linkedProperties.map((prop) => (
                    <button
                      className="flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-left transition-colors hover:bg-accent/60"
                      key={`${prop.propertyId}-${prop.relationship}`}
                      onClick={() => onOpenProperty(prop.propertyId)}
                      type="button"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Building2Icon className="size-4 shrink-0 text-muted-foreground" />
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate font-medium text-foreground text-sm">
                            {prop.address}
                          </span>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <Badge className="font-mono" size="sm" variant="outline">
                              {prop.reference}
                            </Badge>
                            <span className="text-muted-foreground text-xs">
                              {prop.relationship}
                            </span>
                          </div>
                        </div>
                      </div>
                      <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}
            </RecordSection>

            <RecordSection
              action={
                <span className="text-muted-foreground text-[11px]">
                  Updated {selectedPerson.gdpr.updatedAt}
                </span>
              }
              title="GDPR & Communication Consents"
            >
              <div className="divide-y rounded-xl border bg-card">
                {GDPR_FIELDS.map((field) => (
                  <div
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    key={field.key}
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium text-foreground text-xs">{field.label}</span>
                      <span className="text-muted-foreground text-[11px]">{field.hint}</span>
                    </div>
                    <Switch
                      aria-label={field.label}
                      checked={selectedPerson.gdpr[field.key]}
                      onCheckedChange={(checked) =>
                        handleToggleConsent(selectedPerson, field.key, checked)
                      }
                    />
                  </div>
                ))}
              </div>
            </RecordSection>

            <RecordSection title="Activity & Quick Notes">
              <form className="flex flex-col gap-2" onSubmit={handleAddNote}>
                <Textarea
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder="Log a call summary, viewing preference, or compliance follow-up..."
                  size="sm"
                  value={noteDraft}
                />
                <div className="flex justify-end">
                  <Button disabled={noteDraft.trim().length === 0} size="sm" type="submit">
                    <MessageSquarePlusIcon />
                    Add note
                  </Button>
                </div>
              </form>
              <RecordTimeline
                entries={selectedPerson.notes.map((entry) => ({
                  id: entry.id,
                  icon: <MessageSquarePlusIcon />,
                  text: entry.text,
                  detail: entry.author,
                  when: entry.when,
                }))}
              />
            </RecordSection>
          </>
        )}
      </RecordDrawer>

      <ConfirmDialog
        confirmLabel={archiveTarget?.status === "archived" ? "Restore" : "Archive"}
        description={
          archiveTarget?.status === "archived"
            ? `Restore ${archiveTarget.name} back to active contacts?`
            : `Archive ${archiveTarget?.name ?? "this contact"}? The record will remain available under the Archived tab for statutory retention.`
        }
        destructive={archiveTarget?.status !== "archived"}
        onConfirm={handleConfirmArchiveToggle}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null)
        }}
        open={archiveTarget !== null}
        title={
          archiveTarget?.status === "archived" ? "Restore CRM contact?" : "Archive CRM contact?"
        }
      />

      <Dialog onOpenChange={setAddOpen} open={addOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Add person</DialogTitle>
            <DialogDescription>
              Create a unified CRM contact record. Additional roles are derived automatically as
              properties and offers are linked.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddPerson}>
            <DialogPanel className="flex flex-col gap-4">
              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Title</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewTitle(value)
                    }}
                    value={newTitle}
                  >
                    <SelectTrigger>
                      <SelectValue>{newTitle}</SelectValue>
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
                    onChange={(event) => setNewName(event.target.value)}
                    placeholder="e.g. Oliver & Clara Bennett"
                    required
                    value={newName}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Primary role</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (
                        value === "vendor" ||
                        value === "landlord" ||
                        value === "buyer" ||
                        value === "tenant" ||
                        value === "guarantor" ||
                        value === "applicant"
                      ) {
                        setNewRole(value)
                      }
                    }}
                    value={newRole}
                  >
                    <SelectTrigger>
                      <SelectValue>{PERSON_ROLE_META[newRole].label}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {PRIMARY_ROLES.map((role) => (
                        <SelectItem key={role} value={role}>
                          {PERSON_ROLE_META[role].label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>Company (optional)</FieldLabel>
                  <Input
                    onChange={(event) => setNewCompany(event.target.value)}
                    placeholder="e.g. Mayfair Holdings Ltd"
                    value={newCompany}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel>Mobile</FieldLabel>
                  <Input
                    onChange={(event) => setNewMobile(event.target.value)}
                    placeholder="07700 900123"
                    required
                    value={newMobile}
                  />
                </Field>
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <Input
                    onChange={(event) => setNewEmail(event.target.value)}
                    placeholder="client@example.co.uk"
                    required
                    type="email"
                    value={newEmail}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field className="col-span-2">
                  <FieldLabel>Address</FieldLabel>
                  <Input
                    onChange={(event) => setNewAddress(event.target.value)}
                    placeholder="e.g. 12 Curzon Street, Mayfair"
                    value={newAddress}
                  />
                </Field>
                <Field>
                  <FieldLabel>Postcode</FieldLabel>
                  <Input
                    onChange={(event) => setNewPostcode(event.target.value)}
                    placeholder="W1J 5HL"
                    value={newPostcode}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <Field>
                  <FieldLabel>Negotiator</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewNegotiatorName(value)
                    }}
                    value={newNegotiatorName}
                  >
                    <SelectTrigger>
                      <SelectValue>{newNegotiatorName}</SelectValue>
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
                <Field>
                  <FieldLabel>Lead source</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewLeadSource(value)
                    }}
                    value={newLeadSource}
                  >
                    <SelectTrigger>
                      <SelectValue>{newLeadSource}</SelectValue>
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
                <Field>
                  <FieldLabel>Position</FieldLabel>
                  <Select
                    onValueChange={(value) => {
                      if (value) setNewMoverPosition(value)
                    }}
                    value={newMoverPosition}
                  >
                    <SelectTrigger>
                      <SelectValue>{newMoverPosition}</SelectValue>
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
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Create person</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
