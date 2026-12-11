import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangleIcon, CheckIcon, PlusIcon, SearchIcon, Trash2Icon } from "lucide-react"
import type React from "react"
import { useId, useState } from "react"

import {
  type BranchId,
  type BrandId,
  type Conflict,
  LeadSource,
  MoveReason,
  type OwnerInput,
  type PartySummary,
  PropertyType,
  type PropertySummary,
  Tenure,
  type UserId,
  type Valuation,
  ValuationType,
  VerificationSubjectRole,
  type Workspace,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { RecordDrawer, RecordSection } from "@proply/ui/components/record-drawer"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { Switch } from "@proply/ui/components/switch"

import { rpc } from "../../lib/rpc"
import { VALUATION_MONEY, VALUATION_SEARCH, VALUATION_TEXT } from "./config"
import { isConflict, toastError, toastSuccess } from "./errors"
import { addressWithPostcode, parseIntOrNull, parseNumberOrNull, toPostcode } from "./format"
import { useDebouncedValue } from "./hooks"
import {
  LEAD_SOURCE_LABELS,
  MOVE_REASON_LABELS,
  PROPERTY_TYPE_LABELS,
  SUBJECT_ROLE_LABELS,
  TENURE_LABELS,
  VALUATION_TYPE_LABELS,
  optionsOf,
} from "./labels"
import { valuationKeys, useWorkspace } from "./queries"
import { defaultSlotDraft, type SlotDraft, SlotFields, slotFromDraft } from "./slot-fields"

interface OwnerDraft {
  key: string
  existing: PartySummary | null
  kind: "person" | "company"
  displayName: string
  email: string
  phone: string
  marketingConsent: boolean
  sharePercent: string
  role: VerificationSubjectRole
}

interface NewPropertyDraft {
  line1: string
  line2: string
  town: string
  county: string
  postcode: string
  propertyType: PropertyType | null
  bedrooms: string
  tenure: Tenure
}

const EMPTY_PROPERTY: NewPropertyDraft = {
  line1: "",
  line2: "",
  town: "",
  county: "",
  postcode: "",
  propertyType: null,
  bedrooms: "",
  tenure: "unknown",
}

let ownerKeySeed = 0
function nextOwnerKey(): string {
  ownerKeySeed += 1
  return `owner-${ownerKeySeed}`
}

function ownerFromParty(party: PartySummary): OwnerDraft {
  return {
    key: nextOwnerKey(),
    existing: party,
    kind: party.kind,
    displayName: party.displayName,
    email: party.email ?? "",
    phone: party.phone ?? "",
    marketingConsent: party.marketingConsent,
    sharePercent: "",
    role: "owner",
  }
}

function blankOwner(): OwnerDraft {
  return {
    key: nextOwnerKey(),
    existing: null,
    kind: "person",
    displayName: "",
    email: "",
    phone: "",
    marketingConsent: false,
    sharePercent: "",
    role: "owner",
  }
}

function toOwnerInput(owner: OwnerDraft): OwnerInput {
  const share = parseNumberOrNull(owner.sharePercent)
  return {
    existingPartyId: owner.existing?.id ?? null,
    kind: owner.kind,
    displayName: owner.displayName.trim(),
    email: owner.email.trim() || null,
    phone: owner.phone.trim() || null,
    marketingConsent: owner.marketingConsent,
    sharePercent: share,
    role: owner.role,
  }
}

function defaultBranch(workspace: Workspace | undefined): BranchId | null {
  if (!workspace) return null
  return workspace.me.branchIds[0] ?? workspace.branches[0]?.id ?? null
}

interface DuplicateState {
  conflict: Conflict
  query: string
}

function useSearch<T>(
  key: string,
  query: string,
  run: (query: string) => Promise<ReadonlyArray<T>>,
) {
  const trimmed = query.trim()
  return useQuery({
    queryKey: [key, "search", trimmed],
    queryFn: () => run(trimmed),
    enabled: trimmed.length >= VALUATION_SEARCH.minLength,
  })
}

function searchProperties(query: string) {
  return rpc.agency((client) =>
    client.PropertySearch({ query, limit: VALUATION_SEARCH.resultLimit }),
  )
}

function searchParties(query: string) {
  return rpc.agency((client) => client.PartySearch({ query, limit: VALUATION_SEARCH.resultLimit }))
}

export interface BookValuationDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onBooked: (valuation: Valuation) => void
}

export function BookValuationDrawer({
  open,
  onOpenChange,
  onBooked,
}: BookValuationDrawerProps): React.ReactElement {
  return (
    <RecordDrawer
      className="max-w-xl"
      onOpenChange={onOpenChange}
      open={open}
      subtitle="Owner, property, appointment and lead details."
      title="Book valuation"
    >
      {open && <BookValuationForm onBooked={onBooked} onCancel={() => onOpenChange(false)} />}
    </RecordDrawer>
  )
}

function BookValuationForm({
  onBooked,
  onCancel,
}: {
  onBooked: (valuation: Valuation) => void
  onCancel: () => void
}): React.ReactElement {
  const queryClient = useQueryClient()
  const workspace = useWorkspace()
  const ids = {
    property: useId(),
    owner: useId(),
    timeframe: useId(),
  }
  const [branchChoice, setBranchChoice] = useState<BranchId | null>(null)
  const [brandChoice, setBrandChoice] = useState<BrandId | null>(null)
  const [propertyMode, setPropertyMode] = useState<"existing" | "new">("existing")
  const [propertyQuery, setPropertyQuery] = useState("")
  const [property, setProperty] = useState<PropertySummary | null>(null)
  const [newProperty, setNewProperty] = useState<NewPropertyDraft>(EMPTY_PROPERTY)
  const [ownerQuery, setOwnerQuery] = useState("")
  const [owners, setOwners] = useState<OwnerDraft[]>([])
  const [valuationType, setValuationType] = useState<ValuationType>("sales")
  const [provisional, setProvisional] = useState(false)
  const [slotChoice, setSlotChoice] = useState<SlotDraft | null>(null)
  const [lettingsValuer, setLettingsValuer] = useState<UserId | null>(null)
  const [leadSource, setLeadSource] = useState<LeadSource>("phone")
  const [moveReason, setMoveReason] = useState<MoveReason | null>(null)
  const [timeframe, setTimeframe] = useState("")
  const [duplicate, setDuplicate] = useState<DuplicateState | null>(null)
  const [openedAt] = useState(() => new Date())
  const [formError, setFormError] = useState<string | null>(null)

  const branchId = branchChoice ?? defaultBranch(workspace.data)
  const brandId = brandChoice ?? workspace.data?.brands[0]?.id ?? null
  const myId = workspace.data?.me.userId
  const slot = slotChoice ?? defaultSlotDraft(openedAt, myId ? [myId] : [])

  const debouncedPropertyQuery = useDebouncedValue(propertyQuery, VALUATION_SEARCH.debounceMs)
  const debouncedOwnerQuery = useDebouncedValue(ownerQuery, VALUATION_SEARCH.debounceMs)
  const propertyResults = useSearch(
    "property",
    propertyMode === "existing" ? debouncedPropertyQuery : "",
    searchProperties,
  )
  const partyResults = useSearch("contact", debouncedOwnerQuery, searchParties)
  const duplicateProperties = useSearch(
    "property",
    duplicate?.conflict.code === "DUPLICATE_PROPERTY" ? duplicate.query : "",
    searchProperties,
  )
  const duplicateParties = useSearch(
    "contact",
    duplicate?.conflict.code === "DUPLICATE_PARTY" ? duplicate.query : "",
    searchParties,
  )

  const book = useMutation({
    mutationFn: (acknowledgeDuplicates: boolean) => {
      const payload = buildPayload(acknowledgeDuplicates)
      if (payload === null) return Promise.reject(new Error("Check the highlighted fields."))
      return rpc.agency((client) => client.ValuationBook(payload))
    },
    onSuccess: (valuation) => {
      queryClient.setQueryData(valuationKeys.detail(valuation.id), valuation)
      void queryClient.invalidateQueries({ queryKey: valuationKeys.lists })
      toastSuccess(
        provisional ? "Provisional valuation booked" : "Valuation booked",
        valuation.reference,
      )
      onBooked(valuation)
    },
    onError: (error) => {
      if (
        isConflict(error) &&
        (error.code === "DUPLICATE_PARTY" || error.code === "DUPLICATE_PROPERTY")
      ) {
        setDuplicate({ conflict: error, query: duplicateQuery(error.code) })
        return
      }
      toastError(error, "Could not book valuation")
    },
  })

  function duplicateQuery(code: "DUPLICATE_PARTY" | "DUPLICATE_PROPERTY"): string {
    if (code === "DUPLICATE_PROPERTY")
      return newProperty.postcode.trim() || newProperty.line1.trim()
    const candidate = owners.find((owner) => owner.existing === null)
    if (!candidate) return ""
    return candidate.email.trim() || candidate.phone.trim() || candidate.displayName.trim()
  }

  function validationError(): string | null {
    if (branchId === null) return "Choose a branch."
    if (brandId === null) return "Choose a brand."
    if (propertyMode === "existing" && property === null)
      return "Choose a property or add a new address."
    if (propertyMode === "new") {
      if (newProperty.line1.trim().length === 0 || newProperty.town.trim().length === 0)
        return "Enter the first line of the address and the town."
      if (toPostcode(newProperty.postcode) === null) return "Enter a valid UK postcode."
    }
    if (owners.length === 0) return "Add at least one owner."
    if (owners.some((owner) => owner.displayName.trim().length === 0))
      return "Every owner needs a name."
    if (slotFromDraft(slot) === null) return "Enter a valid start time."
    if (!provisional && slot.valuerUserIds.length === 0) return "Choose at least one valuer."
    return null
  }

  function buildPayload(acknowledgeDuplicates: boolean) {
    const slotInput = slotFromDraft(slot)
    const postcode = toPostcode(newProperty.postcode)
    if (branchId === null || brandId === null || slotInput === null) return null
    if (propertyMode === "new" && postcode === null) return null
    return {
      branchId,
      brandId,
      propertyId: propertyMode === "existing" ? (property?.id ?? null) : null,
      newProperty:
        propertyMode === "new" && postcode !== null
          ? {
              address: {
                line1: newProperty.line1.trim(),
                line2: newProperty.line2.trim() || null,
                town: newProperty.town.trim(),
                county: newProperty.county.trim() || null,
                postcode,
                uprn: null,
              },
              propertyType: newProperty.propertyType,
              bedrooms: parseIntOrNull(newProperty.bedrooms),
              tenure: newProperty.tenure,
            }
          : null,
      owners: owners.map(toOwnerInput),
      valuationType,
      provisional,
      slot: slotInput,
      lettingsValuerUserId: valuationType === "sales_and_lettings" ? lettingsValuer : null,
      leadSource,
      moveReason,
      desiredMoveTimeframe: timeframe.trim() || null,
      acknowledgeDuplicates,
    }
  }

  const submit = (acknowledgeDuplicates: boolean) => {
    const problem = validationError()
    setFormError(problem)
    if (problem !== null) return
    book.mutate(acknowledgeDuplicates)
  }

  const updateOwner = (key: string, patch: Partial<OwnerDraft>) =>
    setOwners((current) =>
      current.map((owner) => (owner.key === key ? { ...owner, ...patch } : owner)),
    )

  const existingDuplicateProperty =
    duplicateProperties.data?.find((item) => item.id === duplicate?.conflict.existingId) ?? null
  const existingDuplicateParty =
    duplicateParties.data?.find((item) => item.id === duplicate?.conflict.existingId) ?? null

  const staffOptions = (workspace.data?.staff ?? []).map((member) => ({
    value: member.userId,
    label: member.name,
  }))

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        submit(false)
      }}
    >
      <RecordSection title="Branch">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Branch</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Branch"
              onValueChange={setBranchChoice}
              options={(workspace.data?.branches ?? []).map((branch) => ({
                value: branch.id,
                label: branch.name,
              }))}
              placeholder={workspace.isPending ? "Loading" : "Choose branch"}
              value={branchId}
            />
          </Field>
          <Field>
            <FieldLabel>Brand</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Brand"
              onValueChange={setBrandChoice}
              options={(workspace.data?.brands ?? []).map((brand) => ({
                value: brand.id,
                label: brand.name,
              }))}
              placeholder={workspace.isPending ? "Loading" : "Choose brand"}
              value={brandId}
            />
          </Field>
        </div>
      </RecordSection>

      <RecordSection title="Property">
        <SegmentedControl className="w-full">
          <SegmentedControlItem
            aria-pressed={propertyMode === "existing"}
            className="flex-1"
            data-pressed={propertyMode === "existing" ? "" : undefined}
            onClick={() => setPropertyMode("existing")}
            type="button"
          >
            Find property
          </SegmentedControlItem>
          <SegmentedControlItem
            aria-pressed={propertyMode === "new"}
            className="flex-1"
            data-pressed={propertyMode === "new" ? "" : undefined}
            onClick={() => {
              setPropertyMode("new")
              setProperty(null)
            }}
            type="button"
          >
            New address
          </SegmentedControlItem>
        </SegmentedControl>

        {propertyMode === "existing" ? (
          <div className="flex flex-col gap-2">
            {property ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sm">
                    {addressWithPostcode(property.address)}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {property.propertyType
                      ? PROPERTY_TYPE_LABELS[property.propertyType]
                      : "Type not set"}
                  </span>
                </div>
                <Button onClick={() => setProperty(null)} size="sm" type="button" variant="ghost">
                  Change
                </Button>
              </div>
            ) : (
              <>
                <Field>
                  <FieldLabel htmlFor={ids.property}>Search by address or postcode</FieldLabel>
                  <Input
                    id={ids.property}
                    onChange={(event) => setPropertyQuery(event.target.value)}
                    placeholder="e.g. 14 Mount Street or W1K 2AB"
                    value={propertyQuery}
                  />
                </Field>
                <SearchResults
                  emptyLabel="No matching property. Add it as a new address."
                  error={propertyResults.isError}
                  loading={propertyResults.isFetching}
                  query={debouncedPropertyQuery}
                >
                  {(propertyResults.data ?? []).map((item) => (
                    <ResultButton
                      key={item.id}
                      meta={
                        item.archivedAt
                          ? "Archived"
                          : item.propertyType
                            ? PROPERTY_TYPE_LABELS[item.propertyType]
                            : ""
                      }
                      onSelect={() => setProperty(item)}
                      title={addressWithPostcode(item.address)}
                    />
                  ))}
                </SearchResults>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <FieldLabel>Address line 1</FieldLabel>
              <Input
                onChange={(event) => setNewProperty({ ...newProperty, line1: event.target.value })}
                value={newProperty.line1}
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel>Address line 2</FieldLabel>
              <Input
                onChange={(event) => setNewProperty({ ...newProperty, line2: event.target.value })}
                value={newProperty.line2}
              />
            </Field>
            <Field>
              <FieldLabel>Town</FieldLabel>
              <Input
                onChange={(event) => setNewProperty({ ...newProperty, town: event.target.value })}
                value={newProperty.town}
              />
            </Field>
            <Field>
              <FieldLabel>County</FieldLabel>
              <Input
                onChange={(event) => setNewProperty({ ...newProperty, county: event.target.value })}
                value={newProperty.county}
              />
            </Field>
            <Field>
              <FieldLabel>Postcode</FieldLabel>
              <Input
                autoCapitalize="characters"
                onChange={(event) =>
                  setNewProperty({ ...newProperty, postcode: event.target.value })
                }
                value={newProperty.postcode}
              />
            </Field>
            <Field>
              <FieldLabel>Bedrooms</FieldLabel>
              <Input
                inputMode="numeric"
                onChange={(event) =>
                  setNewProperty({ ...newProperty, bedrooms: event.target.value })
                }
                type="number"
                value={newProperty.bedrooms}
              />
            </Field>
            <Field>
              <FieldLabel>Property type</FieldLabel>
              <AppraisalOptionSelect
                aria-label="Property type"
                clearLabel="Not known"
                onValueChange={(value) => setNewProperty({ ...newProperty, propertyType: value })}
                options={optionsOf(PROPERTY_TYPE_LABELS, PropertyType.literals)}
                value={newProperty.propertyType}
              />
            </Field>
            <Field>
              <FieldLabel>Tenure</FieldLabel>
              <AppraisalOptionSelect
                aria-label="Tenure"
                onValueChange={(value) =>
                  setNewProperty({ ...newProperty, tenure: value ?? "unknown" })
                }
                options={optionsOf(TENURE_LABELS, Tenure.literals)}
                value={newProperty.tenure}
              />
            </Field>
          </div>
        )}
      </RecordSection>

      <RecordSection
        action={
          <Button
            onClick={() => setOwners([...owners, blankOwner()])}
            size="xs"
            type="button"
            variant="outline"
          >
            <PlusIcon />
            New owner
          </Button>
        }
        title="Owners"
      >
        <Field>
          <FieldLabel htmlFor={ids.owner}>Find an existing owner</FieldLabel>
          <Input
            id={ids.owner}
            onChange={(event) => setOwnerQuery(event.target.value)}
            placeholder="Name, email or phone"
            value={ownerQuery}
          />
        </Field>
        <SearchResults
          emptyLabel="No match. Use New owner to add them."
          error={partyResults.isError}
          loading={partyResults.isFetching}
          query={debouncedOwnerQuery}
        >
          {(partyResults.data ?? [])
            .filter((party) => !owners.some((owner) => owner.existing?.id === party.id))
            .map((party) => (
              <ResultButton
                key={party.id}
                meta={party.email ?? party.phone ?? ""}
                onSelect={() => {
                  setOwners([...owners, ownerFromParty(party)])
                  setOwnerQuery("")
                }}
                title={party.displayName}
              />
            ))}
        </SearchResults>
        {owners.length === 0 && (
          <p className="text-muted-foreground text-xs">No owners added yet.</p>
        )}
        {owners.map((owner) => (
          <OwnerCard
            key={owner.key}
            onChange={(patch) => updateOwner(owner.key, patch)}
            onRemove={() => setOwners(owners.filter((item) => item.key !== owner.key))}
            owner={owner}
          />
        ))}
      </RecordSection>

      <RecordSection title="Appointment">
        <Field>
          <FieldLabel>Valuation type</FieldLabel>
          <AppraisalOptionSelect
            aria-label="Valuation type"
            onValueChange={(value) => {
              if (value) setValuationType(value)
            }}
            options={optionsOf(VALUATION_TYPE_LABELS, ValuationType.literals)}
            value={valuationType}
          />
        </Field>
        <label className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5">
          <span className="flex flex-col gap-0.5">
            <span className="font-medium text-sm">Provisional</span>
            <span className="text-muted-foreground text-xs">
              Holds the slot. The owner gets nothing until you confirm.
            </span>
          </span>
          <Switch checked={provisional} onCheckedChange={setProvisional} />
        </label>
        <SlotFields
          draft={slot}
          onDraftChange={setSlotChoice}
          valuersLabel={valuationType === "sales_and_lettings" ? "Valuers (sales leg)" : "Valuers"}
          workspace={workspace.data}
        />
        {valuationType === "sales_and_lettings" && (
          <Field>
            <FieldLabel>Lettings valuer</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Lettings valuer"
              clearLabel="Same as sales"
              onValueChange={setLettingsValuer}
              options={staffOptions}
              placeholder="Same as sales"
              value={lettingsValuer}
            />
            <FieldDescription>Optional. Prices the lettings leg separately.</FieldDescription>
          </Field>
        )}
      </RecordSection>

      <RecordSection title="Lead">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Lead source</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Lead source"
              onValueChange={(value) => {
                if (value) setLeadSource(value)
              }}
              options={optionsOf(LEAD_SOURCE_LABELS, LeadSource.literals)}
              value={leadSource}
            />
          </Field>
          <Field>
            <FieldLabel>Reason for moving</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Reason for moving"
              clearLabel="Not known"
              onValueChange={setMoveReason}
              options={optionsOf(MOVE_REASON_LABELS, MoveReason.literals)}
              placeholder="Not known"
              value={moveReason}
            />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor={ids.timeframe}>Timeframe</FieldLabel>
            <Input
              id={ids.timeframe}
              maxLength={VALUATION_TEXT.shortMax}
              onChange={(event) => setTimeframe(event.target.value)}
              placeholder="e.g. Within three months"
              value={timeframe}
            />
          </Field>
        </div>
      </RecordSection>

      {duplicate && (
        <Alert variant="warning">
          <AlertTriangleIcon />
          <AlertTitle>
            {duplicate.conflict.code === "DUPLICATE_PROPERTY"
              ? "This property may already exist"
              : "This owner may already exist"}
          </AlertTitle>
          <AlertDescription>
            <p>{duplicate.conflict.message}</p>
            {existingDuplicateProperty && (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-foreground">
                <span className="text-sm">
                  {addressWithPostcode(existingDuplicateProperty.address)}
                </span>
                <Button
                  onClick={() => {
                    setPropertyMode("existing")
                    setProperty(existingDuplicateProperty)
                    setDuplicate(null)
                  }}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  Use this property
                </Button>
              </div>
            )}
            {existingDuplicateParty && (
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-foreground">
                <span className="flex flex-col">
                  <span className="text-sm">{existingDuplicateParty.displayName}</span>
                  <span className="text-muted-foreground text-xs">
                    {existingDuplicateParty.email ?? existingDuplicateParty.phone ?? ""}
                  </span>
                </span>
                <Button
                  onClick={() => {
                    const target = owners.find((owner) => owner.existing === null)
                    if (target) {
                      updateOwner(target.key, {
                        ...ownerFromParty(existingDuplicateParty),
                        key: target.key,
                        sharePercent: target.sharePercent,
                        role: target.role,
                      })
                    }
                    setDuplicate(null)
                  }}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  Use this owner
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={book.isPending}
                onClick={() => submit(true)}
                size="sm"
                type="button"
              >
                <CheckIcon />
                Acknowledge and continue
              </Button>
              <Button onClick={() => setDuplicate(null)} size="sm" type="button" variant="ghost">
                Dismiss
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {formError && (
        <Alert variant="error">
          <AlertTitle>{formError}</AlertTitle>
        </Alert>
      )}

      <div className="sticky bottom-0 -mx-6 flex justify-end gap-2 border-t bg-popover px-6 py-3">
        <Button onClick={onCancel} type="button" variant="outline">
          Cancel
        </Button>
        <Button disabled={book.isPending} type="submit">
          {book.isPending ? "Booking" : provisional ? "Hold provisional slot" : "Book valuation"}
        </Button>
      </div>
    </form>
  )
}

function SearchResults({
  query,
  loading,
  error,
  emptyLabel,
  children,
}: {
  query: string
  loading: boolean
  error: boolean
  emptyLabel: string
  children: React.ReactNode[]
}): React.ReactElement | null {
  if (query.trim().length < VALUATION_SEARCH.minLength) return null
  if (error) return <p className="text-destructive-foreground text-xs">Search failed. Try again.</p>
  if (loading && children.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <SearchIcon className="size-3.5" />
        Searching
      </p>
    )
  }
  if (children.length === 0) return <p className="text-muted-foreground text-xs">{emptyLabel}</p>
  return (
    <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
      {children}
    </div>
  )
}

function ResultButton({
  title,
  meta,
  onSelect,
}: {
  title: string
  meta: string
  onSelect: () => void
}): React.ReactElement {
  return (
    <button
      className="flex min-h-11 w-full cursor-pointer flex-col items-start justify-center px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent"
      onClick={onSelect}
      type="button"
    >
      <span className="text-sm">{title}</span>
      {meta && <span className="text-muted-foreground text-xs">{meta}</span>}
    </button>
  )
}

function OwnerCard({
  owner,
  onChange,
  onRemove,
}: {
  owner: OwnerDraft
  onChange: (patch: Partial<OwnerDraft>) => void
  onRemove: () => void
}): React.ReactElement {
  const locked = owner.existing !== null
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-sm">{locked ? owner.displayName : "New owner"}</span>
        <Button
          aria-label="Remove owner"
          onClick={onRemove}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Trash2Icon />
        </Button>
      </div>
      {locked ? (
        <p className="text-muted-foreground text-xs">
          {owner.email || owner.phone || "No contact details"}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Kind</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Owner kind"
              onValueChange={(value) => {
                if (value) onChange({ kind: value })
              }}
              options={[
                { value: "person", label: "Person" },
                { value: "company", label: "Company or trust" },
              ]}
              value={owner.kind}
            />
          </Field>
          <Field>
            <FieldLabel>Name</FieldLabel>
            <Input
              onChange={(event) => onChange({ displayName: event.target.value })}
              value={owner.displayName}
            />
          </Field>
          <Field>
            <FieldLabel>Email</FieldLabel>
            <Input
              onChange={(event) => onChange({ email: event.target.value })}
              type="email"
              value={owner.email}
            />
          </Field>
          <Field>
            <FieldLabel>Mobile</FieldLabel>
            <Input
              onChange={(event) => onChange({ phone: event.target.value })}
              type="tel"
              value={owner.phone}
            />
          </Field>
          <label className="flex items-center justify-between gap-3 sm:col-span-2">
            <span className="text-sm">Agreed to marketing</span>
            <Switch
              checked={owner.marketingConsent}
              onCheckedChange={(checked) => onChange({ marketingConsent: checked })}
            />
          </label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel>Share %</FieldLabel>
          <Input
            inputMode="decimal"
            max={VALUATION_MONEY.feePercentMax}
            min={0}
            onChange={(event) => onChange({ sharePercent: event.target.value })}
            type="number"
            value={owner.sharePercent}
          />
        </Field>
        <Field>
          <FieldLabel>Role</FieldLabel>
          <AppraisalOptionSelect
            aria-label="Owner role"
            onValueChange={(value) => {
              if (value) onChange({ role: value })
            }}
            options={optionsOf(
              SUBJECT_ROLE_LABELS,
              VerificationSubjectRole.literals.filter((role) => role !== "buyer"),
            )}
            value={owner.role}
          />
        </Field>
      </div>
    </div>
  )
}
