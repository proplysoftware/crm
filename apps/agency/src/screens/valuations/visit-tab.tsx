import { ClipboardCheckIcon } from "lucide-react"
import type React from "react"

import { NotFound, type Valuation } from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import {
  AppraisalDefinitionList,
  type AppraisalDefinitionItem,
} from "@proply/ui/components/appraisal-definition-list"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@proply/ui/components/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { Skeleton } from "@proply/ui/components/skeleton"

import { summariseError } from "./errors"
import { formatDateTime } from "./format"
import { useVisit } from "./queries"
import {
  type FactValue,
  VISIT_FIELD_LABELS,
  type VisitKey,
  describeVisitField,
  toVisitPatch,
} from "./visit-model"

const GROUPS: ReadonlyArray<{ title: string; keys: ReadonlyArray<VisitKey> }> = [
  { title: "Attendance", keys: ["ownersPresent", "othersPresent"] },
  {
    title: "Confirmed facts",
    keys: [
      "propertyType",
      "bedrooms",
      "bathrooms",
      "receptions",
      "floorAreaSqFt",
      "tenure",
      "leaseYearsRemaining",
      "construction",
      "heating",
      "parking",
      "outsideSpace",
      "conditionByArea",
      "improvements",
      "issues",
    ],
  },
  {
    title: "Owner position",
    keys: [
      "moveReason",
      "timeframe",
      "onwardPosition",
      "chainNotes",
      "ownerExpectationSalePence",
      "ownerExpectationRentPence",
      "ownerPriorities",
    ],
  },
  {
    title: "Competition and conversation",
    keys: ["competingAgents", "objections", "questionsAsked", "promises"],
  },
  { title: "Lettings readiness and photos", keys: ["lettingsReadiness", "photoMediaIds"] },
]

function isFact(value: unknown): value is FactValue<unknown> {
  return typeof value === "object" && value !== null && "provenance" in value && "value" in value
}

function isNotFound(error: unknown): error is NotFound {
  return error instanceof NotFound
}

export function VisitTab({
  valuation,
  onOpenVisit,
}: {
  valuation: Valuation
  onOpenVisit: () => void
}): React.ReactElement {
  const visit = useVisit(valuation.id)
  const openButton = (
    <Button onClick={onOpenVisit} size="sm">
      <ClipboardCheckIcon />
      Open visit capture
    </Button>
  )

  if (visit.isPending) return <Skeleton className="h-64 w-full rounded-xl" />
  if (visit.isError) {
    if (isNotFound(visit.error)) {
      return (
        <Empty className="rounded-2xl border bg-card py-14">
          <EmptyMedia variant="icon">
            <ClipboardCheckIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Nothing captured yet</EmptyTitle>
            <EmptyDescription>Use visit capture on your phone at the property.</EmptyDescription>
          </EmptyHeader>
          {openButton}
        </Empty>
      )
    }
    const summary = summariseError(visit.error)
    return (
      <Alert variant="error">
        <AlertTitle>{summary.title}</AlertTitle>
        <AlertDescription>{summary.description}</AlertDescription>
      </Alert>
    )
  }

  const patch = toVisitPatch(visit.data)
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Visit record</CardTitle>
          <CardDescription>
            Version {visit.data.version}, last saved {formatDateTime(visit.data.updatedAt)}
          </CardDescription>
          <CardAction>{openButton}</CardAction>
        </CardHeader>
      </Card>
      {GROUPS.map((group) => {
        const items: AppraisalDefinitionItem[] = group.keys.map((key) => {
          const raw = patch[key]
          return {
            id: key,
            label: VISIT_FIELD_LABELS[key],
            value: describeVisitField(key, patch, valuation.owners),
            ...(isFact(raw) ? { provenance: raw.provenance } : {}),
          }
        })
        return (
          <section className="flex flex-col gap-2" key={group.title}>
            <h3 className="font-medium text-sm">{group.title}</h3>
            <AppraisalDefinitionList items={items} />
          </section>
        )
      })}
    </div>
  )
}
