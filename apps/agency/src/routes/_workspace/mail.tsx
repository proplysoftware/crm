import { createFileRoute } from "@tanstack/react-router"

import { useShellPanel } from "@proply/ui/components/app-shell"
import { Mail } from "@proply/ui/components/mail"

export const Route = createFileRoute("/_workspace/mail")({
  component: MailRoute,
})

function MailRoute() {
  const sidebarHost = useShellPanel("Mail")
  return <Mail className="h-full" sidebarHost={sidebarHost} />
}
