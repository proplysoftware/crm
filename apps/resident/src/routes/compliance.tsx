import { createFileRoute, useRouterState } from "@tanstack/react-router"
import { useCompliancePortal } from "@proply/client/compliance"
import { CompliancePortal } from "@proply/ui/components/compliance-portal"
import { rpc } from "../lib/rpc"

export const Route = createFileRoute("/compliance")({
  component: function CertificateAccess() {
    const token = useRouterState({ select: (s) => s.location.hash })
    const portal = useCompliancePortal(rpc, token)
    return <CompliancePortal {...portal} />
  },
})
