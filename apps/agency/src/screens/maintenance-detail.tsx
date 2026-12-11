import { RepairDetail } from "@proply/ui/components/repair-detail"
import { RepairState } from "@proply/ui/components/repair-forms"
import { Button } from "@proply/ui/components/button"
import { useMaintenance } from "../lib/maintenance"

export function MaintenanceDetailScreen({
  issueId,
  onBack,
}: {
  issueId: string
  onBack: () => void
}) {
  const { office, query, document } = useMaintenance(null, issueId, null)
  if (!office?.desk.issue || query.isError)
    return (
      <RepairState busy={query.isPending} retry={query.refetch}>
        Repair unavailable.{" "}
        <Button onClick={onBack} variant="outline">
          All repairs
        </Button>
      </RepairState>
    )
  return (
    <RepairDetail office={office} issue={office.desk.issue} download={document} back={onBack} />
  )
}
