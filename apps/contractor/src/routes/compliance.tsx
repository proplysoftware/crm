import { createFileRoute, useRouterState } from "@tanstack/react-router"
import { useCompliancePortal } from "@proply/client/compliance"
import { CompliancePortal } from "@proply/ui/components/compliance-portal"
import { makeRpcRunners } from "@proply/client/rpc"

const rpc = makeRpcRunners(import.meta.env.VITE_API_URL ?? "http://localhost:4000")

export const Route = createFileRoute("/compliance")({
  component: function CertificateAccess() {
    const token = useRouterState({ select: (s) => s.location.hash })
    const portal = useCompliancePortal(rpc, token)
    return <CompliancePortal {...portal} />
  },
})
