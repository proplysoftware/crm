import {
  ArrowRightIcon,
  CheckCircle2Icon,
  FileUpIcon,
  HeartHandshakeIcon,
  HomeIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
} from "lucide-react"
import type React from "react"
import { useCallback, useMemo, useState } from "react"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import {
  DataTable,
  type DataTableColumnDef,
  DataTableColumnHeader,
  type SortingState,
} from "@proply/ui/components/data-table"
import { IncidentBanner } from "@proply/ui/components/incident-banner"
import { MilestoneRail, type MilestoneStep } from "@proply/ui/components/milestone-rail"
import { OrderTracker, type TrackerStep } from "@proply/ui/components/order-tracker"
import { PageHeader } from "@proply/ui/components/page-header"
import { Tabs, TabsList, TabsTab } from "@proply/ui/components/tabs"
import { toastManager } from "@proply/ui/components/toast"
import { UploadTray } from "@proply/ui/components/upload-tray"
import {
  type DecantCaseRecord,
  type DecantStatus,
  type DecantType,
  formatGbpFromPence,
  INITIAL_DECANT_CASES,
  RENT_TREATMENT_META,
  type RentTreatmentModel,
} from "../data/blueprint-workflows"

export interface DecantsHubScreenProps {
  branchId?: string
}

const RELOCATION_TRACKER_STEPS: TrackerStep[] = [
  { label: "Triggered" },
  { label: "Vulnerability" },
  { label: "Insurer Cap" },
  { label: "Placed" },
  { label: "Remedial Works" },
  { label: "Habitability" },
  { label: "Returned" },
]

const STATUS_SEQUENCE: DecantStatus[] = [
  "triggered",
  "vulnerability_assessed",
  "insurer_approved",
  "placed",
  "remedial_works",
  "habitability_signoff",
  "returned",
]

const DECANT_CHECKLIST_STEPS: MilestoneStep[] = [
  {
    id: "vulnerability",
    title: "Occupier Vulnerability Assessed",
    description: "Children, school catchment, medical fridge, pets, and accessibility logged",
  },
  {
    id: "suitability",
    title: "Suitability Offer Accepted",
    description: "Equality Act adjustments and kitchen requirements verified",
  },
  {
    id: "wf11_suppression",
    title: "WF-11 Arrears Suppression Active",
    description: "Zero double-charge guard enforced on primary tenancy ledger",
  },
  {
    id: "unit_secured",
    title: "Original Unit Secured & Metered",
    description: "Closing meters logged, contractor key set issued, void watch scheduled",
  },
  {
    id: "habitability_certs",
    title: "Post-Works Habitability Certified",
    description: "CP12, EICR, moisture clearance, and deep clean signed off",
  },
  {
    id: "reconciliation",
    title: "Insurer Cost Reconciliation Closed",
    description: "Accommodation invoices matched against policy cap in Module 13",
  },
]

function decantTypeBadgeVariant(type: DecantType): "destructive" | "warning" | "info" {
  if (type === "EmergencyTemporary") return "destructive"
  if (type === "Permanent") return "warning"
  return "info"
}

function decantTypeLabel(type: DecantType): string {
  if (type === "EmergencyTemporary") return "Emergency Temporary"
  if (type === "PlannedTemporary") return "Planned Temporary"
  return "Permanent Relocation"
}

function rentModelBadgeVariant(model: RentTreatmentModel): "info" | "success" | "warning" {
  if (model === "model_a_full_abatement") return "info"
  if (model === "model_b_rent_continues_funded") return "success"
  return "warning"
}

interface DecantColumnHandlers {
  onApproveExtension: (id: string) => void
  onAdvanceStage: (id: string) => void
}

function createDecantColumns(
  handlers: DecantColumnHandlers,
): DataTableColumnDef<DecantCaseRecord>[] {
  return [
    {
      accessorKey: "propertyAddress",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Decant Property & Occupiers" />
      ),
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-sm">{item.propertyAddress}</span>
              <Badge size="sm" variant="outline">
                {item.reference}
              </Badge>
              <Badge size="sm" variant={decantTypeBadgeVariant(item.decantType)}>
                {decantTypeLabel(item.decantType)}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
              <span>{item.tenantNames}</span>
              <span>{item.tenancyRef}</span>
            </div>
          </div>
        )
      },
    },
    {
      accessorKey: "rentTreatmentModel",
      header: "Rent Model & WF-11 Guard",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge size="sm" variant={rentModelBadgeVariant(item.rentTreatmentModel)}>
              {RENT_TREATMENT_META[item.rentTreatmentModel].shortLabel}
            </Badge>
            {item.wf11ArrearsSuppressed && (
              <Badge size="sm" variant="success">
                WF-11 Arrears Suppressed
              </Badge>
            )}
          </div>
        )
      },
    },
    {
      id: "insurerCap",
      header: "Insurer Cap & Spend",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col gap-0.5 text-xs tabular-nums">
            <span className="font-medium text-sm">
              {formatGbpFromPence(item.spendToDatePence)} /{" "}
              {formatGbpFromPence(item.insurerApprovedCapPence)}
            </span>
            <span className="text-muted-foreground">{item.insurerName}</span>
          </div>
        )
      },
    },
    {
      accessorKey: "targetReturnDate",
      header: "Target Return",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div className="flex flex-col items-start gap-1 text-xs">
            <span className="font-medium">{item.targetReturnDate}</span>
            {item.checkoutExtensionAlert && (
              <Badge size="sm" variant="warning">
                T-5d Extension Alert
              </Badge>
            )}
          </div>
        )
      },
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const item = row.original
        return (
          <div
            className="flex flex-wrap items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            {item.checkoutExtensionAlert && (
              <Button
                onClick={() => handlers.onApproveExtension(item.id)}
                size="xs"
                variant="outline"
              >
                Approve Extension
              </Button>
            )}
            {item.trackerStepIndex < RELOCATION_TRACKER_STEPS.length - 1 ? (
              <Button onClick={() => handlers.onAdvanceStage(item.id)} size="xs">
                Advance Stage
                <ArrowRightIcon />
              </Button>
            ) : (
              <Badge size="sm" variant="success">
                Returned
              </Badge>
            )}
          </div>
        )
      },
    },
  ]
}

export function DecantsHubScreen({ branchId = "all" }: DecantsHubScreenProps): React.ReactElement {
  const [cases, setCases] = useState<DecantCaseRecord[]>(INITIAL_DECANT_CASES)
  const [typeFilter, setTypeFilter] = useState<"all" | DecantType>("all")
  const [selectedId, setSelectedId] = useState<string>(INITIAL_DECANT_CASES[0]?.id ?? "")
  const [sorting, setSorting] = useState<SortingState>([])
  const [bannerVisible, setBannerVisible] = useState<boolean>(true)

  const scopedCases = useMemo(
    () =>
      cases.filter((item) => {
        const matchesBranch = branchId === "all" || item.branchId === branchId
        const matchesType = typeFilter === "all" || item.decantType === typeFilter
        return matchesBranch && matchesType
      }),
    [cases, branchId, typeFilter],
  )

  const selectedCase = useMemo(
    () => scopedCases.find((c) => c.id === selectedId) ?? scopedCases[0] ?? cases[0],
    [scopedCases, selectedId, cases],
  )

  const emergencyCase = useMemo(
    () =>
      scopedCases.find((c) => c.decantType === "EmergencyTemporary") ??
      cases.find((c) => c.decantType === "EmergencyTemporary"),
    [scopedCases, cases],
  )

  const handleAdvanceStage = useCallback((id: string) => {
    let nextLabel = ""
    let ref = ""
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        const nextIndex = Math.min(RELOCATION_TRACKER_STEPS.length - 1, item.trackerStepIndex + 1)
        const nextStatus = STATUS_SEQUENCE[nextIndex] ?? "returned"
        nextLabel = RELOCATION_TRACKER_STEPS[nextIndex]?.label ?? "Returned"
        ref = item.reference
        return {
          ...item,
          trackerStepIndex: nextIndex,
          status: nextStatus,
          checklistDoneCount: Math.min(DECANT_CHECKLIST_STEPS.length, item.checklistDoneCount + 1),
          trackerEvents: [
            {
              id: `ev-adv-${Date.now()}`,
              day: "Just now",
              time: "Live",
              title: `Stage advanced to ${nextLabel} (audit trail updated)`,
              location: item.propertyAddress,
            },
            ...item.trackerEvents,
          ],
        }
      }),
    )
    if (ref) {
      toastManager.add({
        title: "Decant progression updated",
        description: `${ref} moved to ${nextLabel}. Tenant portal and Module 13 ledger synced.`,
        type: "success",
      })
    }
  }, [])

  const handleApproveExtension = useCallback((id: string) => {
    let ref = ""
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        ref = item.reference
        return {
          ...item,
          checkoutExtensionAlert: false,
          insurerApprovedCapPence: item.insurerApprovedCapPence + 150000,
          targetReturnDate: "26 Dec 2026",
          trackerEvents: [
            {
              id: `ev-ext-${Date.now()}`,
              day: "Just now",
              time: "Live",
              title:
                "5-night extension authorised; insurer cap uplifted by £1,500 with zero gap nights",
              location: item.insurerClaimRef,
            },
            ...item.trackerEvents,
          ],
        }
      }),
    )
    if (ref) {
      toastManager.add({
        title: "Extension cap approved",
        description: `${ref} temporary stay extended through 26 Dec 2026 with zero gap nights.`,
        type: "info",
      })
    }
  }, [])

  const handlePostEmergencyUpdate = useCallback(() => {
    if (!emergencyCase) return
    setCases((prev) =>
      prev.map((item) => {
        if (item.id !== emergencyCase.id) return item
        return {
          ...item,
          incidentUpdates: [
            ...item.incidentUpdates,
            {
              id: `iu-live-${Date.now()}`,
              stage: "monitoring",
              at: "11:05",
              message:
                "Moisture readings verified below threshold; electrical contractor scheduled for final EICR sign-off.",
            },
          ],
        }
      }),
    )
    toastManager.add({
      title: "Awaab's Law timeline updated",
      description: `Live hazard log appended to ${emergencyCase.reference} and mirrored to resident portal.`,
      type: "info",
    })
  }, [emergencyCase])

  const columns = useMemo(
    () =>
      createDecantColumns({
        onApproveExtension: handleApproveExtension,
        onAdvanceStage: handleAdvanceStage,
      }),
    [handleAdvanceStage, handleApproveExtension],
  )

  const emergencyCount = scopedCases.filter((c) => c.decantType === "EmergencyTemporary").length
  const suppressedCount = scopedCases.filter((c) => c.wf11ArrearsSuppressed).length

  return (
    <div className="flex min-h-full flex-col gap-5 p-6">
      <PageHeader
        actions={
          <Tabs
            onValueChange={(value) => setTypeFilter(value as "all" | DecantType)}
            value={typeFilter}
          >
            <TabsList>
              <TabsTab value="all">All Decants</TabsTab>
              <TabsTab value="EmergencyTemporary">Emergency</TabsTab>
              <TabsTab value="PlannedTemporary">Planned</TabsTab>
              <TabsTab value="Permanent">Permanent</TabsTab>
            </TabsList>
          </Tabs>
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="destructive">
              {emergencyCount} Emergency Active
            </Badge>
            <Badge size="sm" variant="success">
              {suppressedCount} WF-11 Protected
            </Badge>
          </div>
        }
        description="WF-12 emergency temporary, planned temporary, and permanent relocations with vulnerability assessment, 3 rent treatment models, automatic WF-11 arrears suppression, and insurer reconciliation."
        title="Decants & Alternative Accommodation"
      />

      {bannerVisible && emergencyCase && (
        <IncidentBanner
          action={
            <Button onClick={handlePostEmergencyUpdate} size="xs" variant="outline">
              Log Works Update
            </Button>
          }
          affected={[
            emergencyCase.reference,
            emergencyCase.propertyAddress,
            `Awaab's Law 24h Hazard`,
            "WF-11 Arrears Suppressed",
          ]}
          className="max-w-none"
          defaultExpanded
          onDismiss={() => setBannerVisible(false)}
          timezone="GMT"
          title={`Active Emergency Decant (${emergencyCase.reference}): ${emergencyCase.triggerHazard}`}
          updates={emergencyCase.incidentUpdates}
        />
      )}

      {selectedCase && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="flex flex-col gap-4 xl:col-span-5">
            <OrderTracker
              carrier={selectedCase.accommodationProvider}
              className="max-w-none"
              current={selectedCase.trackerStepIndex}
              delivered={{
                title: "Household returned & habitability signed off",
                detail: `${selectedCase.propertyAddress} back on normal tenancy schedule`,
              }}
              eta={{
                title: `Target Return: ${selectedCase.targetReturnDate}`,
                detail: `${selectedCase.accommodationAddress} (${selectedCase.insurerClaimRef})`,
              }}
              events={selectedCase.trackerEvents}
              orderId={selectedCase.reference}
              steps={RELOCATION_TRACKER_STEPS}
              trackingNumber={selectedCase.insurerClaimRef}
            />

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <HeartHandshakeIcon className="size-4 text-primary" />
                  Vulnerability & Rent Treatment Guard ({selectedCase.reference})
                </CardTitle>
                <CardDescription>
                  {RENT_TREATMENT_META[selectedCase.rentTreatmentModel].label}
                </CardDescription>
              </CardHeader>
              <CardPanel className="flex flex-col gap-3 text-xs">
                <p className="text-pretty text-muted-foreground">
                  {RENT_TREATMENT_META[selectedCase.rentTreatmentModel].summary}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedCase.vulnerabilityFlags.map((flag) => (
                    <Badge key={flag} size="sm" variant="secondary">
                      {flag}
                    </Badge>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 rounded-xl border bg-muted/30 p-3 sm:grid-cols-2">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheckIcon className="size-3.5 text-success" />
                    <span>
                      WF-11 Arrears Chasing:{" "}
                      <strong className="text-foreground">
                        {selectedCase.wf11ArrearsSuppressed ? "Auto-Suppressed" : "Active"}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <HomeIcon className="size-3.5 text-info" />
                    <span>
                      TDP Deposit:{" "}
                      <strong className="text-foreground">
                        {selectedCase.decantType === "Permanent"
                          ? "Surrender & New TDP"
                          : "Preserved Untouched"}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldAlertIcon className="size-3.5 text-warning" />
                    <span>
                      Nightly Rate:{" "}
                      <strong className="tabular-nums text-foreground">
                        {selectedCase.nightlyRatePence > 0
                          ? `${formatGbpFromPence(selectedCase.nightlyRatePence)} / night`
                          : "Portfolio Void / In-Situ"}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2Icon className="size-3.5 text-primary" />
                    <span>
                      Insurer Cap:{" "}
                      <strong className="tabular-nums text-foreground">
                        {formatGbpFromPence(selectedCase.insurerApprovedCapPence)}
                      </strong>
                    </span>
                  </div>
                </div>
              </CardPanel>
            </Card>
          </div>

          <div className="xl:col-span-3">
            <MilestoneRail
              className="h-full max-w-none"
              initialDone={selectedCase.checklistDoneCount}
              key={`${selectedCase.id}-${selectedCase.checklistDoneCount}`}
              steps={DECANT_CHECKLIST_STEPS}
              title="Suitability & Arrears Checklist"
            />
          </div>

          <div className="xl:col-span-4">
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileUpIcon className="size-4" />
                  Habitability Certs, Insurer Approvals & Invoices
                </CardTitle>
                <CardDescription>
                  Vault post-works EICR, CP12, loss-adjuster cap letters, and hotel invoices for{" "}
                  {selectedCase.reference}.
                </CardDescription>
              </CardHeader>
              <CardPanel>
                <UploadTray
                  accept=".pdf,.jpg,.jpeg,.png,.docx"
                  className="max-w-none"
                  hint="PDF, JPEG, PNG, or DOCX up to 50 MB"
                  initialFiles={selectedCase.initialDocuments}
                  key={selectedCase.id}
                  onFiles={(files) => {
                    toastManager.add({
                      title: "Decant evidence queued",
                      description: `Uploaded ${files.length} ${files.length === 1 ? "document" : "documents"} to ${selectedCase.reference} vault.`,
                      type: "success",
                    })
                  }}
                />
              </CardPanel>
            </Card>
          </div>
        </div>
      )}

      <DataTable
        activeRowId={selectedCase?.id ?? null}
        columns={columns}
        data={scopedCases}
        getRowId={(row) => row.id}
        onRowClick={(row) => setSelectedId(row.id)}
        onSortingChange={setSorting}
        sorting={sorting}
      />
    </div>
  )
}
