import { createFileRoute } from "@tanstack/react-router"

import { useShellPanel } from "@proply/ui/components/app-shell"
import { TeamChat } from "@proply/ui/components/team-chat"

export const Route = createFileRoute("/_workspace/chat")({
  component: TeamChatRoute,
})

function TeamChatRoute() {
  const sidebarHost = useShellPanel("Chat")
  return <TeamChat className="h-full" sidebarHost={sidebarHost} />
}
