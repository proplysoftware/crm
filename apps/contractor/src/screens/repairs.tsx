import { makeMaintenanceClient } from "@proply/client/maintenance"
import { RepairRenewal } from "@proply/ui/components/repair-renewal"
import { RepairAccess, type RepairAccessProps } from "@proply/ui/components/repair-portal"

const repairs = makeMaintenanceClient(import.meta.env.VITE_API_URL ?? "http://localhost:4000")

export function RenewalScreen({ token }: { token: string }) {
  const state = repairs.useRenewal(token)
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <RepairRenewal {...state} />
    </div>
  )
}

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
