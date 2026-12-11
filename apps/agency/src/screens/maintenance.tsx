import { useState } from "react"
import { RepairDesk } from "@proply/ui/components/repair-desk"
import { RepairState } from "@proply/ui/components/repair-forms"
import { useMaintenance } from "../lib/maintenance"

export function MaintenanceScreen({ onOpenIssue }: { onOpenIssue: (id: string) => void }) {
  const [branchId, setBranch] = useState<string | null>(null)
  const [pages, setPages] = useState<string[]>([])
  const { office, query } = useMaintenance(branchId, null, pages.at(-1) ?? null)
  if (!office || query.isError)
    return (
      <RepairState busy={query.isPending} retry={query.refetch}>
        Could not load repairs. Check your branch access.
      </RepairState>
    )
  return (
    <RepairDesk
      key={office.desk.branchId}
      office={office}
      open={onOpenIssue}
      branch={(id) => {
        setPages([])
        setBranch(id)
      }}
      previous={!!pages.length}
      page={(cursor) => setPages((list) => (cursor ? [...list, cursor] : list.slice(0, -1)))}
    />
  )
}
