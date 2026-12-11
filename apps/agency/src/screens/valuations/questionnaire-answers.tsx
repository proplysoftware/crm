import type React from "react"

import type { OwnerQuestionnaire } from "@proply/contracts/appraisal"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"

import { formatPence } from "./format"
import {
  CERTIFICATE_STATUS_LABELS,
  CONSENT_STATUS_LABELS,
  FURNISHING_LABELS,
  MOVE_REASON_LABELS,
  OCCUPANCY_LABELS,
  ONWARD_POSITION_LABELS,
  RESIDENCE_LABELS,
  TENURE_LABELS,
} from "./labels"

function yesNo(value: boolean | null): string | null {
  if (value === null) return null
  return value ? "Yes" : "No"
}

export function QuestionnaireAnswers({
  answers,
}: {
  answers: OwnerQuestionnaire
}): React.ReactElement {
  const improvements = answers.improvements
    .map((item) => (item.year ? `${item.item} (${item.year})` : item.item))
    .join(", ")
  const items = [
    {
      id: "moveReason",
      label: "Reason for moving",
      value: answers.moveReason ? MOVE_REASON_LABELS[answers.moveReason] : null,
    },
    { id: "timeframe", label: "Timeframe", value: answers.timeframe },
    {
      id: "hoped",
      label: "Hoped-for figure",
      value: answers.hopedFigurePence === null ? null : formatPence(answers.hopedFigurePence),
    },
    { id: "improvements", label: "Works done", value: improvements },
    { id: "issues", label: "Known issues", value: answers.knownIssues },
    { id: "otherAgents", label: "Other agents visiting", value: answers.otherAgentsVisiting },
    { id: "contactTimes", label: "Best contact times", value: answers.bestContactTimes },
    {
      id: "onward",
      label: "Onward purchase",
      value: answers.onwardPosition ? ONWARD_POSITION_LABELS[answers.onwardPosition] : null,
    },
    { id: "tenure", label: "Tenure", value: answers.tenure ? TENURE_LABELS[answers.tenure] : null },
    {
      id: "lease",
      label: "Lease years left",
      value: answers.leaseYearsRemaining === null ? null : String(answers.leaseYearsRemaining),
    },
    {
      id: "occupancy",
      label: "Occupancy",
      value: answers.occupancy ? OCCUPANCY_LABELS[answers.occupancy] : null,
    },
    {
      id: "furnishing",
      label: "Furnishing",
      value: answers.furnishing ? FURNISHING_LABELS[answers.furnishing] : null,
    },
    { id: "gas", label: "Gas supply", value: yesNo(answers.gasSupply) },
    {
      id: "gasSafety",
      label: "Gas safety certificate",
      value: answers.gasSafetyCertificate
        ? CERTIFICATE_STATUS_LABELS[answers.gasSafetyCertificate]
        : null,
    },
    {
      id: "eicr",
      label: "EICR",
      value: answers.eicr ? CERTIFICATE_STATUS_LABELS[answers.eicr] : null,
    },
    {
      id: "epc",
      label: "EPC",
      value: answers.epcHeld ? CERTIFICATE_STATUS_LABELS[answers.epcHeld] : null,
    },
    { id: "alarms", label: "Smoke and CO alarms", value: yesNo(answers.alarmsFitted) },
    {
      id: "licence",
      label: "Licence",
      value: answers.licenceHeld ? CONSENT_STATUS_LABELS[answers.licenceHeld] : null,
    },
    {
      id: "mortgage",
      label: "Mortgage consent to let",
      value: answers.mortgageConsentToLet
        ? CONSENT_STATUS_LABELS[answers.mortgageConsentToLet]
        : null,
    },
    {
      id: "sublet",
      label: "Lease allows letting",
      value: answers.leaseSublet ? CONSENT_STATUS_LABELS[answers.leaseSublet] : null,
    },
    {
      id: "residence",
      label: "Owner lives",
      value: answers.residence ? RESIDENCE_LABELS[answers.residence] : null,
    },
  ]
  return <AppraisalDefinitionList emptyValue="Not answered" items={items} />
}
