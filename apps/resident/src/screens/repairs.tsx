import { makeMaintenanceClient } from "@proply/client/maintenance"
import { RepairAccess, type RepairAccessProps } from "@proply/ui/components/repair-portal"

const repairs = makeMaintenanceClient(import.meta.env.VITE_API_URL ?? "http://localhost:4000")

export function RepairsScreen({
  token,
  role = "private",
}: {
  token?: string
  role?: RepairAccessProps["role"]
}) {
  const state = repairs.useRepairAccess(token)
  return (
    <div className="mx-auto w-full max-w-3xl py-4 px-3">
      <RepairAccess role={role} {...(token ? { token } : {})} {...state} />
    </div>
  )
}
